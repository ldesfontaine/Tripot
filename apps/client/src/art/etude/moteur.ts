import type { Etat } from "./coin.js";
import type { Compte } from "./compteur.js";

/** Une façon de dessiner le coin : la page d'essai et les scripts ne connaissent que ceci. */
export interface Moteur {
  readonly nom: string;
  readonly gl: WebGL2RenderingContext;
  readonly compte: Compte;
  /** Ce qu'a coûté l'ouverture : octets reçus, puis millisecondes par étape. */
  readonly ouverture: Record<string, number>;
  taille(w: number, h: number): void;
  etat(e: Etat): void;
  /** Dessine une image. `t` : temps en secondes ; `dt` : depuis la précédente. */
  image(t: number, dt: number): void;
  /** Change de point de vue : une clé de VUES. */
  vue?(nom: string): void;
  dispose(): void;
}
export interface Choix {
  realiste: boolean;
  haut: boolean;
  /** Blocs BC5 pour la carte graphique ; sinon deux canaux nus. */
  blocs?: boolean;
  /** Taille des feuilles, si on veut autre chose que celle du cran. */
  feuilles?: 512 | 1024;
  /** Le noyer par une autre voie. */
  bois?: "noyer_code" | "noyer_blender";
}
