import type { GateDef } from "./gates.js";
import { PROPS, type MapId } from "./props.js";
import { Rng } from "./rng.js";
import { LightField, bakeField } from "./light.js";
import { Nav, Space, pushFromThing, thingGap, type Solid, type Thing } from "./space.js";

/*
 * Les trois maps, en volumes. Elles diffèrent par la circulation :
 *  - rue : deux voies parallèles, reliées par des boutiques traversantes et une terrasse ;
 *  - casino : une grande salle au centre, un balcon qui en fait le tour, des coulisses derrière ;
 *  - metro : deux quais séparés par une fosse, qu'on franchit par la passerelle, en sautant, ou par la rame.
 */

export interface Spot {
  x: number;
  y: number;
  z: number;
  dir: number;
  /** Se sert des deux côtés : devant, et derrière. */
  two?: boolean;
}

export interface Exit extends Spot {
  r: number;
  /** Dit où elle est : « au parking ». */
  name: string;
}
export type P2 = readonly [x: number, y: number];
/** Ce qui change entre la petite et la grande zone. */
interface Plan extends Pick<MapDef, "thieves" | "guards" | "target" | "where" | "exits" | "patrols"> {
  shut?: (b: Builder) => void;
}

export interface Lamp {
  x: number;
  y: number;
  z: number;
  /** Portée (m). */
  r: number;
  color: number;
  power: number;
  /** Du réseau : le disjoncteur la coupe. */
  mains: boolean;
  /** Zone commandée par un même interrupteur. */
  zone: number;
  /** Ne se casse pas. */
  solid: boolean;
}
/** Interrupteur mural, à 1,35 m au-dessus de `z`. `dir` : vers la pièce. */
export interface Switch extends Spot {
  zone: number;
}
/** Pièce ou étage qui s'allume d'un bloc. */
export interface Zone {
  name: string;
  box: [x0: number, y0: number, x1: number, y1: number, z0: number, z1: number];
  /** Éteinte au début de la manche. */
  off?: boolean;
  switches?: [x: number, y: number, dir: number, floor?: number][];
}

/** Une map sans son plan de jeu. */
type Base = Omit<MapDef, keyof Plan | "breaker" | "small" | "zones" | "switches">;

export interface Sign {
  x: number;
  y: number;
  z: number;
  /** Direction vers laquelle l'enseigne regarde. */
  dir: number;
  w: number;
  text: string;
}

export type EventId = "averse" | "jackpot" | "rame";

export interface MapDef {
  id: MapId;
  name: string;
  w: number;
  d: number;
  solids: Solid[];
  /** Portes, grilles et volets. */
  gates: GateDef[];
  /** Petite zone, à deux ou trois joueurs : mêmes murs, des accès fermés, cible et sorties plus proches. */
  small: boolean;
  thieves: Spot[];
  guards: Spot[];
  /** La cible à voler, dans sa vitrine. */
  target: Spot;
  /** Tableau électrique : un voleur coupe la lumière, un vigile la rétablit. */
  breaker: Spot;
  /** Rondes des gardes robots, par points de passage. */
  patrols: P2[][];
  /** Les deux sorties. Une seule s'ouvre, tirée au sort quand la cible est volée. */
  exits: readonly [Exit, Exit];
  /** L'indice d'une lampe est son identifiant. */
  lamps: Lamp[];
  zones: Zone[];
  switches: Switch[];
  signs: Sign[];
  /** Où est la cible, dit en quelques mots : il n'y a pas de flèche. */
  where: string;
  event: EventId;
  /** Hauteur du plafond ; dehors, l'infini. */
  ceiling: number;
  /** Couloirs à garder libres d'objets. */
  lanes: [x0: number, y0: number, x1: number, y1: number][];
}

const E = 0;
const N = Math.PI / 2;
const W = Math.PI;
const S = -Math.PI / 2;

/** Un linteau mord un peu sur ses murs : bord à bord, un jour passait entre les deux. */
const LAP = 0.05;
/** Passage dans un mur : début, fin, hauteur. À `CRAWL`, on n'y passe qu'à plat ventre. */
type Gap = [from: number, to: number, h?: number];
export const CRAWL = 1.02;
/** La même, au niveau du quai du métro. */
const high = (x: number, y: number): GateDef => ({ kind: "grille", x, y, z0: 1.1, z1: 1.1 + CRAWL, w: 1, along: "x" });
const grate = (x: number, y: number, along: "x" | "y"): GateDef => ({ kind: "grille", x, y, z0: 0, z1: CRAWL, w: 1, along });

/** Atelier : pose des boîtes par leurs coins, et des murs percés. */
class Builder {
  readonly solids: Solid[] = [];
  box(look: string, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, o: { ramp?: 1 | 2 | 3 | 4; clear?: boolean } = {}): this {
    this.solids.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, hw: Math.abs(x1 - x0) / 2, hd: Math.abs(y1 - y0) / 2, z0, z1, look, ...o });
    return this;
  }
  /** Mur est-ouest à `y`, percé de passages [début, fin] ; un linteau les ferme en haut. */
  wallX(look: string, x0: number, x1: number, y: number, z0: number, z1: number, doors: Gap[] = [], t = 0.3, door = 2.4): this {
    let at = x0;
    for (const [a, b, h = door] of [...doors].sort((p, q) => p[0] - q[0])) {
      if (a > at) this.box(look, at, y - t / 2, a, y + t / 2, z0, z1);
      if (z0 + h < z1) this.box(look, a - LAP, y - t / 2 - 0.01, b + LAP, y + t / 2 + 0.01, z0 + h, z1);
      at = b;
    }
    if (at < x1) this.box(look, at, y - t / 2, x1, y + t / 2, z0, z1);
    return this;
  }
  wallY(look: string, y0: number, y1: number, x: number, z0: number, z1: number, doors: Gap[] = [], t = 0.3, door = 2.4): this {
    let at = y0;
    for (const [a, b, h = door] of [...doors].sort((p, q) => p[0] - q[0])) {
      if (a > at) this.box(look, x - t / 2, at, x + t / 2, a, z0, z1);
      if (z0 + h < z1) this.box(look, x - t / 2 - 0.01, a - LAP, x + t / 2 + 0.01, b + LAP, z0 + h, z1);
      at = b;
    }
    if (at < y1) this.box(look, x - t / 2, at, x + t / 2, y1, z0, z1);
    return this;
  }
  /** Un plancher percé d'un trou. */
  slab(look: string, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, [a, b, c, d]: readonly [number, number, number, number]): this {
    return this.box(look, x0, y0, a, y1, z0, z1).box(look, c, y0, x1, y1, z0, z1).box(look, a, y0, c, b, z0, z1).box(look, a, d, c, y1, z0, z1);
  }
  rail(x0: number, y0: number, x1: number, y1: number, z: number): this {
    return this.box("rail", Math.min(x0, x1) - 0.04, Math.min(y0, y1) - 0.04, Math.max(x0, x1) + 0.04, Math.max(y0, y1) + 0.04, z, z + 0.9, { clear: true });
  }
}

/** Lampadaires de la rue. */
export const POSTS = [[13.4, 6.4], [21, 10.6], [27.4, 6], [34.6, 6.4]] as const;

