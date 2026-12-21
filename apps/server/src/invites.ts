import { createHash, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { shortId, token } from "./ids.js";

/*
 * Invitations : chaque personne reçoit un jeton long (256 bits) via un lien.
 * Le serveur ne stocke que le SHA-256 du jeton (fuite du fichier ≠ fuite des accès).
 * Le fichier est relu à chaud (mtime) : une révocation par la CLI s'applique sans redémarrer.
 */

const InviteSchema = z.object({
  id: z.string(),
  label: z.string(),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.string(),
  revoked: z.boolean().default(false),
});
const FileSchema = z.object({ invites: z.array(InviteSchema) });

export type Invite = z.infer<typeof InviteSchema>;

export function hashToken(t: string): string {
  return createHash("sha256").update(t, "utf8").digest("hex");
}

export class InviteStore {
  private readonly file: string;
  private invites: Invite[] = [];
  /** Empreinte du fichier lu (date, taille, inode) : deux écritures dans la même milliseconde se distinguent. */
  private stamp = "";

  constructor(dataDir: string) {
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

  private save(): void {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify({ invites: this.invites }, null, 2), { mode: 0o600 });
    renameSync(tmp, this.file);
    chmodSync(this.file, 0o600);
    this.stamp = this.readStamp();
  }

  list(): readonly Invite[] {
    return this.invites;
  }

  active(): Invite[] {
    return this.invites.filter((i) => !i.revoked);
  }

  /** Crée une invitation. Le jeton en clair n'est retourné qu'ici, jamais stocké. */
  create(label: string): { invite: Invite; token: string } {
    this.reload();
    const t = token(32);
    const invite: Invite = { id: shortId(), label, hash: hashToken(t), createdAt: new Date().toISOString(), revoked: false };
    this.invites.push(invite);
    this.save();
    return { invite, token: t };
  }

  /**
   * Nouveau lien d'hôte : révoque les invitations portant ce libellé et en crée une neuve.
   * Retourne le jeton en clair (affiché une seule fois).
   */
  renewHost(label: string): string {
    this.reload();
    let changed = false;
    for (const inv of this.invites) {
      if (inv.label === label && !inv.revoked) {
        inv.revoked = true;
        changed = true;
      }
    }
    if (changed) this.save();
    return this.create(label).token;
  }

  revoke(id: string): boolean {
    this.reload();
    const inv = this.invites.find((i) => i.id === id);
    if (!inv || inv.revoked) return false;
    inv.revoked = true;
    this.save();
    return true;
  }

  verify(t: string): Invite | null {
    const h = Buffer.from(hashToken(t), "hex");
    let found: Invite | null = null;
    for (const inv of this.invites) {
      if (!inv.revoked && timingSafeEqual(h, Buffer.from(inv.hash, "hex"))) found = inv;
    }
    return found;
  }

  isActive(id: string): boolean {
    return this.invites.some((i) => i.id === id && !i.revoked);
  }
}

export function inviteLink(publicUrl: string, t: string): string {
  return `${publicUrl}/#invite=${t}`;
}
