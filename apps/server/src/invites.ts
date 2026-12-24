import { createHash, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { writePrivate, withLock } from "./files.js";
import { shortId, token } from "./ids.js";

/*
 * Liens à usage unique : créer un compte, ou choisir un nouveau mot de passe. Chaque lien porte un jeton
 * de 256 bits ; le serveur n'en garde que le SHA-256 (fuite du fichier ≠ fuite des accès).
 * Le fichier est partagé avec la commande en console (`pnpm invite`), d'où la relecture à chaud et le verrou.
 *
 * Les invitations d'avant les comptes (0.7.2 et avant) n'ont pas de `kind` : elles restent valables, sans
 * limite de durée, mais ne servent plus qu'une fois, à créer le compte de la personne.
 */

const HOUR = 3600_000;
const DAY = 24 * HOUR;

/** `host` : premier compte. `rescue` : mot de passe depuis la console, rouvre aussi un compte désactivé. */
export type InviteKind = "host" | "admin" | "player" | "reset" | "rescue";
const TTL: Record<InviteKind, number> = { host: DAY, admin: 7 * DAY, player: 7 * DAY, reset: DAY, rescue: HOUR };
/** Place d'une partie commencée avant les comptes : le temps que chacun revienne. */
const SEAT_TTL = 30 * DAY;
/** Un lien fini reste quelque temps dans le fichier, puis disparaît. */
const FORGET = 30 * DAY;

/** Libellés des liens d'hôte d'avant les comptes. */
const OLD_HOST = /^hôte( \(dev\))?$/;

const InviteSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    hash: z.string().regex(/^[a-f0-9]{64}$/),
    createdAt: z.string(),
    /** Annulé ou déjà utilisé. */
    revoked: z.boolean().default(false),
    kind: z.enum(["host", "admin", "player", "reset", "rescue"]).optional(),
    expiresAt: z.string().nullable().default(null),
    /** Compte visé (reset, rescue). */
    account: z.string().optional(),
    /** Place tenue dans une partie commencée avant les comptes. */
    seat: z.string().optional(),
    /** Qui l'a créé : un compte depuis l'administration, ou `console`. Absent : créé par une version d'avant. */
    by: z.string().optional(),
  })
  .transform((i) => ({ ...i, kind: i.kind ?? (OLD_HOST.test(i.label) ? ("host" as const) : ("player" as const)) }));
const FileSchema = z.object({ invites: z.array(InviteSchema) });

export type Invite = z.output<typeof InviteSchema>;

export function hashToken(t: string): string {
  return createHash("sha256").update(t, "utf8").digest("hex");
}

export class InviteStore {
  private readonly file: string;
  private invites: Invite[] = [];
  /** Empreinte du fichier lu (date, taille, inode) : deux écritures dans la même milliseconde se distinguent. */
  private stamp = "";

  constructor(
    dataDir: string,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.file = join(dataDir, "invites.json");
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    this.reload();
  }

  /** Relit le fichier s'il a changé. Un fichier illisible lève une erreur : rien n'est écrasé. */
  reload(): void {
    if (!existsSync(this.file)) {
      this.invites = [];
      this.stamp = "";
      return;
    }
    const stamp = this.readStamp();
    if (stamp === this.stamp) return;
    this.invites = FileSchema.parse(JSON.parse(readFileSync(this.file, "utf8"))).invites;
    this.stamp = stamp;
  }

  private readStamp(): string {
    const st = statSync(this.file);
    return `${st.mtimeMs}:${st.size}:${st.ino}`;
  }

  /** Relecture en service : si le fichier est abîmé, on garde la dernière liste valide. */
  tryReload(onError: (e: Error) => void): void {
    try {
      this.reload();
    } catch (e) {
      onError(e as Error);
    }
  }

  /** Relit, modifie, écrit, sans qu'un autre processus passe entre les deux. */
  private edit<T>(change: () => T): T {
    return withLock(this.file, () => {
      this.reload();
      const before = structuredClone(this.invites);
      const out = change();
      const old = this.now() - FORGET;
      this.invites = this.invites.filter((i) => this.usable(i) || Date.parse(i.expiresAt ?? i.createdAt) > old);
      try {
        writePrivate(this.file, JSON.stringify({ invites: this.invites }, null, 2));
      } catch (e) {
        // Ni lien perdu, ni lien fantôme : la mémoire reste ce que dit le fichier.
        this.invites = before;
        throw e;
      }
      this.stamp = this.readStamp();
      return out;
    });
  }

  private usable(i: Invite): boolean {
    return !i.revoked && (i.expiresAt === null || Date.parse(i.expiresAt) > this.now());
  }