function rue(b: Builder): Base {
  const w = 48;
  const d = 34;
  b.box("facade", 0, 0, 14, 4, 0, 6.5).box("facade", 34, 0, w, 4, 0, 6.5).box("facade", 14, 0, 34, 1.8, 0, 6.5).box("facade", 14, 1.8, 34, 4, 3.3, 6.5);
  for (let x = 15; x <= 33; x += 4.5) b.box("pilier", x - 0.25, 3.45, x + 0.25, 3.95, 0, 3.3);
  b.box("facade", 0, 4, 0.6, d, 0, 6.5).box("facade", w - 0.6, 4, w, d, 0, 6.5).box("facade", 0.6, d - 0.6, w - 0.6, d, 0, 5);
  // Quatre boutiques, chacune avec une porte sur la rue et une sur la ruelle.
  const gates: GateDef[] = [];
  const shops = [[3, 12], [14.5, 23], [25.5, 34], [36, 45]] as const;
  shops.forEach(([x0, x1], i) => {
    const flip = i % 2 === 1;
    const [win, door]: [[number, number], [number, number]] = flip ? [[x0 + 3, x1 - 0.5], [x0 + 0.8, x0 + 2.6]] : [[x0 + 0.5, x1 - 3], [x1 - 2.6, x1 - 0.8]];
    b.box("boutique", x0, 13, x0 + (flip ? 0.8 : 0.5), 13.3, 0, 3.2).box("boutique", flip ? x1 - 0.5 : x1 - 0.8, 13, x1, 13.3, 0, 3.2);
    b.box("boutique", door[0], 13, door[1], 13.3, 2.4, 3.2);
    b.box("boutique", flip ? door[1] : win[1], 13, flip ? win[0] : door[0], 13.3, 0, 3.2);
    b.box("boutique", win[0], 13, win[1], 13.3, 0, 0.5);
    // La vitrine de la bijouterie se casse, ou s'ouvre ; les autres tiennent.
    if (i) b.box("vitre", win[0], 13.1, win[1], 13.2, 0.5, 2.6, { clear: true });
    else gates.push({ kind: "fenetre", x: (win[0] + win[1]) / 2, y: 13.15, z0: 0.5, z1: 2.6, w: win[1] - win[0], along: "x" });
    b.box("boutique", win[0], 13, win[1], 13.3, 2.6, 3.2);
    const back: [number, number] = i === 2 ? [x0 + 0.6, x0 + 2.4] : flip ? [x1 - 2.8, x1 - 1] : [x0 + 1, x0 + 2.8];
    // Des bouches d'aération donnent sur les passages, entre les boutiques.
    const vent = [18.75, 19.75, CRAWL] as const;
    b.wallX("boutique", x0, x1, 22.85, 0, 3.2, [back]).wallY("boutique", 13, 23, x0 + 0.15, 0, 3.2, i ? [[...vent]] : [[16.75, 17.75, CRAWL]]).wallY("boutique", 13, 23, x1 - 0.15, 0, 3.2, i < 3 ? [[...vent]] : []);
    gates.push(grate(x0 + 0.15, i ? 19.25 : 17.25, "y"));
    if (i < 3) gates.push(grate(x1 - 0.15, 19.25, "y"));
    // La verrière de la bijouterie est ouverte : on y tombe du toit, dans le dos de la cible.
    if (i) b.box("dalle", x0, 13, x1, 23, 3.2, 3.4);
    else b.slab("dalle", x0, 13, x1, 23, 3.2, 3.4, [9.4, 21, 10.6, 22.2]);
    b.box("comptoir", x0 + 2.6, 17, x0 + 5.6, 17.7, 0, 1.1);
    b.box("rayon", flip ? x0 + 1.6 : x1 - 2.2, 15.4, flip ? x0 + 2.2 : x1 - 1.6, 19.8, 0, 1.7);
    if (i !== 1) b.box("auvent", win[0] - 0.2, 11.7, win[1] + 0.2, 13, 2.62, 2.72);
  });
  // La terrasse, sur la troisième boutique : on y monte par la ruelle, on en saute sur la rue.
  b.box("escalier", 28.6, 23, 34, 24.4, 0, 3.4, { ramp: 1 });
  b.rail(25.5, 13, 28.6, 13, 3.4).rail(31, 13, 34, 13, 3.4).rail(25.5, 13, 25.5, 23, 3.4).rail(34, 13, 34, 22.9, 3.4).rail(25.5, 23, 32.2, 23, 3.4);
  b.box("edicule", 28, 18.5, 30.4, 20.6, 3.4, 5.4);
  // Rideau à demi baissé : on passe dessous en glissant, un vigile doit s'accroupir.
  b.box("rideau", 23, 15.9, 25.5, 16.1, 1.02, 3.2);
  // Par les toits : un échafaudage dans la ruelle, une planche entre deux boutiques.
  b.box("caisse", 15, 23.05, 16.2, 24.35, 0, 0.92).box("echafaud", 16.2, 23.05, 17.7, 24.35, 1.76, 1.84).box("echafaud", 17.7, 23.05, 19.2, 24.35, 2.68, 2.76).box("echafaud", 19.2, 23.05, 20.15, 24.35, 3.04, 3.12);
  b.box("planche", 11.6, 17.4, 14.9, 18.3, 3.36, 3.44);
  // Des couverts, dans les îlots d'ombre : palissades, étals, bacs.
  const screen = (x0: number, y0: number, x1: number, y1: number): void => void b.box("palissade", x0, y0, x1, y1, 0, 2.1);
  const low = (x0: number, y0: number, x1: number, y1: number): void => void b.box("bac", x0, y0, x1, y1, 0, 1);
  screen(6.2, 8.6, 6.36, 11.4);
  // La rue ne s'enfile plus du regard d'un bout à l'autre.
  screen(16, 8.4, 16.16, 11.6);
  screen(12.4, 4.2, 12.56, 6);
  screen(8.3, 23.05, 8.46, 24.6);
  screen(14.6, 25.9, 14.76, 27.5);
  screen(18, 8.6, 20, 8.76);
  screen(24.2, 4.6, 24.36, 7.2);
  screen(30.8, 5, 30.96, 7.6);
  screen(40.6, 6, 40.76, 9);
  low(3, 6.6, 5, 7.2);
  low(12.6, 10, 14.6, 10.6);
  low(20.6, 5.2, 22, 5.8);
  low(26.8, 9.6, 27.4, 11.4);
  low(41.8, 10, 43.8, 10.6);
  // Dans la ruelle et les cours, en chicane.
  screen(3.4, 25.9, 3.56, 27.5);
  screen(10.9, 23.05, 11.06, 24.7);
  screen(20.4, 25.9, 20.56, 27.5);
  screen(35.4, 23.05, 35.56, 24.7);
  screen(43, 25.9, 43.16, 27.5);
  low(12.4, 26.6, 14, 27.2);
  low(37.4, 28.6, 38, 30);
  low(19.4, 28.6, 20, 30);
  low(24.6, 31.4, 26.2, 32);
  // Dans la bijouterie, deux présentoirs hauts : le vigile n'y voit jamais tout d'un coup.
  b.box("paravent", 5.7, 14.4, 5.86, 16.6, 0, 2.1).box("paravent", 8.5, 17.8, 8.66, 19.6, 0, 2.1);
  // La cible, prise dans une cloison de la bijouterie : deux faces.
  b.box("paravent", 4.8, 20.12, 6.78, 20.28, 0, 2.1).box("paravent", 8.02, 20.12, 9.3, 20.28, 0, 2.1);
  // La ruelle et les cours.
  b.wallX("mur", 0.6, w - 0.6, 27.65, 0, 2.6, [[7.5, 10.5], [19.5, 22], [27, 29.5], [38, 41.5]], 0.3, 2.6);
  b.wallY("mur", 27.8, d - 0.6, 23.2, 0, 2.6, [[29.6, 31.6]], 0.3, 2.6);
  b.box("conteneur", 2.4, 30, 8.4, 32.4, 0, 2.5).box("conteneur", 12, 29.4, 18, 31.8, 0, 2.5);
  b.box("palette", 8.4, 30.8, 9.4, 31.8, 0, 0.9).box("palette", 9.4, 30.8, 10.4, 31.8, 0, 0.45).box("palette", 8.4, 31.8, 9.4, 32.8, 0, 1.75);
  b.box("voiture", 27, 30.6, 31.2, 32.4, 0, 1.4).box("voiture", 34, 30.6, 38.2, 32.4, 0, 1.4);
  b.box("fourgon", 42.6, 30.2, 47, 32.1, 0, 2.1);
  // La grande rue.
  b.box("kiosque", 9, 7.4, 11.6, 9.6, 0, 2.7).box("kiosque", 35.6, 7.4, 38.2, 9.6, 0, 2.7);
  b.box("jardiniere", 22, 7.8, 26, 9.2, 0, 0.55).box("jardiniere", 23.4, 8, 24.6, 9, 0.55, 2.3);
  b.box("voiture", 15, 5.6, 19.2, 7.4, 0, 1.4).box("voiture", 29, 9.6, 33.2, 11.4, 0, 1.4);
  for (const [x, y] of POSTS) b.box("lampadaire", x - 0.14, y - 0.14, x + 0.14, y + 0.14, 0, 3.6);
  // Le soir : des îlots chauds sous les lampadaires et les vitrines, du noir entre eux.
  const lamps: Lamp[] = [
    { x: 13.4, y: 6.4, z: 3.4, r: 5.2, color: 0xffcf82, power: 0.95, zone: 0, mains: true, solid: false },
    { x: 21.0, y: 10.6, z: 3.4, r: 4.2, color: 0xffcf82, power: 0.62, zone: 0, mains: true, solid: false },
    { x: 27.4, y: 6.0, z: 3.4, r: 5.2, color: 0xffcf82, power: 0.95, zone: 0, mains: true, solid: false },
    { x: 34.6, y: 6.4, z: 3.4, r: 5.2, color: 0xffcf82, power: 0.95, zone: 0, mains: true, solid: false },
    { x: 10.3, y: 8.5, z: 2.9, r: 4.0, color: 0xffe2a8, power: 0.65, zone: 0, mains: true, solid: true },
    { x: 36.9, y: 8.5, z: 2.9, r: 4.0, color: 0xffe2a8, power: 0.65, zone: 0, mains: true, solid: true },
    { x: 18.5, y: 2.9, z: 3.0, r: 4.8, color: 0xffd699, power: 0.80, zone: 1, mains: true, solid: false },
    { x: 24.2, y: 2.8, z: 2.9, r: 3.4, color: 0xa8d8b0, power: 0.38, zone: 1, mains: false, solid: true },
    { x: 31.4, y: 2.8, z: 2.9, r: 3.4, color: 0xa8d8b0, power: 0.38, zone: 1, mains: false, solid: true },
    { x: 6.2, y: 12.4, z: 2.9, r: 4.4, color: 0xffe4b0, power: 0.85, zone: 2, mains: true, solid: false },
    { x: 7.5, y: 19.2, z: 2.9, r: 4.2, color: 0xffe8bc, power: 0.7, zone: 2, mains: true, solid: false },
    { x: 19.8, y: 12.4, z: 2.9, r: 3.2, color: 0xffcf86, power: 0.45, zone: 2, mains: true, solid: false },
    { x: 18.8, y: 18.2, z: 2.9, r: 4.8, color: 0xffd596, power: 0.72, zone: 2, mains: true, solid: false },
    { x: 28.8, y: 12.4, z: 2.9, r: 4.4, color: 0xffc878, power: 0.82, zone: 3, mains: true, solid: false },
    { x: 29.8, y: 18.2, z: 2.9, r: 4.8, color: 0xffcf84, power: 0.78, zone: 3, mains: true, solid: false },
    { x: 40.5, y: 18.2, z: 2.9, r: 4.8, color: 0xffdc9c, power: 0.72, zone: 3, mains: true, solid: false },
    { x: 29.2, y: 17.5, z: 5.2, r: 5.0, color: 0xffcf86, power: 0.65, zone: 3, mains: true, solid: false },
    { x: 4.2, y: 25.2, z: 3.1, r: 4.6, color: 0xf0be78, power: 0.58, zone: 4, mains: true, solid: false },
    { x: 18.7, y: 25.2, z: 3.1, r: 3.8, color: 0xf0be78, power: 0.42, zone: 4, mains: true, solid: false },
    { x: 38.5, y: 25.2, z: 3.1, r: 4.6, color: 0xf0be78, power: 0.55, zone: 4, mains: true, solid: false },
    { x: 10.5, y: 30.2, z: 3.4, r: 4.4, color: 0xe6b876, power: 0.45, zone: 5, mains: true, solid: false },
    { x: 20.6, y: 32.0, z: 2.8, r: 3.4, color: 0xa8d8b0, power: 0.38, zone: 5, mains: false, solid: true },
    { x: 33.0, y: 30.2, z: 3.4, r: 5.2, color: 0xe6b876, power: 0.62, zone: 5, mains: true, solid: false },
    { x: 44.8, y: 29.4, z: 3.0, r: 3.8, color: 0xa8d8b0, power: 0.42, zone: 5, mains: false, solid: true },
  ];
  return {
    id: "rue", name: "La rue", w, d, solids: b.solids, gates, event: "averse", ceiling: Infinity,
    lamps,
    signs: [
      { x: 7.5, y: 12.95, z: 3.75, dir: S, w: 4.4, text: "BIJOUX" }, { x: 18.75, y: 12.95, z: 3.75, dir: S, w: 4, text: "DISQUES" },
      { x: 29.75, y: 12.95, z: 2.9, dir: S, w: 3, text: "BAR" }, { x: 40.5, y: 12.95, z: 3.75, dir: S, w: 4.4, text: "OCCASION" },
      { x: 24, y: 4.02, z: 4.4, dir: N, w: 5, text: "GALERIE" }, { x: 7, y: 4.02, z: 4.2, dir: N, w: 4, text: "HÔTEL" }, { x: 41, y: 4.02, z: 4.2, dir: N, w: 4, text: "CINÉMA" },
      { x: 18.7, y: 23.02, z: 2.8, dir: N, w: 2.6, text: "RÉSERVE" }, { x: 35, y: 33.38, z: 3.6, dir: S, w: 4, text: "PARKING" },
    ],
    lanes: [[1, 5, 47, 5.4], [1, 11.9, 47, 12.9], [1, 25.2, 47, 26.2], [12.6, 13, 13.8, 23], [23.6, 13, 24.8, 23], [34.4, 13, 35.4, 23]],
  };
}

