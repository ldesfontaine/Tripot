/* Préférences gardées dans ce navigateur, communes aux jeux. */

import { gentle, setGentle } from "./calm.js";

const SETTING = "tripot:reglage";
/** Un réglage vient de changer : la partie ouverte le relit. */
export const told = (): void => void globalThis.dispatchEvent?.(new Event(SETTING));
export function onSetting(f: () => void): () => void {
  window.addEventListener(SETTING, f);
  return () => window.removeEventListener(SETTING, f);
}

/** Un choix gardé dans ce navigateur. */
export function choice<T extends string>(key: string, values: readonly T[], fallback: T): { get: () => T; set: (v: T) => void } {
  return {
    get: () => {
      const v = localStorage.getItem(key) as T | null;
      return v && values.includes(v) ? v : fallback;
    },
    set: (v) => (localStorage.setItem(key, v), told()),
  };
}

export const SPEEDS = { lente: 0.7, normale: 1, rapide: 1.8 } as const;
export type AnimSpeed = keyof typeof SPEEDS;
/** Lente par défaut : on savoure les dés et les déplacements. */
export const speedPref = choice<AnimSpeed>("tripot.anim", ["lente", "normale", "rapide"], "lente");

export type Quality = "auto" | "haute" | "moyenne" | "basse";
/** Auto : on part du plus beau et on descend d'un cran si la machine ne suit pas. */
export const qualityPref = choice<Quality>("tripot.qualite", ["auto", "haute", "moyenne", "basse"], "auto");

/** Images par seconde demandées ; « sans limite » : autant que l'écran. */
export const CAPS = ["30", "60", "100", "120", "144", "240", "sans limite"] as const;
export const capPref = choice<(typeof CAPS)[number]>("tripot.images", CAPS, "60");
/** Portable silencieux d'abord : moins d'images, cran léger, moins de pixels. */
export const ecoPref = choice<"non" | "oui">("tripot.econome", ["non", "oui"], "non");

/** Conseils montrés en jouant, au moment utile, une seule fois chacun. */
export const advicePref = choice<"oui" | "non">("tripot.conseils", ["oui", "non"], "oui");

export type CameraMode = "cinéma" | "fixe";
export const cameraPref = choice<CameraMode>("tripot.camera", ["cinéma", "fixe"], "cinéma");

/** Secousses d'écran de TheStick. */
export const SHAKES = { aucune: 0, légère: 0.6, forte: 1.25 } as const;
export type ShakeLevel = keyof typeof SHAKES;
export const shakePref = choice<ShakeLevel>("tripot.secousses", ["aucune", "légère", "forte"], "légère");
/** Texte de l'interface, en pour cent. */
export const SIZES = ["90", "100", "110", "125"] as const;
export const sizePref = choice<(typeof SIZES)[number]>("tripot.taille", SIZES, "100");
/** Mesures en haut de l'écran, en partie. */
export const fpsPref = choice<"non" | "oui">("tripot.mesure.images", ["non", "oui"], "non");
export const pingPref = choice<"non" | "oui">("tripot.mesure.ping", ["non", "oui"], "non");

/** Parcours de test (?fast) : animations instantanées, rendu minimal. */
export const FAST = location.search.includes("fast");

export { CALM, gentle } from "./calm.js";
export const calmPref = { get: gentle, set: (on: boolean | null): void => (setGentle(on), told()) };

/** Ce que ces réglages changent à toute la page. */
export function dressPage(): void {
  const root = document.documentElement;
  root.classList.toggle("calm", gentle());
  root.style.fontSize = sizePref.get() === "100" ? "" : `${sizePref.get()}%`;
}
