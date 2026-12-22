/*
 * Catalogue des coquilles. Un objet est à la fois un déguisement (il a l'air d'un objet), un outil
 * (son pouvoir), un butin (les familles qu'il loge) et un fardeau (sa taille). Tout est en données :
 * la simulation, l'écran et les robots lisent cette table.
 */

export type Power =
  /** Vacarme : les humains viennent voir. */
  | "clang"
  /** Musique : les humains proches dansent, et ne voient plus rien. */
  | "danse"
  /** Écran allumé ou porte ouverte : les humains suivent l'objet, hypnotisés. */
  | "charme"
  /** Propulsion en ligne droite, avec rebonds. */
  | "jet"
  /** Éclair : les humains proches sont aveuglés. */
  | "flash"
  /** Nuage opaque. */
  | "fumee"
  /** Flaque : le prochain qui court y glisse. */
  | "flaque"
  /** Essorage : très vite, pas très droit, et on renverse tout le monde. */
  | "essorage";

export interface PropDef {
  id: string;
  name: string;
  /** Avec l'article, pour les phrases : « la casserole ». */
  the: string;
  /** Taille, de 1 (une casserole) à 6 (une voiture). */
  size: number;
  /** Rayon au sol et hauteur (m). */
  r: number;
  h: number;
  power: Power;
  /** On peut s'asseoir dessus. */
  seat?: boolean;
  /** On peut s'enfermer dedans. */
  cabin?: boolean;
  /** Quelqu'un dort dedans. */
  sleeper?: boolean;
  /** Les humains le contournent. */
  barrier?: boolean;
  /** Les humains tirent dedans. */
  ball?: boolean;
  /** Personne ne s'en méfie : le regard se remplit moins vite. */
  trust?: boolean;
  /** Cache aussi les voisins. */
  shade?: boolean;
  /** Roule tout seul : bien plus rapide que son poids. */
  wheels?: boolean;
}

/** Familles logées par taille (indice = taille). */
export const FAMILIES = [0, 1, 3, 6, 12, 25, 60] as const;
/** Un humain ramené avec l'objet (assis, endormi, enfermé) : un voisin de plus. */
export const GUEST_FAMILIES = 5;

