import type { GateDef } from "./gates.js";
import type { Solid } from "./space.js";
import type { MapId } from "./props.js";
import type { RoomBox } from "./rooms.js";

/*
 * Le dehors : d'où viennent les voleurs. Ils partent d'un fourgon au bout d'une rue, tournent au coin, découvrent le bâtiment, et choisissent une porte. Ces
 * portes ne s'ouvrent que de l'extérieur et se referment derrière eux : aucun vigile ne va les cueillir à leur départ, et le butin ne ressort que par une
 * vraie sortie.
 *
 * Rien de ce qui est dans les murs ne bouge : le dehors s'étend au-delà, en coordonnées négatives s'il le faut. Il n'entre pas dans la lumière calculée,
 * puisqu'aucun vigile n'y va et que personne ne le voit de l'intérieur.
 */

interface Place {
  x: number;
  y: number;
  z: number;
  dir: number;
}
/** Une porte d'entrée : `dir`, vers le dedans. `at` : dans quelles parties elle sert ; ailleurs, un rideau la condamne. */
interface Door {
  x: number;
  y: number;
  dir: number;
  at?: "petite" | "grande";
}
export interface Outside {
  /** Du premier au dernier pas possible, dedans compris. */
  box: RoomBox;
  floor: number;
  doors: readonly Door[];
  /** Ce qui s'y dresse : aspect, emprise, hauteur. */
  solids: readonly (readonly [look: string, x0: number, y0: number, x1: number, y1: number, high: number])[];
  starts: readonly Place[];
  /** D'où partent les vigiles, au choix : le jeu prend l'endroit qui leur donne la bonne avance. Assez pour que chaque vigile ait le sien, quelle que soit la vitrine. */
  posts: { petite: readonly Place[]; grande: readonly Place[] };
}

interface Walls {
  w: number;
  d: number;
  solids: Solid[];
}

const [E, N, W, S] = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
export const DOOR = { w: 1.6, h: 2.3 } as const;
const HIGH = 7;

/** Posé sur la place : aspect, abscisse, distance au mur, demi-tailles, hauteur. Hors des lignes droites qui vont du passage aux portes : on court sans rien contourner. */
type Thing = readonly [look: string, u: number, d: number, hu: number, hd: number, high: number];
const bench = (u: number, d: number): Thing => ["banc", u, d, 0.9, 0.26, 0.5];
const post = (u: number, d: number): Thing => ["borne", u, d, 0.17, 0.17, 0.95];
const crates = (u: number, d: number): Thing => ["colis", u, d, 0.85, 0.5, 1.25];
/** Une colonne d'affiches. */
const pillar = (u: number, d: number): Thing => ["affiches", u, d, 0.52, 0.52, 3.3];

/** Une rue parallèle à la façade, un pâté de maisons percé d'un passage, puis le devant du bâtiment. `side` : le bâtiment est au nord, ou au sud, de la rue. */
function approach(x0: number, x1: number, wall: number, side: 1 | -1, gap: number, van: number, floor: number, things: readonly Thing[]): Pick<Outside, "solids" | "starts"> {
  // Depuis le mur : douze mètres de parvis, de quoi voir la façade entière ; quatre de maisons, sept de rue.
  const y = (d: number): number => wall - side * d;
  const strip = (look: string, a: number, b: number, d0: number, d1: number, high: number) => [look, a, Math.min(y(d0), y(d1)), b, Math.max(y(d0), y(d1)), high] as const;
  // Il part vers le passage, le dos au bout de la rue.
  const to = gap < van ? W : E;
  const back = gap < van ? 1 : -1;
  return {
    solids: [
      strip("immeuble", x0, gap - 3, 12, 16, HIGH), strip("immeuble", gap + 3, x1, 12, 16, HIGH), strip("immeuble", x0, x1, 23.5, 24, HIGH),
      ...things.map(([look, u, d, hu, hd, high]) => strip(look, u - hu, u + hu, d - hd, d + hd, high)),
      strip("fourgon", van + back * 1.6 - 2.2, van + back * 1.6 + 2.2, 20.9, 22.8, 2.1),
      strip("voiture", gap - back * 7 - 2.1, gap - back * 7 + 2.1, 16.8, 18.6, 1.4), strip("voiture", gap + back * 9 - 2.1, gap + back * 9 + 2.1, 8.6, 10.4, 1.4),
    ],
    // De front, à travers la rue : sur deux rangs, ceux de derrière se tenaient entre la caméra et le premier.
    starts: [19.2, 17.95, 20.45, 16.7].map((d) => ({ x: van, y: y(d), z: floor, dir: to })),
  };
}
const spots = (z: number, ...at: (readonly [x: number, y: number])[]): Place[] => at.map(([x, y]) => ({ x, y, z, dir: 0 }));

