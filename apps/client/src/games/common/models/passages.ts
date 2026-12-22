import type { Animator } from "./figures.js";

/*
 * Franchissements : ce que montre un personnage selon la hauteur du bord devant lui. Les règles décident du déplacement ;
 * ici, on ne lit que des distances. `rise` : dessus de l'obstacle moins les pieds du personnage, en mètres. `ahead` : du
 * corps au bord, dans le sens de la marche (négatif une fois passé).
 */

/** Hauteurs prévues. */
export const VAULT = { low: 0.45, high: 1.15, time: 0.45 } as const;
export const CLIMB = { low: 1.15, high: 2.15, time: 0.5, reach: 1.6 } as const;
export const LADDER = { cycle: 1.2, rung: 0.3, ahead: 0.24 } as const;

const clamp = (x: number): number => Math.max(0, Math.min(1, x));
const ease = (a: number, b: number, x: number): number => ((x = clamp((x - a) / (b - a))), x * x * (3 - 2 * x));

/**
 * Enjamber, main gauche posée sur le dessus. `past` : 0 tant que les pieds montent, puis de 0 à 1 du sommet à la réception.
 * `side` : de combien la main est à gauche.
 */
export function vault(a: Animator, rise: number, ahead: number, past: number, side = 0.27): void {
  letGo(a);
  a.scrub("enjambe", past > 0 ? 0.5 + past * 0.5 : 0.5 * (1 - clamp(rise / VAULT.high)));
  // La paume se pose dès qu'elle atteint le bord, et le lâche quand le corps l'a dépassé.
  const k = Math.min(ease(0.52, 0.40, ahead), 1 - ease(-0.10, -0.24, ahead), rise > -0.06 ? 1 : 0);
  a.touch("main_g", side, rise, ahead, k);
}

/** S'agripper puis se hisser. Rend vrai tant que les mains portent. `ahead` : du corps à la face du mur, jusqu'à ce qu'il soit dessus. */
export function climb(a: Animator, rise: number, ahead: number, half = 0.205): boolean {
  letGo(a);
  const over = rise > CLIMB.reach;
  if (over) a.play("agrippe", { fade: 0.05 });
  else a.scrub("hisse", 1 - rise / CLIMB.reach);
  // Les doigts prennent le dessus, 4 cm derrière l'arête.
  const k = over ? ease(CLIMB.reach + 0.45, CLIMB.reach + 0.02, rise) : ease(0.02, 0.16, rise);
  for (const [limb, s] of [["main_g", 1], ["main_d", -1]] as const) a.touch(limb, s * (half + 0.03 * ease(1.2, 0.4, rise)), rise, ahead + 0.04, k);
  // Le premier pied à monter se pose dessus.
  a.touch("pied_g", 0.12, rise, ahead + 0.12, ease(0.34, 0.16, rise) * (rise > -0.05 ? 1 : 0));
  return rise > 0.02;
}

/** Échelle : la phase vient de la hauteur, les barreaux tombent donc toujours sous les mains, en montée comme en descente. `z` : pieds au-dessus du premier appui. */
export function ladder(a: Animator, z: number): void {
  letGo(a);
  a.scrub("echelle", (((z / LADDER.cycle) % 1) + 1) % 1);
}

/** Rend les mains et les pieds au geste courant. */
export function letGo(a: Animator): void {
  for (const limb of ["main_g", "main_d", "pied_g", "pied_d"] as const) a.touch(limb, 0, 0, 0, 0);
}

/** Déplacement conseillé aux règles, u de 0 à 1 : hauteur des pieds et avance, pour un obstacle de hauteur `h`. */
export const vaultPath = (h: number, u: number, travel = 1.1): { z: number; x: number } => ({ z: u < 0.42 ? h * Math.sin((Math.PI / 2) * (u / 0.42)) : u < 0.58 ? h : h * (1 - ((u - 0.58) / 0.42) ** 2), x: (u - 0.5) * travel });
export const climbPath = (h: number, u: number, travel = 0.62): { z: number; x: number } => {
  const hang = Math.max(0, h - CLIMB.reach);
  const z = u < 0.2 ? hang * Math.sin((Math.PI / 2) * (u / 0.2)) : hang + (h - hang) * ease(0.2, 0.9, u);
  return { z, x: travel * ease(0.62, 1, u) };
};
