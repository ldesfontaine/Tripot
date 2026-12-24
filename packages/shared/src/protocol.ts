import { z } from "zod";
import { MAX_MESSAGE_BYTES, PROTOCOL_VERSION, ROOM_CODE_LENGTH } from "./constants.js";
import { LinksSchema, SignalSchema, type CarryView, type IceServer, type Signal } from "./carry/protocol.js";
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

/**
 * Premier message. Qui parle n'y figure pas : le serveur le sait par le cookie de session, lu à
 * l'ouverture du WebSocket.
 */
export const HelloSchema = z.strictObject({
  t: z.literal("hello"),
  v: z.number().int(),
  /** Numéro tiré par l'onglet : le serveur sait si c'est le même qui revient, avec ses actions en attente. */
  client: Token,
  /** Lien d'un salon : on y entre dès la connexion. */
  salon: Token.optional(),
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
  /** Porte du salon (hôte) : fermée, plus aucun nouvel invité n'entre ; ceux qui y ont une place la gardent. */
  action("room.door", { closed: z.boolean() }),
  /** Expulser quelqu'un du salon (hôte). */
  action("room.kick", { player: z.string().max(32) }),
  /** Répondre à qui demande à reprendre la place d'un invité absent (hôte). */
  action("room.admit", { claim: z.string().max(32), ok: z.boolean() }),
  /** Fermer le salon pour tout le monde (hôte) : le lien cesse avec lui. */
  action("room.close", {}),
  /** Ma couleur dans ce salon, si elle est libre. */
  action("room.color", { color: z.number().int().min(0).max(0xffffff) }),
  /** Message dans le chat du salon. */
  action("room.chat", { text: z.string().min(1).max(300) }),
  /** Qui porte la partie (hôte) : un joueur, ou "" pour le serveur. */
  action("room.carrier", { who: z.string().max(32) }),
  /** Demander à chacun de se relier, pour mesurer les pings entre joueurs (hôte). */
  action("room.measure", {}),
  /** Ma réponse : me relier directement aux autres, et porter la partie si on me le demande. */
  action("room.link", { link: z.boolean(), carry: z.boolean() }),
  /** Observer une partie sans jouer (administrateurs : maître du jeu des playtests). */
  action("room.watch", { code: z.string().max(8) }),
  // Administration (compte administrateur requis). Chaque action est journalisée.
  action("admin.list", {}),
  action("admin.pause", { code: z.string().max(8), paused: z.boolean() }),
  action("admin.end", { code: z.string().max(8) }),
  action("admin.delete", { code: z.string().max(8) }),
  action("admin.kick", { code: z.string().max(8), player: z.string().max(32) }),
  action("admin.relink", { code: z.string().max(8) }),
  /** Lien à usage unique pour créer un compte ; il revient dans un message `link`. */
  action("admin.invite", { label: z.string().max(40), admin: z.boolean() }),
  action("admin.revoke", { invite: z.string().max(32) }),
  action("admin.disable", { account: z.string().max(32), disabled: z.boolean() }),
  /** Lien à usage unique pour choisir un nouveau mot de passe. */
  action("admin.reset", { account: z.string().max(32) }),
  action("admin.logout", { account: z.string().max(32) }),
  /** Supprimer un compte pour de bon : rien de lui ne reste (voir docs/SECURITY.md). */
  action("admin.erase", { account: z.string().max(32) }),
  /** Autoriser, pour tout le site, qu'un joueur porte une partie. */
  action("admin.site", { carry: z.boolean() }),
  /** Coup de jeu : forme validée ensuite par le schéma du jeu (ex. MonoFlopMoveSchema). */
  action("game.move", { move: z.unknown() }),
]);

export const ClientMessageSchema = z.discriminatedUnion("t", [
  HelloSchema,
  PingSchema,
  SignalSchema,
  LinksSchema,
  ...ActionSchema.options,
]);

export type Hello = z.infer<typeof HelloSchema>;
export type Action = z.infer<typeof ActionSchema>;
export type ClientMessage = z.infer<typeof ClientMessageSchema>;
/** Action sans son id (l'id est attribué par l'outbox du client). */
export type ActionInput = Action extends infer A ? (A extends { id: number } ? Omit<A, "id"> : never) : never;

export type { CarryView, GroupPing, IceServer, LinksReport, Signal } from "./carry/protocol.js";

export const ERROR_CODES = [
  "bad_message",
  "bad_version",
  "unauthorized",
  "rate_limited",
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
  "not_admin",
  "door_closed",
  "room_closed",
  "kicked",
  "elsewhere",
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
  /** Entré par le lien, sans compte. */
  guest: boolean;
  /** Ping avec qui héberge en ce moment (ms) ; null : pas encore mesuré. */
  ping: number | null;
}