export const PROPS: readonly PropDef[] = [
  { id: "casserole", name: "Casserole", the: "la casserole", size: 1, r: 0.36, h: 0.34, power: "clang" },
  { id: "seau", name: "Seau", the: "le seau", size: 1, r: 0.34, h: 0.46, power: "flaque" },
  { id: "cafetiere", name: "Cafetière", the: "la cafetière", size: 1, r: 0.32, h: 0.56, power: "flaque" },
  { id: "grille-pain", name: "Grille-pain", the: "le grille-pain", size: 1, r: 0.36, h: 0.4, power: "fumee" },
  { id: "ballon", name: "Ballon", the: "le ballon", size: 1, r: 0.36, h: 0.7, power: "jet", ball: true },
  { id: "gyrophare", name: "Gyrophare", the: "le gyrophare", size: 1, r: 0.32, h: 0.46, power: "flash" },
  { id: "glaciere", name: "Glacière", the: "la glacière", size: 2, r: 0.52, h: 0.6, power: "flaque", seat: true },
  { id: "cone", name: "Cône de chantier", the: "le cône", size: 2, r: 0.42, h: 0.85, power: "clang", barrier: true },
  { id: "buste", name: "Buste de vitrine", the: "le buste", size: 2, r: 0.4, h: 1.0, power: "clang", trust: true },
  { id: "chaise", name: "Chaise pliante", the: "la chaise", size: 2, r: 0.5, h: 0.95, power: "clang", seat: true },
  { id: "enceinte", name: "Enceinte", the: "l'enceinte", size: 2, r: 0.46, h: 0.85, power: "danse" },
  { id: "extincteur", name: "Extincteur", the: "l'extincteur", size: 2, r: 0.38, h: 0.95, power: "jet" },
  { id: "poubelle", name: "Poubelle", the: "la poubelle", size: 2, r: 0.5, h: 0.95, power: "clang" },
  { id: "borne", name: "Bouche d'incendie", the: "la bouche d'incendie", size: 2, r: 0.42, h: 0.8, power: "flaque" },
  { id: "tele", name: "Télé", the: "la télé", size: 3, r: 0.68, h: 1.0, power: "charme" },
  { id: "wc", name: "Cuvette de WC", the: "la cuvette", size: 3, r: 0.6, h: 0.95, power: "flaque", seat: true },
  { id: "chariot", name: "Chariot de courses", the: "le chariot", size: 3, r: 0.68, h: 1.05, power: "clang", wheels: true },
  { id: "parasol", name: "Parasol", the: "le parasol", size: 3, r: 0.6, h: 2.1, power: "clang", shade: true },
  { id: "enseigne", name: "Enseigne au néon", the: "l'enseigne", size: 3, r: 0.66, h: 1.5, power: "flash" },
  { id: "bonbons", name: "Distributeur de bonbons", the: "le distributeur de bonbons", size: 3, r: 0.5, h: 1.3, power: "flaque" },
  { id: "frigo", name: "Frigo", the: "le frigo", size: 4, r: 0.72, h: 1.9, power: "charme" },
  { id: "lavelinge", name: "Lave-linge", the: "le lave-linge", size: 4, r: 0.72, h: 1.1, power: "essorage" },
  { id: "cabine", name: "Cabine de WC", the: "la cabine", size: 4, r: 0.8, h: 2.3, power: "clang", cabin: true },
  { id: "jukebox", name: "Jukebox", the: "le jukebox", size: 4, r: 0.8, h: 1.7, power: "danse" },
  { id: "arcade", name: "Borne d'arcade", the: "la borne d'arcade", size: 4, r: 0.72, h: 1.9, power: "charme" },
  { id: "canape", name: "Canapé occupé", the: "le canapé", size: 4, r: 1.05, h: 0.95, power: "clang", sleeper: true },
  { id: "piano", name: "Piano", the: "le piano", size: 5, r: 1.15, h: 1.4, power: "danse" },
  { id: "hotdogs", name: "Stand de hot-dogs", the: "le stand de hot-dogs", size: 5, r: 1.15, h: 2.2, power: "charme", wheels: true },
  { id: "dab", name: "Distributeur de billets", the: "le distributeur de billets", size: 5, r: 0.95, h: 2.0, power: "charme" },
  { id: "statue", name: "Statue du maire", the: "la statue du maire", size: 5, r: 0.95, h: 2.8, power: "clang", trust: true },
  { id: "taxi", name: "Taxi", the: "le taxi", size: 6, r: 1.6, h: 1.7, power: "clang", sleeper: true, wheels: true },
  { id: "patrouille", name: "Voiture de patrouille", the: "la voiture de patrouille", size: 6, r: 1.6, h: 1.8, power: "flash", wheels: true },
];

export const propIndex = (id: string): number => PROPS.findIndex((p) => p.id === id);

/** Temps de recharge (ticks) et portée (m) de chaque pouvoir. */
/** `verb` : ce que ça fait à un poursuivant, dit au moment où il court ; vide : rien d'utile. */
export const POWERS: Record<Power, { name: string; verb: string; cooldown: number; range: number; lasts: number }> = {
  clang: { name: "faire du bruit", verb: "", cooldown: 300, range: 14, lasts: 0 },
  danse: { name: "les faire danser", verb: "fais-les danser", cooldown: 900, range: 8, lasts: 330 },
  charme: { name: "les hypnotiser", verb: "hypnotise-les", cooldown: 840, range: 9, lasts: 420 },
  jet: { name: "filer", verb: "file d'un trait", cooldown: 360, range: 0, lasts: 48 },
  flash: { name: "éblouir", verb: "éblouis-les", cooldown: 720, range: 7.5, lasts: 210 },
  fumee: { name: "se cacher dans la fumée", verb: "disparais dans la fumée", cooldown: 720, range: 3.4, lasts: 420 },
  flaque: { name: "les faire glisser", verb: "laisse une flaque derrière toi", cooldown: 420, range: 1.1, lasts: 900 },
  essorage: { name: "foncer dans le tas", verb: "fonce dans le tas", cooldown: 600, range: 1.5, lasts: 170 },
};