function casino(b: Builder): Base {
  const w = 46;
  const d = 40;
  const H = 3.4;
  b.box("mur", 0, 0, w, 0.6, 0, 7.2).box("mur", 0, d - 0.6, w, d, 0, 7.2).box("mur", 0, 0.6, 0.6, d - 0.6, 0, 7.2).box("mur", w - 0.6, 0.6, w, d - 0.6, 0, 7.2);
  // Des bouches d'aération relient machines, grande salle et bar par les couloirs de service, au sud et au nord.
  b.wallX("salon", 0.6, w - 0.6, 8, 0, H, [[4, 6.5], [9.25, 10.25, CRAWL], [16.75, 17.75, CRAWL], [20, 26], [36.25, 37.25, CRAWL], [39.5, 42]], 0.3, 2.8);
  b.wallY("salon", 8, 28, 12, 0, H, [[11, 14], [17.25, 18.25, CRAWL], [22.25, 23.85, 2.4]], 0.3, 2.8).wallY("salon", 8, 28, 34, 0, H, [[12.25, 13.85, 2.4], [17.25, 18.25, CRAWL], [19.55, 20.95, 2], [22, 25]], 0.3, 2.8).box("salon", 33.85, 19.55, 34.15, 20.95, 0, 1);
  b.wallX("salon", 0.6, w - 0.6, 28, 0, H, [[5, 6.6], [8.75, 9.75, CRAWL], [13, 14.6], [21.75, 22.75, CRAWL], [31.4, 33], [36.75, 37.75, CRAWL], [40, 41.6]]);
  b.wallX("coulisse", 0.6, w - 0.6, 31, 0, H, [[7, 8.6], [22, 24], [36, 37.6]]);
  b.wallY("coulisse", 31, d - 0.6, 17, 0, H, [[35, 36.8], [37.75, 38.75, CRAWL]]).wallY("coulisse", 31, d - 0.6, 29, 0, H, [[33.4, 35.2], [37.4, 39]]);
  const gates: GateDef[] = [
    ...[9.75, 17.25, 36.75].map((x) => grate(x, 8, "x")), ...[9.25, 22.25, 37.25].map((x) => grate(x, 28, "x")), grate(12, 17.75, "y"), grate(34, 17.75, "y"), grate(17, 38.25, "y"), { ...grate(28.25, 31.1, "x"), z0: 3.6, z1: 3.6 + CRAWL },
    { kind: "porte", x: 12, y: 23.05, z0: 0, z1: 2.4, w: 1.6, along: "y" }, { kind: "porte", x: 34, y: 13.05, z0: 0, z1: 2.4, w: 1.6, along: "y" },
    // Le passe-plat du bar.
    { kind: "volet", x: 34, y: 20.25, z0: 1, z1: 2, w: 1.4, along: "y" },
  ];
  // Le balcon : trois côtés et les coulisses, autour du vide de la grande salle.
  // Deux puits dans le balcon, au-dessus de l'entrée : on en saute.
  b.slab("dalle", 0.6, 0.6, 12, 31.15, H, H + 0.2, [4.4, 4.4, 5.6, 5.6]).slab("dalle", 34, 0.6, w - 0.6, 31.15, H, H + 0.2, [40.4, 4.4, 41.6, 5.6]).box("dalle", 12, 0.6, 34, 8, H, H + 0.2).box("dalle", 12, 28, 34, 31.15, H, H + 0.2);
  // Les combles : une grille au fond du balcon nord, et une trappe qui tombe dans le dos de la cible.
  b.slab("dalle", 0.6, 31.15, w - 0.6, d - 0.6, H, H + 0.2, [26.4, 37.8, 27.6, 39]).wallX("mur", 0.6, w - 0.6, 31.1, H + 0.2, 7.2, [[27.75, 28.75, CRAWL]]);
  b.box("cloison", 20, 31.2, 20.2, d - 0.6, H + 0.2, 7.2).box("cloison", 31, 31.2, 31.2, d - 0.6, H + 0.2, 7.2);
  b.box("escalier", 12, 25.6, 19, 27.6, 0, H + 0.2, { ramp: 3 }).box("escalier", 27, 8.4, 34, 10.4, 0, H + 0.2, { ramp: 1 });
  const z = H + 0.2;
  b.rail(12, 8, 12, 25.5, z).rail(34, 10.5, 34, 28, z).rail(12, 8, 34, 8, z).rail(12, 28, 34, 28, z).rail(12, 27.7, 12, 28, z);
  // Tentures aux balustrades : accroupi derrière, on passe au-dessus des vigiles.
  for (const [x0, y0, x1, y1] of [[11.96, 9, 12.04, 14], [11.96, 17, 12.04, 22], [33.96, 13, 34.04, 18], [33.96, 21, 34.04, 26], [15, 7.96, 20, 8.04], [26, 7.96, 31, 8.04], [15, 27.96, 20, 28.04], [26, 27.96, 31, 28.04]] as const) b.box("tenture", x0, y0, x1, y1, z, z + 1);
  // La grande salle.
  // La scène, creuse : on se glisse dessous, à plat ventre, d'un côté à l'autre. L'arrière de la cible est à deux pas.
  b.box("podium", 21, 16, 25, 20, 1.02, 1.12).box("colonne", 22.4, 17.4, 23.6, 18.6, 0, 5);
  for (const [x0, y0, x1, y1] of [[21, 16, 22, 16.12], [23.2, 16, 25, 16.12], [21, 19.88, 22.6, 20], [23.8, 19.88, 25, 20], [21, 16, 21.12, 17.4], [21, 18.6, 21.12, 20], [24.88, 16, 25, 17.6], [24.88, 18.8, 25, 20]] as const) b.box("jupe", x0, y0, x1, y1, 0, 1.02);
  b.box("roulette", 16, 13, 18.4, 15.4, 0, 0.85).box("roulette", 28, 19.6, 30.4, 22, 0, 0.85).box("tapis", 16.1, 20.45, 18.1, 21.55, 0, 0.85).box("tapis", 28.1, 14.25, 30.1, 15.35, 0, 0.85).box("tapis", 22, 9.3, 24, 10.4, 0, 0.85).box("tapis", 22, 23.65, 24, 24.75, 0, 0.85);
  for (const [x, y] of [[14.6, 10.6], [31.4, 12.6], [14.6, 23.6], [31.4, 25.4]] as const) b.box("colonne", x - 0.35, y - 0.35, x + 0.35, y + 0.35, 0, 7.2);
  // De quoi approcher sans être vu : paravents hauts, bacs à hauteur de taille, îlots de machines le long des murs. Aucun
  // endroit ne donne à voir tous les côtés à la fois.
  const screen = (x0: number, y0: number, x1: number, y1: number): void => void b.box("paravent", x0, y0, x1, y1, 0, 2.1);
  const island = (x0: number, y0: number, x1: number, y1: number): void => void b.box("ilot", x0, y0, x1, y1, 0, 1.75);
  const low = (x0: number, y0: number, x1: number, y1: number): void => void b.box("bac", x0, y0, x1, y1, 0, 1);
  // Le couloir de service, en chicane, et les coulisses : jamais plus de huit mètres de vue.
  for (const [x, n] of [[11.4, 0], [17.8, 1], [27.8, 0], [34.6, 1]] as const) screen(x, n ? 29.3 : 28.15, x + 0.16, n ? 30.85 : 29.7);
  low(18.4, 32.6, 20.2, 33.4);
  low(25.8, 32.6, 27.6, 33.4);
  island(10.6, 33.2, 13.4, 34.1);
  low(30.6, 32.4, 32.6, 33.1);
  // Un écran derrière la porte du coffre : du couloir, on ne voit pas qui y entre par les côtés.
  screen(21.4, 33.7, 24.6, 33.86);
  // L'entrée.
  screen(12.9, 4.6, 13.06, 7.85);
  screen(32.94, 4.6, 33.1, 7.85);
  low(18.8, 5.4, 20.6, 6);
  low(25.4, 5.4, 27.2, 6);
  // La cible est prise dans une cloison : deux faces, et personne ne voit les deux.
  for (const y of [13.6, 37]) screen(20.5, y - 0.08, 22.38, y + 0.08), screen(23.62, y - 0.08, 25.5, y + 0.08);
  // Le salon central : six passages décalés, aucun en face d'un autre.
  const T = 0.08;
  const wallY = (x: number, ...runs: [number, number][]): void => runs.forEach(([a, c]) => screen(x - T, a, x + T, c));
  const wallX = (y: number, ...runs: [number, number][]): void => runs.forEach(([a, c]) => screen(a, y - T, c, y + T));
  wallY(19, [10.2, 14], [15.6, 18.8], [20.4, 23.4]);
  wallY(27, [13.2, 16.4], [18, 21.5], [23.1, 25.4]);
  wallX(11.2, [19, 20.6], [22.2, 23.8], [25.4, 27]);
  wallX(21.5, [19, 21], [22.6, 25.4]);
  // Autour, un couvert tous les trois mètres, des portes jusqu'au salon.
  island(13.6, 15.8, 14.6, 19.6);
  island(31.4, 15.6, 32.4, 19.4);
  island(24.6, 26, 28.4, 26.9);
  wallX(17.4, [15.8, 18.9]);
  wallX(17.2, [27.1, 30]);
  wallY(15.2, [9.6, 12]);
  wallY(30.6, [22, 24.4]);
  low(16, 11.4, 18.2, 11.9);
  low(15.4, 22.6, 17.8, 23.1);
  low(28, 11.5, 30.2, 12);
  low(28, 23.8, 30, 24.3);
  low(20.6, 25.2, 21.1, 27);
  // Les machines, à l'ouest ; le bar, à l'est.
  for (const y of [12, 16.4, 20.8, 25]) b.box("rangee", 3.6, y - 0.2, 8.6, y + 0.2, 0, 1.3);
  b.box("comptoir", 42.4, 12, 43.2, 24, 0, 1.1).box("comptoir", 43.2, 12, 45.4, 12.7, 0, 1.1);
  b.box("bar", 45.05, 12.7, 45.4, 20.3, 0, 3.2);
  b.box("sofa", 36, 17, 36.9, 19.4, 0, 0.8).box("sofa", 36, 20.4, 36.9, 22.8, 0, 0.8).box("tapis", 38.45, 18.6, 39.55, 20.6, 0, 0.85);
  // L'entrée.
  b.box("comptoir", 14, 2.6, 18, 3.4, 0, 1.1).box("comptoir", 28, 2.6, 32, 3.4, 0, 1.1).box("jardiniere", 22, 3.6, 24, 5, 0, 0.6);
  // Le coffre, derrière sa grille.
  b.box("grille", 17.2, 34.95, 21.4, 35.05, 0, 2.6, { clear: true }).box("grille", 23.6, 34.95, 28.8, 35.05, 0, 2.6, { clear: true });
  b.box("etagere", 4, 34.6, 9, 35.4, 0, 2).box("etagere", 32, 35, 35.6, 36, 0, 1).box("etagere", 38, 33, 39, 37, 0, 1);
  b.box("rideau", 28.9, 37.4, 29.1, 39, 1.02, 2.4);
  // À l'étage : de quoi se cacher et se séparer.
  b.box("cloison", 4, 11.9, 8.4, 12.1, z, z + 2.2).box("cloison", 4, 19.9, 8.4, 20.1, z, z + 2.2).box("cloison", 37.8, 15.9, 42.2, 16.1, z, z + 2.2).box("cloison", 37.8, 22.9, 42.2, 23.1, z, z + 2.2);
  b.box("comptoir", 19, 3.4, 27, 4.2, z, z + 1.1).box("sofa", 20, 29.4, 22.4, 30.3, z, z + 0.8).box("sofa", 25, 29.4, 27.4, 30.3, z, z + 0.8);
  // Îlots de lumière ; des chemins sombres mènent à la cible, aux sorties et au disjoncteur.
  const lamps: Lamp[] = [
    { x: 23, y: 16.4, z: 5.4, r: 6.4, color: 0xffd59a, power: 1.05, zone: 0, mains: true, solid: true },
    { x: 17.2, y: 14.2, z: 3.4, r: 3.6, color: 0xffdca4, power: 0.8, zone: 0, mains: true, solid: false },
    { x: 29.2, y: 20.8, z: 3.4, r: 3.6, color: 0xffdca4, power: 0.8, zone: 0, mains: true, solid: false },
    { x: 17.1, y: 21, z: 3.4, r: 3.5, color: 0xffe2b0, power: 0.75, zone: 0, mains: true, solid: false },
    { x: 29.1, y: 14.8, z: 3.4, r: 3.5, color: 0xffe2b0, power: 0.75, zone: 0, mains: true, solid: false },
    { x: 14.5, y: 26.6, z: 2.9, r: 3.6, color: 0xd9a86c, power: 0.38, zone: 0, mains: false, solid: true },
    { x: 6.4, y: 14.2, z: 2.9, r: 4.8, color: 0xffc878, power: 0.58, zone: 1, mains: true, solid: false },
    { x: 6.4, y: 22.8, z: 2.9, r: 4.8, color: 0xffc878, power: 0.58, zone: 1, mains: true, solid: false },
    { x: 2.4, y: 26.4, z: 2.7, r: 3.4, color: 0xa8d8b0, power: 0.35, zone: 1, mains: false, solid: true },
    { x: 42.8, y: 16.5, z: 2.9, r: 5.2, color: 0xffcf82, power: 0.85, zone: 2, mains: true, solid: false },
    { x: 37.8, y: 19.6, z: 2.9, r: 4.4, color: 0xffd99e, power: 0.6, zone: 2, mains: true, solid: false },
    { x: 43.4, y: 26.2, z: 2.7, r: 3.4, color: 0xa8d8b0, power: 0.35, zone: 2, mains: false, solid: true },
    { x: 6, y: 16, z: 6.2, r: 5.4, color: 0xffd59a, power: 0.62, zone: 3, mains: true, solid: false },
    { x: 40, y: 16, z: 6.2, r: 5.4, color: 0xffd59a, power: 0.62, zone: 3, mains: true, solid: false },
    { x: 23, y: 4, z: 6.2, r: 5.6, color: 0xffe0b2, power: 0.7, zone: 3, mains: true, solid: false },
    { x: 23, y: 29.6, z: 6.2, r: 4.8, color: 0xe6c89e, power: 0.5, zone: 3, mains: true, solid: false },
    { x: 23, y: 4.2, z: 3.1, r: 5.8, color: 0xffe2b5, power: 0.85, zone: 4, mains: true, solid: false },
    { x: 9.4, y: 2.3, z: 2.7, r: 3.6, color: 0xa8d8b0, power: 0.36, zone: 4, mains: false, solid: true },
    { x: 36.8, y: 2.3, z: 2.7, r: 3.6, color: 0xa8d8b0, power: 0.36, zone: 4, mains: false, solid: true },
    { x: 10, y: 29.6, z: 3, r: 4.6, color: 0xd8e2ea, power: 0.48, zone: 5, mains: true, solid: false },
    { x: 36, y: 29.6, z: 3, r: 4.6, color: 0xd8e2ea, power: 0.48, zone: 5, mains: true, solid: false },
    { x: 23, y: 37.4, z: 3, r: 5.2, color: 0xffe4b8, power: 0.95, zone: 5, mains: true, solid: true },
    { x: 8, y: 35.6, z: 2.9, r: 4, color: 0xe6a868, power: 0.38, zone: 5, mains: false, solid: true },
    { x: 42, y: 36.4, z: 2.9, r: 4, color: 0xe6a868, power: 0.38, zone: 5, mains: false, solid: true },
  ];
  return {
    id: "casino", name: "Le casino", w, d, solids: b.solids, gates, event: "jackpot", ceiling: 7.2,
    lamps,
    signs: [
      { x: 23, y: 7.82, z: 3.05, dir: S, w: 4, text: "CASINO" }, { x: 12.17, y: 18, z: 2.7, dir: E, w: 4, text: "MACHINES" }, { x: 33.83, y: 18.2, z: 2.7, dir: W, w: 2.6, text: "BAR" },
      { x: 23, y: 27.83, z: 2.6, dir: S, w: 5, text: "JACKPOT" }, { x: 23, y: 31.17, z: 2.75, dir: N, w: 2.4, text: "COFFRE" }, { x: 43, y: 39.38, z: 2.6, dir: S, w: 3, text: "LIVRAISON" },
    ],
    lanes: [[20, 8, 26, 11], [12.2, 11, 15, 14], [31, 11.5, 33.8, 14.5], [1, 28.6, 45, 30.4], [12.2, 25.6, 20.5, 27.8], [25.5, 8.2, 33.8, 10.6]],
  };
}

