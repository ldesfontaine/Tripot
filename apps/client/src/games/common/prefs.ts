/** Préférences locales d'affichage des jeux de plateau (par navigateur). */

export type AnimSpeed = "lente" | "normale" | "rapide";
export const ANIM_SPEEDS: Record<AnimSpeed, number> = { lente: 0.7, normale: 1, rapide: 1.8 };
const KEY = "tripot.monoflop.anim";

/** Lente par défaut : on savoure les dés et les déplacements. */
export function animationSpeed(): AnimSpeed {
  const v = localStorage.getItem(KEY);
  return v === "normale" || v === "rapide" ? v : "lente";
}

export function setAnimationSpeed(v: AnimSpeed): void {
  localStorage.setItem(KEY, v);
}
