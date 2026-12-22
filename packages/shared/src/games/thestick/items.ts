import type { Rect } from "./arenas.js";

/*
 * Objets de TheStick : chacun a un usage évident et un défaut. Aucun ne doit gagner la partie seul
 * (mesuré par `pnpm balance:stick`).
 */

export const Item = { None: 0, Arc: 1, Epee: 2, Poele: 3, Gant: 4, Banane: 5, Bombe: 6, Parapluie: 7, Grappin: 8, Poisson: 9, Pogo: 10, Canon: 11, Chapeau: 12, Enclume: 13, Boomerang: 14, Poutre: 20, Caisse: 21, Tonneau: 22 } as const;
/** À partir d'ici, trop lourd pour être ramassé : on le frappe, il part. */
export const HEAVY = Item.Poutre;

interface ItemDef {
  name: string;
  /** Dit en une seconde ce que ça fait, au moment où on le ramasse. */
  tip: string;
  /** Utilisations avant de disparaître (l'extincteur compte en ticks). */
  uses: number;
}

export const ITEMS: Record<number, ItemDef> = {
  1: { name: "Arc", tip: "Tiens Frapper pour bander. Sans élan, la flèche tombe.", uses: 5 },
  2: { name: "Épée", tip: "Très forte, très lente.", uses: 8 },
  3: { name: "Poêle", tip: "Envoie vers le plafond.", uses: 10 },
  4: { name: "Gant à ressort", tip: "Frappe de loin. Long à réarmer.", uses: 6 },
  5: { name: "Banane", tip: "Se lance, puis fait glisser. Toi aussi.", uses: 1 },
  6: { name: "Bombe collante", tip: "Colle à ce qu'elle touche, puis explose. À toi aussi.", uses: 1 },
  7: { name: "Parapluie", tip: "Tiens Sauter pour planer, renvoie les tirs. Attention au vent.", uses: 8 },
  8: { name: "Grappin", tip: "Accroche le décor et t'y tire, ou ramène quelqu'un.", uses: 5 },
  9: { name: "Poisson", tip: "Une gifle rapide. L'autre lâche ce qu'il tient.", uses: 9 },
  10: { name: "Échasse à ressort", tip: "Saute haut, écrase les têtes. Impossible de s'arrêter.", uses: 14 },
  11: { name: "Canon", tip: "Un boulet part, toi aussi, dans l'autre sens.", uses: 3 },
  12: { name: "Chapeau d'échange", tip: "Touche quelqu'un et prends sa place. Où qu'il soit.", uses: 1 },
  13: { name: "Enclume", tip: "Presque impossible à projeter, mais lourde. Tombe sur quelqu'un.", uses: 1 },
  14: { name: "Boomerang", tip: "Touche à l'aller et au retour. Rattrape-le.", uses: 6 },
};
/** Objets que le hasard distribue ; la poutre, elle, ne vient que du décor. */
export const ITEM_KINDS = Object.keys(ITEMS).length;

/**
 * Le corps d'un objet libre : demi-longueur et demi-épaisseur (px), poids, et rebond. Un objet lâché,
 * lancé ou frappé est un solide : il tourne, tape par un bout, glisse, puis se couche.
 */
export const SHAPES: Record<number, { l: number; t: number; mass: number; bounce: number }> = {
  1: { l: 24, t: 6, mass: 0.7, bounce: 0.3 },
  2: { l: 33, t: 4, mass: 1, bounce: 0.3 },
  3: { l: 26, t: 7, mass: 1.2, bounce: 0.34 },
  4: { l: 20, t: 9, mass: 1, bounce: 0.35 },
  5: { l: 11, t: 5, mass: 0.4, bounce: 0.2 },
  6: { l: 11, t: 10, mass: 0.6, bounce: 0.3 },
  7: { l: 27, t: 6, mass: 0.7, bounce: 0.25 },
  8: { l: 20, t: 8, mass: 0.8, bounce: 0.3 },
  9: { l: 26, t: 8, mass: 0.6, bounce: 0.5 },
  10: { l: 27, t: 6, mass: 0.9, bounce: 0.55 },
  11: { l: 24, t: 10, mass: 1.6, bounce: 0.15 },
  12: { l: 13, t: 9, mass: 0.3, bounce: 0.15 },
  13: { l: 20, t: 13, mass: 3.2, bounce: 0.06 },
  14: { l: 20, t: 5, mass: 0.5, bounce: 0.35 },
  20: { l: 62, t: 8, mass: 3, bounce: 0.24 },
  21: { l: 21, t: 21, mass: 2, bounce: 0.16 },
  22: { l: 25, t: 18, mass: 2.2, bounce: 0.3 },
};
export const ITEM_NAMES: Record<number, string> = { ...Object.fromEntries(Object.entries(ITEMS).map(([k, d]) => [k, d.name])), 20: "Poutre", 21: "Caisse", 22: "Tonneau" };

/** Projectiles et pièges. */
export const Proj = { Fleche: 1, Banane: 2, Pelure: 3, Bombe: 4, Collee: 5, Grappin: 6, Chapeau: 7, Enclume: 8, Boulet: 9, Boomerang: 10 } as const;

/** Objets qui s'utilisent en les lançant (avec Frapper comme avec Utiliser). */
export const THROWN: Record<number, number> = { [Item.Banane]: Proj.Banane, [Item.Bombe]: Proj.Bombe, [Item.Grappin]: Proj.Grappin, [Item.Chapeau]: Proj.Chapeau, [Item.Enclume]: Proj.Enclume, [Item.Boomerang]: Proj.Boomerang };

export interface AttackDef {
  /** Préparation, coup, puis durée totale (ticks). */
  startup: number;
  active: number;
  total: number;
  /** Boîte de frappe relative aux pieds, x orienté vers l'avant. */
  box: Rect;
  dmg: number;
  base: number;
  growth: number;
  /** Angle d'éjection en degrés (90 = vers le haut). */
  angle: number;
}

/** Frappes à mains nues : de côté (gauche ou droite) et vers le haut. */
export const PUNCH: AttackDef = { startup: 4, active: 4, total: 14, box: { x: 10, y: -64, w: 58, h: 34 }, dmg: 9, base: 300, growth: 11, angle: 33 };
export const PUNCH_UP: AttackDef = { startup: 4, active: 5, total: 15, box: { x: -28, y: -122, w: 56, h: 52 }, dmg: 9, base: 330, growth: 11, angle: 80 };

/** Armes : chaque objet a sa frappe de côté ; la frappe haute réutilise la boîte au-dessus de la tête. */
export const WEAPONS: Record<number, AttackDef> = {
  [Item.Epee]: { startup: 12, active: 6, total: 31, box: { x: 10, y: -84, w: 78, h: 52 }, dmg: 17, base: 380, growth: 12.5, angle: 35 },
  [Item.Poele]: { startup: 7, active: 5, total: 21, box: { x: 12, y: -72, w: 58, h: 44 }, dmg: 12, base: 370, growth: 12, angle: 78 },
  [Item.Gant]: { startup: 9, active: 4, total: 28, box: { x: 20, y: -68, w: 120, h: 34 }, dmg: 10, base: 520, growth: 10.5, angle: 18 },
  [Item.Parapluie]: { startup: 5, active: 5, total: 18, box: { x: 12, y: -66, w: 64, h: 32 }, dmg: 8, base: 320, growth: 10.5, angle: 42 },
  [Item.Poisson]: { startup: 4, active: 5, total: 15, box: { x: 8, y: -76, w: 74, h: 50 }, dmg: 5, base: 330, growth: 5, angle: 48 },
};