export const PLATFORM = 1.1;
/** Premier passage de chaque ligne de portiques : trois de front, tous les 1,60 m. */
export const GATES = [9.9, 41.9] as const;
/** La fosse, et l'emprise de la rame à quai. */
export const TRACK = { y0: 14, y1: 17, x0: 3, x1: 53 } as const;

function metro(b: Builder): Base {
  const w = 56;
  const d = 33;
  const P = PLATFORM;
  // La voûte passe largement au-dessus de la passerelle : on doit pouvoir y sauter, et voir derrière soi.
  const T = 8.4;
  b.box("mur", 0, 0, w, 0.6, 0, T).box("mur", 0, d - 0.6, w, d, 0, T).box("mur", 0, 0.6, 0.6, 14, 0, T).box("mur", 0, 17, 0.6, d - 0.6, 0, T).box("mur", w - 0.6, 0.6, w, 14, 0, T).box("mur", w - 0.6, 17, w, d - 0.6, 0, T);
  b.box("tunnel", 0, 14, 0.6, 17, 0, T).box("tunnel", w - 0.6, 14, w, 17, 0, T);
  // Les quais ; aux deux bouts, une rampe de service remonte de la fosse.
  // Sous le quai sud, un tunnel de service : de la voie jusque derrière les guichets, à plat ventre.
  b.box("quai", 0.6, 0.6, 21.75, 14, 0, P).box("quai", 22.75, 0.6, 53.6, 14, 0, P).box("quai", 21.75, 0.6, 22.75, 1.3, 0, P).box("quai", 21.75, 2.7, 22.75, 14, CRAWL, P).box("quai", 21.75, 1.3, 22.75, 2, 0, 0.55);
  b.box("quai", 53.6, 0.6, w - 0.6, 10.6, 0, P).box("rampe", 53.6, 10.6, w - 0.6, 14, 0, P, { ramp: 4 });
  b.box("quai", 2.4, 17, w - 0.6, d - 0.6, 0, P).box("quai", 0.6, 20.4, 2.4, d - 0.6, 0, P).box("rampe", 0.6, 17, 2.4, 20.4, 0, P, { ramp: 2 });
  // Côté sud : la salle des billets, derrière ses portiques.
  const gates: GateDef[] = [
    { ...grate(22.25, 13.9, "x"), z1: CRAWL }, ...[20.25, 35.25].map((x) => high(x, 6.15)), ...[12.25, 33.25, 49.75].map((x) => high(x, 25.15)), high(40.25, 28.65), high(10.25, 28.65),
  ];
  b.wallX("carrelage", 0.6, w - 0.6, 6.15, P, 4.6, [[9, 14], [19.75, 20.75, CRAWL], [27, 28.8], [34.75, 35.75, CRAWL], [41, 46]], 0.3, 2.8);
  for (const x of GATES) for (let k = 0; k < 3; k++) for (const e of [-1, 1]) b.box("portique", x + k * 1.6 + e * 0.66 - 0.14, 5.55, x + k * 1.6 + e * 0.66 + 0.14, 6.75, P, P + 1.04);
  b.box("kiosque", 18, 1.6, 21.4, 3.8, P, P + 2.5).box("kiosque", 33.6, 1.6, 37, 3.8, P, P + 2.5);
  for (const x of [6, 14.6, 41.4, 50]) b.box("pilier", x - 0.35, 9.4, x + 0.35, 10.1, P, T);
  for (const x of [8, 15, 41, 49]) b.box("pilier", x - 0.35, 20.6, x + 0.35, 21.3, P, T);
  // Côté nord : le quai, un couloir technique, quatre locaux.
  b.wallX("carrelage", 0.6, w - 0.6, 25.15, P, 4.6, [[4.4, 6.4], [11.75, 12.75, CRAWL], [21.6, 23.4], [32.75, 33.75, CRAWL], [46.6, 48.6], [49.25, 50.25, CRAWL]]);
  b.wallX("technique", 0.6, w - 0.6, 28.65, P, 4.6, [[6.8, 8.4], [9.75, 10.75, CRAWL], [19, 20.6], [34.4, 36], [39.75, 40.75, CRAWL], [50, 51.6]]);
  b.wallY("technique", 28.8, d - 0.6, 14, P, 4.6, [[30, 31.6]]).wallY("technique", 28.8, d - 0.6, 28, P, 4.6, [[30, 31.6]]).box("rideau", 27.9, 30, 28.1, 31.6, P + 1.02, P + 2.4).wallY("technique", 28.8, d - 0.6, 42, P, 4.6, [[30, 31.6]]);
  b.box("dalle", 0.6, 25, w - 0.6, d - 0.6, 4.6, 4.8);
  b.box("caisson", 9.4, 31, 12.4, 32.2, P, P + 1.2).box("caisson", 22, 29.6, 25.6, 30.4, P, P + 1.7).box("caisson", 32, 31.2, 33.6, 32.2, P, P + 1.7);
  // Les couverts : cloisons d'affichage et distributeurs dans la salle, abris sur les quais, casiers dans les locaux.
  const screen = (x0: number, y0: number, x1: number, y1: number): void => void b.box("panneau", x0, y0, x1, y1, P, P + 2.1);
  const low = (x0: number, y0: number, x1: number, y1: number): void => void b.box("bac", x0, y0, x1, y1, P, P + 1);
  screen(15, 0.7, 15.16, 3.4);
  screen(24.2, 2.9, 24.36, 5.95);
  screen(31.6, 2.9, 31.76, 5.95);
  screen(39.6, 0.7, 39.76, 3.4);
  low(25.4, 4.9, 26.6, 5.5);
  low(29.4, 4.9, 30.6, 5.5);
  low(47.4, 3, 48, 5);
  low(7, 3, 7.6, 5);
  // La cible, dans une cloison à deux faces, dans la salle comme dans le local technique.
  for (const [x, y] of [[28, 3.2], [37, 30.9]] as const) screen(x - 2.4, y - 0.08, x - 0.62, y + 0.08), screen(x + 0.62, y - 0.08, x + 2.4, y + 0.08);
  for (const x of [10.4, 33.4, 46]) screen(x, 7.6, x + 0.16, 10.4);
  for (const x of [11.4, 26.8, 44.6]) screen(x, 20, x + 0.16, 23);
  low(29.4, 7.2, 31, 7.8);
  low(19, 7.2, 20.6, 7.8);
  low(20, 19.6, 21.6, 20.2);
  low(37.4, 22.6, 39, 23.2);
  // Le couloir technique, en chicane.
  for (const [x, n] of [[9.4, 0], [17, 1], [29.6, 0], [38, 1], [45, 0]] as const) screen(x, n ? 27 : 25.3, x + 0.16, n ? 28.5 : 26.8);
  low(30, 29.4, 31.4, 30);
  // La passerelle : on la prend en long, le long des quais.
  const Z = 5.1;
  b.box("dalle", 26, 9.6, 30, 21.4, 4.9, Z);
  b.box("escalier", 18.6, 9.6, 26, 11.6, P, Z, { ramp: 1 }).box("escalier", 30, 19.4, 37.4, 21.4, P, Z, { ramp: 3 });
  b.rail(26, 11.7, 26, 21.4, Z).rail(30, 9.6, 30, 19.3, Z).rail(26, 9.6, 30, 9.6, Z).rail(26, 21.4, 30, 21.4, Z);
  b.box("banquette", 27.4, 13.6, 28.6, 17.4, Z, Z + 0.55);
  // Éclairage de secours : des rampes froides espacées, une fosse sombre, un couloir presque noir.
  const lamps: Lamp[] = [
    { x: 28.0, y: 2.8, z: 4.4, r: 5.2, color: 0xd8eef8, power: 0.90, zone: 0, mains: true, solid: false },
    { x: 11.5, y: 4.2, z: 4.4, r: 4.4, color: 0xcfe6f2, power: 0.58, zone: 0, mains: true, solid: false },
    { x: 43.5, y: 4.2, z: 4.4, r: 4.4, color: 0xcfe6f2, power: 0.58, zone: 0, mains: true, solid: false },
    { x: 14.0, y: 11.2, z: 4.5, r: 5.0, color: 0xd2eaf5, power: 0.68, zone: 1, mains: true, solid: false },
    { x: 42.0, y: 11.2, z: 4.5, r: 5.0, color: 0xd2eaf5, power: 0.68, zone: 1, mains: true, solid: false },
    { x: 3.5, y: 9.0, z: 3.6, r: 3.6, color: 0x9ce8b4, power: 0.36, zone: 1, mains: false, solid: true },
    { x: 52.6, y: 8.0, z: 3.6, r: 3.6, color: 0x9ce8b4, power: 0.36, zone: 1, mains: false, solid: true },
    { x: 11.0, y: 20.4, z: 4.5, r: 5.0, color: 0xd2eaf5, power: 0.65, zone: 2, mains: true, solid: false },
    { x: 33.0, y: 21.5, z: 4.5, r: 4.8, color: 0xd2eaf5, power: 0.62, zone: 2, mains: true, solid: false },
    { x: 48.5, y: 20.4, z: 4.5, r: 4.8, color: 0xd2eaf5, power: 0.60, zone: 2, mains: true, solid: false },
    { x: 28.0, y: 15.5, z: 7.6, r: 5.4, color: 0xcce4f2, power: 0.65, zone: 3, mains: true, solid: false },
    { x: 3.2, y: 15.5, z: 2.6, r: 4.4, color: 0x58c97e, power: 0.45, zone: 3, mains: false, solid: true },
    { x: 52.8, y: 15.5, z: 2.6, r: 4.4, color: 0xe0584a, power: 0.45, zone: 3, mains: false, solid: true },
    { x: 12.0, y: 26.8, z: 4.2, r: 4.0, color: 0xe6a256, power: 0.36, zone: 4, mains: true, solid: false },
    { x: 42.0, y: 26.8, z: 4.2, r: 4.0, color: 0xe6a256, power: 0.36, zone: 4, mains: true, solid: false },
    { x: 37.0, y: 31.0, z: 4.2, r: 4.8, color: 0xf0be74, power: 0.85, zone: 5, mains: true, solid: false },
    { x: 8.5, y: 30.8, z: 4.2, r: 4.2, color: 0xe0a058, power: 0.40, zone: 5, mains: true, solid: false },
    { x: 50.0, y: 30.8, z: 4.0, r: 3.6, color: 0xd88848, power: 0.32, zone: 5, mains: false, solid: true },
  ];
  return {
    id: "metro", name: "Le métro", w, d, solids: b.solids, gates, event: "rame", ceiling: T,
    lamps,
    signs: [
      { x: 28, y: 6.33, z: 4.1, dir: N, w: 5, text: "TERMINUS" }, { x: 11.5, y: 5.98, z: 4.25, dir: S, w: 4, text: "QUAI A" }, { x: 43.5, y: 5.98, z: 4.25, dir: S, w: 4, text: "QUAI B" },
      { x: 14, y: 24.98, z: 3.8, dir: S, w: 4.6, text: "DERNIÈRE RAME" }, { x: 40, y: 24.98, z: 3.8, dir: S, w: 3.6, text: "SORTIE" }, { x: 19.7, y: 3.82, z: 3.2, dir: N, w: 2.6, text: "PRESSE" }, { x: 35.3, y: 3.82, z: 3.2, dir: N, w: 2.6, text: "CAFÉ" },
    ],
    lanes: [[1, 12.6, 55, 14], [1, 17, 55, 18.4], [9, 4, 14, 9], [41, 4, 46, 9], [1, 26.2, 55, 27.6], [16, 9.4, 27, 12], [29, 19, 39.5, 21.8]],
  };
}