export const OUTSIDE: Record<MapId, Outside> = {
  // Le parvis et la façade au sud ; une allée de chaque côté.
  casino: {
    box: [-6, -24, 52, 40], floor: 0,
    doors: [{ x: 0.3, y: 20.8, dir: E }, { x: 5, y: 0.3, dir: N }, { x: 41, y: 0.3, dir: N }, { x: 45.7, y: 10, dir: W }, { x: 0.3, y: 37.8, dir: E, at: "grande" }, { x: 45.7, y: 36.8, dir: W, at: "grande" }],
    ...approach(-6, 52, 0, 1, 23, 46, 0, [bench(15.2, 3), bench(30.8, 3), post(19.4, 3.6), post(21.2, 3.6), post(24.8, 3.6), post(26.6, 3.6), pillar(12, 2.4), crates(9, 11.35)]),
    posts: { petite: spots(0, [2.25, 12.25], [14.25, 14.25], [18.25, 26.25], [32.25, 14.25]), grande: spots(0, [12.25, 36.25], [2.25, 12.25], [18.25, 26.25], [14.25, 14.25], [36.25, 3.25]) },
  },
  // La rue devant la station, au niveau de la salle des billets.
  metro: {
    box: [-6, -24, 62, 33], floor: 1.1,
    doors: [{ x: 12, y: 0.3, dir: N }, { x: 50.4, y: 0.3, dir: N }, { x: 0.3, y: 23.4, dir: E }, { x: 55.7, y: 22.4, dir: W }, { x: 0.3, y: 30, dir: E, at: "grande" }, { x: 55.7, y: 30, dir: W, at: "grande" }],
    ...approach(-6, 62, 0, 1, 28, 51, 1.1, [bench(24.5, 2.6), bench(31.5, 2.6), post(26.2, 4.6), post(27.4, 4.6), post(28.6, 4.6), post(29.8, 4.6), pillar(17.6, 2.4), crates(14, 11.35)]),
    posts: { petite: spots(1.1, [16.25, 22.25], [24.25, 8.25], [44.25, 18.25], [8.25, 4.25]), grande: spots(1.1, [24.25, 8.25], [44.25, 18.25], [16.25, 18.25], [8.25, 4.25], [2.25, 8.25]) },
  },
  // Le terrain derrière les cours, au nord ; une rue de chaque côté.
  rue: {
    box: [-6, 0, 54, 58], floor: 0,
    doors: [{ x: 0.3, y: 2.1, dir: E, at: "petite" }, { x: 0.3, y: 7, dir: E, at: "petite" }, { x: 0.3, y: 10, dir: E, at: "grande" }, { x: 0.3, y: 25, dir: E }, { x: 10.4, y: 33.7, dir: S }, { x: 33, y: 33.7, dir: S, at: "grande" }, { x: 47.7, y: 25, dir: W, at: "grande" }, { x: 47.7, y: 11, dir: W, at: "grande" }],
    ...approach(-6, 54, 34, -1, 21, 48, 0, [["fourgon", 24.4, 3.2, 2.2, 0.95, 2.1], bench(14.9, 1.2), crates(19.2, 1.2), post(17.2, 2.2), post(28.4, 2.2)]),
    posts: { petite: spots(0, [16.25, 26.25], [14.25, 8.25], [24.25, 18.25], [24.25, 10.25]), grande: spots(0, [24.25, 20.25], [16.25, 26.25], [24.25, 14.25], [26.25, 4.25], [32.25, 21.25], [18.25, 20.25]) },
  },
};

/** Ce volume est-il au-delà des murs du lieu ? */
export const outsideOf = (def: Walls, s: Pick<Solid, "x" | "y" | "hw" | "hd">): boolean => s.x + s.hw < 0.05 || s.y + s.hd < 0.05 || s.x - s.hw > def.w - 0.05 || s.y - s.hd > def.d - 0.05;
/** Le même lieu, sans son dehors : ce que dessinent et cachent les murs du dedans. */
export function indoorsOf<T extends Walls>(def: T): T {
  return { ...def, solids: def.solids.filter((s) => !outsideOf(def, s)) };
}

