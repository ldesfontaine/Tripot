/*
 * Ce qu'on sent dans les mains : courir, sauter, s'accroupir, et la caméra. Changer un chiffre ici suffit : le serveur, le joueur et les essais lisent
 * les mêmes. Pourquoi ces valeurs, ce que font les autres jeux, et quoi changer après une partie : docs/etudes/deplacements.md.
 * Longueurs en mètres, durées en secondes. Les vitesses de course sont dans classes.ts : elles font l'équilibre des camps.
 */
export const ALLURE = {
  // --- Marcher et courir ---
  /** Part de la vitesse de course, de côté et en reculant. Avant : 1 et 1. */
  cote: 0.92,
  recul: 0.8,
  /** Au pas, sans bruit, et accroupi (m/s). Au-delà de 2,6, on s'entend (rythme.ts). Avant : 2,3 et 1,8. */
  pas: 2.4,
  accroupi: 2.5,
  /** Élan pris, élan perdu, et demi-tour (m/s²). Avant : 46, 52 et 46. */
  elan: 56,
  frein: 62,
  retour: 80,
  /** Le corps regarde où regarde la caméra, pour les voleurs aussi. Avant : false, un voleur se tournait vers sa course. */
  regard: true,

  // --- Sauter ---
  /** Hauteur, montée, puis chute, plus vive. Avant : 1,01, 0,37 et 0,37. */
  saut: 1.05,
  montee: 0.34,
  chute: 0.31,
  /** Ce qu'on peut encore changer en l'air (m/s²). Avant : 15. */
  enLAir: 14,
  /** Tolérances : sauter juste après le bord, ou juste avant le sol. Avant : 0,117 et 0,117. */
  bord: 0.117,
  avance: 0.117,

  // --- Glisser ---
  glisse: { duree: 0.7, vitesse: 7.6, charge: 6.1, frein: 5.2 },

  // --- Caméra à l'épaule ---
  camera: {
    /** Retard sur le corps, à plat. Avant : 0,045, soit 22 cm en pleine course. */
    retard: 0.012,
    /** Part du saut qu'elle suit, et son retard en hauteur (marches, réceptions). Avant : 0,6 et 0,09. */
    suitSaut: 0.9,
    hauteur: 0.045,
    /** Se baisser, se relever : temps pour faire les deux tiers du chemin. Avant : 0,125, soit 0,28 s en tout. */
    accroupi: 0.065,
  },

  // --- Par les yeux ---
  yeux: {
    /** Se baisser, se relever, monter une marche : temps pour faire les deux tiers du chemin. Avant : 0,055. */
    accroupi: 0.05,
    /** Champ propre aux mains et à l'arme, en hauteur (degrés) : elles ne s'étirent pas quand on élargit la vue. Avant : celui de la vue. */
    champ: 48,
    /** L'arme suit la tête : part du mouvement prise en retard. Avant : 0. */
    retard: 0.3,
    /** Balancement de l'arme en pleine course (m). */
    balance: 0.009,
  },
};

/** Vitesse de départ d'un saut de cette hauteur (m/s), et pesanteur en montant, puis en retombant (m/s²). */
export const leap = (): number => (2 * ALLURE.saut) / ALLURE.montee;
export const weight = (rising: boolean): number => (2 * ALLURE.saut) / (rising ? ALLURE.montee : ALLURE.chute) ** 2;
/** Part de la vitesse de course, selon l'écart entre la course et le regard (cosinus). */
export const paceOf = (front: number): number => {
  const { cote, recul } = ALLURE;
  return front >= 0 ? cote + (1 - cote) * Math.min(1, front * Math.SQRT2) : cote + (recul - cote) * Math.min(1, -front * Math.SQRT2);
};