/** Les voitures de la rame à quai : creuses, portes ouvertes des deux côtés. */
export function train(): Solid[] {
  const b = new Builder();
  const P = PLATFORM;
  for (let k = 0; k < 3; k++) {
    const x = TRACK.x0 + 1 + k * 16;
    const x1 = x + 15.96;
    b.box("wagon", x, 14.2, x1, 16.8, 0.5, P).box("wagon", x, 14.2, x1, 16.8, P + 2.15, P + 2.6);
    for (const y of [14.2, 16.7]) {
      let at = x;
      for (const door of [2.95, 7.15, 11.35]) {
        b.box("wagon", at, y, x + door, y + 0.1, P, P + 0.9).box("vitre", at, y, x + door, y + 0.1, P + 0.9, P + 1.9, { clear: true }).box("wagon", at, y, x + door, y + 0.1, P + 1.9, P + 2.15);
        at = x + door + 1.7;
      }
      b.box("wagon", at, y, x1, y + 0.1, P, P + 2.15);
    }
  }
  return b.solids;
}

const made = new Map<string, { def: MapDef; nav: Nav | null }>();
const keyOf = (id: MapId, small: boolean): string => `${id}${small ? ":p" : ""}`;
export const MAP_IDS: readonly MapId[] = ["rue", "casino", "metro"];
const at = (x: number, y: number, dir: number, z = 0): Spot => ({ x, y, z, dir });
const way = (x: number, y: number, dir: number, name: string, r = 1.4, z = 0): Exit => ({ x, y, z, dir, r, name });