/** Vers le dedans, d'un pas. */
const inward = (d: { dir: number }): readonly [number, number] => [Math.round(Math.cos(d.dir)), Math.round(Math.sin(d.dir))];
/** De quel côté de cette porte est ce point : au-delà du milieu, dedans. */
export const past = (g: { x: number; y: number; dir?: number }, x: number, y: number): number => (x - g.x) * Math.round(Math.cos(g.dir ?? 0)) + (y - g.y) * Math.round(Math.sin(g.dir ?? 0));

/** Perce l'enceinte, ferme ce qui ne sert pas, et pose le dehors. Rend les portes, et les places au pied du mur. */
export function openOutside(id: MapId, small: boolean, solids: Solid[], w: number, d: number): { entries: GateDef[]; backs: Place[] } {
  const site = OUTSIDE[id];
  const entries: GateDef[] = [];
  const backs: Place[] = [];
  for (const door of site.doors) {
    const [ux, uy] = inward(door);
    const along = uy ? "x" : "y";
    const [a0, a1] = along === "x" ? [door.x - DOOR.w / 2, door.x + DOOR.w / 2] : [door.y - DOOR.w / 2, door.y + DOOR.w / 2];
    const [z0, z1] = [site.floor, site.floor + DOOR.h];
    // Un mur d'enceinte, coupé en quatre : avant, après, dessus, dessous.
    const kept = solids.flatMap((s): Solid[] => {
      const edge = along === "x" ? s.hd < 2.2 && (s.y - s.hd < 0.1 || s.y + s.hd > d - 0.1) && Math.abs(s.y - door.y) < s.hd + 0.05 : s.hw < 2.2 && (s.x - s.hw < 0.1 || s.x + s.hw > w - 0.1) && Math.abs(s.x - door.x) < s.hw + 0.05;
      const [b0, b1] = along === "x" ? [s.x - s.hw, s.x + s.hw] : [s.y - s.hd, s.y + s.hd];
      if (!edge || s.ramp || s.z1 <= z0 + 0.01 || s.z0 >= z1 || b1 <= a0 || b0 >= a1) return [s];
      const part = (p: number, q: number, low: number, high: number): Solid[] => (q < p + 0.01 || high < low + 0.01 ? [] : [along === "x" ? { ...s, x: (p + q) / 2, hw: (q - p) / 2, z0: low, z1: high } : { ...s, y: (p + q) / 2, hd: (q - p) / 2, z0: low, z1: high }]);
      const [m0, m1] = [Math.max(a0, b0), Math.min(a1, b1)];
      return [...part(b0, m0, s.z0, s.z1), ...part(m1, b1, s.z0, s.z1), ...part(m0, m1, z1, s.z1), ...part(m0, m1, s.z0, z0)];
    });
    solids.splice(0, solids.length, ...kept);
    const used = !door.at || door.at === (small ? "petite" : "grande");
    if (used) {
      entries.push({ kind: "entree", x: door.x, y: door.y, z0, z1, w: DOOR.w, along, dir: door.dir });
      backs.push({ x: door.x - ux * 3.2, y: door.y - uy * 3.2, z: site.floor, dir: door.dir });
    } else solids.push({ x: door.x, y: door.y, hw: along === "x" ? DOOR.w / 2 : 0.1, hd: along === "x" ? 0.1 : DOOR.w / 2, z0, z1, look: "rideau" });
  }
  const box = (look: string, x0: number, y0: number, x1: number, y1: number, low: number, high: number): void =>
    void (x1 > x0 && y1 > y0 && solids.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, hw: (x1 - x0) / 2, hd: (y1 - y0) / 2, z0: low, z1: high, look }));
  const [x0, y0, x1, y1] = site.box;
  const f = site.floor;
  if (f) for (const [a, b, c, e] of [[x0, y0, x1, 0], [x0, d, x1, y1], [x0, 0, 0, d], [w, 0, x1, d]] as const) box("trottoir", a, b, c, e, 0, f);
  for (const [look, a, b, c, e, high] of site.solids) box(look, a, b, c, e, f, f + high);
  // Les bouts : là où le dehors s'arrête, un mur.
  for (const [a, c] of [[x0, x0 + 0.4], [x1 - 0.4, x1]] as const) box("immeuble", a, y0, c, y1, f, f + HIGH);
  if (y1 === d) for (const [a, c] of [[x0 + 0.4, 0], [w, x1 - 0.4]] as const) box("immeuble", a, d - 0.6, c, d, f, f + HIGH);
  if (y0 === 0) for (const [a, c] of [[x0 + 0.4, 0], [w, x1 - 0.4]] as const) box("immeuble", a, 0, c, 0.6, f, f + HIGH);
  return { entries, backs };
}
