/*
 * Mise en scène : écrit dans un dossier de données neuf une partie déjà avancée (jouée par les
 * robots, avec le vrai moteur) et une invitation connue. Le serveur la reprend comme après un
 * redémarrage ; l'hôte n'a plus qu'à cliquer « Reprendre ». Sert au showcase et aux mesures.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getGame, parseSettings, type GameId } from "../../packages/shared/src/index.ts";
import { seeded } from "../../packages/shared/src/games/test-utils.ts";

const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const COLORS = [0xd96542, 0xb999c7, 0xe8b04a, 0xe0607e, 0x8c9cff, 0xf2e6d8];
export const INVITE = "invitation-de-mise-en-scene-0001";
export const SALON = "salon-de-mise-en-scene-0001";

export interface Scene<S> {
  game: GameId;
  names: string[];
  seed: number;
  settings?: Record<string, unknown>;
  step: (s: S, ctx: { rng: (n: number) => number; now: number }) => { state: S };
  /** Arrêt au premier état qui convient. */
  until: (s: S) => boolean;
  /** Retouche finale (solde, pions) pour cadrer une scène précise. */
  prep?: (s: S) => void;
  roomName?: string;
}

export const resumeToken = (k: number): string => `jeton-de-reprise-de-mise-en-scene-${k}`;

/** Joue la partie avec le vrai moteur jusqu'au moment voulu. */
export function playScene<S>(sc: Scene<S>): { state: S; settings: unknown; ids: string[] } {
  const rng = seeded(sc.seed);
  const now = Date.now();
  const parsed = parseSettings(sc.game, { ...sc.settings });
  if (!parsed.ok) throw new Error("réglages de scène invalides");
  const ids = sc.names.map((_, k) => `joueur-${k}`);
  const players = sc.names.map((name, k) => ({ id: ids[k]!, name, color: COLORS[k]! }));
  let state = getGame(sc.game).engine!.create(players, parsed.value as never, { rng, now }) as S;
  for (let k = 0; !sc.until(state); k++) {
    if (k > 20_000) throw new Error("scène introuvable avec cette graine");
    state = sc.step(state, { rng, now }).state;
  }
  sc.prep?.(state);
  return { state, settings: parsed.value, ids };
}

export function writeScene<S>(dataDir: string, sc: Scene<S>): S {
  const { state: s, settings, ids } = playScene(sc);
  const now = Date.now();
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(dataDir, "invites.json"), JSON.stringify({ invites: [{ id: "scene", label: "Ana", hash: sha(INVITE), createdAt: new Date(now).toISOString(), revoked: false }] }));
  const sessions = sc.names.map((name, k) => ({ id: ids[k], resumeHash: sha(resumeToken(k)), inviteId: k ? "salon:SCENE" : "scene", name, roomCode: "SCENE", lastActionId: 0, recentAcks: [] }));
  const room = { code: "SCENE", salon: SALON, game: sc.game, settings, phase: "playing", hostId: ids[0], players: ids, ready: ids.slice(1), colors: ids.map((id, k) => [id, COLORS[k]]), rev: 1, state: s, seq: 1, paused: true, pausedAt: now, name: sc.roomName ?? "Chez Ana", departed: [], chat: [] };
  writeFileSync(join(dataDir, "state.json"), JSON.stringify({ v: 1, sessions, rooms: [room] }));
  return s;
}

/** Script d'ouverture : la page se présente comme le joueur `k` de la scène. */
export async function beJoueur(page: import("playwright-core").Page, k: number, name: string, prefs: Record<string, string> = {}): Promise<void> {
  await page.addInitScript(
    ([invite, salon, name, resume, prefs]) => {
      if (sessionStorage.getItem("tripot.session")) return;
      localStorage.setItem(invite ? "tripot.invite" : "tripot.salon", (invite || salon) as string);
      localStorage.setItem("tripot.name", name as string);
      localStorage.setItem("tripot.onboarded", "1");
      for (const [key, v] of Object.entries(prefs as Record<string, string>)) localStorage.setItem(key, v);
      sessionStorage.setItem("tripot.session", JSON.stringify({ resume, nextId: 1 }));
    },
    [k ? "" : INVITE, SALON, name, resumeToken(k), prefs] as const,
  );
}