/** Zones d'éclairage. La première qui contient une lampe la prend ; les étages d'abord. */
const ZONES: Record<MapId, Zone[]> = {
  rue: [
    { name: "grande rue", box: [0, 4, 48, 13, 0, 9], switches: [[13.4, 4.02, N]] },
    { name: "galerie", box: [14, 0, 34, 4, 0, 3.4], switches: [[15.0, 1.82, N]] },
    { name: "boutiques ouest", box: [3, 13, 24.5, 23, 0, 3.4], switches: [[11.6, 13.32, N]] },
    { name: "boutiques est", box: [24.5, 13, 48, 23, 0, 9], switches: [[33.6, 13.32, N]] },
    { name: "ruelle", box: [0, 23, 48, 27.7, 0, 9], switches: [[15.2, 23.02, N]] },
    { name: "cours", box: [0, 27.7, 48, 34, 0, 9], switches: [[19.1, 27.82, N]] },
  ],
  casino: [
    { name: "salle", box: [12, 8, 34, 28, 0, 6], switches: [[12.16, 14.8, E]] },
    { name: "machines", box: [0, 8, 12, 28, 0, 3.5], switches: [[11.84, 14.8, W]] },
    { name: "bar", box: [34, 8, 46, 28, 0, 3.5], switches: [[34.16, 15.1, E]] },
    { name: "balcon", box: [0, 0, 46, 31, 3.6, 9], switches: [[13.2, 30.94, S, 3.6]] },
    { name: "entrée", box: [0, 0, 46, 8, 0, 3.5], switches: [[19.4, 7.84, S]] },
    { name: "coulisses", box: [0, 28, 46, 40, 0, 3.5], switches: [[21.4, 30.84, S]] },
  ],
  metro: [
    { name: "guichets", box: [0, 0, 56, 6.1, 0, 9], switches: [[26.4, 5.98, S]] },
    { name: "quai sud", box: [0, 6.1, 56, 14, 0, 5], switches: [[26.4, 6.32, N]] },
    { name: "quai nord", box: [0, 17, 56, 25.1, 0, 5], switches: [[24.0, 24.98, S]] },
    { name: "voie", box: [0, 9, 56, 22, 0, 9], switches: [[18.0, 6.32, N]] },
    { name: "couloir de service", box: [0, 25.1, 56, 28.6, 0, 6], switches: [[24.0, 25.32, N]] },
    { name: "locaux", box: [0, 28.6, 56, 33, 0, 6], switches: [[33.8, 28.48, S]] },
  ],
};

