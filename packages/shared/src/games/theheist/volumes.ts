import type { Solid } from "./space.js";

/*
 * Ce qui arrête un tir, un regard et la lumière a la forme de ce qu'on voit. Un meuble garde sa boîte simple pour les corps, qui marchent, grimpent et
 * se cognent comme avant ; pour le reste, il se découpe ici en quelques boîtes droites qui suivent son dessin. Rien à calculer en jeu : la découpe se
 * fait une fois, en bâtissant le lieu. `volumes.test.ts`, côté écran, compare chaque découpe au modèle dessiné.
 */

/** Une tranche, en mètres, dans le repère du meuble : largeur, profondeur, hauteur depuis son pied. */
type Part = readonly [x0: number, x1: number, y0: number, y1: number, z0: number, z1: number];

/** Un rond : trois boîtes croisées, à moins d'un dixième du rayon près. */
const round = (r: number, z0: number, z1: number): Part[] => [[-r, r, -0.42 * r, 0.42 * r, z0, z1], [-0.42 * r, 0.42 * r, -r, r, z0, z1], [-0.76 * r, 0.76 * r, -0.76 * r, 0.76 * r, z0, z1]];
const wheels = (at: readonly number[], half: number, y0: number, y1: number): Part[] => at.flatMap((x) => [[x - half, x + half, -y1, -y0, 0, 0.32] as const, [x - half, x + half, y0, y1, 0, 0.32] as const]);

const VOITURE: Part[] = [
  ...wheels([1.32, -1.3], 0.3, 0.66, 0.9),
  [-2.1, 2.1, -0.9, 0.9, 0.3, 0.76], [-2.06, 1.6, -0.88, 0.88, 0.76, 0.9], [-1.66, 0.94, -0.78, 0.78, 0.9, 1.08], [-1.5, 0.6, -0.77, 0.77, 1.08, 1.27], [-1.28, 0.32, -0.75, 0.75, 1.27, 1.39],
];
const FOURGON: Part[] = [...wheels([1.31, -1.33], 0.34, 0.66, 0.92), [-2.18, 2.18, -0.93, 0.93, 0.3, 1.24], [-2.15, 1.72, -0.93, 0.93, 1.24, 2], [-2.04, 0.54, -0.82, 0.82, 2, 2.12]];
const LAMPADAIRE: Part[] = [[-0.26, 0.26, -0.26, 0.26, 0, 0.2], [-0.17, 0.17, -0.17, 0.17, 0.2, 0.7], [-0.07, 0.07, -0.07, 0.07, 0.7, 2.8], [-0.19, 0.19, -0.19, 0.19, 2.8, 3.44], [-0.08, 0.08, -0.08, 0.08, 3.44, 3.6]];
const ROULETTE: Part[] = [...round(0.88, 0, 0.16), ...round(0.31, 0.16, 0.62), ...round(1.18, 0.62, 0.86)];
const CARTES: Part[] = [
  ...[-0.56, 0.56].flatMap((x): Part[] => [[x - 0.13, x + 0.13, -0.37, 0.37, 0, 0.12], [x - 0.13, x + 0.13, -0.11, 0.11, 0.12, 0.65]]),
  [-0.69, 0.69, -0.1, 0.1, 0.08, 0.22], [-1, 1, -0.55, 0.55, 0.65, 0.86],
];
/** La toile de l'auvent descend vers la rue : une marche par bande, sous un cadre plat. */
const AUVENT = (hw: number): Part[] => [[-hw, hw, -0.6, -0.3, -0.12, 0.2], [-hw, hw, -0.3, 0, 0.04, 0.34], [-hw, hw, 0, 0.3, 0.06, 0.46], [-hw, hw, 0.3, 0.62, 0.06, 0.62]];
const BANC: Part[] = [[-1, 1, -1, 1, 0, 0.7], [-1, 1, 0.36, 1, 0.7, 1]];

/** Quarts de tour, sens direct, du repère du meuble à celui du lieu. */
type Turn = 0 | 1 | 2 | 3;
const across = (s: Solid): Turn => (s.hw >= s.hd ? 0 : 1);

/** Le quai du métro, où les bacs sont des bancs, des armoires et des caisses de l'atelier. */
const QUAI = 1.1;
export type Bac = "banc_plein" | "armoire_quai" | "caisse_chantier";
export const bacKind = (s: Solid): Bac => (s.y > 28 || (s.y > 21 && s.x > 34) ? "caisse_chantier" : (s.y < 6 && s.x > 20 && s.x < 36) || (s.y > 6 && s.y < 14 && s.x < 25) ? "armoire_quai" : "banc_plein");
/** Dossier au mur : le sens d'un banc suit le côté du quai où il est. */
export const bacTurn = (s: Solid): Turn => (s.hw < s.hd ? (s.x < 28 ? 1 : 3) : s.y < 6 ? 0 : s.y < 14 ? 2 : s.y < 25 ? 0 : 2);
/** Les voitures garées, une sur deux dans l'autre sens. `i` : son rang dans le lieu. */
export const carTurn = (i: number): Turn => (i % 2 ? 2 : 0);

