/*
 * Mise en scène : écrit dans un dossier de données neuf une partie déjà avancée (jouée par les
 * robots, avec le vrai moteur), les comptes des joueurs et une session ouverte pour chacun. Le serveur la reprend comme après un
 * redémarrage ; l'hôte n'a plus qu'à cliquer « Reprendre ». Sert au showcase et aux mesures.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Visitor } from "./account.ts";
import { PLAYER_COLORS as COLORS, getGame, parseSettings, type GameId } from "../../packages/shared/src/index.ts";
import { seeded } from "../../packages/shared/src/games/test-utils.ts";

const sha = (t: string) => createHash("sha256").update(t).digest("hex");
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

const sessionToken = (k: number): string => `jeton-de-session-de-mise-en-scene-${k}`;
/** Empreinte bien formée dont personne ne connaît le mot de passe : ces comptes n'entrent que par leur session. */
const NO_PASSWORD = `scrypt$15$8$3$${"A".repeat(22)}$${"A".repeat(43)}`;
const cookies = (base: string, k: number): Record<string, string> => ({ [`tripot-${new URL(base).port}`]: sessionToken(k) });

/** Le joueur `k` de la scène, pour un robot. */
export const joueur = (base: string, k: number): Visitor => new Visitor(base, cookies(base, k));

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
  const file = (name: string, data: unknown) => writeFileSync(join(dataDir, name), JSON.stringify(data), { mode: 0o600 });
  const accounts = sc.names.map((name, k) => ({ id: `compte-${k}`, name, password: NO_PASSWORD, admin: k === 0, disabled: false, createdAt: new Date(now).toISOString(), color: null }));
  file("accounts.json", { v: 1, accounts });
  file("logins.json", { v: 1, devices: [], logins: accounts.map((a, k) => ({ id: `session-${k}`, account: a.id, hash: sha(sessionToken(k)), prev: null, kept: true, createdAt: now, rotatedAt: now, seenAt: now })) });
  const sessions = sc.names.map((name, k) => ({ id: ids[k], account: `compte-${k}`, client: null, color: null, name, roomCode: "SCENE", lastActionId: 0, recentAcks: [] }));
  const room = { code: "SCENE", salon: SALON, game: sc.game, settings, phase: "playing", hostId: ids[0], players: ids, ready: ids.slice(1), colors: ids.map((id, k) => [id, COLORS[k]]), rev: 1, state: s, seq: 1, paused: true, pausedAt: now, name: sc.roomName ?? "Chez Ana", departed: [], chat: [] };
  file("state.json", { v: 2, sessions, rooms: [room] });
  return s;
}

/** À appeler avant d'ouvrir la page : elle est déjà connectée, comme le joueur `k` de la scène. */
export async function beJoueur(page: import("playwright-core").Page, base: string, k: number, prefs: Record<string, string> = {}): Promise<void> {
  await page.context().addCookies(Object.entries(cookies(base, k)).map(([name, value]) => ({ name, value, url: base, httpOnly: true, sameSite: "Strict" as const })));
  await page.addInitScript((prefs) => {
    localStorage.setItem("tripot.onboarded", "1");
    localStorage.setItem("tripot.avis.carte", "1");
    for (const [key, v] of Object.entries(prefs)) if (localStorage.getItem(key) === null) localStorage.setItem(key, v);
  }, prefs);
}