/** Cible, sorties, départs et rondes de chaque lieu, en petite et en grande zone. */
const PLANS: Record<MapId, { petite: Plan; grande: Plan; breaker: Spot }> = {
  rue: {
    breaker: at(9.6, 23.02, N),
    petite: {
      target: { ...at(7.4, 20.2, S), two: true },
      where: "dans la bijouterie",
      exits: [way(20.6, 31.8, S, "dans la cour"), way(24.2, 3, N, "sous la galerie")],
      thieves: [at(21.4, 29.4, S), at(24.75, 12.25, W), at(22.25, 26.25, W), at(22.75, 4.25, N)],
      guards: [at(7.6, 15.2, N), at(3, 9, E), at(5, 25.4, E)],
      patrols: [[[3.4, 12.2], [22, 12.2], [13.2, 12.4], [13.2, 25.6], [22, 25.6], [3.4, 25.6], [13.2, 25.4]]],
      // Un chantier barre la rue, la ruelle et la cour à l'est.
      shut: (b) => b.box("grille", 25.95, 1.8, 26.05, 13, 0, 2.6, { clear: true }).box("grille", 25.95, 23, 26.05, 27.5, 0, 2.6, { clear: true }).box("rideau", 23.1, 29.6, 23.3, 31.6, 0, 2.6),
    },
    grande: {
      target: { ...at(7.4, 20.2, S), two: true },
      where: "dans la bijouterie",
      exits: [way(44.8, 29, S, "au fourgon", 1.8), way(31.4, 2.8, N, "sous la galerie")],
      thieves: [at(40.75, 26.75, W), at(46, 26.6, W), at(44.6, 9, W), at(46, 14.5, S)],
      guards: [at(7.6, 15.2, N), at(3, 9, E), at(5, 25.4, E)],
      patrols: [[[13.2, 12.2], [35, 12.2], [34.9, 25.6], [13.2, 25.6]], [[9, 28.8], [21, 30.6], [26, 30.4], [40.6, 28.8]]],
    },
  },
  casino: {
    breaker: at(34.17, 26.6, E),
    petite: {
      target: { ...at(23, 13.6, S), two: true },
      where: "au salon central, sous l'enseigne CAISSE",
      exits: [way(1.9, 26.4, E, "côté machines"), way(44, 26.2, W, "côté bar")],
      thieves: [at(3, 9.6, E), at(10.6, 9.4, S), at(43.4, 10, W), at(36, 9.6, W)],
      guards: [at(20, 22, S), at(26, 22, S), at(23, 10, N)],
      patrols: [[[13.6, 12.6], [13.6, 22.6], [23, 26.4], [32.4, 23], [32.6, 13.4], [23, 9.6]]],
      shut: (b) => {
        for (const [x0, x1] of [[4, 6.5], [20, 26], [39.5, 42]] as const) b.box("rideau", x0, 7.9, x1, 8.1, 0, 2.8);
        for (const [x0, x1] of [[5, 6.6], [13, 14.6], [31.4, 33], [40, 41.6]] as const) b.box("rideau", x0, 27.9, x1, 28.1, 0, 2.4);
      },
    },
    grande: {
      target: { ...at(23, 37, S), two: true },
      where: "dans le coffre, derrière la grande salle",
      exits: [way(9.4, 1.9, N, "dans le hall, côté machines"), way(36.8, 1.9, N, "dans le hall, côté bar")],
      thieves: [at(10.4, 5, N), at(36, 5, N), at(5, 4.6, E), at(41, 4.6, W)],
      guards: [at(23, 33.2, S), at(12, 33, E), at(34, 32.6, W)],
      patrols: [[[3, 29.6], [23, 29.6], [43, 29.6], [23, 29.4]], [[13.6, 12.6], [13.6, 22.6], [23, 26.4], [32.4, 23], [32.6, 13.4], [23, 9.6]]],
    },
  },
  metro: {
    breaker: at(20, 24.98, S, PLATFORM),
    petite: {
      target: { ...at(28, 3.2, N, PLATFORM), two: true },
      where: "à la consigne, dans la salle des billets",
      exits: [way(3, 9, E, "au bout du quai, côté ouest", 1.4, PLATFORM), way(53.2, 8, W, "au bout du quai, côté est", 1.4, PLATFORM)],
      thieves: [at(24, 23, W, PLATFORM), at(6.4, 11.6, E, PLATFORM), at(49.4, 11.6, W, PLATFORM), at(43, 19, W, PLATFORM)],
      guards: [at(24, 4.4, N, PLATFORM), at(32.4, 4.6, N, PLATFORM), at(23.25, 8.25, N, PLATFORM)],
      patrols: [[[8, 8.2], [28, 8], [48, 8.2], [28, 12.6]]],
      // Le couloir de service est fermé.
      shut: (b) => {
        for (const [x0, x1] of [[4.4, 6.4], [21.6, 23.4], [46.6, 48.6]] as const) b.box("rideau", x0, 25.05, x1, 25.25, PLATFORM, 4.6);
      },
    },
    grande: {
      target: { ...at(37, 30.9, S, PLATFORM), two: true },
      where: "à la consigne, dans les locaux du fond",
      exits: [way(3, 9, E, "au bout du quai, côté ouest", 1.4, PLATFORM), way(53.2, 8, W, "au bout du quai, côté est", 1.4, PLATFORM)],
      thieves: [at(24, 4.4, N, PLATFORM), at(32.75, 4.25, N, PLATFORM), at(9.25, 1.75, N, PLATFORM), at(45.75, 1.75, N, PLATFORM)],
      guards: [at(38, 26.8, W, PLATFORM), at(22, 26.8, E, PLATFORM), at(33, 30, E, PLATFORM)],
      patrols: [[[4, 26.8], [28, 26.8], [53, 26.8], [28, 26.6]], [[5, 12], [27.6, 13], [50, 12], [27.6, 12.8]]],
    },
  },
};

export function mapDef(id: MapId, small = false): MapDef {
  const b = new Builder();
  const base = id === "rue" ? rue(b) : id === "casino" ? casino(b) : metro(b);
  const { shut, ...plan } = PLANS[id][small ? "petite" : "grande"];
  shut?.(b);
  // La vitrine de la cible : 1,20 × 0,60 m, la largeur en travers de sa direction.
  const l = plan.target;
  const along = Math.abs(Math.cos(l.dir)) > 0.5;
  b.solids.push({ x: l.x, y: l.y, hw: along ? 0.3 : 0.6, hd: along ? 0.6 : 0.3, z0: l.z, z1: l.z + 1.1, look: "vitrine" });
  // À deux faces, un panneau la surmonte : d'un côté, on ne voit pas les mains qui se servent de l'autre.
  if (l.two) b.solids.push({ x: l.x, y: l.y, hw: along ? 0.08 : 0.66, hd: along ? 0.66 : 0.08, z0: l.z + 1.12, z1: l.z + 2.1, look: id === "metro" ? "panneau" : "paravent" });
  const zones = ZONES[id];
  const switches = zones.flatMap((q, zone) => (q.switches ?? []).map(([x, y, dir, floor]) => ({ x, y, z: floor ?? (id === "metro" ? PLATFORM : 0), dir, zone })));
  // Une enseigne au-dessus de la cible, de chaque côté : elle dépasse des cloisons, on la voit de loin.
  const signs = [...base.signs, ...[0, Math.PI].map((turn): Sign => ({ x: l.x + Math.cos(l.dir + turn) * 0.1, y: l.y + Math.sin(l.dir + turn) * 0.1, z: l.z + 2.42, dir: l.dir + turn, w: 2.2, text: { rue: "COLLIER", casino: "CAISSE", metro: "CONSIGNE" }[id] }))];
  return { ...base, ...plan, signs, breaker: PLANS[id].breaker, zones, switches, small };
}
/** Où se tenir pour vider une vitrine. */
export const before = (l: Spot): Spot => ({ ...l, x: l.x + Math.cos(l.dir) * 0.85, y: l.y + Math.sin(l.dir) * 0.85 });

/** La map et ses chemins, calculés une fois par processus. L'espace est propre à chaque partie (la rame y entre). */
export function loadMap(id: MapId, small = false): { def: MapDef; space: Space; readonly nav: Nav } {
  let m = made.get(keyOf(id, small));
  if (!m) made.set(keyOf(id, small), (m = { def: mapDef(id, small), nav: null }));
  const own = m;
  const { def } = own;
  return {
    def,
    space: new Space(def.w, def.d, def.solids),
    // Seuls les robots marchent par ces chemins : le navigateur d'un joueur ne les calcule jamais.
    get nav() {
      return (own.nav ??= new Nav(new Space(def.w, def.d, def.solids), def.guards[0]!));
    },
  };
}

/** La lumière d'un lieu, partagée par toutes ses parties : elle ne dépend que des murs. */
const fields = new WeakMap<MapDef, LightField>();
export function fieldOf(def: MapDef): LightField {
  let f = fields.get(def);
  if (!f) fields.set(def, (f = new LightField(def, new Space(def.w, def.d, def.solids))));
  return f;
}

/**
 * Ce qui a sa place dans chaque pièce ; la première qui contient l'endroit décide, les étages d'abord. Un voleur
 * déguisé doit pouvoir s'y fondre, et un vigile y remarquer ce qui n'a rien à y faire.
 */
