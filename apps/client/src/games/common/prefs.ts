/* Préférences locales d'affichage des jeux de plateau (par navigateur). */

export function choice<T extends string>(key: string, values: readonly T[], fallback: T): { get: () => T; set: (v: T) => void } {
  return {
    get: () => {
      const v = localStorage.getItem(key) as T | null;
      return v && values.includes(v) ? v : fallback;
    },
    set: (v) => localStorage.setItem(key, v),
  };
}

export const SPEEDS = { lente: 0.7, normale: 1, rapide: 1.8 } as const;
export type AnimSpeed = keyof typeof SPEEDS;
/** Lente par défaut : on savoure les dés et les déplacements. */
export const speedPref = choice<AnimSpeed>("tripot.anim", ["lente", "normale", "rapide"], "lente");

export type Quality = "auto" | "haute" | "moyenne" | "basse";
/** Auto : on part du plus beau et on descend d'un cran si la machine ne suit pas. */
export const qualityPref = choice<Quality>("tripot.qualite", ["auto", "haute", "moyenne", "basse"], "auto");

export type CameraMode = "cinéma" | "fixe";
export const cameraPref = choice<CameraMode>("tripot.camera", ["cinéma", "fixe"], "cinéma");

/** Secousses d'écran de TheStick. */
export const SHAKES = { aucune: 0, légère: 0.6, forte: 1.25 } as const;
export type ShakeLevel = keyof typeof SHAKES;
export const shakePref = choice<ShakeLevel>("tripot.secousses", ["aucune", "légère", "forte"], "légère");
/** Réglage du système : pas de mouvement superflu. */
export const calmMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Parcours de test (?fast) : animations instantanées, rendu minimal. */
export const FAST = location.search.includes("fast");

/** « Réduire les animations » du système : pas de caméra qui bouge, pas de vol ni de rebond, on montre le résultat. */
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
export const gentle = (): boolean => reduced.matches;
