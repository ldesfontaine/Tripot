import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { writePrivate } from "../files.js";
import { shortId, token } from "../ids.js";

/*
 * Sessions de connexion : data/logins.json. Le navigateur garde un jeton de 256 bits dans un cookie,
 * le serveur n'en garde que le SHA-256.
 *
 * Rotation : le jeton change une fois par jour. L'ancien reste bon tant que le nouveau n'a pas été vu
 * (réponse perdue en route), puis une minute (onglets ouverts en même temps). Un ancien jeton présenté
 * plus tard est le signe d'une copie : toute la session tombe, celle du voleur comme celle du joueur.
 */

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** Durée sans visite, puis durée totale. « Rester connecté » ou non. */
export const LIFE = { kept: { idle: 30 * DAY, total: 180 * DAY }, short: { idle: 12 * HOUR, total: 7 * DAY } } as const;
export const ROTATE_AFTER = DAY;
export const ROTATE_GRACE = 60_000;
const MAX_LOGINS = 20;
const MAX_DEVICES = 10;
const DEVICE_LIFE = 365 * DAY;

const Hash = z.string().regex(/^[a-f0-9]{64}$/);
const LoginSchema = z.object({
  id: z.string().min(1),
  account: z.string().min(1),
  hash: Hash,
  /** Jeton remplacé ; `until` null tant que le nouveau n'a pas servi. */
  prev: z.object({ hash: Hash, until: z.number().nullable() }).nullable(),
  kept: z.boolean(),
  createdAt: z.number(),
  rotatedAt: z.number(),
  seenAt: z.number(),
});
const DeviceSchema = z.object({ account: z.string(), hash: Hash, at: z.number() });
const FileSchema = z.object({ v: z.literal(1), logins: z.array(LoginSchema), devices: z.array(DeviceSchema) });

export type Login = z.infer<typeof LoginSchema>;
type Device = z.infer<typeof DeviceSchema>;

const sha = (t: string): string => createHash("sha256").update(t, "utf8").digest("hex");

export interface LoginHooks {
  /** Une session vient de finir, quelle qu'en soit la raison : ses connexions doivent tomber. */
  ended(login: Login): void;
  /** Un jeton déjà remplacé a été présenté. */
  stolen(login: Login): void;
}

export class LoginStore {
  private readonly file: string;
  private readonly byId = new Map<string, Login>();
  private readonly byHash = new Map<string, Login>();
  private devices: Device[] = [];
  /** Des changements attendent d'être écrits : dates de visite, ou écriture refusée par le disque. */
  private stale = false;

  constructor(
    dataDir: string,
    private readonly hooks: LoginHooks,
    private readonly now: () => number = () => Date.now(),
    onError: (msg: string) => void = () => {},
    private readonly unsaved: (e: unknown) => void = () => {},
  ) {
    this.file = join(dataDir, "logins.json");
    if (!existsSync(this.file)) return;
    try {
      const f = FileSchema.parse(JSON.parse(readFileSync(this.file, "utf8")));
      for (const l of f.logins) this.index(l);
      this.devices = f.devices;
    } catch {
      // Rien de perdu qu'une connexion : chacun retape son mot de passe.
      renameSync(this.file, this.file.replace(/\.json$/, `.illisible-${now()}.json`));
      onError("logins.json illisible, mis de côté : tout le monde devra se reconnecter");
    }
  }

  private index(l: Login): void {
    this.byId.set(l.id, l);
    this.byHash.set(l.hash, l);
    if (l.prev) this.byHash.set(l.prev.hash, l);
  }

  /**
   * `sure` : une fermeture de session doit survivre même à une coupure de courant. Un disque plein ne lève
   * rien : la mémoire fait foi, tout continue, et flush() réessaie.
   */
  private save(sure = false): void {
    this.stale = false;
    try {
      writePrivate(this.file, JSON.stringify({ v: 1, logins: [...this.byId.values()], devices: this.devices }), sure);
    } catch (e) {
      this.stale = true;
      this.unsaved(e);
    }
  }

  /** Écrit ce qui attend, regroupé (appelé de temps en temps et à l'arrêt). Vrai si tout est sur le disque. */
  flush(): boolean {
    if (this.stale) this.save();
    return !this.stale;
  }

  private expired(l: Login): boolean {
    const life = l.kept ? LIFE.kept : LIFE.short;
    const t = this.now();
    return t - l.seenAt > life.idle || t - l.createdAt > life.total;
  }

  /** Temps restant avant la fin certaine de la session (durée du cookie). */
  left(l: Login): number {
    return l.createdAt + (l.kept ? LIFE.kept : LIFE.short).total - this.now();
  }