/** Les tranches d'un meuble, ou rien s'il est bien une boîte. `i` : son rang parmi ceux de sa sorte. */
function partsOf(s: Solid, i: number): { turn: Turn; parts: readonly Part[] } | null {
  const { hw, hd } = s;
  const h = s.z1 - s.z0;
  if (s.ramp) return null;
  switch (s.look) {
    case "voiture":
      return { turn: carTurn(i), parts: VOITURE };
    case "fourgon":
      return { turn: 0, parts: FOURGON };
    case "lampadaire":
      return { turn: 0, parts: LAMPADAIRE };
    case "auvent":
      return { turn: 0, parts: AUVENT(hw) };
    case "roulette":
      return { turn: 0, parts: ROULETTE };
    case "tapis":
      return { turn: across(s), parts: CARTES };
    case "planche":
      return { turn: 0, parts: [[-hw, hw, -hd, hd, 0, h], ...[-0.72, 0.72].flatMap((k) => [-0.29, 0.29].map((y): Part => [k * hw - 0.04, k * hw + 0.04, y - 0.04, y + 0.04, -0.34, 0]))] };
    case "echafaud":
      // Sous chaque plateau, la bâche tendue contre le mur ; au-dessus, une main courante.
      return { turn: 0, parts: [[-hw, hw, -hd, hd, 0, h], [-hw, hw, -hd, -hd + 0.08, 0.14 - s.z0, h], ((z): Part => [-hw, hw, -hd, -hd + 0.06, z, z + 0.07])(h + (i === 1 ? 0.92 : 0.46))] };
    case "portique":
      // Deux battants étroits ferment à demi le passage, un par montant.
      return { turn: 0, parts: [[-hw, hw, -hd, hd, 0, h], i % 2 ? [-0.37, -hw, -0.16, 0, 0.3, 0.84] : [hw, 0.37, -0.16, 0, 0.3, 0.84]] };
    case "kiosque":
      return { turn: 0, parts: [[-hw, hw, -hd, hd, 0, h], [-hw - 0.22, hw + 0.22, -hd - 0.22, hd + 0.22, h - 0.32, h - 0.1]] };
    case "edicule":
      return { turn: 0, parts: [[-hw, hw, -hd, hd, 0, h], [-hw - 0.1, hw + 0.1, -hd - 0.1, hd + 0.1, h - 0.15, h + 0.04]] };
    case "podium":
      return { turn: 0, parts: [[-hw - 0.05, hw + 0.05, -hd - 0.05, hd + 0.05, 0, h]] };
    case "colonne":
      // Toutes montent au plafond, sur un chapiteau. Celle du milieu : un pied carré, son horloge, puis un fût.
      if (hw > 0.5) return { turn: 0, parts: [[-hw, hw, -hd, hd, 0, 2.65], [-0.66, 0.66, -0.66, 0.66, 2.65, 3.6], [-0.74, 0.74, -0.74, 0.74, 3.6, 3.92], ...round(0.4, 3.92, 5.75), ...round(0.5, 5.75, 6.05), ...round(0.66, 6.05, 6.35)] };
      return { turn: 0, parts: [...round(0.35, 0, 0.42), ...round(0.27, 0.42, 6), ...round(0.42, 6, 7.2)] };
    case "souche":
      // Haute, elle porte deux mitrons.
      return { turn: 0, parts: [[-hw, hw, -hd, hd, 0, h], ...(h > 1.4 ? [-0.5, 0.5].map((k): Part => [k * hw - 0.11, k * hw + 0.11, -0.11, 0.11, h, h + 0.34]) : [])] };
    case "sofa":
      // Le dossier, du côté que dessine l'écran : au nord pour un long d'est en ouest, à l'est sinon.
      return { turn: 0, parts: [[-hw, hw, -hd, hd, 0, 0.6], hw >= hd ? [-hw, hw, hd - 0.24, hd, 0.6, h] : [hw - 0.24, hw, -hd, hd, 0.6, h]] };
    case "jardiniere":
      // L'arbre s'étire avec sa hauteur, son feuillage finit en pointe.
      if (s.z0 > 0.1) return { turn: 0, parts: [...round(0.5, 0, 0.55 * h), ...round(0.42, 0.55 * h, 0.72 * h), ...round(0.32, 0.72 * h, 0.92 * h)] };
      return { turn: 0, parts: [[-hw, hw, -hd, hd, 0, h], [-hw * 0.88, hw * 0.88, -hd * 0.72, hd * 0.72, h, h + 0.2]] };
    case "bac":
      if (Math.abs(s.z0 - QUAI) > 0.01 || bacKind(s) !== "banc_plein") return null;
      return { turn: bacTurn(s), parts: BANC.map(([x0, x1, y0, y1, z0, z1]) => [x0 * Math.max(hw, hd), x1 * Math.max(hw, hd), y0 * Math.min(hw, hd), y1 * Math.min(hw, hd), z0 * h, z1 * h]) };
  }
  return null;
}

