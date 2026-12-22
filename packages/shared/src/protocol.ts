import { z } from "zod";
import { MAX_MESSAGE_BYTES, NAME_MAX, PROTOCOL_VERSION, ROOM_CODE_LENGTH } from "./constants.js";
import { GameIdSchema, type AnySettings, type GameId } from "./games.js";

/*
 * Protocole « contrôle » (lobby + jeux de plateau) : JSON validé par zod, schémas stricts
 * (toute clé inconnue est rejetée). Le temps réel (TheStick) passe par un canal binaire
 * séparé (voir binary.ts) sur le même WebSocket.
 *
 * Fiabilité : chaque action client porte un `id` croissant. Le serveur traite dans l'ordre,
 * ignore (mais ré-acquitte) tout `id` déjà vu, et répond `ack`. Le client garde les actions
 * non acquittées et les renvoie après reconnexion : aucune action perdue ni doublée.
 */

const ActionId = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const Token = z.string().min(16).max(128).regex(/^[A-Za-z0-9_-]+$/);
const SettingsPatch = z
  .record(z.string().max(32), z.union([z.number().finite(), z.boolean(), z.string().max(32)]))
  .refine((r) => Object.keys(r).length <= 32, "trop de paramètres");

export const HelloSchema = z.strictObject({
  t: z.literal("hello"),
  v: z.number().int(),
  /** Invitation personnelle (hôte) ... */
  invite: Token.optional(),
  /** ... ou lien d'un salon (invité). Au moins l'un des deux. */
  salon: Token.optional(),
  name: z.string().min(1).max(NAME_MAX * 4),
  /** Jeton de reprise émis par le serveur (welcome), pour retrouver sa place. */
  resume: Token.optional(),
});

export const PingSchema = z.strictObject({ t: z.literal("ping"), n: z.number().int().min(0) });

const action = <T extends string, S extends z.ZodRawShape>(t: T, shape: S) =>
  z.strictObject({ t: z.literal(t), id: ActionId, ...shape });

export const ActionSchema = z.discriminatedUnion("t", [
  action("room.create", { game: GameIdSchema }),
  action("room.join", { code: z.string().min(ROOM_CODE_LENGTH).max(ROOM_CODE_LENGTH + 4) }),
  action("room.leave", {}),
  action("room.game", { game: GameIdSchema }),
  action("room.settings", { settings: SettingsPatch }),
  action("room.ready", { ready: z.boolean() }),
  action("room.start", {}),
  action("room.end", {}),
  /** Pause / reprise de la partie (hôte). */
  action("room.pause", { paused: z.boolean() }),
  /** Nouveau lien d'invitation du salon (hôte) : l'ancien est révoqué. */
  action("room.relink", {}),
  /** Nom du salon (hôte). */
  action("room.rename", { name: z.string().min(1).max(40) }),
  /** Message dans le chat du salon. */
  action("room.chat", { text: z.string().min(1).max(300) }),
  /** Observer une partie sans jouer (administrateurs : maître du jeu des playtests). */
  action("room.watch", { code: z.string().max(8) }),
  // Administration (invitation personnelle requise). Chaque action est journalisée.
  action("admin.list", {}),
  action("admin.pause", { code: z.string().max(8), paused: z.boolean() }),
  action("admin.end", { code: z.string().max(8) }),
  action("admin.delete", { code: z.string().max(8) }),
  action("admin.kick", { code: z.string().max(8), player: z.string().max(32) }),
  action("admin.relink", { code: z.string().max(8) }),
  action("admin.revoke", { invite: z.string().max(32) }),
  /** Coup de jeu : forme validée ensuite par le schéma du jeu (ex. MonoFlopMoveSchema). */
  action("game.move", { move: z.unknown() }),
]);

export const ClientMessageSchema = z.discriminatedUnion("t", [
  HelloSchema,
  PingSchema,
  ...ActionSchema.options,
]);

export type Hello = z.infer<typeof HelloSchema>;
export type Action = z.infer<typeof ActionSchema>;
export type ClientMessage = z.infer<typeof ClientMessageSchema>;
/** Action sans son id (l'id est attribué par l'outbox du client). */
export type ActionInput = Action extends infer A ? (A extends { id: number } ? Omit<A, "id"> : never) : never;

