import { LIT } from "./light.js";

/*
 * Comment un adversaire reçu apparaît à l'écran. Le serveur a déjà décidé qu'on a le droit de le voir : ici, on ne fait que le montrer moins
 * brutalement, jamais plus tôt qu'on ne l'a appris ni plus loin.
 *  - de 0 à `SHAPE`, une silhouette sombre se forme ; au-delà, elle prend sa lumière et ses couleurs ;
 *  - à la limite de la lumière, du toucher ou de la vision de nuit, il reste une silhouette ; en pleine lumière, il est entier.
 */

/** Silhouette entière, sans couleurs. */
export const SHAPE = 0.5;
/** Temps pour apparaître (ms) : du noir, puis de derrière un mur, où c'est déjà le mur qui le découvre. Et pour s'effacer. */
const SLOW = 220;
const FAST = 70;
const GONE = 170;

const unit = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);

/**
 * À quel point on le distingue, de 0 (tout juste) à 1. `light` : lumière qu'il reçoit ; `d` : distance ; `near` et `soft` : jusqu'où il se
 * devine dans le noir, et sur combien de mètres il se précise ; `night` : portée de ma vision de nuit, ou 0.
 */
export function clearOf(light: number, d: number, near: number, soft: number, night: number): number {
  const lit = light < LIT ? 0 : 0.3 + 0.7 * unit((light - LIT) / 0.1);
  return Math.max(lit, unit((near - d) / soft), night > 0 ? unit((night - d) / (night * 0.17)) : 0);
}

/** `told` : on vient de l'apprendre, mais l'horloge de l'écran n'y est pas encore ; `shown` : il est là. */
export type Known = "no" | "told" | "shown";
/** Avance l'apparition de `dt` millisecondes. */
export function reveal(vis: number, known: Known, clear: number, dt: number): number {
  const top = known === "no" ? 0 : known === "told" ? SHAPE : SHAPE + (1 - SHAPE) * clear;
  return vis < top ? Math.min(top, vis + dt / (SLOW + (FAST - SLOW) * clear)) : Math.max(top, vis - dt / GONE);
}