export interface RoomView {
  code: string;
  name: string;
  /** Joueurs partis en cours de partie et joués automatiquement. */
  departed: string[];
  /** Arrivés pendant une partie, ou à une table pleine : ils joueront la suivante. */
  waiting: { id: string; name: string; connected: boolean; host: boolean; guest: boolean }[];
  /** Porte fermée : plus de nouveaux invités. */
  closed: boolean;
  /** Demandes de reprise d'une place, montrées au seul hôte. */
  claims: { id: string; name: string }[];
  /** Observateurs (sans pouvoir agir). */
  spectators: { id: string; name: string }[];
  /** Derniers messages du chat. */
  chat: { at: number; from: string; name: string; text: string }[];
  /** Jeton du lien d'invitation du salon (#salon=…) ; vide pour qui ne peut pas mener la salle. */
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
  /** Partie portée par un joueur ; null : l'option du site est éteinte. */
  carry: CarryView | null;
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
  | { t: "welcome"; playerId: string; name: string; resumed: boolean; lastAck: number; serverTime: number; admin: boolean; guest: boolean }
  | { t: "ack"; id: number; ok: true }
  | { t: "ack"; id: number; ok: false; code: ErrorCode; msg?: string }
  /** État de partie (vue propre au destinataire) + événements à animer, opaques pour le cœur. */
  /** `done` : dernier coup de ce joueur que contient une partie revenue d'un porteur ; les suivants sont à renvoyer. */
  | { t: "game"; seq: number; state: unknown; events: unknown[]; done?: number }
  | { t: "room"; room: RoomView | null }
  | { t: "pong"; n: number; serverTime: number }
  /** Mise en relation venue d'un autre joueur de la salle. */
  | (Omit<Signal, "to"> & { from: string })
  /** Où apprendre son adresse publique, une fois d'accord pour se relier. */
  | { t: "ice"; servers: IceServer[] }
  /** À toi de porter la partie. `copy` : son état, comprimé, en base64, et le passage où il a été copié ; `from` : qui t'envoie sa dernière copie en direct, "" : personne. `known` : le numéro où en est chacun, vu du serveur. */
  | { t: "carry"; term: number; copy: string; made: number; from: string; known: Record<string, number> }
  /** Donne-moi la copie que tu as reçue en direct pendant ce passage. */
  | { t: "spare"; term: number }
  | { t: "error"; code: ErrorCode }
  | { t: "admin"; data: AdminView }
  /** Lien demandé par cet administrateur, montré une seule fois. */
  | { t: "link"; kind: "account" | "admin" | "password"; name: string; url: string; expiresAt: string }
  | { t: "bye"; reason: "replaced" | "unauthorized" | "rate_limited" | "bad_version" | "timeout" | "server_full" | "left" | "kicked" | "room_closed" | "room_full" };

export interface AdminView {
  rooms: {
    code: string;
    name: string;
    game: GameId;
    phase: "lobby" | "playing";
    paused: boolean;
    players: { id: string; name: string; connected: boolean; host: boolean; guest: boolean }[];
  }[];
  accounts: { id: string; name: string; admin: boolean; disabled: boolean; /** Celui qui regarde peut le supprimer. */ erasable: boolean; online: boolean; sessions: number; seenAt: number | null }[];
  /** Ce que le serveur n'arrive plus à enregistrer (disque plein) ; vide en temps normal. */
  unsaved: string[];
  /** Liens à usage unique encore valables. */
  invites: { id: string; label: string; kind: "account" | "admin" | "password"; createdAt: string; expiresAt: string | null }[];
  /** Réglages du site. `relay` : un relais est configuré. */
  site: { carry: boolean; relay: boolean };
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
  // La version d'abord : une page restée ouverte pendant une mise à jour doit savoir qu'elle est périmée.
  const hello = data as { t?: unknown; v?: unknown } | null;
  if (hello?.t === "hello" && typeof hello.v === "number" && hello.v !== PROTOCOL_VERSION) return { ok: false, code: "bad_version" };
  const res = ClientMessageSchema.safeParse(data);
  if (!res.success) return { ok: false, code: "bad_message" };
  return { ok: true, msg: res.data };
}

export function isAction(msg: ClientMessage): msg is Action {
  return msg.t !== "hello" && msg.t !== "ping" && msg.t !== "signal" && msg.t !== "links";
}

export const ERROR_LABELS: Record<ErrorCode, string> = {
  bad_message: "Message refusé par le serveur.",
  bad_version: "Version du client périmée : recharge la page.",
  unauthorized: "Tu n'es plus connecté.",
  rate_limited: "Doucement : trop d'actions d'un coup.",
  room_not_found: "Salle introuvable : ce code ou ce lien n'est plus bon.",
  room_full: "La salle est complète.",
  room_started: "La partie a déjà commencé.",
  not_in_room: "Tu n'es dans aucune salle.",
  already_in_room: "Tu es déjà dans une salle.",
  not_host: "Seul l'hôte peut faire ça.",
  not_ready: "Tout le monde doit être prêt (et assez nombreux).",
  settings_invalid: "Paramètre hors limites.",
  server_full: "Serveur plein, réessaie plus tard.",
  move_invalid: "Coup impossible.",
  not_admin: "Réservé à l'administration.",
  door_closed: "L'hôte ne laisse plus entrer personne.",
  room_closed: "Cette salle est fermée, demande un nouveau lien.",
  kicked: "Tu as été retiré de la salle.",
  elsewhere: "Un joueur héberge la partie.",
  internal: "Erreur du serveur : cette action n'a pas été prise en compte.",
};
