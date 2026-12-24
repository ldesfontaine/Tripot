import type { GateDef } from "./gates.js";
import { PROPS, type MapId } from "./props.js";
import { Rng } from "./rng.js";
import { LightField, bakeField } from "./light.js";
import { DOOR, OUTSIDE, openOutside } from "./outside.js";
import { roomOf, type RoomBox } from "./rooms.js";
import { classesOf } from "./classes.js";
import { RYTHME } from "./rythme.js";
import { LADDER, Nav, Space, pushFromThing, thingGap, type Ladder, type Solid, type Thing } from "./space.js";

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

/** Une vitrine de la réserve : toujours là, vide ou pleine selon la manche. */
export interface Place extends Spot {
  /** Son enseigne : le mot qui la désigne partout. */
  sign: string;
  /** « au VESTIAIRE », et « du VESTIAIRE ». */
  to: string;
  of: string;
  /** Où elle est, dit en quelques mots : il n'y a pas de flèche. */
  room: string;
}

export interface Exit extends Spot {
  r: number;
  /** Par où l'on sort ; le mot en capitales est écrit sur place : « par la GALERIE ». */
  name: string;
}
export type P2 = readonly [x: number, y: number];
/** Ce qui change entre la petite et la grande zone. */
interface Plan extends Pick<MapDef, "pool" | "exits"> {
  shut?: (b: Builder) => void;
  /** Le fond du lieu est condamné à partir de cet `y` : plus aucune bouche n'y mène. */
  sealed?: number;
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
  /** Lampe d'une vitrine : ne s'allume que si un objet y est en jeu. */
  place?: number;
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
type Base = Omit<MapDef, keyof Plan | "byways" | "target" | "breaker" | "small" | "zones" | "switches" | "out" | "thieves" | "backs" | "entries" | "guards">;

export interface Sign {
  x: number;
  y: number;
  z: number;
  /** Direction vers laquelle l'enseigne regarde. */
  dir: number;
  w: number;
  text: string;
  /** Celle d'une vitrine : elle ne s'allume que si un objet y est en jeu. */
  place?: number;
  /** Elle brille avec cette lampe. */
  lamp?: number;
}

/** La lampe à soi d'un lieu : tout le monde la connaît, et elle a sa règle. */
export interface Own {
  /** `enseigne` : un jeton l'éteint un moment. `phares` : là où est la rame, il fait clair. `lustre` : lâché du balcon, il tombe une fois. */
  kind: "enseigne" | "phares" | "lustre";
  /** Le panneau à viser, et ses demi-tailles ; sans objet pour les phares. Le lustre : d'où il tombe. */
  x: number;
  y: number;
  z: number;
  hw: number;
  hh: number;
  /** Ses lampes, par leur indice. */
  lamps: readonly number[];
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
  /** Une par trou de plancher. */
  ladders: Ladder[];
  /** Petite zone, à deux ou trois joueurs : mêmes murs, des accès fermés, cible et sorties plus proches. */
  small: boolean;
  /** Dehors compris : du premier au dernier pas possible. `w` et `d` restent les murs du lieu. */
  out: RoomBox;
  /** Départ des voleurs, au bout de la rue ; `backs`, où ils reviennent, au pied du mur. */
  thieves: Spot[];
  backs: Spot[];
  /** Les portes par où ils entrent, toutes dans `gates` aussi. */
  entries: GateDef[];
  /** D'où partent les vigiles, au choix. */
  guards: Spot[];
  /** Les vitrines où un objet peut se trouver ; la manche en tire quelques-unes. */
  pool: Place[];
  /** La première, au cœur du lieu. */
  target: Spot;
  /** Tableau électrique : un voleur coupe la lumière, un vigile la rétablit. */
  breaker: Spot;
  /** Les trois sorties, connues de tous ; les voleurs ouvrent celle qu'ils veulent (exits.ts). */
  exits: readonly [Exit, Exit, Exit];
  /** L'indice d'une lampe est son identifiant. */
  lamps: Lamp[];
  zones: Zone[];
  switches: Switch[];
  signs: Sign[];
  event: EventId;
  own?: Own;
  /** Galeries et gaines où l'on rampe, par tronçons droits : de quoi les habiller, et les dessiner sur un plan. */
  ducts?: readonly Rect[];
  /** Par où le lieu se passe à sa façon : toits, galeries. Un robot en fait son détour. */
  byways: readonly P3[];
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
type P3 = Pick<Spot, "x" | "y" | "z">;
type Rect = readonly [x0: number, y0: number, x1: number, y1: number];
/** Passage dans un mur : début, fin, hauteur. À `CRAWL`, on n'y passe qu'à plat ventre. */
type Gap = [from: number, to: number, h?: number];
export const CRAWL = 1.02;
/** La même, au niveau du quai du métro. */
const high = (x: number, y: number): GateDef => ({ kind: "grille", x, y, z0: 1.1, z1: 1.1 + CRAWL, w: 1, along: "x" });
const grate = (x: number, y: number, along: "x" | "y"): GateDef => ({ kind: "grille", x, y, z0: 0, z1: CRAWL, w: 1, along });

/** Atelier : pose des boîtes par leurs coins, et des murs percés. */
class Builder {
  readonly solids: Solid[] = [];
  /** Un plancher ne se perce pas sans son échelle. */
  readonly ladders: Ladder[] = [];
  readonly traps: GateDef[] = [];
  box(look: string, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, o: { ramp?: 1 | 2 | 3 | 4; clear?: boolean | "verre" } = {}): this {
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
  /** Une échelle fixée au bord d'un plancher, du sol à `z1`. `x`, `y` : le milieu de ce bord ; `dir` : vers où regarde celui qui y monte. */
  ladder(x: number, y: number, z1: number, dir: number): this {
    const [c, s] = [Math.round(Math.cos(dir)), Math.round(Math.sin(dir))];
    this.ladders.push({ x: x - c * LADDER.edge, y: y - s * LADDER.edge, z0: 0, z1, dir });
    // Ses montants arrêtent le corps, pas le regard.
    const [x0, x1, y0, y1] = c ? [-0.005 * c, 0.045 * c, -0.25, 0.25] : [-0.25, 0.25, -0.005 * s, 0.045 * s];
    return this.box("echelle", x + Math.min(x0, x1), y + Math.min(y0, y1), x + Math.max(x0, x1), y + Math.max(y0, y1), 0, z1, { clear: true });
  }
  /** Un plancher percé d'un trou carré, l'échelle qui va avec, fixée au bord est ou ouest, et la trappe qui le ferme. */
  slab(look: string, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, [a, b, c, d]: readonly [number, number, number, number], side: "est" | "ouest"): this {
    const y = (b + d) / 2;
    this.ladder(side === "est" ? c : a, y, z1, side === "est" ? E : W);
    this.traps.push({ kind: "trappe", x: (a + c) / 2, y, z0: z1 - 0.1, z1, w: c - a, along: "x", dir: side === "est" ? E : W });
    return this.box(look, x0, y0, a, y1, z0, z1).box(look, c, y0, x1, y1, z0, z1).box(look, a, y0, c, b, z0, z1).box(look, a, d, c, y1, z0, z1);
  }
  /** Une trappe de visite : un trou carré de 1,20 m autour de ce point, son échelle au bord que montre `dir`, son couvercle. Rend le trou. */
  hatch(x: number, y: number, z1: number, dir: number): Rect {
    const [c, s] = [Math.round(Math.cos(dir)), Math.round(Math.sin(dir))];
    this.ladder(x + c * 0.6, y + s * 0.6, z1, dir);
    this.traps.push({ kind: "trappe", x, y, z0: z1 - 0.1, z1, w: 1.2, along: "x", dir });
    return [x - 0.6, y - 0.6, x + 0.6, y + 0.6];
  }
  /** Un sol épais, creusé de galeries où l'on rampe et percé de trous. Le tout en aussi peu de boîtes que possible. */
  deck(look: string, x0: number, y0: number, x1: number, y1: number, top: number, under: readonly Rect[], holes: readonly Rect[]): this {
    const cuts = (a: number, b: number, k: 0 | 1): number[] => [...new Set([a, b, ...[...under, ...holes].flatMap((r) => [r[k], r[k + 2]!]).filter((v) => v > a && v < b)])].sort((p, q) => p - q);
    const [xs, ys] = [cuts(x0, x1, 0), cuts(y0, y1, 1)];
    const within = (l: readonly Rect[], x: number, y: number): boolean => l.some((r) => x > r[0] && x < r[2] && y > r[1] && y < r[3]);
    const cell = ys.slice(1).map((yb, j) => xs.slice(1).map((xb, i) => { const [x, y] = [(xb + xs[i]!) / 2, (yb + ys[j]!) / 2]; return within(holes, x, y) ? 2 : within(under, x, y) ? 1 : 0; }));
    const done = cell.map((r) => r.map((k) => k === 2));
    cell.forEach((row, j) => row.forEach((k, i) => {
      if (done[j]![i]) return;
      let i1 = i;
      while (i1 + 1 < row.length && row[i1 + 1] === k && !done[j]![i1 + 1]) i1++;
      const span = (r: number): boolean => cell[r]!.slice(i, i1 + 1).every((q, n) => q === k && !done[r]![i + n]);
      let j1 = j;
      while (j1 + 1 < cell.length && span(j1 + 1)) j1++;
      for (let r = j; r <= j1; r++) done[r]!.fill(true, i, i1 + 1);
      this.box(look, xs[i]!, ys[j]!, xs[i1 + 1]!, ys[j1 + 1]!, k ? CRAWL : 0, top);
    }));
    return this;
  }
  /** Une gaine de tôle posée contre un mur, qu'on suit à plat ventre et sur laquelle on monte. `r` : l'intérieur ; `skin` : ses côtés à fermer, percés. */
  gaine(r: Rect, skin: Partial<Record<"n" | "s" | "e" | "w", readonly (readonly [number, number])[]>>): this {
    const [x0, y0, x1, y1] = r;
    const t = 0.1;
    this.box("gaine", x0 - ("w" in skin ? t : 0), y0 - ("s" in skin ? t : 0), x1 + ("e" in skin ? t : 0), y1 + ("n" in skin ? t : 0), CRAWL, CRAWL + 0.1);
    for (const [side, holes] of Object.entries(skin)) {
      const along = side === "n" || side === "s";
      let at = along ? x0 : y0;
      for (const [a, b] of [...holes, [along ? x1 : y1, along ? x1 : y1] as const]) {
        if (a > at) along ? this.box("gaine", at, side === "n" ? y1 : y0 - t, a, side === "n" ? y1 + t : y0, 0, CRAWL) : this.box("gaine", side === "e" ? x1 : x0 - t, at, side === "e" ? x1 + t : x0, a, 0, CRAWL);
        at = b;
      }
    }
    return this;
  }
  rail(x0: number, y0: number, x1: number, y1: number, z: number): this {
    return this.box("rail", Math.min(x0, x1) - 0.04, Math.min(y0, y1) - 0.04, Math.max(x0, x1) + 0.04, Math.max(y0, y1) + 0.04, z, z + 0.9, { clear: true });
  }
}

/** Lampadaires de la rue. */
export const POSTS = [[13.4, 6.4], [21, 10.6], [27.4, 6], [34.6, 6.4]] as const;

/** L'enseigne sur le toit de DISQUES : un panneau debout, et la lampe au-dessus de lui. */
const BOARD = { x: 18.6, y: 13.42, z: 4.8, hw: 3, hh: 0.8 } as const;

/** Les trous des toits, boutique par boutique. */
const HATCHES: readonly (readonly [number, number, number, number] | null)[] = [[9.4, 21, 10.6, 22.2], null, [28.7, 19, 29.9, 20.2], [43, 18.6, 44.2, 19.8]];

/** En petite zone, le chantier barre la rue après DISQUES et la ruelle après le BAR : la terrasse du BAR reste hors jeu. */
function rue(b: Builder, small: boolean): Base {
  const w = 48;
  const d = 34;
  b.box("facade", 0, 0, 0.6, 4, 0, 6.5).box("facade", 0.6, 0, 14, 4, 3.3, 6.5).box("facade", 34, 0, w, 4, 0, 6.5).box("facade", 14, 0, 34, 1.8, 0, 6.5).box("facade", 14, 1.8, 34, 4, 3.3, 6.5);
  // Le hall de l'hôtel : une porte à chaque bout de la rue, une sur la galerie, et une cloison entre la réception et le salon.
  b.box("hotel", 0.6, 0, 14, 0.6, 0, 3.3);
  b.wallX("hotel", 0.6, 14, 3.72, 0, 3.3, [[2.25, 3.75], [10.25, 11.75]], 0.56, 2.35).wallY("hotel", 0.6, 3.44, 13.85, 0, 3.3, [[1.95, 3.35]]).wallY("hotel", 0.6, 3.44, 9.45, 0, 3.3, [[0.8, 2]]);
  b.box("comptoir", 5.4, 1.9, 8, 2.5, 0, 1.1);
  for (let x = 15; x <= 33; x += 4.5) b.box("pilier", x - 0.25, 3.45, x + 0.25, 3.95, 0, 3.3);
  // La poutre qu'ils portent : de la pierre d'un bout à l'autre, elle arrête un tir venu d'un toit.
  b.box("facade", 14, 3.4, 34, 4, 2.95, 3.3);
  b.box("facade", 0, 4, 0.6, d, 0, 6.5).box("facade", w - 0.6, 4, w, d, 0, 6.5).box("facade", 0.6, d - 0.6, w - 0.6, d, 0, 5);
  // Quatre boutiques, chacune avec une porte sur la rue et une sur la ruelle.
  // Le BAR en a une de plus, sur le côté : on y entre aussi par le passage.
  const gates: GateDef[] = [{ kind: "porte", x: 25.65, y: 14.35, z0: 0, z1: 2.4, w: 1.6, along: "y" }];
  // La dernière à s'ouvrir vers l'est : en petite zone, au-delà du BAR, il n'y a plus rien.
  const last = small ? 2 : 3;
  const shops = [[3, 12], [14.5, 23], [25.5, 34], [36, 45]] as const;
  shops.forEach(([x0, x1], i) => {
    const flip = i % 2 === 1;
    const [win, door]: [[number, number], [number, number]] = flip ? [[x0 + 3, x1 - 0.5], [x0 + 0.8, x0 + 2.6]] : [[x0 + 0.5, x1 - 3], [x1 - 2.6, x1 - 0.8]];
    b.box("boutique", x0, 13, x0 + (flip ? 0.8 : 0.5), 13.3, 0, 3.2).box("boutique", flip ? x1 - 0.5 : x1 - 0.8, 13, x1, 13.3, 0, 3.2);
    b.box("boutique", door[0], 13, door[1], 13.3, 2.4, 3.2);
    b.box("boutique", flip ? door[1] : win[1], 13, flip ? win[0] : door[0], 13.3, 0, 3.2);
    b.box("boutique", win[0], 13, win[1], 13.3, 0, 0.5);
    // La vitrine de la bijouterie se casse, ou s'ouvre ; les autres tiennent.
    if (i) b.box("vitre", win[0], 13.1, win[1], 13.2, 0.5, 2.6, { clear: "verre" });
    else gates.push({ kind: "fenetre", x: (win[0] + win[1]) / 2, y: 13.15, z0: 0.5, z1: 2.6, w: win[1] - win[0], along: "x" });
    b.box("boutique", win[0], 13, win[1], 13.3, 2.6, 3.2);
    const back: [number, number] = i === 2 ? [x0 + 0.6, x0 + 2.4] : flip ? [x1 - 2.8, x1 - 1] : [x0 + 1, x0 + 2.8];
    // Des bouches d'aération donnent sur les passages, entre les boutiques.
    const vent = [18.75, 19.75, CRAWL] as const;
    b.wallX("boutique", x0, x1, 22.85, 0, 3.2, [back]).wallY("boutique", 13, 23, x0 + 0.15, 0, 3.2, i === 2 ? [[13.55, 15.15], [...vent]] : i ? [[...vent]] : [[16.75, 17.75, CRAWL]]).wallY("boutique", 13, 23, x1 - 0.15, 0, 3.2, i < last ? [[...vent]] : []);
    gates.push(grate(x0 + 0.15, i ? 19.25 : 17.25, "y"));
    if (i < last) gates.push(grate(x1 - 0.15, 19.25, "y"));
    // Trois toits s'ouvrent, chacun sur sa boutique : la verrière de BIJOUX, dans le dos de la cible ; la sortie de toit du BAR, derrière son
    // comptoir ; la trappe d'OCCASION. À DISQUES, c'est l'échafaudage de la ruelle qui y monte.
    const hatch = HATCHES[i];
    if (hatch && !(small && i > 1)) b.slab("dalle", x0, 13, x1, 23, 3.2, 3.4, hatch, i === 3 ? "ouest" : "est");
    else b.box("dalle", x0, 13, x1, 23, 3.2, 3.4);
    // Au BAR, la caisse est au milieu du comptoir : on s'y sert des deux côtés.
    if (i === 2) b.box("comptoir", 27.56, 17, 28.18, 17.7, 0, 1.1).box("comptoir", 29.42, 17, 30.3, 17.7, 0, 1.1);
    else b.box("comptoir", x0 + 2.6, 17, x0 + 5.6, 17.7, 0, 1.1);
    b.box("rayon", flip ? x0 + 1.6 : x1 - 2.2, 15.4, flip ? x0 + 2.2 : x1 - 1.6, 19.8, 0, 1.7);
    if (i !== 1) b.box("auvent", win[0] - 0.2, 11.7, win[1] + 0.2, 13, 2.62, 2.72);
  });
  // La terrasse, sur la troisième boutique : on y monte par la ruelle, on en saute sur la rue. Son garde-corps s'ouvre devant chaque planche.
  b.box("escalier", 28.6, 23, 34, 24.4, 0, 3.4, { ramp: 1 });
  b.rail(25.5, 13, 28.6, 13, 3.4).rail(31, 13, 34, 13, 3.4).rail(25.5, 13, 25.5, 14.8, 3.4).rail(25.5, 16.1, 25.5, 23, 3.4).rail(34, 13, 34, 15, 3.4).rail(34, 16.3, 34, 22.9, 3.4).rail(25.5, 23, 32.2, 23, 3.4);
  // La sortie de toit du BAR : une cabane ouverte à l'est, au-dessus de son échelle.
  b.box("cabane", 28.35, 18.5, 28.5, 20.55, 3.4, 5.5).box("cabane", 28.5, 18.5, 30, 18.65, 3.4, 5.5).box("cabane", 28.5, 20.4, 30, 20.55, 3.4, 5.5).box("zinc", 28.23, 18.38, 30.14, 20.67, 5.5, 5.62);
  // Ce qui dépasse des toits, et qui cache, trop haut pour qu'on s'y perche : souches, blocs d'aération, pigeonnier, réservoir ; un bord relevé sur la rue.
  b.box("souche", 5, 14.7, 6.1, 15.6, 3.4, 5.7).box("souche", 6.6, 18.6, 8.2, 19.4, 3.4, 4.5).box("acrotere", 3, 13, 8.6, 13.18, 3.4, 4.25);
  b.box("pigeonnier", 20.3, 16.9, 22, 18.5, 3.4, 5.5).box("souche", 21.7, 21.6, 22.8, 22.5, 3.4, 5.7).box("souche", 14.5, 13, 15.5, 13.8, 3.4, 5.7).box("souche", 21.8, 13, 22.9, 13.8, 3.4, 5.7);
  b.box("reservoir", 39.4, 19.6, 41, 21.2, 3.4, 5.6).box("souche", 37.6, 14.4, 39.2, 15.2, 3.4, 4.5).box("acrotere", 39.4, 13, 45, 13.18, 3.4, 4.25);
  // L'enseigne, sur ses pieds : par-dessous, on se faufile à plat ventre.
  b.box("enseigne", BOARD.x - BOARD.hw, BOARD.y - 0.07, BOARD.x + BOARD.hw, BOARD.y + 0.07, BOARD.z - BOARD.hh, BOARD.z + BOARD.hh);
  for (const k of [-0.9, -0.3, 0.3, 0.9]) b.box("pied", BOARD.x + k * BOARD.hw - 0.05, BOARD.y - 0.05, BOARD.x + k * BOARD.hw + 0.05, BOARD.y + 0.05, 3.4, BOARD.z - BOARD.hh);
  // Rideau à demi baissé : on passe dessous en glissant, un vigile doit s'accroupir.
  b.box("rideau", 23, 15.9, 25.5, 16.1, 1.02, 3.2);
  // Par les toits : un échafaudage dans la ruelle, une planche entre deux boutiques.
  b.box("caisse", 15, 23.05, 16.2, 24.35, 0, 0.92).box("echafaud", 16.2, 23.05, 17.7, 24.35, 1.76, 1.84).box("echafaud", 17.7, 23.05, 19.2, 24.35, 2.68, 2.76).box("echafaud", 19.2, 23.05, 20.15, 24.35, 3.04, 3.12);
  b.box("planche", 11.6, 17.4, 14.9, 18.3, 3.36, 3.44);
  // La bâche du chantier, tendue derrière elle : on y passe sans être vu du fond des toits, et de là-haut la ruelle ne s'offre plus toute.
  b.box("bache", 12, 18.42, 14.5, 18.5, 3.4, 5.4);
  if (!small) b.box("planche", 22.6, 15, 25.9, 15.9, 3.36, 3.44).box("planche", 33.35, 15.2, 36.65, 16.1, 3.36, 3.44);
  // Une vraie impasse : un mur au fond, et l'échelle de secours de la bijouterie pour en sortir par le haut.
  b.box("mur", 0.6, 22.7, 3, 23, 0, 2.6).ladder(3, 21, 3.4, E);
  // La même, derrière OCCASION.
  if (!small) b.ladder(38.6, 23, 3.4, S);
  // Des couverts, dans les îlots d'ombre : palissades, étals, bacs.
  const screen = (x0: number, y0: number, x1: number, y1: number): void => void b.box("palissade", x0, y0, x1, y1, 0, 2.1);
  const low = (x0: number, y0: number, x1: number, y1: number): void => void b.box("bac", x0, y0, x1, y1, 0, 1);
  screen(6.2, 8.6, 6.36, 11.4);
  // La rue ne s'enfile plus du regard d'un bout à l'autre.
  screen(16, 8.4, 16.16, 11.6);
  // De la grille au milieu de la chaussée : une seule place ne tient plus les trois portes de l'HÔTEL.
  screen(12.4, 4.2, 12.56, 7.6);
  screen(11.2, 10.4, 13.2, 10.56);
  // Devant les arcades : de là, on ne tient plus la GALERIE d'un seul regard.
  screen(22.3, 5.8, 22.46, 7.4);
  screen(8.3, 23.05, 8.46, 24.6);
  screen(13.2, 25.4, 13.36, 27.5);
  // En face du passage : de là, on ne tient plus toute la ruelle.
  screen(12.4, 24.3, 14.4, 24.46);
  screen(18, 8.6, 20, 8.76);
  screen(20.6, 8.4, 20.76, 10.2);
  screen(17.3, 11, 17.46, 12.6);
  screen(19.4, 4.1, 21.2, 4.26);
  screen(24.2, 4.6, 24.36, 7.2);
  screen(30.8, 5, 30.96, 7.6);
  screen(40.6, 6, 40.76, 9);
  low(3, 6.6, 5, 7.2);
  low(20.6, 5.2, 22, 5.8);
  low(26.8, 9.6, 27.4, 11.4);
  low(41.8, 10, 43.8, 10.6);
  // Dans la ruelle et les cours, en chicane.
  screen(3.4, 25.9, 3.56, 27.5);
  screen(10.9, 23.05, 11.06, 24.7);
  // Deux à deux, elles se recouvrent : la ruelle ne s'enfile plus du regard non plus.
  screen(20.4, 25.2, 20.56, 27.5);
  screen(22.5, 23.05, 22.66, 25.4);
  screen(35.4, 23.05, 35.56, 25.4);
  screen(43, 25.2, 43.16, 27.5);
  low(37.4, 28.6, 38, 30);
  low(19.4, 28.6, 20, 30);
  low(24.6, 31.4, 26.2, 32);
  // Dans la bijouterie, deux présentoirs hauts : le vigile n'y voit jamais tout d'un coup.
  b.box("paravent", 5.7, 14.4, 5.86, 16.6, 0, 2.1).box("paravent", 8.5, 17.8, 8.66, 19.6, 0, 2.1);
  // Au BAR, le dossier d'une banquette, et un claustra devant la porte de service : ni de la salle ni de la ruelle, on ne tient ses trois entrées.
  b.box("paravent", 27.4, 14.4, 27.56, 18.4, 0, 2.1).box("paravent", 25.8, 20.5, 27.6, 20.66, 0, 2.1);
  // Chez OCCASION, des armoires à vendre cachent les deux portes.
  b.box("paravent", 40, 20.4, 43, 20.56, 0, 2.1).box("paravent", 37.4, 14.3, 39, 14.46, 0, 2.1);
  // Chez DISQUES, un bac de nouveautés face à la porte.
  b.box("paravent", 15.6, 14.9, 17, 15.06, 0, 2.1);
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
  b.box("jardiniere", 22, 7.8, 26, 9.2, 0, 0.55).box("jardiniere", 23.4, 8, 24.6, 9, 0.55, 2.9);
  // Colonnes d'affiches, sur le trottoir : il faisait 46 m d'un trait.
  for (const x of [22.2, 43.4]) b.box("morris", x - 0.5, 11.95, x + 0.5, 12.95, 0, 3);
  b.box("voiture", 15, 4.6, 19.2, 6.4, 0, 1.4).box("voiture", 29, 9.6, 33.2, 11.4, 0, 1.4);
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
    // L'enseigne : elle tient les toits et le milieu de la rue. Rien ne la casse, un jeton l'éteint un moment.
    { x: BOARD.x, y: BOARD.y - 0.4, z: 6.1, r: 11, color: 0xffc27a, power: 1, zone: 6, mains: true, solid: true },
    { x: 6.4, y: 1.9, z: 2.8, r: 4, color: 0xffd9a0, power: 0.62, zone: 7, mains: true, solid: false },
    { x: 11.8, y: 2, z: 2.8, r: 3.2, color: 0xffd9a0, power: 0.42, zone: 7, mains: true, solid: false },
  ];
  const board = lamps.findIndex((l) => l.zone === 6);
  return {
    id: "rue", name: "La rue", w, d, solids: b.solids, gates: [...gates, ...b.traps], ladders: b.ladders, event: "averse", ceiling: Infinity,
    lamps,
    own: { kind: "enseigne", ...BOARD, lamps: [board] },
    signs: [
      { x: 7.5, y: 12.95, z: 3.75, dir: S, w: 4.4, text: "BIJOUX" }, { x: BOARD.x, y: BOARD.y - 0.08, z: BOARD.z, dir: S, w: BOARD.hw * 2, text: "DISQUES", lamp: board },
      { x: 29.75, y: 12.95, z: 2.9, dir: S, w: 3, text: "BAR" }, { x: 40.5, y: 12.95, z: 3.75, dir: S, w: 4.4, text: "OCCASION" },
      { x: 24, y: 4.02, z: 4.4, dir: N, w: 5, text: "GALERIE" }, { x: 11, y: 4.02, z: 4.2, dir: N, w: 4, text: "HÔTEL" }, { x: 41, y: 4.02, z: 4.2, dir: N, w: 4, text: "CINÉMA" },
      { x: 18.7, y: 23.02, z: 2.8, dir: N, w: 2.6, text: "RÉSERVE" }, { x: 35, y: 33.38, z: 3.6, dir: S, w: 4, text: "PARKING" },
    ],
    lanes: [[1, 5, 47, 5.4], [1, 11.9, 47, 12.9], [1, 25.2, 47, 26.2], [12.6, 13, 13.8, 23], [23.6, 13, 24.8, 23], [34.4, 13, 35.4, 23], [10.6, 17.2, 15.9, 18.5], [21.6, 14.8, 26.9, 16.1], [32.4, 15, 37.6, 16.3], [4.5, 0.6, 10.8, 2]],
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
  b.wallX("salon", 0.6, w - 0.6, 28, 0, H, [[5, 6.6], [8.75, 9.75, CRAWL], [13, 14.6], [21.75, 22.75, CRAWL], [31.4, 33], [36.75, 37.75, CRAWL], [40, 41.6], [0.6, 1.6, CRAWL], [44.4, 45.4, CRAWL]]);
  b.wallX("coulisse", 0.6, w - 0.6, 31, 0, H, [[7, 8.6], [22, 24], [36, 37.6], [0.6, 1.6, CRAWL], [44.4, 45.4, CRAWL]]);
  b.wallY("coulisse", 31, d - 0.6, 17, 0, H, [[35, 36.8], [37.75, 38.75, CRAWL]]).wallY("coulisse", 31, d - 0.6, 29, 0, H, [[33.4, 35.2], [37.4, 39]]);
  // Les gaines de ventilation : de la tôle le long des murs, du côté des pièces de service. Chacune part d'une grille de la salle ou traverse le couloir,
  // et laisse le choix : deux ou trois bouches, dans deux ou trois endroits qui ne se voient pas.
  const ducts: Rect[] = [[14.5, 6.85, 16.75, 7.85], [17.75, 6.85, 18.9, 7.85], [35.1, 6.85, 36.25, 7.85], [37.25, 6.85, 39.1, 7.85], [10.85, 15.5, 11.85, 17.25], [10.85, 18.25, 11.85, 21.6], [34.15, 15.7, 35.15, 17.25], [34.15, 18.25, 35.15, 19.2], [0.6, 28.15, 1.6, 30.85], [44.4, 28.15, 45.4, 30.85]];
  b.gaine([14.5, 6.85, 18.9, 7.85], { s: [] }).gaine([35.1, 6.85, 39.1, 7.85], { s: [] });
  b.gaine([10.85, 15.5, 11.85, 21.6], { w: [] }).gaine([34.15, 15.7, 35.15, 19.2], { e: [] });
  // Elle monte au plafond : on ne s'y perche pas pour tenir la salle des machines.
  b.box("gaine", 10.85, 18.6, 11.85, 21.5, CRAWL + 0.1, H);
  b.gaine([0.6, 28.15, 1.6, 30.85], { e: [[29, 30]] }).gaine([44.4, 28.15, 45.4, 30.85], { w: [[29, 30]] });
  const gates: GateDef[] = [
    ...[9.75, 17.25, 36.75].map((x) => grate(x, 8, "x")), ...[9.25, 22.25, 37.25].map((x) => grate(x, 28, "x")), grate(12, 17.75, "y"), grate(34, 17.75, "y"), grate(17, 38.25, "y"), { ...grate(28.25, 31.1, "x"), z0: 3.6, z1: 3.6 + CRAWL },
    { kind: "porte", x: 12, y: 23.05, z0: 0, z1: 2.4, w: 1.6, along: "y" }, { kind: "porte", x: 34, y: 13.05, z0: 0, z1: 2.4, w: 1.6, along: "y" },
    // Le treuil du grand lustre, à la balustrade du balcon sud.
    { kind: "treuil", x: 23, y: 7.8, z0: 3.6, z1: 4.7, w: 0.6, along: "x" },
    // Les bouches des gaines.
    ...[[14.5, 7.35], [18.9, 7.35], [35.1, 7.35], [39.1, 7.35], [1.65, 29.5], [44.35, 29.5]].map(([x, y]) => grate(x!, y!, "y")), ...[[11.35, 15.5], [11.35, 21.6], [34.65, 15.7], [34.65, 19.2], [1.1, 28], [44.9, 28], [1.1, 31], [44.9, 31]].map(([x, y]) => grate(x!, y!, "x")),
    // Le passe-plat du bar.
    { kind: "volet", x: 34, y: 20.25, z0: 1, z1: 2, w: 1.4, along: "y" },
  ];
  // Le balcon : trois côtés et les coulisses, autour du vide de la grande salle.
  // Deux puits dans le balcon, au-dessus de l'entrée : une échelle dans chacun.
  b.slab("dalle", 0.6, 0.6, 12, 31.15, H, H + 0.2, [4.4, 4.4, 5.6, 5.6], "ouest").slab("dalle", 34, 0.6, w - 0.6, 31.15, H, H + 0.2, [40.4, 4.4, 41.6, 5.6], "est").box("dalle", 12, 0.6, 34, 8, H, H + 0.2).box("dalle", 12, 28, 34, 31.15, H, H + 0.2);
  // Les combles : une grille au fond du balcon nord, et une trappe avec son échelle, dans le dos du coffre.
  b.slab("dalle", 0.6, 31.15, w - 0.6, d - 0.6, H, H + 0.2, [26.4, 37.8, 27.6, 39], "est").wallX("mur", 0.6, w - 0.6, 31.1, H + 0.2, 7.2, [[27.75, 28.75, CRAWL]]);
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
  screen(20.6, 33.7, 25.4, 33.86);
  screen(27.4, 33, 27.56, 34.9);
  screen(19.6, 37.2, 19.76, 39.4);
  screen(27.2, 36.2, 28.85, 36.36);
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
  island(1.9, 14.6, 2.5, 17.4);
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
    { x: 20, y: 3.8, z: 6.2, r: 5.6, color: 0xffe0b2, power: 0.7, zone: 3, mains: true, solid: false }, // À côté du treuil : juste derrière, elle passait devant la caméra.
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
    id: "casino", name: "Le casino", w, d, solids: b.solids, gates: [...gates, ...b.traps], ladders: b.ladders, event: "jackpot", ceiling: 7.2,
    lamps, ducts,
    own: { kind: "lustre", x: 23, y: 14.4, z: 4.6, hw: 0, hh: 0, lamps: [0] },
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
/** Où brillent, l'une après l'autre, les lampes de la rame. */
const HEADS = [4, 13.5, 23, 32.5, 42, 51.5] as const;

/** Les portes du quai nord vers le couloir de service. */
const SERVICE: Gap[] = [[4.4, 6.4], [14.6, 16.2], [21.6, 23.4], [30.6, 32.2], [38, 39.6], [46.6, 48.6]];
function metro(b: Builder): Base {
  const w = 56;
  const d = 33;
  const P = PLATFORM;
  // La voûte passe largement au-dessus de la passerelle : on doit pouvoir y sauter, et voir derrière soi.
  const T = 8.4;
  b.box("mur", 0, 0, w, 0.6, 0, T).box("mur", 0, d - 0.6, w, d, 0, T).box("mur", 0, 0.6, 0.6, 14, 0, T).box("mur", 0, 17, 0.6, d - 0.6, 0, T).box("mur", w - 0.6, 0.6, w, 14, 0, T).box("mur", w - 0.6, 17, w, d - 0.6, 0, T);
  b.box("tunnel", 0, 14, 0.6, 17, 0, T).box("tunnel", w - 0.6, 14, w, 17, 0, T);
  // Les quais ; aux deux bouts, une rampe de service remonte de la fosse. Dessous, la galerie des câbles, qu'on suit à plat ventre : une bouche de
  // chaque côté de la voie, face à face. Au sud, elle sort derrière la PRESSE, sous l'escalier du quai et derrière le CAFÉ ; au nord, aux deux bouts du
  // quai, dans le VESTIAIRE des agents et dans leur ATELIER.
  const south = [b.hatch(25.75, 7.75, P, N)];
  const north = [b.hatch(13.25, 22.75, P, N), b.hatch(40.75, 22.75, P, N), b.hatch(25.75, 31, P, E), b.hatch(5.25, 31, P, W)];
  const ducts: Rect[] = [
    [21.75, 8.25, 22.75, 14], [21.75, 2.7, 22.75, 7.25], [22.75, 7.25, 25.15, 8.25], [26.35, 7.25, 37.75, 8.25], [37.75, 5.7, 38.75, 7.25],
    [21.75, 17, 22.75, 22.25], [13.85, 22.25, 21.75, 23.25], [22.75, 22.25, 25.25, 23.25], [26.25, 22.25, 40.15, 23.25], [25.25, 23.25, 26.25, 30.4], [5.75, 22.25, 12.65, 23.25], [4.75, 23.25, 5.75, 30.4],
  ];
  const bends: Rect[] = [[21.75, 7.25, 22.75, 8.25], [37.75, 7.25, 38.75, 8.25], [21.75, 22.25, 22.75, 23.25], [25.25, 22.25, 26.25, 23.25], [4.75, 22.25, 5.75, 23.25]];
  const under = [...ducts, ...bends];
  b.deck("quai", 0.6, 0.6, 53.6, 14, P, under, [...south, [21.75, 1.1, 22.75, 2.7], [37.75, 4.1, 38.75, 5.7]]);
  b.box("rampe", 21.75, 1.1, 22.75, 2.05, 0, P, { ramp: 4 }).box("rampe", 37.75, 4.1, 38.75, 5.05, 0, P, { ramp: 4 });
  b.box("quai", 53.6, 0.6, w - 0.6, 10.6, 0, P).box("rampe", 53.6, 10.6, w - 0.6, 14, 0, P, { ramp: 4 });
  b.deck("quai", 2.4, 17, w - 0.6, d - 0.6, P, under, north).box("quai", 0.6, 20.4, 2.4, d - 0.6, 0, P).box("rampe", 0.6, 17, 2.4, 20.4, 0, P, { ramp: 2 });
  // Le platelage des agents, d'une bouche à l'autre : on lit d'un coup d'œil que la galerie continue en face.
  b.box("platelage", 21.6, 14.6, 22.9, 16.4, 0, 0.17);
  // Côté sud : la salle des billets, derrière ses portiques.
  const gates: GateDef[] = [
    { ...grate(22.25, 13.9, "x"), z1: CRAWL }, { ...grate(22.25, 17.1, "x"), z1: CRAWL }, ...[20.25, 35.25].map((x) => high(x, 6.15)), ...[12.25, 33.25, 49.75].map((x) => high(x, 25.15)), high(40.25, 28.65), high(10.25, 28.65),
  ];
  // Entre deux grandes ouvertures, une porte : on contourne un vigile debout, sans quitter l'étage.
  b.wallX("carrelage", 0.6, w - 0.6, 6.15, P, 4.6, [[9, 14], [16, 17.6], [19.75, 20.75, CRAWL], [27, 28.8], [34.75, 35.75, CRAWL], [36, 37.5], [41, 46]], 0.3, 2.8);
  for (const x of GATES) for (let k = 0; k < 3; k++) for (const e of [-1, 1]) b.box("portique", x + k * 1.6 + e * 0.66 - 0.14, 5.55, x + k * 1.6 + e * 0.66 + 0.14, 6.75, P, P + 1.04);
  b.box("kiosque", 18, 1.6, 21.4, 3.8, P, P + 2.5).box("kiosque", 33.6, 1.6, 37, 3.8, P, P + 2.5);
  for (const x of [6, 14.6, 41.4, 50]) b.box("pilier", x - 0.35, 9.4, x + 0.35, 10.1, P, T);
  for (const x of [8, 15, 41, 49]) b.box("pilier", x - 0.35, 20.6, x + 0.35, 21.3, P, T);
  // Côté nord : le quai, un couloir technique, quatre locaux.
  b.wallX("carrelage", 0.6, w - 0.6, 25.15, P, 4.6, [...SERVICE, [11.75, 12.75, CRAWL], [32.75, 33.75, CRAWL], [49.25, 50.25, CRAWL]]);
  b.wallX("technique", 0.6, w - 0.6, 28.65, P, 4.6, [[6.8, 8.4], [9.75, 10.75, CRAWL], [19, 20.6], [34.4, 36], [39.75, 40.75, CRAWL], [50, 51.6]]);
  b.wallY("technique", 28.8, d - 0.6, 14, P, 4.6, [[30, 31.6]]).wallY("technique", 28.8, d - 0.6, 28, P, 4.6, [[30, 31.6]]).box("rideau", 27.9, 30, 28.1, 31.6, P + 1.02, P + 2.4).wallY("technique", 28.8, d - 0.6, 42, P, 4.6, [[30, 31.6]]);
  b.box("dalle", 0.6, 25, w - 0.6, d - 0.6, 4.6, 4.8);
  b.box("caisson", 9.4, 31, 12.4, 32.2, P, P + 1.2).box("caisson", 22, 29.6, 25.6, 30.4, P, P + 1.7).box("caisson", 32, 31.2, 33.6, 32.2, P, P + 2.2);
  // Le VESTIAIRE : une rangée de casiers en travers, et un panneau. L'ATELIER : une cloison abrite la trappe, une autre fait face à sa porte.
  b.box("caisson", 16.6, 30.2, 17.3, 32.4, P, P + 1.8);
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
  // Celle de la salle va presque d'un panneau à l'autre : par-devant et par-derrière, ce sont deux chemins.
  screen(24.9, 3.12, 25.7, 3.28);
  screen(30.3, 3.12, 31.1, 3.28);
  for (const [x, y] of [[28, 3.2], [37, 30.9]] as const) screen(x - 2.4, y - 0.08, x - 0.62, y + 0.08), screen(x + 0.62, y - 0.08, x + 2.4, y + 0.08);
  for (const x of [10.4, 33.4, 46]) screen(x, 7.6, x + 0.16, 10.4);
  for (const x of [11.4, 26.8, 44.6]) screen(x, 20, x + 0.16, 23);
  // Des panneaux d'affichage en travers des quais, dos au mur : d'un bout à l'autre, ils s'enfilaient du regard sur 55 m.
  for (const x of [15.6, 39.2]) screen(x, 6.3, x + 0.16, 8.7);
  for (const x of [18.4, 36.4]) screen(x, 22.6, x + 0.16, 25);
  // Des photomatons au bord des quais, et deux plans tournés vers la voie : du quai d'en face, on ne tient plus la vitrine.
  for (const [x, y] of [[8.4, 11.8], [43.6, 11.8], [13, 17.6], [46.4, 17.6]] as const) b.box("cabine", x, y, x + 0.8, y + 1.6, P, P + 2.05);
  screen(28.4, 11.6, 31, 11.76);
  screen(42.4, 21.2, 45, 21.36);
  low(29.4, 7.2, 31, 7.8);
  // Pas devant la bouche de 20,25 : on n'en sortait que de côté, le nez dans une armoire.
  low(16.6, 7.2, 18.2, 7.8);
  low(20, 19.6, 21.6, 20.2);
  low(37.4, 22.6, 39, 23.2);
  screen(18.2, 28.8, 18.36, 30);
  screen(6.4, 29.9, 6.56, 32.4);
  screen(9, 28.8, 9.16, 30.2);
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
    // La rame : une lampe tous les neuf mètres, dont chacune ne brille que là où elle est. Rien ne les coupe, elles roulent avec elle.
    ...HEADS.map((x): Lamp => ({ x, y: (TRACK.y0 + TRACK.y1) / 2, z: 2.6, r: 7.5, color: 0xffeccb, power: 0.8, zone: 6, mains: false, solid: true })),
  ];
  const first = lamps.findIndex((l) => l.zone === 6);
  return {
    id: "metro", name: "Le métro", w, d, solids: b.solids, gates: [...gates, ...b.traps], ladders: b.ladders, event: "rame", ceiling: T,
    lamps, ducts,
    own: { kind: "phares", x: w / 2, y: 15.5, z: 2.6, hw: 0, hh: 0, lamps: HEADS.map((_, i) => first + i) },
    signs: [
      { x: 28, y: 6.33, z: 4.62, dir: N, w: 5, text: "TERMINUS" }, { x: 11.5, y: 5.98, z: 4.25, dir: S, w: 4, text: "QUAI A" }, { x: 43.5, y: 5.98, z: 4.25, dir: S, w: 4, text: "QUAI B" },
      // Chaque bout de la station porte le nom de sa sortie, au-dessus de son affiche.
      { x: 0.66, y: 11.6, z: 4.3, dir: E, w: 2.8, text: "JARDIN" }, { x: 55.34, y: 11.2, z: 4.3, dir: W, w: 2.8, text: "OPÉRA" },
      { x: 14, y: 24.98, z: 3.8, dir: S, w: 4.6, text: "DERNIÈRE RAME" }, { x: 40, y: 24.98, z: 3.8, dir: S, w: 3.6, text: "VOIE 2" }, { x: 19.7, y: 3.82, z: 3.2, dir: N, w: 2.6, text: "PRESSE" }, { x: 35.3, y: 3.82, z: 3.2, dir: N, w: 2.6, text: "CAFÉ" },
    ],
    lanes: [[1, 12.6, 55, 14], [1, 17, 55, 18.4], [9, 4, 14, 9], [41, 4, 46, 9], [1, 26.2, 55, 27.6], [16, 9.4, 27, 12], [29, 19, 39.5, 21.8], [20.9, 0.6, 23.6, 3.6], [36.9, 3.2, 39.6, 6.6]],
  };
}

/** Une voiture, relevée sur le modèle, dans sa longueur : la caisse, le fond de chaque bout, puis entre les portes un montant, une fenêtre, un montant. */
const CAR = { long: 16, out: 0.15, end: 0.55, panels: [[0.15, 0.75, 2.4, 2.95], [4.65, 5.2, 6.6, 7.15], [8.85, 9.4, 10.8, 11.35], [13.05, 13.6, 15.25, 15.85]] } as const;
/** Les voitures de la rame à quai : creuses, portes ouvertes des deux côtés, bouts pleins. On n'y passe pas de l'une à l'autre, on n'y voit pas toute la station d'un bout. */
export function train(): Solid[] {
  const b = new Builder();
  const P = PLATFORM;
  const top = P + 2.15;
  for (let k = 0; k < 3; k++) {
    const x = TRACK.x0 + 1 + k * CAR.long;
    const [x0, x1] = [x + CAR.out, x + CAR.long - CAR.out];
    b.box("wagon", x, 14.2, x + CAR.long - 0.04, 16.8, 0.5, P).box("wagon", x0, 14.2, x1, 16.8, top, P + 2.6);
    b.box("wagon", x0, 14.3, x + CAR.end, 16.7, P, top).box("wagon", x + CAR.long - CAR.end, 14.3, x1, 16.7, P, top);
    for (const y of [14.2, 16.7]) for (const [from, left, right, to] of CAR.panels) {
      b.box("wagon", x + from, y, x + left, y + 0.1, P, top).box("wagon", x + right, y, x + to, y + 0.1, P, top);
      b.box("wagon", x + left, y, x + right, y + 0.1, P, P + 0.75).box("vitre", x + left, y, x + right, y + 0.1, P + 0.75, P + 1.95, { clear: "verre" }).box("wagon", x + left, y, x + right, y + 0.1, P + 1.95, top);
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
    { name: "BIJOUX et DISQUES", box: [3, 13, 24.5, 23, 0, 3.4], switches: [[11.6, 13.32, N]] },
    { name: "BAR et OCCASION", box: [24.5, 13, 48, 23, 0, 9], switches: [[33.6, 13.32, N]] },
    { name: "ruelle", box: [0, 23, 48, 27.7, 0, 9], switches: [[15.2, 23.02, N]] },
    { name: "cours", box: [0, 27.7, 48, 34, 0, 9], switches: [[19.1, 27.82, N]] },
    { name: "toits", box: [3, 13, 45, 23, 3.4, 9] },
    { name: "hôtel", box: [0.6, 0, 14, 3.6, 0, 3.3], switches: [[9.28, 2.7, W]] },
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
    { name: "rame", box: [3, 14, 53, 17, 0, 4] },
  ],
};

const OF = { au: "du", "à la": "de la", aux: "des", "à l'": "de l'", chez: "de chez" } as const;
/** `sign` reprend la grande enseigne du coin quand il y en a une : on la voit avant la vitrine. */
const place = (s: Spot, art: keyof typeof OF, sign: string, room: string): Place => {
  const gap = art.endsWith("'") ? "" : " ";
  return { ...s, sign, to: art + gap + sign, of: OF[art] + gap + sign, room };
};
const CASINO = {
  caisse: place({ ...at(23, 13.6, S), two: true }, "au", "CHANGE", "dans la grande salle"),
  coffre: place({ ...at(23, 37, S), two: true }, "au", "COFFRE", "derrière la grande salle"),
  jackpot: place(at(23.3, 27.5, S), "au", "JACKPOT", "au fond de la grande salle"),
  vestiaire: place(at(32.62, 5.4, W), "au", "VESTIAIRE", "dans l'entrée"),
  machines: place(at(7.3, 15.9, S), "aux", "MACHINES", "au milieu des machines à sous"),
  reserve: place(at(7.8, 35.72, N), "à la", "RÉSERVE", "derrière les machines à sous"),
  livraison: place(at(45.1, 33.4, W), "à la", "LIVRAISON", "au bout des coulisses"),
  bar: place(at(42.3, 27.5, S), "au", "BAR", "contre le mur du fond"),
} as const;

const RUE = {
  bijoux: place({ ...at(7.4, 20.2, S), two: true }, "chez", "BIJOUX", "au milieu de la boutique"),
  passage: place(at(14.2, 13.8, W), "au", "PASSAGE", "entre BIJOUX et DISQUES"),
  impasse: place(at(0.9, 17.3, E), "à l'", "IMPASSE", "derrière BIJOUX"),
  hotel: place(at(11.6, 0.92, N), "à l'", "HÔTEL", "dans le hall"),
  disques: place(at(22.4, 16.8, W), "chez", "DISQUES", "contre le mur"),
  ruelle: place(at(13.4, 24.78, N), "à la", "RUELLE", "derrière les boutiques"),
  galerie: place(at(16.3, 2.1, N), "à la", "GALERIE", "sous les arcades"),
  chantier: place(at(19, 9.1, N), "au", "CHANTIER", "contre la palissade, au milieu de la rue"),
  bar: place({ ...at(28.8, 17.35, N), two: true }, "au", "BAR", "au milieu du comptoir"),
  cour: place(at(25.8, 27.2, S), "à la", "COUR", "au bout de la ruelle"),
  occasion: place(at(38.5, 16.3, E), "chez", "OCCASION", "à l'entrée"),
} as const;
const quay = (x: number, y: number, dir: number): Spot => at(x, y, dir, PLATFORM);
const METRO = {
  consigne: place({ ...quay(28, 3.2, N), two: true }, "à la", "CONSIGNE", "dans la salle des billets"),
  guichet: place(quay(15.5, 1.8, E), "au", "GUICHET", "à côté de la PRESSE"),
  cafe: place(quay(35.3, 4.12, N), "au", "CAFÉ", "sur son comptoir, dans la salle des billets"),
  terminus: place(quay(33.1, 9.8, W), "au", "TERMINUS", "sur le quai de la salle des billets"),
  photo: place(quay(43.28, 12.6, W), "au", "PHOTOMATON", "au bord du quai, vers l'OPÉRA"),
  bagages: place(quay(28.8, 24.7, S), "aux", "BAGAGES", "sur l'autre quai, au milieu"),
  rame: place(quay(9.8, 24.7, S), "aux", "HORAIRES", "sur l'autre quai, près de DERNIÈRE RAME"),
  buffet: place(quay(33.8, 21.72, N), "au", "BUFFET", "sur l'autre quai, derrière l'escalier"),
  fond: place({ ...quay(37, 30.9, S), two: true }, "à la", "CONSIGNE", "dans les locaux du fond"),
  atelier: place(quay(8.3, 32.1, S), "à l'", "ATELIER", "au bout des locaux"),
  vestiaire: place(quay(19.8, 32.1, S), "au", "VESTIAIRE", "dans les locaux"),
  couloir: place(quay(46.8, 28.2, S), "à l'", "INFIRMERIE", "au bout du couloir de service"),
} as const;

/** Cible, sorties, départs de chaque lieu, en petite et en grande zone. */
const PLANS: Record<MapId, { petite: Plan; grande: Plan; breaker: Spot }> = {
  rue: {
    breaker: at(9.6, 23.02, N),
    petite: {
      pool: [RUE.bijoux, RUE.passage, RUE.impasse, RUE.disques, RUE.ruelle, RUE.bar, RUE.chantier],
      exits: [way(20.6, 31.8, S, "par la COUR"), way(24.2, 3, N, "par la GALERIE"), way(3.7, 14.1, E, "par les TOITS", 1.4, 3.4)],
      // Un chantier barre la rue, la ruelle et la cour à l'est ; le BAR a baissé son rideau sur la rue.
      shut: (b) => b.box("grille", 25.95, 1.8, 26.05, 13, 0, 2.6, { clear: true }).box("grille", 28.4, 23, 28.5, 27.5, 0, 2.6, { clear: true }).box("rideau", 27, 27.55, 29.5, 27.75, 0, 2.6).box("rideau", 31.4, 13.05, 33.2, 13.25, 0, 2.4).box("grille", 25.45, 13, 25.55, 23, 3.4, 5.8, { clear: true }).box("rideau", 23.1, 29.6, 23.3, 31.6, 0, 2.6),
    },
    grande: {
      pool: [RUE.bijoux, RUE.passage, RUE.hotel, RUE.disques, RUE.ruelle, RUE.galerie, RUE.bar, RUE.cour, RUE.occasion, RUE.chantier],
      exits: [way(44.8, 29, S, "par le FOURGON", 1.8), way(31.4, 2.8, N, "par la GALERIE"), way(3.7, 14.1, E, "par les TOITS", 1.4, 3.4)],
    },
  },
  casino: {
    breaker: at(34.17, 26.6, E),
    petite: {
      pool: [CASINO.caisse, CASINO.jackpot, CASINO.vestiaire, CASINO.machines],
      exits: [way(1.9, 26.4, E, "par la TERRASSE"), way(44, 26.2, W, "par le PARKING"), way(23.2, 1.8, N, "par le BALCON", 1.4, 3.6)],
      // Les coulisses sont fermées, portes, bouches et combles. L'entrée, elle, reste grande ouverte : c'est par là qu'on contourne la salle.
      sealed: 28,
      shut: (b) => {
        for (const [x0, x1] of [[5, 6.6], [13, 14.6], [31.4, 33], [40, 41.6]] as const) b.box("rideau", x0, 27.9, x1, 28.1, 0, 2.4);
        for (const x of [1.1, 9.25, 22.25, 37.25, 44.9]) b.box("rideau", x - 0.5, 27.9, x + 0.5, 28.1, 0, CRAWL);
        b.box("rideau", 27.75, 31, 28.75, 31.2, 3.6, 3.6 + CRAWL);
      },
    },
    grande: {
      pool: [CASINO.coffre, CASINO.caisse, CASINO.jackpot, CASINO.machines, CASINO.reserve, CASINO.livraison, CASINO.bar],
      exits: [way(9.4, 1.9, N, "par la TERRASSE"), way(36.8, 1.9, N, "par le PARKING"), way(23.2, 29.7, S, "par le BALCON", 1.4, 3.6)],
    },
  },
  metro: {
    breaker: at(20, 24.98, S, PLATFORM),
    petite: {
      // HORAIRES et BUFFET n'y sont pas : le couloir fermé, un seul vigile en tiendrait toutes les approches.
      pool: [METRO.consigne, METRO.guichet, METRO.cafe, METRO.terminus, METRO.photo, METRO.bagages],
      exits: [way(3, 9, E, "par le JARDIN", 1.4, PLATFORM), way(53.2, 8, W, "par l'OPÉRA", 1.4, PLATFORM), way(28.2, 16.75, S, "par la PASSERELLE", 1.4, 5.7)],
      // Le couloir de service et les locaux sont fermés, aux voleurs aussi : ni par les bouches du mur, ni par la galerie. Un recoin où aucun vigile
      // ne peut aller ferait attendre tout le monde.
      sealed: 25.15,
      shut: (b) => {
        for (const [x0, x1] of SERVICE) b.box("rideau", x0, 25.05, x1, 25.25, PLATFORM, 4.6);
        for (const x of [12.25, 33.25, 49.75]) b.box("rideau", x - 0.5, 25.05, x + 0.5, 25.25, PLATFORM, PLATFORM + CRAWL);
        for (const x of [5.25, 25.75]) b.box("rideau", x - 0.5, 23.3, x + 0.5, 23.5, 0, CRAWL);
      },
    },
    grande: {
      pool: [METRO.fond, { ...METRO.consigne, sign: "BILLETS", to: "aux BILLETS", of: "des BILLETS" }, METRO.bagages, METRO.atelier, METRO.vestiaire, METRO.couloir, METRO.rame, METRO.terminus],
      exits: [way(3, 9, E, "par le JARDIN", 1.4, PLATFORM), way(53.2, 8, W, "par l'OPÉRA", 1.4, PLATFORM), way(29.4, 30.8, S, "par les LOCAUX", 1.4, PLATFORM)],
    },
  },
};

export function mapDef(id: MapId, small = false): MapDef {
  const b = new Builder();
  const base = id === "rue" ? rue(b, small) : id === "casino" ? casino(b) : metro(b);
  const { shut, sealed, ...plan } = PLANS[id][small ? "petite" : "grande"];
  shut?.(b);
  const site = OUTSIDE[id];
  const { entries, backs } = openOutside(id, small, b.solids, base.w, base.d);
  // Une bouche derrière un rideau n'est plus un passage : on ne propose pas de la dégager.
  const gates = [...(sealed === undefined ? base.gates : base.gates.filter((g) => g.kind !== "grille" || g.y < sealed - 0.1)), ...entries];
  // Chaque vitrine : 1,20 × 0,60 m, la largeur en travers de sa direction.
  for (const l of plan.pool) {
    const along = Math.abs(Math.cos(l.dir)) > 0.5;
    b.solids.push({ x: l.x, y: l.y, hw: along ? 0.3 : 0.6, hd: along ? 0.6 : 0.3, z0: l.z, z1: l.z + 1.1, look: "vitrine" });
    // À deux faces, un panneau la surmonte : d'un côté, on ne voit pas les mains qui se servent de l'autre.
    if (l.two) b.solids.push({ x: l.x, y: l.y, hw: along ? 0.08 : 0.66, hd: along ? 0.66 : 0.08, z0: l.z + 1.12, z1: l.z + 2.1, look: id === "metro" ? "panneau" : "paravent" });
  }
  const zones = ZONES[id];
  const switches = zones.flatMap((q, zone) => (q.switches ?? []).map(([x, y, dir, floor]) => ({ x, y, z: floor ?? (id === "metro" ? PLATFORM : 0), dir, zone })));
  // Une enseigne au-dessus de chaque vitrine : elle dépasse des cloisons, on la voit de loin. Contre un mur, une seule face.
  // Si la grande enseigne du coin est juste au-dessus et dit déjà le même mot, c'est elle qui s'allume.
  const over = (l: Place): Sign | undefined => base.signs.find((s) => s.text === l.sign && Math.hypot(s.x - l.x, s.y - l.y) < 1.5);
  const lit = (s: Sign): Sign => {
    const place = plan.pool.findIndex((l) => over(l) === s);
    return place < 0 ? s : { ...s, place };
  };
  // Au casino, chaque sortie porte son nom sur le mur, ouverte ou non : on la repère avant d'en avoir besoin.
  const ways = id !== "casino" ? [] : plan.exits.map((e): Sign => ({ x: Math.abs(Math.cos(e.dir)) > 0.5 ? (e.x < base.w / 2 ? 0.66 : base.w - 0.66) : e.x, y: Math.abs(Math.sin(e.dir)) > 0.5 ? 0.66 : e.y, z: 3, dir: e.dir, w: 2.4, text: /[A-ZÉ]{3,}/.exec(e.name)![0] }));
  const signs = [...ways, ...base.signs.map(lit), ...plan.pool.flatMap((l, place) => (over(l) ? [] : l.two ? [0, Math.PI] : [0]).map((turn): Sign => ({ x: l.x + Math.cos(l.dir + turn) * 0.1, y: l.y + Math.sin(l.dir + turn) * 0.1, z: l.z + 2.42, dir: l.dir + turn, w: 2.2, text: l.sign, place })))];
  const lamps = [...base.lamps, ...plan.pool.flatMap((l, i) => (l.two ? [] : [spotlight(l, i, zones)]))];
  // En haut de chaque échelle, sur chaque planche, au milieu de chaque galerie.
  const byways: P3[] = [
    ...base.ladders.map((l) => ({ x: l.x + Math.cos(l.dir) * 0.95, y: l.y + Math.sin(l.dir) * 0.95, z: l.z1 })),
    ...base.solids.filter((s) => s.look === "planche").map((s) => ({ x: s.x, y: s.y, z: s.z1 })),
    ...base.gates.filter((g) => g.kind === "treuil").map((g) => ({ x: g.x, y: g.y - 0.8, z: g.z0 })),
    ...(base.ducts ?? []).map(([x0, y0, x1, y1]) => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: 0 })),
  ];
  return { ...base, ...plan, gates, byways, lamps, target: plan.pool[0]!, signs, breaker: PLANS[id].breaker, zones, switches, small, out: site.box, thieves: [...site.starts], backs, entries, guards: [...site.posts[small ? "petite" : "grande"]] };
}
/** La lampe d'une vitrine murale : petite, au-dessus d'elle, sur le circuit de la pièce ; ça se coupe et ça se casse. */
function spotlight(l: Place, place: number, zones: readonly Zone[]): Lamp {
  const x = l.x + Math.cos(l.dir) * 0.55;
  const y = l.y + Math.sin(l.dir) * 0.55;
  const zone = zones.findIndex(({ box: [x0, y0, x1, y1, z0, z1] }) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && l.z + 1 >= z0 && l.z + 1 <= z1);
  return { x, y, z: l.z + 2.7, r: 3.2, color: 0xffdca4, power: 0.62, zone: Math.max(0, zone), mains: true, solid: false, place };
}
/** Où se tenir pour vider une vitrine. */
export const before = (l: Spot): Spot => ({ ...l, x: l.x + Math.cos(l.dir) * 0.85, y: l.y + Math.sin(l.dir) * 0.85 });

/** L'espace d'un lieu, dehors compris. `more` : ce qu'on y ajoute, pour des chemins ou une mesure. */
export const spaceOf = (def: MapDef, more: readonly Solid[] = []): Space => new Space(def.out[2], def.out[3], more.length ? [...def.solids, ...more] : def.solids, def.out[0], def.out[1]);
/** La map et ses chemins, calculés une fois par processus. L'espace est propre à chaque partie (la rame y entre). */
export function loadMap(id: MapId, small = false): { def: MapDef; space: Space; readonly nav: Nav } {
  let m = made.get(keyOf(id, small));
  if (!m) made.set(keyOf(id, small), (m = { def: mapDef(id, small), nav: null }));
  const own = m;
  const { def } = own;
  return {
    def,
    space: spaceOf(def),
    // Seuls les robots marchent par ces chemins : le navigateur d'un joueur ne les calcule jamais.
    get nav() {
      return (own.nav ??= new Nav(spaceOf(def, def.entries.map((g) => ({ x: g.x, y: g.y, hw: g.along === "x" ? DOOR.w / 2 : 0.3, hd: g.along === "x" ? 0.3 : DOOR.w / 2, z0: g.z0, z1: g.z1, look: g.kind }))), def.guards[0]!, def.ladders, def.entries));
    },
  };
}

/** La lumière d'un lieu, partagée par toutes ses parties : elle ne dépend que des murs. */
/** Où l'on se retrouve en entrant par chaque porte. */
export const arrivalsOf = (def: MapDef): Spot[] => def.entries.map((g) => ({ x: g.x + Math.cos(g.dir!) * 0.95, y: g.y + Math.sin(g.dir!) * 0.95, z: g.z0, dir: g.dir! }));

/** Distances à pied (m), une fois par lieu : d'une vitrine à l'autre, du départ des voleurs à chacune, et de chaque poste de vigile à chacune. */
interface Walks {
  between: number[][];
  thief: number[];
  guard: number[][];
}
const walks = new WeakMap<MapDef, Walks>();
export function walksOf(def: MapDef, nav: Nav): Walks {
  let w = walks.get(def);
  if (w) return w;
  // Debout : personne ne se presse à plat ventre.
  const crawl = (n: number): number => (nav.nodes[n]!.low ? 1e3 : 0);
  const length = (a: Spot, b: Spot): number => {
    const p = nav.path(nav.at(a.x, a.y, a.z), nav.at(b.x, b.y, b.z), crawl);
    return p ? p.reduce((s, n, i) => (i ? s + Math.hypot(nav.nodes[n]!.x - nav.nodes[p[i - 1]!]!.x, nav.nodes[n]!.y - nav.nodes[p[i - 1]!]!.y) : 0), 0) : 999;
  };
  const front = def.pool.map(before);
  walks.set(def, (w = {
    between: front.map((a, i) => front.map((b, k) => (i === k ? 0 : length(a, b)))),
    thief: front.map((f) => Math.min(...def.thieves.map((s) => length(s, f)))),
    guard: def.guards.map((p) => front.map((f) => length(p, f))),
  }));
  return w;
}
/** L'allure du plus lent et du plus rapide de chaque camp (m/s) : tout se compte en temps de course, avec les vitesses du moment. */
const paces = (team: number): number[] => classesOf(team).map((c) => c.run);
/** L'avance (s) qu'aurait, sur le plus rapide des voleurs, le plus lent des vigiles parti de ce poste. */
export const leadOf = (def: MapDef, nav: Nav, post: number, place: number): number => walksOf(def, nav).thief[place]! / Math.max(...paces(0)) - walksOf(def, nav).guard[post]![place]! / Math.min(...paces(1));
/**
 * D'où partent les vigiles : jamais de la pièce de l'objet, et d'un endroit qui leur donne l'avance voulue. S'il n'y en a pas, le plus proche de cette avance.
 */
export function postsFor(def: MapDef, nav: Nav, places: readonly number[], rng: Rng): Spot[] {
  const [least, most] = RYTHME.avance;
  const rated = def.guards.map((s, k) => {
    const near = places.map((p) => leadOf(def, nav, k, p));
    const same = places.some((p) => roomOf(def.id, s.x, s.y) === roomOf(def.id, def.pool[p]!.x, def.pool[p]!.y));
    const off = Math.max(...near.map((v) => Math.max(0, least - v, v - most)));
    return { s, off: off + (same ? 100 : 0) };
  });
  const good = rng.shuffle(rated.filter((q) => q.off === 0));
  const rest = rated.filter((q) => q.off > 0).sort((a, b) => a.off - b.off);
  const at = def.pool[places[0]!]!;
  return [...good, ...rest].map(({ s }) => ({ ...s, dir: Math.atan2(at.y - s.y, at.x - s.x) }));
}
/** Les pièces de la manche : autant de vitrines que demandé, chacune dans une pièce différente. Rangées par leur place : l'ordre ne dit rien. */
export function drawPlaces(def: MapDef, count: number, rng: Rng): number[] {
  const rooms = new Map<number, number[]>();
  def.pool.forEach((l, i) => {
    const k = roomOf(def.id, l.x, l.y);
    rooms.set(k, [...(rooms.get(k) ?? []), i]);
  });
  return rng.shuffle([...rooms.values()]).slice(0, count).map((l) => rng.pick(l)).sort((a, b) => a - b);
}

const fields = new WeakMap<MapDef, LightField>();
export function fieldOf(def: MapDef): LightField {
  let f = fields.get(def);
  if (!f) fields.set(def, (f = new LightField(def, spaceOf(def))));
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
    [[0.6, 0, 13.7, 3.5], "plante", "banc", "poubelle", "extincteur"],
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
/** Là où l'on pose des choses : le sol, et l'étage. */
const FLOORS: Record<MapId, readonly number[]> = { rue: [0, 3.4], casino: [0, 3.6], metro: [PLATFORM, 5.1] };
const stages = new Map<string, Stage>();
/** Ce que le mobilier doit savoir d'une map, calculé une fois. */
function stage(id: MapId, small: boolean): Stage {
  let s = stages.get(keyOf(id, small));
  if (!s) {
    const { def, space, nav } = loadMap(id, small);
    const from = def.guards[0]!;
    // Sur un vrai sol : ni sur un banc ou une voiture, ni sur la voie, ni au fond d'une trappe de visite.
    const floor = (z: number): boolean => FLOORS[id].some((f) => Math.abs(z - f) < 0.05);
    const spots = nav.open.filter((i) => {
      const n = nav.nodes[i]!;
      return floor(n.z) && !(id === "metro" && n.y > 9.8 && n.y < 21.2 && n.z > 4) && !laned(def, n.x, n.y);
    });
    stages.set(keyOf(id, small), (s = { def, space, nav, reach: nav.reach(nav.at(from.x, from.y, from.z)), spots }));
  }
  return s;
}
/** Prépare chemins et lumière des trois maps d'avance : la première partie ne doit pas faire attendre les autres. */
export const warmMaps = (): void => MAP_IDS.forEach((id) => [false, true].forEach((small) => warmMap(id, small)));
/** Une seule : pour un joueur qui pourrait porter la partie. */
export const warmMap = (id: MapId, small: boolean): void => void bakeField(stage(id, small).def);

/** Ce qu'il faut de libre devant un passage, des deux côtés (m) : de quoi en sortir tout droit et se relever. */
const AHEAD = 1.6;
/** Cet objet boucherait-il une porte, une bouche d'aération, une fenêtre ou une échelle ? Le semis ne les connaissait pas. */
function inTheWay(def: MapDef, t: Thing, r: number): boolean {
  for (const g of def.gates) {
    if (Math.abs(g.z0 - t.z) > 1.2) continue;
    const [across, ahead] = g.along === "x" ? [Math.abs(t.x - g.x), Math.abs(t.y - g.y)] : [Math.abs(t.y - g.y), Math.abs(t.x - g.x)];
    if (across < g.w / 2 + r && ahead < AHEAD + r) return true;
  }
  return def.ladders.some((l) => (Math.abs(l.z0 - t.z) < 1 || Math.abs(l.z1 - t.z) < 1) && Math.hypot(l.x - t.x, l.y - t.y) < AHEAD + r);
}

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
    if (inTheWay(def, t, r)) return false;
    for (const s of [...def.thieves, ...def.guards]) if (Math.hypot(s.x - t.x, s.y - t.y) < r + 0.9 && Math.abs(s.z - t.z) < 1) return false;
    for (const s of [...def.pool, def.breaker]) if (Math.hypot(s.x - t.x, s.y - t.y) < r + 1.5 && Math.abs(s.z - t.z) < 2) return false;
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