function place(s: Solid, turn: Turn, [x0, x1, y0, y1, z0, z1]: Part): Solid {
  const [c, k] = [[1, 0], [0, 1], [-1, 0], [0, -1]][turn] as [number, number];
  const [x, y, hw, hd] = [(x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2];
  return { x: s.x + x * c - y * k, y: s.y + x * k + y * c, hw: turn % 2 ? hd : hw, hd: turn % 2 ? hw : hd, z0: s.z0 + z0, z1: s.z0 + z1, look: s.look };
}

/** Les volumes d'un lieu tels qu'ils arrêtent un rayon. `owner` : pour chacun, le rang du meuble dont il est une tranche. */
export function stopsOf(solids: readonly Solid[]): { list: Solid[]; owner: number[] } {
  const list: Solid[] = [];
  const owner: number[] = [];
  const rank = new Map<string, number>();
  solids.forEach((s, n) => {
    const i = rank.get(s.look) ?? 0;
    rank.set(s.look, i + 1);
    const cut = partsOf(s, i);
    for (const p of cut ? cut.parts.map((q) => place(s, cut.turn, q)) : [s]) list.push(p), owner.push(n);
  });
  return { list, owner };
}

/** Les objets posés, vrais ou imités : largeur, profondeur (l'avant est négatif), hauteur. Un rond : son rayon seul. Les autres remplissent leur boîte. */
export type PropPart = Part | readonly [r: number, z0: number, z1: number];
export const PROP_PARTS: Readonly<Record<string, readonly PropPart[]>> = {
  plante: [[0.23, 0, 0.42], [0.1, 0.42, 0.58], [0.29, 0.58, 1], [0.12, 1, 1.08]],
  cone: [[-0.22, 0.22, -0.22, 0.22, 0, 0.08], [0.15, 0.08, 0.4], [0.08, 0.4, 0.72]],
  banc: [[-0.72, -0.62, -0.25, 0.25, 0, 0.36], [0.62, 0.72, -0.25, 0.25, 0, 0.36], [-0.8, 0.8, -0.24, 0.2, 0.34, 0.52], [-0.8, 0.8, 0.12, 0.25, 0.44, 0.8]],
  chevalet: [[-0.3, 0.3, -0.25, 0.25, 0, 0.25], [-0.3, 0.3, -0.18, 0.18, 0.25, 0.6], [-0.3, 0.3, -0.1, 0.1, 0.6, 1]],
  scooter: [[-0.78, -0.3, -0.12, 0.12, 0, 0.2], [0.35, 0.82, -0.09, 0.09, 0, 0.55], [-0.86, 0.72, -0.24, 0.24, 0.15, 0.36], [-0.85, -0.12, -0.24, 0.24, 0.36, 0.84], [0.33, 0.62, -0.18, 0.18, 0.36, 1], [0.33, 0.56, -0.3, 0.3, 0.84, 1.02]],
  machine: [[-0.35, 0.35, -0.35, 0.35, 0, 1.5], [-0.26, 0.3, -0.24, 0.3, 1.5, 1.68]],
  chaise: [[-0.25, 0.25, -0.25, 0.25, 0, 0.56], [-0.22, 0.22, 0.15, 0.26, 0.56, 0.96]],
  poteau: [[0.17, 0, 0.1], [0.05, 0.1, 1], [-0.14, 0.14, -0.06, 0.06, 0.74, 0.9]],
  statue: [[-0.35, 0.35, -0.35, 0.35, 0, 0.18], [0.29, 0.18, 0.8], [0.19, 0.8, 1.2], [-0.14, 0.27, -0.16, 0.12, 1.15, 1.42], [-0.28, 0.14, -0.1, 0.1, 1.38, 1.76], [-0.3, -0.18, -0.11, 0.02, 1.7, 1.93]],
  chariot: [...[-0.385, 0.385].flatMap((x) => [-0.225, 0.225].map((y): Part => [x - 0.04, x + 0.04, y - 0.025, y + 0.025, 0, 0.95])), [-0.41, 0.41, -0.25, 0.25, 0.18, 0.27], [-0.41, 0.41, -0.25, 0.25, 0.68, 0.76], [0.1, 0.3, -0.1, 0.1, 0.76, 0.9]],
  menage: [[-0.44, 0.44, -0.25, 0.25, 0, 0.18], [-0.45, 0.42, -0.21, 0.21, 0.18, 0.5], [-0.45, 0.22, -0.21, 0.21, 0.5, 0.86], [-0.22, 0.2, -0.16, 0.14, 0.86, 1]],
};