type Room = [box: [x0: number, y0: number, x1: number, y1: number, z0?: number], ...kinds: string[]];
export const ROOMS: Record<MapId, Room[]> = {
  rue: [
    [[25, 13, 34.5, 23, 3], "plante", "tabouret", "enceinte", "caisse", "poubelle"],
    [[3, 13, 12, 23], "plante", "tabouret", "carton", "poubelle", "extincteur"],
    [[14.5, 13, 23, 23], "enceinte", "carton", "tabouret", "plante", "extincteur"],
    [[25.5, 13, 34, 23], "frigo", "tabouret", "boissons", "plante", "enceinte", "poubelle"],
    [[36, 13, 45, 23], "carton", "caisse", "enceinte", "frigo", "tabouret", "scooter"],
    [[14, 0, 34, 4], "plante", "banc", "poubelle", "chevalet", "boissons"],
    [[0, 0, 48, 13], "borne", "banc", "poubelle", "scooter", "chevalet", "plante", "cone"],
    [[0, 13, 48, 27.7], "poubelle", "carton", "caisse", "cone", "scooter"],
    [[0, 27.7, 48, 34], "caisse", "carton", "cone", "poubelle", "scooter"],
  ],
  casino: [
    [[0, 0, 46, 40, 3], "vase", "statue", "plante", "chaise", "poteau", "banc"],
    [[12, 8, 34, 28], "chaise", "poteau", "statue", "plante", "vase", "chariot", "poubelle"],
    [[0, 8, 12, 28], "machine", "tabouret", "poubelle", "plante", "extincteur", "boissons"],
    [[34, 8, 46, 28], "tabouret", "chaise", "chariot", "vase", "plante", "poubelle"],
    [[0, 0, 46, 8], "poteau", "plante", "statue", "banc", "vase", "poubelle"],
    [[0, 28, 46, 31], "chariot", "carton", "extincteur", "caisse", "poubelle", "boissons"],
    [[17, 31, 29, 40], "coffre", "caisse", "carton", "chariot"],
    [[0, 31, 46, 40], "caisse", "carton", "coffre", "chariot", "machine", "chaise", "extincteur"],
  ],
  metro: [
    [[0, 0, 56, 33, 4], "banc", "poubelle", "valise"],
    [[0, 0, 56, 6.1], "billets", "plan", "boissons", "poubelle", "plante", "valise", "banc"],
    [[0, 6.1, 56, 25.1], "banc", "poubelle", "plan", "boissons", "valise", "extincteur", "menage"],
    [[0, 25.1, 56, 28.6], "menage", "extincteur", "armoire", "cone", "carton", "caisse"],
    [[0, 28.6, 56, 33], "armoire", "caisse", "carton", "cone", "menage", "extincteur"],
  ],
};
/** Objets de la pièce où se trouve ce point. */
export function roomKinds(id: MapId, x: number, y: number, z: number): readonly number[] {
  let i = ROOMS[id].findIndex(([[x0, y0, x1, y1, z0 = -9]]) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0);
  if (i < 0) i = ROOMS[id].length - 1;
  return (kindsIn[id] ??= ROOMS[id].map(([, ...names]) => names.map((n) => PROPS.findIndex((p) => p.id === n))))[i]!;
}
const kindsIn: Partial<Record<MapId, number[][]>> = {};
/** Ce qui se range par deux ou trois, et ce qui peut se trouver au milieu d'une pièce. Le reste est seul, contre un mur. */
const ROWS = new Set(["chaise", "poteau", "carton", "caisse", "cone", "tabouret", "machine", "valise"]);
const LOOSE = new Set(["chaise", "poteau", "carton", "caisse", "cone", "tabouret", "valise"]);
/** Un feuillage dépasse de son pot : on l'écarte du mur. */
const LEAVES = 0.16;

/** Combien d'objets par map : assez pour s'y perdre, pas au point de gêner la course. */
export const DECOR = 84;

const NINE = [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 0], [0, 1], [0, -1], [1, 0], [-1, 0]] as const;
const laned = (def: MapDef, x: number, y: number): boolean => def.lanes.some(([x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1);

interface Stage {
  def: MapDef;
  space: Space;
  nav: Nav;
  /** Nœuds d'où l'on revient, et ceux où un objet peut se poser. */
  reach: Uint8Array;
  spots: number[];
}
const stages = new Map<string, Stage>();
/** Ce que le mobilier doit savoir d'une map, calculé une fois. */
function stage(id: MapId, small: boolean): Stage {
  let s = stages.get(keyOf(id, small));
  if (!s) {
    const { def, space, nav } = loadMap(id, small);
    const from = def.guards[0]!;
    const pits = (z: number, y: number): boolean => id === "metro" && z < 0.9 && y > TRACK.y0 - 0.5 && y < TRACK.y1 + 0.5;
    const spots = nav.open.filter((i) => {
      const n = nav.nodes[i]!;
      return !pits(n.z, n.y) && !(id === "metro" && n.y > 9.8 && n.y < 21.2 && n.z > 4) && !laned(def, n.x, n.y);
    });
    stages.set(keyOf(id, small), (s = { def, space, nav, reach: nav.reach(nav.at(from.x, from.y, from.z)), spots }));
  }
  return s;
}
/** Prépare chemins et lumière des trois maps d'avance : la première partie ne doit pas faire attendre les autres. */
export const warmMaps = (): void => MAP_IDS.forEach((id) => [false, true].forEach((small) => bakeField(stage(id, small).def)));

/**
 * Meuble la map : des objets par petits groupes semblables, surtout contre les murs, jamais dans un passage.
 * Une même graine donne le même décor ; seul le serveur la connaît.
 */
export function dress(id: MapId, small: boolean, rng: Rng, count = DECOR): Thing[] {
  const { def, space, nav, reach, spots } = stage(id, small);
  const out: Thing[] = [];
  const inLane = (x: number, y: number): boolean => laned(def, x, y);
  const clear = (t: Thing): boolean => {
    const r = PROPS[t.k]!.round ? PROPS[t.k]!.hw : Math.max(PROPS[t.k]!.hw, PROPS[t.k]!.hd);
    const slim = Math.min(PROPS[t.k]!.hw, PROPS[t.k]!.hd);
    let ok = true;
    const c = Math.cos(t.dir);
    const q = Math.sin(t.dir);
    space.near(t.x, t.y, r + 0.1, (s) => {
      if (!ok || s.z0 >= t.z + PROPS[t.k]!.h || s.z1 <= t.z + 0.05) return;
      // Neuf points suffisent : les objets sont petits devant les murs.
      for (const [f, l] of NINE) {
        const x = t.x + f * PROPS[t.k]!.hd * c - l * PROPS[t.k]!.hw * q;
        const y = t.y + f * PROPS[t.k]!.hd * q + l * PROPS[t.k]!.hw * c;
        if (Math.abs(x - s.x) < s.hw + 0.02 && Math.abs(y - s.y) < s.hd + 0.02) ok = false;
      }
    });
    if (!ok) return false;
    if (out.some((o) => Math.abs(o.z - t.z) < 2 && Math.hypot(o.x - t.x, o.y - t.y) < r + 1.4 && (thingGap(o, t.x, t.y) < slim + 0.18 || thingGap(t, o.x, o.y) < Math.min(PROPS[o.k]!.hw, PROPS[o.k]!.hd) + 0.18))) return false;
    for (const s of [...def.thieves, ...def.guards]) if (Math.hypot(s.x - t.x, s.y - t.y) < r + 0.9 && Math.abs(s.z - t.z) < 1) return false;
    for (const s of [def.target, def.breaker]) if (Math.hypot(s.x - t.x, s.y - t.y) < r + 1.5 && Math.abs(s.z - t.z) < 1) return false;
    return def.exits.every((e) => Math.hypot(e.x - t.x, e.y - t.y) > e.r + r || Math.abs(e.z - t.z) > 1);
  };
  const used = new Map<number, number>();
  for (let guard = 0; out.length < count && guard < count * 40; guard++) {
    const n = nav.nodes[rng.pick(spots)]!;
    // Parmi ceux de la pièce, les plus rares d'abord ; les gros un peu moins.
    const pool = roomKinds(id, n.x, n.y, n.z);
    const k = pool[rng.weighted(pool.map((q) => (PROPS[q]!.size === 3 ? 0.7 : 1) / (1 + (used.get(q) ?? 0)) ** 1.6))]!;
    const name = PROPS[k]!.id;
    const wall = !LOOSE.has(name) || rng.chance(0.78);
    const off = PROPS[k]!.hd + (name === "plante" ? LEAVES : 0.06);
    if (wall ? n.room > 0.75 : n.room < 1.25) continue;
    // Dos au mur le plus proche.
    let dir = rng.int(4) * (Math.PI / 2);
    let x = n.x;
    let y = n.y;
    if (wall) {
      let best = 9;
      for (let a = 0; a < 4; a++) {
        const gap = space.ray(n.x, n.y, n.z + 0.3, n.x + Math.cos(a * N) * 3, n.y + Math.sin(a * N) * 3, n.z + 0.3, false);
        if (gap < best) (best = gap), (dir = a * N + Math.PI), (x = n.x + Math.cos(a * N) * (gap - off)), (y = n.y + Math.sin(a * N) * (gap - off));
      }
    }
    const group = !ROWS.has(name) ? 1 : PROPS[k]!.size === 3 ? 1 + rng.int(2) : 1 + rng.int(3);
    for (let g = 0; g < group && out.length < count; g++) {
      const side = (g % 2 ? -1 : 1) * Math.ceil(g / 2) * (PROPS[k]!.hw * 2 + 0.25);
      const t: Thing = { k, x: x - Math.sin(dir) * side, y: y + Math.cos(dir) * side, z: n.z, dir: dir + (PROPS[k]!.size === 3 ? 0 : rng.range(-0.12, 0.12)) };
      const at = nav.at(t.x, t.y, t.z);
      if (at < 0 || !reach[at] || Math.abs(nav.nodes[at]!.z - t.z) > 0.05 || inLane(t.x, t.y) || !roomKinds(id, t.x, t.y, t.z).includes(k) || !clear(t)) continue;
      out.push(t);
      used.set(k, (used.get(k) ?? 0) + 1);
    }
  }
  return out;
}
export { pushFromThing };
