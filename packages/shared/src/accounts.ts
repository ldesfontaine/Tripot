import { z } from "zod";
import { PASSWORD_MAX } from "./constants.js";
import type { GameId } from "./games.js";

/*
 * Comptes : ce que la page et le serveur se disent en HTTP (/api/…), avant d'ouvrir le WebSocket.
 * La session elle-même n'apparaît jamais ici : elle voyage dans un cookie que la page ne peut pas lire.
 */

export interface Me {
  name: string;
  admin: boolean;
  /** Couleur préférée, donnée si elle est libre dans la salle. */
  color: number | null;
}

/** GET /api/session. `empty` : l'hôte n'a pas encore créé son compte. */
export interface SessionInfo {
  me: Me | null;
  empty: boolean;
  /** Sans compte, mais ce navigateur tient une place d'invité dans une salle ouverte. */
  guest: { name: string } | null;
}

/**
 * Ce que voit, sans compte, qui présente le lien d'une salle ouverte. Un lien inconnu, remplacé ou d'une salle
 * fermée ne donne que `room_closed`.
 */
export interface TableInfo {
  name: string;
  game: GameId;
  /** Partie en cours : un nouvel arrivant attend la suivante dans la salle. */
  playing: boolean;
  full: boolean;
  /** L'hôte n'accepte plus de nouveaux invités. */
  closed: boolean;
  /** Pseudo de l'invité que ce navigateur est déjà : il entre sans rien demander. */
  seat: string | null;
  /** Invités absents, dont on peut demander à reprendre la place. */
  away: { id: string; name: string }[];
  /** Ma demande de reprise. */
  claim: { name: string; refused: boolean } | null;
  host: { name: string; here: boolean } | null;
}

/** Ce que permet un lien à usage unique : créer un compte, ou choisir un nouveau mot de passe. */
export interface LinkInfo {
  kind: "account" | "password";
  /** Pseudo proposé (création) ou pseudo du compte (mot de passe). */
  name: string;
  host: boolean;
}

export const ACCOUNT_ERRORS = {
  credentials: "Pseudo ou mot de passe incorrect.",
  disabled: "Ce compte est désactivé. Vois avec la personne qui t'a invité.",
  slow_down: "Trop d'essais.",
  busy: "Il y a foule à la porte. Réessaie dans quelques secondes.",
  link: "Ce lien a déjà servi ou n'est plus valable. Demandes-en un nouveau.",
  name_invalid: "Un pseudo fait 2 à 16 caractères : lettres latines, chiffres, espaces, - _ ' .",
  name_taken: "Ce pseudo est déjà pris, ou trop proche d'un autre.",
  password_short: "Dix caractères au minimum.",
  password_long: `Pas plus de ${PASSWORD_MAX} caractères.`,
  password_common: "Trop facile à deviner. Trois ou quatre mots sans rapport font un bon mot de passe.",
  password_name: "Trop proche de ton pseudo ou du nom du site.",
  password_wrong: "Ce n'est pas ton mot de passe actuel.",
  signed_out: "Tu n'es plus connecté.",
  room_closed: "Cette salle est fermée, demande un nouveau lien.",
  door_closed: "L'hôte ne laisse plus entrer de nouveaux invités.",
  room_full: "La salle est complète.",
  kicked: "L'hôte t'a retiré de cette salle.",
  seat_back: "Cette place n'est plus à reprendre : son joueur est revenu, ou il est parti.",
  crowd: "Trop d'invités sont déjà entrés depuis cette adresse.",
  refused: "Demande refusée. Recharge la page.",
  storage: "Le serveur ne peut plus rien enregistrer. Préviens l'hôte : son disque est sans doute plein.",
  internal: "Erreur du serveur. Réessaie.",
} as const;
export type AccountError = keyof typeof ACCOUNT_ERRORS;

/** Réponse d'erreur ; `wait` : secondes à attendre avant un nouvel essai. */
export interface AccountFailure {
  error: AccountError;
  wait?: number;
  /** Pseudo libre, quand celui qu'on demande est pris. */
  suggest?: string;
}

const Text = z.string().min(1).max(256);
const LinkToken = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/);

export const ACCOUNT_REQUESTS = {
  link: z.strictObject({ token: LinkToken }),
  login: z.strictObject({ name: z.string().max(64), password: Text, keep: z.boolean() }),
  signup: z.strictObject({ token: LinkToken, name: z.string().max(64), password: Text, keep: z.boolean() }),
  reset: z.strictObject({ token: LinkToken, password: Text, keep: z.boolean() }),
  password: z.strictObject({ current: Text, next: Text }),
  color: z.strictObject({ color: z.number().int().min(0).max(0xffffff).nullable() }),
  logout: z.strictObject({ everywhere: z.boolean() }),
  /** Que trouve-t-on derrière ce lien de salle ? */
  table: z.strictObject({ token: LinkToken }),
  /** Entrer comme invité. */
  guest: z.strictObject({ token: LinkToken, name: z.string().max(64) }),
  /** Demander à reprendre la place d'un invité absent ; null : renoncer. */
  claim: z.strictObject({ token: LinkToken, seat: z.string().min(1).max(32).nullable() }),
} as const;
export type AccountRequest = keyof typeof ACCOUNT_REQUESTS;
export type AccountBody<K extends AccountRequest> = z.infer<(typeof ACCOUNT_REQUESTS)[K]>;
