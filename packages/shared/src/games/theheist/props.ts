/*
 * Les objets de TheHeist : à la fois décor, déguisement et, en mode Casse, butin. Les tailles sont celles
 * des collisions ; les modèles s'y adaptent. Mètres, origine au sol, avant vers +Y du plan.
 */

export type MapId = "rue" | "casino" | "metro";

export interface PropDef {
  id: string;
  name: string;
  /** Avec son article, pour les phrases. */
  the: string;
  /** Demi-largeur (gauche-droite), demi-profondeur, hauteur. */
  hw: number;
  hd: number;
  h: number;
  /** Rond : une collision en cylindre. */
  round: boolean;
  /** 1 petit, 2 moyen, 3 gros : vitesse sous ce déguisement, et valeur au Casse. */
  size: 1 | 2 | 3;
  /** Maps où on le trouve ; vide : partout. */
  maps: readonly MapId[];
}

const box = (id: string, name: string, the: string, w: number, d: number, h: number, size: 1 | 2 | 3, ...maps: MapId[]): PropDef => ({ id, name, the, hw: w / 2, hd: d / 2, h, round: false, size, maps });
const cyl = (id: string, name: string, the: string, r: number, h: number, size: 1 | 2 | 3, ...maps: MapId[]): PropDef => ({ id, name, the, hw: r, hd: r, h, round: true, size, maps });

export const PROPS: readonly PropDef[] = [
  cyl("poubelle", "Poubelle", "la poubelle", 0.3, 0.95, 2),
  cyl("plante", "Plante", "la plante", 0.3, 1.1, 2),
  box("carton", "Carton", "le carton", 0.5, 0.4, 0.4, 1),
  box("caisse", "Caisse", "la caisse", 0.8, 0.8, 0.7, 2),
  cyl("tabouret", "Tabouret", "le tabouret", 0.2, 0.75, 1),
  cyl("cone", "Cône", "le cône", 0.22, 0.7, 1),
  box("boissons", "Distributeur de boissons", "le distributeur de boissons", 1, 0.8, 1.9, 3),
  cyl("extincteur", "Extincteur", "l'extincteur", 0.12, 0.55, 1),
  box("banc", "Banc", "le banc", 1.6, 0.5, 0.8, 3),
  box("chevalet", "Chevalet", "le chevalet", 0.6, 0.5, 1, 1, "rue"),
  box("scooter", "Scooter", "le scooter", 1.7, 0.6, 1.1, 3, "rue"),
  cyl("borne", "Borne d'incendie", "la borne", 0.2, 0.8, 1, "rue"),
  box("enceinte", "Enceinte", "l'enceinte", 0.5, 0.45, 1, 2, "rue"),
  box("frigo", "Frigo", "le frigo", 0.7, 0.7, 1.8, 3, "rue"),
  box("machine", "Machine à sous", "la machine à sous", 0.7, 0.7, 1.7, 3, "casino"),
  box("chaise", "Chaise", "la chaise", 0.5, 0.5, 0.95, 1, "casino"),
  cyl("poteau", "Poteau à cordon", "le poteau", 0.17, 1, 1, "casino"),
  cyl("vase", "Vase", "le vase", 0.28, 0.9, 1, "casino"),
  cyl("statue", "Statue", "la statue", 0.35, 1.9, 3, "casino"),
  box("chariot", "Chariot de service", "le chariot", 0.9, 0.5, 0.95, 2, "casino"),
  box("coffre", "Coffre-fort", "le coffre", 0.8, 0.7, 1, 2, "casino"),
  box("valise", "Valise", "la valise", 0.5, 0.28, 0.7, 1, "metro"),
  box("billets", "Distributeur de billets", "le distributeur de billets", 0.8, 0.6, 1.9, 3, "metro"),
  box("plan", "Panneau du plan", "le panneau", 1.1, 0.2, 1.9, 3, "metro"),
  box("menage", "Chariot de ménage", "le chariot de ménage", 0.9, 0.5, 1, 2, "metro"),
  box("armoire", "Armoire technique", "l'armoire", 1, 0.6, 1.2, 2, "metro"),
];

export const propIndex = (id: string): number => PROPS.findIndex((p) => p.id === id);
/** Butin rapporté au fourgon, par taille. */
export const VALUE = [0, 2, 4, 8] as const;
/** Rayon du corps d'un voleur déguisé : il passe où l'objet passerait de face. */
export const propRadius = (k: number): number => Math.max(0.16, Math.min(PROPS[k]!.hw, PROPS[k]!.hd) * 0.95);
export const kindsOf = (map: MapId): number[] => PROPS.map((_, k) => k).filter((k) => !PROPS[k]!.maps.length || PROPS[k]!.maps.includes(map));
