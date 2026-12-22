/* Ce que décrit un `details-<map>.ts` : des places, des images, un peu de mouvement. Le chargeur est dans details.ts. */

/** x, y, z, dir, l'échelle, et la lampe de la map (son rang) avec laquelle ses lueurs s'éteignent ; sans lampe : le secteur. */
export type Pose = readonly [x: number, y: number, z: number, dir: number, scale?: number, lampe?: number];
/** Rang du secteur : ce qui s'éteint avec le tableau électrique. `PILE` : ce qui a sa propre batterie et ne s'éteint jamais. */
export const SECTEUR = 62;
export const PILE = 63;

/** Une image de l'atlas, dessinée au chargement : rien à télécharger. `dessine` travaille en pixels, coin haut gauche en 0, 0. */
export interface Dessin {
  w: number;
  h: number;
  /** `k` : numéro de la vue, pour un écran qui change. */
  dessine(g: CanvasRenderingContext2D, w: number, h: number, k: number): void;
  /** Nombre de vues, et durée de chacune (s). */
  vues?: number;
  cadence?: number;
}

export interface Collage {
  image: string;
  /** Centre. `dir` : ce que regarde l'image, ou vers où pointe son haut si elle est posée à plat. */
  x: number;
  y: number;
  z: number;
  dir: number;
  /** Largeur en mètres ; la hauteur suit les proportions du dessin. */
  l: number;
  /** Hauteur, pour étirer l'image. */
  h?: number;
  plat?: boolean;
  /** Penchée, en radians. */
  tourne?: number;
  /** Lumière émise, pour un écran ou un caisson : 0,6 à 1. */
  lueur?: number;
  lampe?: number;
  /** Multiplie l'image : une même image blanche sert à plusieurs peintures. */
  teinte?: number;
}

export interface Mobile {
  piece: string;
  at: Pose;
  /** Axe et pivot, dans le repère de la pièce : x à sa droite, y vers le haut, z vers l'avant. */
  axe?: readonly [number, number, number];
  pivot?: readonly [number, number, number];
  /** Tours continus (rad/s), ou balancement [amplitude, rad/s]. */
  tourne?: number;
  balance?: readonly [number, number];
  phase?: number;
  /** Angle de départ (rad), gardé même quand tout est immobile. */
  angle?: number;
  /** S'envole quand on approche : déplacement (x, y, z de la map), et distance qui le déclenche. Le balancement sert alors de battement d'ailes. */
  envol?: readonly [number, number, number, number];
}

export interface Details {
  /** Pièces fixes, par nœud du fichier. */
  pieces: Record<string, readonly Pose[]>;
  /** Pièces gardées au cran bas : les grandes, celles qui servent de repère. */
  grandes: ReadonlySet<string>;
  /** Découpe en travées [est-ouest, nord-sud] : un appel de dessin par case, seulement si on la voit. */
  coupe: readonly [number, number];
  dessins: Record<string, Dessin>;
  collages: readonly Collage[];
  mobiles: readonly Mobile[];
  /** Bouches de vapeur : x, y, z, hauteur du panache. */
  vapeurs: readonly (readonly [number, number, number, number])[];
}