  /** Ouvre une session. Le jeton est toujours neuf : un jeton proposé par le navigateur n'est jamais repris. */
  open(account: string, kept: boolean): { login: Login; token: string } {
    const t = token(32);
    const now = this.now();
    const login: Login = { id: shortId(), account, hash: sha(t), prev: null, kept, createdAt: now, rotatedAt: now, seenAt: now };
    const mine = this.of(account).sort((a, b) => a.seenAt - b.seenAt);
    while (mine.length >= MAX_LOGINS) this.drop(mine.shift()!);
    this.index(login);
    this.save();
    return { login, token: t };
  }

  /** La session de ce jeton, ou null. Un jeton remplacé depuis longtemps fait tomber la session entière. */
  find(t: string | null): Login | null {
    if (!t) return null;
    const hash = sha(t);
    const l = this.byHash.get(hash);
    if (!l) return null;
    if (this.expired(l)) {
      this.end(l.id);
      return null;
    }
    if (hash === l.hash) {
      // Le nouveau jeton est arrivé à bon port : l'ancien n'a plus qu'une minute.
      if (l.prev && l.prev.until === null) {
        l.prev.until = this.now() + ROTATE_GRACE;
        this.save();
      }
    } else if (l.prev!.until !== null && this.now() > l.prev!.until) {
      this.hooks.stolen(l);
      this.end(l.id);
      return null;
    }
    this.touch(l);
    return l;
  }

  get(id: string): Login | undefined {
    return this.byId.get(id);
  }

  of(account: string): Login[] {
    return [...this.byId.values()].filter((l) => l.account === account);
  }

  touch(l: Login): void {
    if (this.now() - l.seenAt < 60_000) return;
    l.seenAt = this.now();
    this.stale = true;
  }

  /** Jeton neuf si l'heure est venue, à renvoyer au navigateur ; null sinon. `t` : jeton présenté. */
  rotate(l: Login, t: string): string | null {
    const shown = sha(t);
    // L'ancien jeton est encore présenté : le nouveau s'est perdu, ou il est tout juste en route.
    const lost = shown !== l.hash && l.prev?.until === null && this.now() - l.rotatedAt > ROTATE_GRACE;
    if (!lost && (shown !== l.hash || this.now() - l.rotatedAt < ROTATE_AFTER)) return null;
    return this.replace(l, { hash: shown, until: null });
  }

  /** Jeton neuf tout de suite, l'ancien est mort (changement de mot de passe). */
  renew(l: Login): string {
    return this.replace(l, null);
  }

  private replace(l: Login, prev: Login["prev"]): string {
    const t = token(32);
    this.byHash.delete(l.hash);
    if (l.prev) this.byHash.delete(l.prev.hash);
    l.hash = sha(t);
    l.prev = prev;
    l.rotatedAt = this.now();
    this.index(l);
    this.save();
    return t;
  }

  private drop(l: Login): void {
    this.byId.delete(l.id);
    this.byHash.delete(l.hash);
    if (l.prev) this.byHash.delete(l.prev.hash);
    this.hooks.ended(l);
  }

  end(id: string): void {
    const l = this.byId.get(id);
    if (!l) return;
    this.drop(l);
    this.save(true);
  }

  /** Toutes les sessions d'un compte, sauf celle de `except`. Les appareils connus sont oubliés aussi. */
  endAccount(account: string, except?: string): number {
    const mine = this.of(account).filter((l) => l.id !== except);
    for (const l of mine) this.drop(l);
    this.devices = this.devices.filter((d) => d.account !== account);
    this.save(true);
    return mine.length;
  }

  /** Restes d'un compte supprimé : ils n'ouvrent plus rien, mais n'ont plus rien à faire là. */
  endOrphans(exists: (account: string) => boolean): void {
    for (const id of new Set([...this.byId.values(), ...this.devices].map((x) => x.account))) if (!exists(id)) this.endAccount(id);
  }

  sweep(): void {
    const dead = [...this.byId.values()].filter((l) => this.expired(l));
    for (const l of dead) this.drop(l);
    if (dead.length) this.save();
  }

  // --- Appareils connus -------------------------------------------------------------------------

  /**
   * Un navigateur déjà connecté à ce compte garde un second jeton, qui n'ouvre rien : il lui donne sa
   * propre file d'essais. Un inconnu qui s'acharne sur le même pseudo, même depuis la même adresse,
   * ne peut donc pas en priver son propriétaire.
   */
  knows(account: string, device: string | null): boolean {
    if (!device) return false;
    const hash = sha(device);
    return this.devices.some((d) => d.account === account && d.hash === hash && this.now() - d.at < DEVICE_LIFE);
  }

  /** Retient ce navigateur pour ce compte ; rend le jeton d'appareil à lui laisser. */
  remember(account: string, device: string | null): string {
    const known = device !== null && this.devices.some((d) => d.hash === sha(device));
    const t = known ? device : token(24);
    const hash = sha(t);
    const others = this.devices.filter((d) => d.account !== account);
    const mine = this.devices.filter((d) => d.account === account && d.hash !== hash).slice(1 - MAX_DEVICES);
    this.devices = [...others, ...mine, { account, hash, at: this.now() }];
    this.save();
    return t;
  }
}
