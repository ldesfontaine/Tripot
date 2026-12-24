import { existsSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { currentColor } from "@tripot/shared";
import { writePrivate } from "./files.js";
import type { LobbySnapshot } from "./lobby.js";

/*
 * Sauvegarde des salons et parties en cours dans data/state.json (0600), écrite de façon
 * atomique (fichier temporaire + rename). Le jeton de lien d'un salon y est en clair (l'hôte doit
 * pouvoir le recopier), d'où les droits 0600 ; ceux des invités n'y sont que hachés.
 */

const Common = {
  id: z.string().min(1),
  name: z.string(),
  roomCode: z.string().nullable(),
  lastActionId: z.number(),
  recentAcks: z.array(z.tuple([z.number(), z.unknown()])),
};
const SessionSchema = z.looseObject({ ...Common, account: z.string().nullable(), client: z.string().nullable(), color: z.number().transform(currentColor).nullable() });
/** Avant les comptes (0.7.2 et avant) : une place tenait à une invitation et à un jeton de reprise. */
const OldSessionSchema = z.object({ ...Common, resumeHash: z.string().regex(/^[a-f0-9]{64}$/), inviteId: z.string().min(1) });

/** Place d'une partie en cours, à rendre à son joueur quand il aura créé son compte. */
export interface OldSeat {
  id: string;
  name: string;
  resumeHash: string;
  /** Invitation personnelle, ou null pour qui était venu par un lien de salon. */
  invite: string | null;
}

/** Enveloppe seulement : l'état d'une partie est opaque ici, son moteur le reprend. */
const SnapshotSchema = z.object({
  v: z.union([z.literal(1), z.literal(2)]),
  sessions: z.array(z.unknown()),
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
      guests: z.array(z.looseObject({ id: z.string().min(1), hash: z.string().regex(/^[a-f0-9]{64}$/), name: z.string(), seat: z.string().nullable(), banned: z.boolean() })).optional(),
      waiting: z.array(z.string()).optional(),
      chat: z.array(z.looseObject({ at: z.number(), text: z.string() })),
    }),
  ),
});

export class StateFile {
  readonly path: string;

  /** Vrai si la sauvegarde lue date d'avant les comptes. */
  old = false;
  /** Places d'avant les comptes trouvées par load(). */
  oldSeats: OldSeat[] = [];

  constructor(dataDir: string) {
    this.path = join(dataDir, "state.json");
  }

  /** null s'il n'y a rien à reprendre. Un fichier illisible est mis de côté, jamais écrasé. */
  load(onError: (msg: string) => void = () => {}): LobbySnapshot | null {
    if (!existsSync(this.path)) return null;
    try {
      const { sessions, ...rest } = SnapshotSchema.parse(JSON.parse(readFileSync(this.path, "utf8")));
      if (rest.v === 2) return { ...rest, sessions: z.array(SessionSchema).parse(sessions) } as unknown as LobbySnapshot;
      this.old = true;
      const old = z.array(OldSessionSchema).parse(sessions);
      const playing = new Map(rest.rooms.filter((r) => r.phase === "playing").map((r) => [r.code, r]));
      this.oldSeats = old
        .filter((s) => s.roomCode && playing.get(s.roomCode)?.players.includes(s.id))
        .map((s) => ({ id: s.id, name: s.name, resumeHash: s.resumeHash, invite: s.inviteId.startsWith("salon:") ? null : s.inviteId }));
      const migrated = old.map(({ resumeHash: _r, inviteId: _i, ...s }) => ({ ...s, account: null, client: null, color: null }));
      return { ...rest, v: 2, sessions: migrated } as unknown as LobbySnapshot;
    } catch {
      const aside = this.path.replace(/\.json$/, `.illisible-${Date.now()}.json`);
      renameSync(this.path, aside);
      onError(`sauvegarde illisible, mise de côté : ${aside}`);
      return null;
    }
  }

  save(snap: LobbySnapshot): void {
    writePrivate(this.path, JSON.stringify(snap), false);
  }
}