export const ERROR_CODES = [
  "bad_message",
  "bad_version",
  "unauthorized",
  "rate_limited",
  "name_invalid",
  "room_not_found",
  "room_full",
  "room_started",
  "not_in_room",
  "already_in_room",
  "not_host",
  "not_ready",
  "settings_invalid",
  "server_full",
  "move_invalid",
  "salon_only",
  "not_admin",
  "kicked",
  "internal",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface PlayerView {
  id: string;
  name: string;
  color: number;
  ready: boolean;
  connected: boolean;
  host: boolean;
}

export interface RoomView {
  code: string;
  name: string;
  /** Joueurs partis en cours de partie et joués automatiquement. */
  departed: string[];
  /** Observateurs (sans pouvoir agir). */
  spectators: { id: string; name: string }[];
  /** Derniers messages du chat. */
  chat: { at: number; from: string; name: string; text: string }[];
  /** Jeton du lien d'invitation du salon (#salon=…). */
  salon: string;
  game: GameId;
  settings: AnySettings;
  phase: "lobby" | "playing";
  /** Numéro de la partie, qui change à chaque lancement : voir sameMatch. */
  match: number;
  paused: boolean;
  /** Joueurs absents attendus par la partie → heure serveur du tour automatique. */
  afk: Record<string, number>;
  players: PlayerView[];
  /** Révision monotone : le client ignore un état plus ancien que celui affiché. */
  rev: number;
}

/**
 * Même partie qu'avant ? Sinon, tout ce qu'on savait de la précédente est périmé : vue, écran, coups
 * en préparation. On peut passer d'une partie à la suivante sans avoir vu la salle entre les deux,
 * par exemple un observateur dont la connexion tombe à ce moment-là.
 */
export const sameMatch = (a: RoomView | null, b: RoomView | null): boolean =>
  a?.phase === "playing" && b?.phase === "playing" && a.code === b.code && a.match === b.match;

export type ServerMessage =
  | { t: "welcome"; playerId: string; name: string; resume: string; lastAck: number; serverTime: number; admin: boolean }
  | { t: "ack"; id: number; ok: true }
  | { t: "ack"; id: number; ok: false; code: ErrorCode; msg?: string }
  /** État de partie (vue propre au destinataire) + événements à animer, opaques pour le cœur. */
  | { t: "game"; seq: number; state: unknown; events: unknown[] }
  | { t: "room"; room: RoomView | null }
  | { t: "pong"; n: number; serverTime: number }
  | { t: "error"; code: ErrorCode }
  | { t: "admin"; data: AdminView }
  | { t: "bye"; reason: "replaced" | "unauthorized" | "rate_limited" | "bad_version" | "timeout" | "server_full" };

export interface AdminView {
  rooms: {
    code: string;
    name: string;
    game: GameId;
    phase: "lobby" | "playing";
    paused: boolean;
    players: { id: string; name: string; connected: boolean; host: boolean }[];
  }[];
  invites: { id: string; label: string; createdAt: string; revoked: boolean }[];
  audit: { at: string; admin: string; action: string; target: string; ok: boolean }[];
}

export type ParseResult = { ok: true; msg: ClientMessage } | { ok: false; code: ErrorCode };

/** Décode et valide un message texte client. Ne lève jamais. */
export function parseClientMessage(raw: string): ParseResult {
  if (raw.length > MAX_MESSAGE_BYTES) return { ok: false, code: "bad_message" };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, code: "bad_message" };
  }
  const res = ClientMessageSchema.safeParse(data);
  if (!res.success) return { ok: false, code: "bad_message" };
  if (res.data.t === "hello") {
    if (res.data.v !== PROTOCOL_VERSION) return { ok: false, code: "bad_version" };
    if (!res.data.invite && !res.data.salon) return { ok: false, code: "bad_message" };
  }
  return { ok: true, msg: res.data };
}

export function isAction(msg: ClientMessage): msg is Action {
  return msg.t !== "hello" && msg.t !== "ping";
}

export const ERROR_LABELS: Record<ErrorCode, string> = {
  bad_message: "Message refusé par le serveur.",
  bad_version: "Version du client périmée : recharge la page.",
  unauthorized: "Invitation invalide ou révoquée.",
  rate_limited: "Doucement : trop d'actions d'un coup.",
  name_invalid: "Pseudo invalide (2 à 16 lettres, chiffres, espaces, - _ ' .).",
  room_not_found: "Aucune salle avec ce code.",
  room_full: "La salle est complète.",
  room_started: "La partie a déjà commencé.",
  not_in_room: "Tu n'es dans aucune salle.",
  already_in_room: "Tu es déjà dans une salle.",
  not_host: "Seul l'hôte peut faire ça.",
  not_ready: "Tout le monde doit être prêt (et assez nombreux).",
  settings_invalid: "Paramètre hors limites.",
  server_full: "Serveur plein, réessaie plus tard.",
  move_invalid: "Coup impossible.",
  salon_only: "Ton lien ne donne accès qu'à sa salle.",
  not_admin: "Réservé aux administrateurs (invitation personnelle).",
  kicked: "Un administrateur t'a retiré de la salle.",
  internal: "Erreur du serveur : cette action n'a pas été prise en compte.",
};
