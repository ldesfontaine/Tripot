import { z } from "zod";
import type { GamePlayer } from "../games/types.js";

/*
 * Messages d'une partie portée par un joueur (voir docs/etudes/ami-hote-plan.md), entre le serveur et les pages. Ils ne sont pas numérotés
 * comme les actions : perdus dans une coupure, ils n'ont plus de sens après.
 */

const Player = z.string().min(1).max(32);

/** Mise en relation de deux joueurs, que le serveur ne fait que transmettre. `gen` : numéro de cet essai de liaison. */
export const SignalSchema = z.strictObject({
  t: z.literal("signal"),
  to: Player,
  gen: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  /** Rien : « je suis là, appelle-moi » ; `again` : la réponse à un tel appel. */
  again: z.boolean().optional(),
  offer: z.string().max(3000).optional(),
  answer: z.string().max(3000).optional(),
  ice: z.array(z.string().max(300)).max(8).optional(),
});
export type Signal = z.infer<typeof SignalSchema>;

/** Ce qu'un joueur sait de ses liaisons. */
export const LinksSchema = z.strictObject({
  t: z.literal("links"),
  term: z.number().int().min(0).max(0xffffffff),
  /** Aller-retour vers chaque joueur relié (ms). */
  to: z.array(z.tuple([Player, z.number().int().min(0).max(60_000)])).max(12),
  /** Le porteur : 0 je l'entends, 1 plus rien depuis une demi-seconde, 2 perdu, 3 ce qu'il envoie n'est pas le jeu. */
  quiet: z.number().int().min(0).max(3),
});
export type LinksReport = z.infer<typeof LinksSchema>;

export interface GroupPing {
  mean: number;
  worst: number;
}

export interface CarryView {
  /** Numéro du passage de main : il change avec le porteur. */
  term: number;
  /** Qui porte la partie, et qui prendrait la suite ; "" : le serveur. */
  by: string;
  next: string;
  /** Choix de l'hôte, essayé et validé ; "" : le serveur. */
  chosen: string;
  /** Choix en cours d'essai : qui n'a pas encore répondu, puis la liaison. */
  trying: { who: string; waiting: string[] } | null;
  /** Des liaisons directes ont été demandées dans cette salle. */
  asked: boolean;
  /** Réponse de chacun : 0 non, 1 relié, 2 relié et prêt à porter. */
  agreed: Record<string, 0 | 1 | 2>;
  /** Pourquoi l'on est resté, ou revenu, au serveur. */
  note: string;
  /** Ping estimé du groupe pour chaque choix ; "" : le serveur. Absent : pas mesuré. */
  pings: Record<string, GroupPing>;
  /** Pseudos de ceux qui ont porté la partie en cours, dans l'ordre. Vide : seulement le serveur. */
  hands: string[];
  /** Places au lancement, dans l'ordre. */
  seats: GamePlayer[];
}

export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}
