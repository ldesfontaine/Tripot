/*
 * Réglages de la souris et de la vue, gardés sur cet appareil : sensibilité, champ en largeur (degrés), recul de la caméra. Ils ne changent que l'image : le serveur
 * juge ce qu'on voit avec le recul normal, et admet déjà bien plus large que le plus grand champ.
 */
export interface Range {
  min: number;
  max: number;
  step: number;
  base: number;
}
export const FIELD: Range = { min: 80, max: 110, step: 1, base: 92 };
export const REACH: Range = { min: 0.85, max: 1.15, step: 0.05, base: 1 };

/** Sensibilité de la souris, et part de la hauteur dans cette sensibilité. */
export const SPEED: Range = { min: 0.1, max: 5, step: 0.05, base: 1 };
export const TALL: Range = { min: 0.5, max: 1.5, step: 0.05, base: 1 };
/** La même clé et les mêmes bornes que l'œil (light/eye.ts), sans charger la 3D. */
export const BRIGHTNESS: Range = { min: 0.7, max: 1.6, step: 0.1, base: 1 };

const setting = (key: string, r: Range) => ({
  get(): number {
    const v = Number(localStorage.getItem(key) ?? r.base);
    return Number.isFinite(v) ? Math.max(r.min, Math.min(r.max, v)) : r.base;
  },
  set: (v: number): void => localStorage.setItem(key, String(Math.max(r.min, Math.min(r.max, v)))),
});
export const field = setting("tripot.theheist.champ", FIELD);
export const reach = setting("tripot.theheist.recul", REACH);
export const speed = setting("tripot.theheist.souris", SPEED);
export const tall = setting("tripot.theheist.souris.hauteur", TALL);
export const bright = setting("tripot.theheist.luminosite", BRIGHTNESS);
const FLIP = "tripot.theheist.souris.inverse";
/** Souris vers le haut, regard vers le bas. */
export const flip = {
  get: (): boolean => localStorage.getItem(FLIP) === "oui",
  set: (on: boolean): void => (on ? localStorage.setItem(FLIP, "oui") : localStorage.removeItem(FLIP)),
};

/** Par où l'on regarde : derrière l'épaule, ou par les yeux du personnage. */
export type View = "epaule" | "yeux";
const VIEW = "tripot.theheist.vue";
export const view = {
  get: (): View => (localStorage.getItem(VIEW) === "yeux" ? "yeux" : "epaule"),
  set: (v: View): void => (v === "yeux" ? localStorage.setItem(VIEW, v) : localStorage.removeItem(VIEW)),
};

/** Champ en hauteur (degrés) pour ce champ en largeur : un écran large voit plus, un écran étroit ne perd pas le côté. */
export function tallOf(wide: number, aspect: number): number {
  const v = (2 * Math.atan(Math.tan((wide * Math.PI) / 360) / aspect) * 180) / Math.PI;
  // Au-delà, l'image se déforme ; qui élargit exprès y a droit un peu plus.
  return Math.min(70 + Math.max(0, wide - FIELD.base) * 0.5, v);
}
