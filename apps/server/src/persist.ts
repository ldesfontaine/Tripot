import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { LobbySnapshot } from "./lobby.js";

/*
 * Sauvegarde des salons et parties en cours dans data/state.json (0600), écrite de façon
 * atomique (fichier temporaire + rename). Les jetons de reprise n'y figurent que hachés ; le
 * jeton de lien d'un salon y est en clair (l'hôte doit pouvoir le recopier), d'où les droits 0600.
 */

/** Enveloppe seulement : l'état d'une partie est opaque ici, son moteur le reprend. */
const SnapshotSchema = z.object({
  v: z.literal(1),
  sessions: z.array(
    z.looseObject({
      id: z.string().min(1),
      resumeHash: z.string().regex(/^[a-f0-9]{64}$/),
      inviteId: z.string().min(1),
      name: z.string(),
      roomCode: z.string().nullable(),
      lastActionId: z.number(),
      recentAcks: z.array(z.tuple([z.number(), z.unknown()])),
    }),
  ),
  rooms: z.array(
    z.looseObject({
      code: z.string().min(1),
      name: z.string(),
      salon: z.string().min(16),
      game: z.string(),
      phase: z.enum(["lobby", "playing"]),
      hostId: z.string(),
      players: z.array(z.string()),
      ready: z.array(z.string()),
      departed: z.array(z.string()),
      colors: z.array(z.tuple([z.string(), z.number()])),
      chat: z.array(z.looseObject({ at: z.number(), text: z.string() })),
    }),
  ),
});

export class StateFile {
  readonly path: string;

  constructor(dataDir: string) {
    this.path = join(dataDir, "state.json");
  }

  /** null s'il n'y a rien à reprendre. Un fichier illisible est mis de côté, jamais écrasé. */
  load(onError: (msg: string) => void = () => {}): LobbySnapshot | null {
    if (!existsSync(this.path)) return null;
    try {
      return SnapshotSchema.parse(JSON.parse(readFileSync(this.path, "utf8"))) as unknown as LobbySnapshot;
    } catch {
      const aside = this.path.replace(/\.json$/, `.illisible-${Date.now()}.json`);
      renameSync(this.path, aside);
      onError(`sauvegarde illisible, mise de côté : ${aside}`);
      return null;
    }
  }

  save(snap: LobbySnapshot): void {
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(snap), { mode: 0o600 });
    renameSync(tmp, this.path);
    chmodSync(this.path, 0o600);
  }
}