  /** Liens encore utilisables. */
  active(): Invite[] {
    return this.invites.filter((i) => this.usable(i));
  }

  /** Crée un lien. Le jeton en clair n'est retourné qu'ici, jamais stocké. Un nouveau lien de mot de passe remplace le précédent. */
  create(label: string, kind: InviteKind = "player", account?: string, by?: string): { invite: Invite; token: string } {
    const t = token(32);
    const now = this.now();
    const invite: Invite = { id: shortId(), label, hash: hashToken(t), createdAt: new Date(now).toISOString(), revoked: false, kind, expiresAt: new Date(now + TTL[kind]).toISOString(), ...(account ? { account } : {}), ...(by ? { by } : {}) };
    this.edit(() => {
      for (const i of this.invites) if (account && i.account === account) i.revoked = true;
      this.invites.push(invite);
    });
    return { invite, token: t };
  }

  /** Reprise d'une partie d'avant les comptes : le jeton de place du joueur lui permet de créer le sien. */
  addSeats(seats: { label: string; hash: string; seat: string }[]): void {
    if (!seats.length) return;
    const now = this.now();
    this.edit(() => {
      for (const s of seats) this.invites.push({ id: shortId(), ...s, createdAt: new Date(now).toISOString(), revoked: false, kind: "player", expiresAt: new Date(now + SEAT_TTL).toISOString() });
    });
  }

  /** Même chose pour qui avait une invitation personnelle : elle mène à sa place. */
  attachSeats(seats: { invite: string; seat: string }[]): void {
    if (!seats.length) return;
    this.edit(() => {
      for (const s of seats) {
        const i = this.invites.find((x) => x.id === s.invite);
        if (i) i.seat = s.seat;
      }
    });
  }

  /** Consomme le lien. Faux s'il a servi, expiré ou été annulé entre-temps : deux demandes simultanées ne passent pas. */
  use(id: string): boolean {
    return this.revoke(id);
  }

  revoke(id: string): boolean {
    return this.edit(() => {
      const i = this.invites.find((x) => x.id === id);
      if (!i || !this.usable(i)) return false;
      i.revoked = true;
      return true;
    });
  }

  /** Annule tous les liens actifs qui répondent au critère. */
  revokeAll(test: (i: Invite) => boolean): void {
    if (this.active().some(test)) this.edit(() => this.invites.forEach((i) => test(i) && (i.revoked = true)));
  }

  /**
   * Retrait d'un rôle d'administrateur : annule les liens que ce compte a créés, et les liens d'administration ou
   * de mot de passe dont on ignore l'auteur (faits par une version d'avant), qui pourraient être les siens. Rend
   * leur nombre.
   */
  revokeLinksOf(account: string): number {
    this.reload();
    const his = (i: Invite) => i.by === account || (i.by === undefined && (i.kind === "admin" || i.kind === "reset"));
    const count = this.active().filter(his).length;
    this.revokeAll(his);
    return count;
  }

  /**
   * Compte supprimé : ses liens et ceux qu'il a créés disparaissent du fichier, et avec eux l'invitation finie qui portait son nom. Une invitation
   * encore ouverte à ce nom est pour quelqu'un d'autre : elle reste.
   */
  forget(account: string, named: (label: string) => boolean): void {
    this.reload();
    const his = (i: Invite) => i.account === account || i.by === account || (!this.usable(i) && named(i.label));
    if (this.invites.some(his)) this.edit(() => void (this.invites = this.invites.filter((i) => !his(i))));
  }

  verify(t: string): Invite | null {
    const h = Buffer.from(hashToken(t), "hex");
    let found: Invite | null = null;
    for (const inv of this.invites) {
      if (timingSafeEqual(h, Buffer.from(inv.hash, "hex")) && this.usable(inv)) found = inv;
    }
    return found;
  }
}

export function inviteLink(publicUrl: string, t: string): string {
  return `${publicUrl}/#invite=${t}`;
}

/** Lien qui rend la main à l'hôte : créer son compte, ou choisir un nouveau mot de passe s'il en a un. */
export function hostLink(invites: InviteStore, owner: { id: string; name: string } | undefined): { token: string; first: boolean } {
  if (owner) return { token: invites.create(owner.name, "rescue", owner.id).token, first: false };
  // Un seul lien d'hôte neuf à la fois ; ceux d'avant les comptes restent valables.
  invites.revokeAll((i) => i.kind === "host" && i.expiresAt !== null);
  return { token: invites.create("hôte", "host").token, first: true };
}
