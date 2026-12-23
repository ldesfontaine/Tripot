import type { ArenaDef, Cloud, Mover, Solid, Spot } from "./arenas.js";

/*
 * Terrains à la graine. Une famille fixe la façon de se battre (une tour où l'on grimpe, un couloir où l'on
 * se cogne au plafond, un pont qui casse…) ; la graine choisit et place ses morceaux. Le même texte
 * « famille.ambiance.graine.joueurs » donne partout le même terrain : le serveur n'envoie que lui.
 * Rien ici n'utilise de sinus ni de hasard du navigateur, seulement des entiers.
 */

/** Hasard à graine : des entiers, les mêmes partout. */
export class Dice {
  private a: number;
  constructor(seed: number) {
    this.a = (Math.imul(seed + 1, 0x9e3779b1) ^ 0x5bd1e995) >>> 0;
  }
  private next(): number {
    this.a = (this.a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.a ^ (this.a >>> 15), this.a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }
  /** Entier de 0 à n - 1. */
  under(n: number): number {
    return this.next() % n;
  }
  /** De a à b, par pas de 10. */
  from(a: number, b: number): number {
    return a + this.under(Math.floor((b - a) / 10) + 1) * 10;
  }
  chance(percent: number): boolean {
    return this.under(100) < percent;
  }
  pick<T>(list: readonly T[]): T {
    return list[this.under(list.length)]!;
  }
}

/** Ce qu'une famille pose sur la table. */
class Plan {
  readonly solids: Solid[] = [];
  readonly fragile: number[] = [];
  readonly movers: Mover[] = [];
  readonly clouds: Cloud[] = [];
  readonly loose: { kind: number; x: number; y: number }[] = [];
  spawns: Spot[] = [];
  itemSpawns: Spot[] = [];
  /** Événements qui n'ont pas de sens ici. */
  without: number[] = [];

  /** Bloc flottant. */
  block(x: number, y: number, w: number, h = 54): this {
    this.solids.push({ x, y, w, h });
    return this;
  }
  /** Masse qui descend jusque sous l'écran. */
  mass(x: number, y: number, w: number): this {
    return this.block(x, y, w, 1200 - y);
  }
  /** Plancher fin : on le traverse par-dessous, on en descend avec Bas. */
  thin(x: number, y: number, w: number): this {
    this.solids.push({ x, y, w, h: 14, thin: true });
    return this;
  }
  tile(x: number, y: number, w: number): this {
    this.fragile.push(this.solids.length);
    return this.thin(x, y, w);
  }
  net(x: number, y: number, w: number): this {
    this.solids.push({ x, y, w, h: 16, bounce: true });
    return this;
  }
  belt(x: number, y: number, w: number, slide: number, h = 44): this {
    this.solids.push({ x, y, w, h, slide });
    return this;
  }
  /** Pente : des marches si basses qu'on les monte en courant. */
  slope(x: number, y: number, w: number, to: number): this {
    const n = Math.max(1, Math.round(Math.abs(to - y) / 9));
    for (let k = 0; k < n; k++) {
      const a = Math.round(x + (w * k) / n);
      const b = Math.round(x + (w * (k + 1)) / n);
      this.solids.push({ x: a, y: Math.round(y + ((to - y) * (k + 0.5)) / n), w: b - a, h: 1200 - Math.round(y + ((to - y) * (k + 0.5)) / n), hill: true });
    }
    return this;
  }
  /** Départs, du plus éloigné au plus proche : les deux premiers se valent, les quatre premiers aussi. */
  start(...at: [number, number][]): this {
    this.spawns = at.map(([x, y]) => ({ x, y }));
    return this;
  }
  gifts(...at: [number, number][]): this {
    this.itemSpawns = at.map(([x, y]) => ({ x, y }));
    return this;
  }
}

export interface Family {
  id: string;
  name: string;
  hint: string;
  /** Nombre de joueurs pour lequel le hasard ne la tire pas : la manche y serait trop courte (mesuré). */
  notFor?: number;
  /** Ambiances qui lui vont. */
  places: readonly string[];
  build(d: Dice, seats: number): Plan;
}

/** Largeur du monde (ARENA_W) : arenas.ts importe ce fichier, on ne peut pas la lui demander ici. */
const WIDTH = 1600;
const mid = WIDTH / 2;

export const FAMILIES: Record<string, Family> = {
  tour: {
    id: "tour",
    name: "La tour",
    hint: "On grimpe, et on fait tomber les autres.",
    places: ["toits", "chantier", "volcan", "cirque"],
    build(d, seats) {
      const p = new Plan();
      const half = d.from(210, 250) + (seats > 4 ? 40 : 0);
      p.mass(mid - half, 790, half * 2);
      let y = 790;
      let side = d.chance(50) ? 1 : -1;
      const ledges: [number, number, number][] = [];
      while (y > 250) {
        y -= d.from(120, 150);
        const w = d.from(190, 250);
        const x = side < 0 ? mid - half - d.from(0, 40) : mid + half - w + d.from(0, 40);
        if (d.chance(45)) p.block(x, y, w, 30);
        else p.thin(x, y, w);
        ledges.push([x, y, w]);
        // Un pan de mur en face : on s'y cogne au lieu de tomber.
        if (d.chance(55)) p.block(side < 0 ? mid + half + 6 : mid - half - 36, y - d.from(10, 30), 30, d.from(80, 110));
        side = -side;
      }
      const at = (k: number, q: number): [number, number] => [Math.round(ledges[k]![0] + ledges[k]![2] * q), ledges[k]![1]];
      p.start([mid - half + 50, 790], [mid + half - 50, 790], at(1, 0.5), at(0, 0.5), at(2, 0.5), at(3, 0.5));
      p.gifts(at(ledges.length - 1, 0.5), at(1, 0.5), at(2, 0.5), [mid, 750]);
      return p;
    },
  },
  couloir: {
    id: "couloir",
    name: "Le couloir",
    hint: "Plafond bas : on se cogne, on ne s'envole pas.",
    places: ["cave", "usine", "hotel", "volcan"],
    build(d, seats) {
      const p = new Plan();
      const wide = seats > 4 ? 100 : 0;
      const [left, right] = [120 - wide, WIDTH - 120 + wide];
      const tall = d.from(250, 300);
      const kind = d.pick([0, 1, 2, 2]);
      if (kind === 2) {
        // En dents de scie : le sol et le plafond montent et descendent ensemble.
        const n = 5;
        const w = (right - left) / n;
        const low = d.from(700, 740);
        const step = d.from(90, 130);
        const flip = d.under(2);
        const hole = d.pick([1, 3]);
        const at: [number, number][] = [];
        for (let k = 0; k < n; k++) {
          const y = low - ((k + flip) % 2) * step;
          const x = left + k * w;
          const cut = k === hole ? 55 : 0;
          p.mass(x + cut, y, w - cut * 2);
          p.block(x - (k ? 0 : 60), y - tall - 700, w + (k && k < n - 1 ? 0 : 60), 700);
          at.push([x + w / 2, y]);
        }
        p.start([left + 70, at[0]![1]], [right - 70, at[4]![1]], [at[1]![0], at[1]![1]], [at[3]![0], at[3]![1]], [at[2]![0] - 60, at[2]![1]], [at[2]![0] + 60, at[2]![1]]);
        p.gifts([at[2]![0], at[2]![1] - 60], [at[1]![0], at[1]![1] - 60], [at[3]![0], at[3]![1] - 60]);
        p.without = [2, 3, 8];
        return p;
      }
      const floor = d.from(620, 680);
      const roof = floor - tall;
      p.block(left - 60, roof - 700, right - left + 120, 700);
      const holes = kind ? [mid + d.from(-60, 60)] : [mid - d.from(230, 340), mid + d.from(230, 340)];
      let x = left;
      for (const h of holes) {
        const w = d.from(120, 150);
        p.mass(x, floor, h - w / 2 - x);
        x = h + w / 2;
      }
      p.mass(x, floor, right - x);
      const teeth = d.from(60, 110);
      if (kind) {
        for (const q of [-1, 1]) p.block(mid + q * d.from(280, 420) - 45, roof, 90, teeth);
        for (const q of [-1, 1]) p.thin(mid + q * 210 - 60, floor - 130, 120);
      } else {
        const lump = d.from(50, 80);
        p.block(mid - 70, floor - lump, 140, lump + 10);
        if (d.chance(50)) for (const q of [-1, 1]) p.block(mid + q * d.from(440, 520) - 40, roof, 80, teeth);
      }
      const mids: [number, number][] = kind ? [[mid - 210, floor - 130], [mid + 210, floor - 130]] : [[mid - 110, floor], [mid + 110, floor]];
      p.start([left + 90, floor], [right - 90, floor], mids[0]!, mids[1]!, [left + 200, floor], [right - 200, floor]);
      p.gifts([mid - 150, floor - 60], [mid + 150, floor - 60], [left + 180, floor - 60], [right - 180, floor - 60]);
      p.without = [2, 3, 8];
      return p;
    },
  },
  pont: {
    id: "pont",
    name: "Le pont",
    hint: "Deux îles, et un pont qui ne tient pas.",
    places: ["volcan", "nuages", "toits", "pistes"],
    build(d, seats) {
      const p = new Plan();
      const w = d.from(230, 340) + (seats > 4 ? 60 : 0);
      const inset = d.from(60, 130);
      // Les deux îles à la même hauteur, ou l'une au-dessus de l'autre : le pont grimpe alors.
      const y = d.from(590, 650);
      const tilt = d.chance(40) ? d.from(60, 100) * (d.chance(50) ? 1 : -1) : 0;
      const [yl, yr] = [y + tilt / 2, y - tilt / 2];
      const deep = d.chance(40);
      for (const [x, top] of [[inset, yl], [WIDTH - inset - w, yr]] as const) deep ? p.block(x, top, w, d.from(110, 170)) : p.mass(x, top, w);
      const [a, b] = [inset + w, WIDTH - inset - w];
      const n = Math.round((b - a) / 150);
      const pier = d.chance(70) && n > 4 ? Math.floor(n / 2) : -1;
      for (let k = 0; k < n; k++) {
        const q = Math.min(k, n - 1 - k);
        const l = Math.round(a + ((b - a) * k) / n);
        const side = Math.round(a + ((b - a) * (k + 1)) / n) - l - 6;
        const level = Math.round(yl + ((yr - yl) * (k + 0.5)) / n) + (tilt ? 4 : Math.min(3, q) * 14 + 4);
        // Une pile au milieu : le seul appui sûr.
        if (k === pier) p.mass(l + 13, level, side - 20);
        else p.tile(l + 3, level, side);
      }
      const up = d.under(3);
      if (up === 0) p.thin(mid - 115, y - d.from(180, 210), 230);
      else if (up === 1) for (const q of [-1, 1]) p.thin(mid + q * d.from(200, 280) - 70, y - d.from(170, 200), 140);
      else for (let k = -2; k < 2; k++) p.tile(mid + k * 100 + 3, y - 190, 94);
      if (pier < 0) p.block(mid - 180, y + 170, 360, 40);
      else if (d.chance(50)) for (const q of [-1, 1]) p.block(mid + q * 230 - 90, y + 170, 180, 36);
      p.start([inset + w * 0.7, yl], [WIDTH - inset - w * 0.7, yr], [inset + w * 0.3, yl], [WIDTH - inset - w * 0.3, yr], [inset + w * 0.5, yl], [WIDTH - inset - w * 0.5, yr]);
      p.gifts([mid, y - 250], [inset + w * 0.5, yl - 60], [WIDTH - inset - w * 0.5, yr - 60]);
      return p;
    },
  },
  cuvette: {
    id: "cuvette",
    name: "La cuvette",
    hint: "Tout le monde retombe au fond.",
    places: ["pistes", "chantier", "cave", "roue"],
    build(d, seats) {
      const p = new Plan();
      const bottom = d.from(760, 800);
      const flat = d.from(120, 230) + (seats > 4 ? 40 : 0);
      const terraces = d.chance(45);
      const rims: [number, number, number][] = [];
      // Les deux versants n'ont pas toujours la même hauteur.
      const uneven = d.chance(45) ? d.from(60, 120) * (d.chance(50) ? 1 : -1) : 0;
      const rim = d.from(440, 520);
      const steep = d.from(230, 320);
      const half = d.from(90, 130);
      const lip = d.from(120, 170);
      for (const q of [-1, 1]) {
        const at = (from: number, w: number) => (q < 0 ? mid - from - w : mid + from);
        const top = rim + (q * uneven) / 2;
        if (terraces) {
          const rise = Math.round((bottom - top) / 4);
          for (let k = 1; k < 4; k++) p.mass(at(flat + ((k - 1) * (steep + half)) / 3, (steep + half) / 3 + 1), bottom - rise * k, (steep + half) / 3 + 1);
        } else {
          const shelf = Math.round((bottom + top) / 2);
          p.mass(at(flat + steep, half), shelf, half);
          if (q < 0) p.slope(mid - flat - steep, shelf + 60, steep, bottom);
          else p.slope(mid + flat, bottom, steep, shelf + 60);
        }
        p.mass(at(flat + steep + half, lip), top, lip);
        // Du côté du creux : on part vers le combat, pas vers le vide.
        rims.push([mid + q * (flat + steep + half + lip * 0.32), top, q]);
      }
      // Le fond a toujours un trou : au milieu, d'un côté, ou de part et d'autre d'un rocher.
      const inside = d.under(3);
      // Plus on est nombreux, plus il est large : sinon la manche s'éternise.
      const hole = (seats > 2 ? 60 : 10) + d.from(90, 110);
      if (inside === 0) {
        p.mass(mid - flat, bottom, flat - hole / 2).mass(mid + hole / 2, bottom, flat - hole / 2);
        p.thin(mid - 90, bottom - 160, 180);
      } else if (inside === 1) p.mass(mid - flat + hole, bottom, flat * 2 - hole);
      else {
        const rock = Math.max(90, flat * 2 - hole * 2);
        p.mass(mid - rock / 2, bottom - d.from(0, 60), rock);
      }
      if (d.chance(50)) p.thin(mid - 270, rim + 80, 150).thin(mid + 120, rim + 80, 150);
      else p.thin(mid - 100, rim + 60, 200);
      const [l, r] = rims;
      p.start([l![0], l![1]], [r![0], r![1]], [mid - flat - steep / 2, bottom - 60], [mid + flat + steep / 2, bottom - 60], [l![0] - 30, l![1]], [r![0] + 30, r![1]]);
      p.gifts([mid, rim], [mid - flat + 40, bottom - 60], [mid + flat - 40, bottom - 60]);
      p.without = [2, 8];
      return p;
    },
  },
  colline: {
    id: "colline",
    name: "La colline",
    hint: "Qui tient le sommet tient la manche.",
    places: ["roue", "pistes", "train", "nuages"],
    build(d, seats) {
      const p = new Plan();
      const [left, right] = [d.from(110, 180), WIDTH - d.from(110, 180)];
      const foot = d.from(740, 780);
      const wide = seats > 4 ? 50 : 0;
      const kind = d.under(4);
      p.without = [2, 8];
      if (kind === 0) {
        // Une butte, le sommet rarement au milieu.
        const top = d.from(440, 520);
        const summit = d.from(120, 190) + wide;
        const peak = mid + d.pick([-1, 1]) * d.from(60, 220);
        p.mass(left, foot, 110).slope(left + 110, foot, peak - summit / 2 - left - 110, top).mass(peak - summit / 2, top, summit);
        p.slope(peak + summit / 2, top, right - 110 - peak - summit / 2, foot).mass(right - 110, foot, 110);
        const over = peak > mid ? left + 90 : right - 260;
        p.thin(over, foot - d.from(210, 240), 170);
        p.start([left + 50, foot], [right - 50, foot], [over + 85, foot - 220], [peak, top], [left + 250, foot], [right - 250, foot]);
        p.gifts([peak, top - 80], [over + 85, foot - 290], [mid, foot - 330]);
      } else if (kind === 1) {
        // Deux bosses, un trou entre elles.
        const top = d.from(520, 580);
        const hole = d.from(120, 150);
        const cap = d.from(100, 150) + wide;
        for (const q of [-1, 1]) {
          const at = (x: number, w: number) => (q < 0 ? mid - x - w : mid + x);
          const run = 300;
          const down = 170;
          p.mass(at(hole / 2, 70), foot, 70);
          if (q < 0) p.slope(at(hole / 2 + 70, down), top, down, foot).slope(at(hole / 2 + 70 + down + cap, run), foot, run, top);
          else p.slope(at(hole / 2 + 70, down), foot, down, top).slope(at(hole / 2 + 70 + down + cap, run), top, run, foot);
          p.mass(at(hole / 2 + 70 + down, cap), top, cap);
        }
        p.thin(mid - 90, top - d.from(20, 60), 180);
        const c = hole / 2 + 70 + 170 + cap / 2;
        p.start([mid - c, top], [mid + c, top], [mid - c - 280, foot], [mid + c + 280, foot], [mid - 110, foot], [mid + 110, foot]);
        p.gifts([mid, top - 120], [mid - c, top - 60], [mid + c, top - 60]);
      } else if (kind === 2) {
        // Une longue rampe, puis la falaise.
        const top = d.from(400, 460);
        const cap = d.from(170, 230) + wide;
        const edge = right - d.from(170, 230);
        p.mass(left, foot, 130).slope(left + 130, foot, edge - cap - left - 130, top).mass(edge - cap, top, cap);
        // Au pied de la falaise, un îlot d'où remonter.
        p.mass(edge + 90, foot - d.from(80, 140), 130).thin(edge + 60, top + 150, 120);
        p.thin(left + 210, foot - 260, 190);
        p.start([left + 300, foot - 260], [edge + 155, foot - 110], [left + 60, foot], [edge - 60, top], [left + 420, foot], [edge - cap + 40, top]);
        p.gifts([edge - cap / 2, top - 70], [left + 300, foot - 330], [mid, foot - 300]);
      } else {
        // Un cratère : deux crêtes, et le vide au milieu.
        const top = d.from(500, 550);
        const mouth = d.from(200, 260);
        const lip = d.from(90, 120) + wide;
        for (const q of [-1, 1]) {
          const at = (x: number, w: number) => (q < 0 ? mid - x - w : mid + x);
          const run = d.from(330, 400);
          p.mass(at(mouth / 2, lip), top, lip);
          if (q < 0) p.slope(at(mouth / 2 + lip, run), foot, run, top);
          else p.slope(at(mouth / 2 + lip, run), top, run, foot);
          p.mass(at(mouth / 2 + lip + run, 90), foot, 90);
        }
        p.block(mid - 55, top + d.from(110, 140), 110, 40);
        p.thin(mid - 80, top - d.from(170, 200), 160);
        const c = mouth / 2 + lip / 2;
        p.start([mid - c, top], [mid + c, top], [mid - c - 350, foot], [mid + c + 350, foot], [mid - c - 180, foot], [mid + c + 180, foot]);
        p.gifts([mid, top - 260], [mid - c, top - 60], [mid + c, top - 60]);
      }
      return p;
    },
  },
  dalles: {
    id: "dalles",
    name: "Les dalles",
    hint: "Le sol casse sous les pas. Bouge.",
    notFor: 3,
    places: ["volcan", "toits", "usine", "hotel"],
    build(d, seats) {
      const p = new Plan();
      const kind = d.under(3);
      const w = 150;
      const n = seats > 4 ? 10 : d.pick([8, 9]);
      const y = d.from(630, 670);
      const x0 = Math.round(mid - (n * w) / 2);
      const at = (k: number): [number, number] => [x0 + k * w + w / 2, y];
      const sure = 2;
      for (let k = 0; k < n; k++) {
        const solid = k === sure || k === n - 1 - sure || k === Math.floor(n / 2);
        // À plat, en créneaux, ou en deux moitiés décalées.
        const level = kind === 1 ? (k % 2 ? 0 : -70) : kind === 2 ? (k < n / 2 ? 0 : -60) : 0;
        if (solid) p.block(x0 + k * w + 3, y + level, w - 6, 46);
        else p.tile(x0 + k * w + 3, y + level, w - 6);
      }
      const y2 = (k: number) => y + (kind === 1 ? (k % 2 ? 0 : -70) : kind === 2 ? (k < n / 2 ? 0 : -60) : 0);
      // Le filet de sécurité : des pierres, dessous.
      if (d.chance(50)) p.block(mid - 190, y + d.from(150, 180), 380, 40);
      else for (const q of [-1, 1]) p.block(mid + q * d.from(280, 340) - 100, y + d.from(150, 180), 200, 40);
      // Au-dessus, un seul perchoir, solide lui aussi.
      p.thin(mid - 110, y - d.from(200, 220), 220);
      const spot = (k: number): [number, number] => [at(k)[0], y2(k)];
      p.start(spot(sure), spot(n - 1 - sure), [mid, y - 210], spot(Math.floor(n / 2)), spot(0), spot(n - 1));
      p.gifts([mid, y - 280], [at(1)[0], y - 120], [at(n - 2)[0], y - 120]);
      return p;
    },
  },
  escalier: {
    id: "escalier",
    name: "L'escalier",
    hint: "En haut on domine, en bas on tombe moins loin.",
    places: ["hotel", "toits", "chantier", "train"],
    build(d, seats) {
      const p = new Plan();
      const n = seats > 4 ? 7 : d.pick([5, 6]);
      const [left, right] = [d.from(130, 190), WIDTH - d.from(130, 190)];
      const w = (right - left) / n;
      const rise = d.from(70, 100);
      const low = 800;
      const flip = d.chance(50);
      const spot: [number, number][] = [];
      for (let k = 0; k < n; k++) {
        const y = low - k * rise;
        const x = Math.round(flip ? right - (k + 1) * w : left + k * w);
        p.mass(x, y, Math.round(w) + 1);
        spot.push([Math.round(x + w / 2), y]);
      }
      // Une passerelle pour prendre l'escalier à revers.
      const [bx] = spot[1]!;
      p.thin(bx - 100, low - rise - d.from(180, 200), 200);
      p.thin(spot[Math.floor(n / 2)]![0] - 90, low - n * rise - d.from(40, 80), 180);
      // Personne ne commence tout en haut, ni tout en bas : les deux passerelles servent aussi de départ.
      const m = Math.floor(n / 2);
      p.start(spot[1]!, spot[n - 2]!, [bx, low - rise - 190], [spot[m]![0], low - n * rise - 60], spot[0]!, spot[n - 1]!);
      p.gifts([spot[Math.floor(n / 2)]![0], spot[Math.floor(n / 2)]![1] - 60], [bx, low - rise - 260], [spot[n - 2]![0], spot[n - 2]![1] - 60]);
      p.without = [2, 8];
      return p;
    },
  },
  bloc: {
    id: "bloc",
    name: "Le bloc",
    hint: "On ne voit pas qui arrive de l'autre côté.",
    places: ["usine", "chantier", "cave", "train"],
    build(d, seats) {
      const p = new Plan();
      const w = d.from(330, 440);
      const [top, base] = [d.from(340, 390), d.from(600, 630)];
      const shape = d.under(4);
      if (shape === 0) p.block(mid - w / 2, top, w, base - top);
      // Un T, un sablier renversé, ou deux moitiés avec un puits entre elles.
      else if (shape === 1) p.block(mid - w / 2 - 60, top, w + 120, 90).block(mid - w / 2 + 90, top + 90, w - 180, base - top - 90);
      else if (shape === 2) p.block(mid - w / 2 + 90, top, w - 180, base - top - 90).block(mid - w / 2 - 20, base - 90, w + 40, 90);
      else p.block(mid - w / 2 - 50, top, w / 2 - 10, base - top).block(mid + 60, top, w / 2 - 10, base - top);
      const wing = d.from(230, 320) + (seats > 4 ? 60 : 0);
      const gap = d.from(70, 110);
      const y = d.from(600, 650);
      p.block(mid - w / 2 - gap - wing, y, wing, 50).block(mid + w / 2 + gap, y, wing, 50);
      const under = d.from(150, 170);
      p.block(mid - w / 2 - 20, base + under, w + 40, 50);
      const perch = d.from(90, 130);
      for (const q of [-1, 1]) p.thin(mid + q * (w / 2 + gap + d.from(80, 150)) - 70, top + perch, 140);
      const [a, b] = [mid - w / 2 - gap - wing, mid + w / 2 + gap + wing];
      p.start([a + 60, y], [b - 60, y], [a + wing - 50, y], [b - wing + 50, y], [mid - 130, top], [mid + 130, top]);
      p.gifts([mid - (shape === 3 ? 130 : 0), top - 60], [mid, base + 90], [a + 120, y - 60], [b - 120, y - 60]);
      p.without = [8];
      return p;
    },
  },
  plateau: {
    id: "plateau",
    name: "Le plateau",
    hint: "Tout petit. Ça ne dure pas.",
    places: ["nuages", "cirque", "roue", "toits"],
    build(d, seats) {
      const p = new Plan();
      const w = d.from(430, 540) + (seats - 2) * 50;
      const y = d.from(590, 640);
      const [a, b] = [mid - w / 2, mid + w / 2];
      const shape = 1 + d.under(3);
      let lift = 0;
      // Une bosse, une entaille, ou une marche : assez pour changer de place à prendre.
      if (shape === 1) p.block(a, y, w * 0.2, 90).slope(a + w * 0.2, y, w * 0.2, y - 50).mass(mid - w * 0.1, y - 50, w * 0.2).slope(mid + w * 0.1, y - 50, w * 0.2, y).block(b - w * 0.2, y, w * 0.2, 90);
      else if (shape === 2) p.block(a - 45, y, w / 2 - 10, 110).block(mid + 55, y, w / 2 - 10, 110).net(mid - 60, y + 190, 120);
      else {
        lift = 80;
        p.block(a, y, w * 0.55, 90).block(a + w * 0.55, y - lift, w * 0.45, 90 + lift);
      }
      // Quelque chose y bouge toujours, ou rattrape.
      const extra = 1 + d.under(3);
      if (extra === 1) p.movers.push({ kind: "swing", x: mid, y: -300, length: y + 90, swing: 0.36, w: 150, period: 260, offset: d.from(0, 250) });
      else if (extra === 2) for (const q of [-1, 1]) p.net(mid + q * (w / 2 + 160) - 70, y + 150, 140);
      else p.movers.push({ kind: "lift", x: a - 230, y: y - 40, travel: 110, w: 130, period: 320, offset: 0 }, { kind: "lift", x: b + 100, y: y - 40, travel: 110, w: 130, period: 320, offset: 160 });
      p.start([mid - w * 0.38, y], [mid + w * 0.38, y - lift], [mid - w * 0.2, y], [mid + w * 0.2, y - lift], [mid - w * 0.3, y], [mid + w * 0.3, y - lift]);
      p.gifts([mid, y - 130], [mid - w * 0.3, y - 60], [mid + w * 0.3, y - 60 - lift]);
      p.without = [2];
      return p;
    },
  },
  balance: {
    id: "balance",
    name: "La balance",
    hint: "Quand un côté monte, l'autre descend.",
    places: ["cirque", "nuages", "roue", "chantier"],
    build(d, seats) {
      const p = new Plan();
      const period = d.from(420, 560);
      const kind = d.under(3);
      const extra = seats > 4 ? 60 : 0;
      const y = d.from(560, 610);
      /** Une poutre en tronçons de 60 px : entre deux voisins, jamais plus qu'une marche. */
      const beam = (cx: number, half: number, tip: number, offset: number) => {
        const n = Math.round(half / 60);
        for (let k = -n; k < n; k++) p.movers.push({ kind: "tilt", x: cx + k * 60, y, w: 60, lean: Math.round((Math.min(tip, n * 16) * (k + 0.5)) / n), period, offset });
      };
      if (kind === 0) {
        // Une seule grande poutre : qui est en haut glisse vers qui est en bas.
        const half = d.from(440, 520) + extra;
        beam(mid, half, d.from(120, 150), 0);
        p.mass(mid - 26, y + 60, 52);
        const over = d.under(3);
        const up = y - d.from(210, 230);
        if (over === 0) for (const q of [-1, 1]) p.thin(mid + q * d.from(210, 300) - 80, up, 160);
        else if (over === 1) p.thin(mid - 150, up, 300);
        else for (const q of [-1, 1]) p.mass(mid + q * (half + 130) - 65, y - d.from(60, 130), 130);
        const perch: [number, number][] = over === 0 ? [[mid - 255, up], [mid + 255, up]] : over === 1 ? [[mid - 90, up], [mid + 90, up]] : [[mid - half - 130, y - 100], [mid + half + 130, y - 100]];
        p.start([mid - half * 0.6, y], [mid + half * 0.6, y], perch[0]!, perch[1]!, [mid - half * 0.25, y], [mid + half * 0.25, y]);
        p.gifts([mid, y - 120], [mid - half * 0.5, y - 120], [mid + half * 0.5, y - 120]);
      } else if (kind === 1) {
        // Deux petites, qui ne penchent pas ensemble, et un poteau entre elles.
        const half = d.from(210, 250) + extra / 2;
        const gap = d.from(70, 90);
        const post = d.from(100, 140);
        const c = post / 2 + gap + half;
        beam(mid - c, half, 72, 0);
        beam(mid + c, half, 72, Math.round(period / 2));
        p.mass(mid - post / 2, y - d.from(20, 60), post).mass(mid - c - 22, y + 50, 44).mass(mid + c - 22, y + 50, 44);
        p.start([mid - c - 90, y], [mid + c + 90, y], [mid - c + 90, y], [mid + c - 90, y], [mid - c, y], [mid + c, y]);
        p.gifts([mid, y - 130], [mid - c, y - 120], [mid + c, y - 120]);
      } else {
        // Une poutre, et deux plateaux pendus à une poulie : l'un monte quand l'autre descend.
        const half = d.from(260, 320) + extra;
        beam(mid, half, 96, 0);
        p.mass(mid - 24, y + 50, 48);
        const w = 190;
        for (const [q, o] of [[-1, 0], [1, period / 2]] as const) p.movers.push({ kind: "lift", x: mid + q * (half + 80 + w / 2) - w / 2, y: y - 40, travel: 120, w, period, offset: Math.round(o) });
        p.start([mid - half - 80 - w / 2, y - 210], [mid + half + 80 + w / 2, y - 210], [mid - half * 0.6, y], [mid + half * 0.6, y], [mid - half * 0.2, y], [mid + half * 0.2, y]);
        p.gifts([mid, y - 130], [mid - half * 0.5, y - 120], [mid + half * 0.5, y - 120]);
      }
      p.without = [2, 8];
      return p;
    },
  },
  cage: {
    id: "cage",
    name: "La cage",
    hint: "Des murs partout, un sol qui renvoie. On sort par le haut ou par le trou.",
    places: ["cirque", "hotel", "cave"],
    build(d, seats) {
      const p = new Plan();
      const half = d.from(430, 540) + (seats > 4 ? 110 : 0);
      const y = 760;
      const top = d.from(150, 260);
      p.block(mid - half - 50, top, 50, 1200 - top).block(mid + half, top, 50, 1200 - top);
      const hole = d.from(130, 170);
      const kind = d.under(3);
      const h = d.from(500, 540);
      if (kind === 0) {
        // Trou au milieu, une toile de chaque côté.
        const ledge = d.from(170, 220);
        p.block(mid - half, y, ledge, 50).block(mid + half - ledge, y, ledge, 50);
        p.net(mid - half + ledge, y + 30, half - ledge - hole / 2).net(mid + hole / 2, y + 30, half - ledge - hole / 2);
        p.start([mid - half + 60, y], [mid + half - 60, y], [mid - half + 140, y], [mid + half - 140, y], [mid - 60, h], [mid + 60, h]);
        p.thin(mid - 130, h, 260);
      } else if (kind === 1) {
        // Un trou le long de chaque mur, une grande toile au centre.
        const net = d.from(110, 150);
        const deck = half - hole - net;
        p.block(mid - half + hole, y, deck, 50).block(mid + net, y, deck, 50).net(mid - net, y + 20, net * 2);
        p.start([mid - half + hole + 50, y], [mid + half - hole - 50, y], [mid - net - 50, y], [mid + net + 50, y], [mid - net - deck / 2, y], [mid + net + deck / 2, y]);
        p.block(mid - 60, h - 40, 120, 90);
      } else {
        // Le sol entier renvoie ; on ne se pose qu'en hauteur.
        p.net(mid - half, y + 30, half - hole / 2).net(mid + hole / 2, y + 30, half - hole / 2);
        for (const q of [-1, 1]) p.block(mid + q * (half - 110) - 110, h + 60, 220, 34);
        p.thin(mid - 120, h - 90, 240);
        p.start([mid - half + 60, h + 60], [mid + half - 60, h + 60], [mid - half + 150, h + 60], [mid + half - 150, h + 60], [mid - 60, h - 90], [mid + 60, h - 90]);
      }
      for (const q of [-1, 1]) if (kind < 2 && d.chance(75)) p.block(mid + q * (half - 65) - 65, h - d.from(40, 100), 130, 26);
      p.gifts([mid, h - 160], [mid - half + 100, h - 170], [mid + half - 100, h - 170]);
      p.without = [2, 8];
      return p;
    },
  },
  piliers: {
    id: "piliers",
    name: "Les piliers",
    hint: "De colonne en colonne. Chaque saut compte.",
    places: ["nuages", "volcan", "roue", "pistes"],
    build(d, seats) {
      const p = new Plan();
      const n = seats > 4 ? 7 : d.pick([5, 6]);
      const pitch = Math.floor(1300 / n);
      const spot: [number, number, number][] = [];
      const fat = d.under(n);
      let y = d.from(560, 660);
      for (let k = 0; k < n; k++) {
        // L'un d'eux est large : c'est la place à prendre.
        const w = Math.min(pitch - 60, k === fat ? 230 : d.from(120, 170));
        const x = Math.round(mid - (n * pitch) / 2 + k * pitch + (pitch - w) / 2);
        // Jamais plus d'un bon saut d'une colonne à l'autre, et jamais à plat.
        y = Math.max(420, Math.min(760, y + d.from(60, 130) * (y > 690 ? -1 : y < 500 ? 1 : d.chance(50) ? 1 : -1)));
        p.mass(x, y, w);
        spot.push([x + w / 2, y, w]);
      }
      const c = Math.floor(n / 2);
      p.thin(spot[c]![0] - 90, spot[c]![1] - d.from(180, 200), 180);
      // Des planches relient deux colonnes : un raccourci qui casse.
      for (const k of [d.under(2), n - 2 - d.under(2)]) {
        const [a, b] = [spot[k]!, spot[k + 1]!];
        const l = a[0] + a[2] / 2 + 4;
        const w = b[0] - b[2] / 2 - 4 - l;
        if (w > 50) p.tile(l, Math.round((a[1] + b[1]) / 2), w);
      }
      const at = (k: number): [number, number] => [spot[k]![0], spot[k]![1]];
      p.start(at(0), at(n - 1), at(1), at(n - 2), at(2), n > 5 ? at(n - 3) : [spot[c]![0] + 60, spot[c]![1] - 200]);
      p.gifts([spot[c]![0], spot[c]![1] - 260], at(1), at(n - 2));
      p.without = [2, 8];
      return p;
    },
  },
};

/** Ces deux moitiés-là se collent bien : tout y repose sur le même sol, ou presque. */
const HALVES = ["cuvette", "colline", "escalier", "piliers", "dalles", "pont", "couloir"] as const;

/** Deux familles collées : la moitié gauche de l'une, la moitié droite de l'autre. */
FAMILIES.moitie = {
  id: "moitie",
  name: "Moitié-moitié",
  hint: "Deux terrains en un. Choisis ton côté.",
  places: ["chantier", "toits", "volcan", "roue", "nuages", "usine"],
  build(d, seats) {
    const one = d.pick(HALVES);
    const two = d.pick(HALVES.filter((h) => h !== one));
    const p = new Plan();
    const sides = [FAMILIES[one]!.build(d, seats), FAMILIES[two]!.build(d, seats)];
    const starts: Spot[][] = [[], []];
    sides.forEach((from, q) => {
      const [lo, hi] = q ? [mid, 4000] : [-4000, mid];
      from.solids.forEach((s, k) => {
        const x = Math.max(lo, s.x);
        const w = Math.min(hi, s.x + s.w) - x;
        // Un reste trop étroit pour s'y tenir ne vaut pas la peine.
        if (w < (s.hill ? 1 : Math.min(s.w, 40))) return;
        if (from.fragile.includes(k)) p.fragile.push(p.solids.length);
        p.solids.push({ ...s, x, w });
      });
      starts[q] = from.spawns.filter((s) => (q ? s.x > mid + 20 : s.x < mid - 20));
      p.itemSpawns.push(...from.itemSpawns.filter((s) => (q ? s.x > mid + 20 : s.x < mid - 20)));
      for (const o of from.loose) if (q ? o.x > mid : o.x < mid) p.loose.push(o);
    });
    // Un départ d'un côté, un de l'autre.
    for (let k = 0; k < 3; k++) for (const list of starts) if (list[k]) p.spawns.push(list[k]!);
    p.itemSpawns.push({ x: mid, y: 330 });
    p.without = [2, 3, 8];
    return p;
  },
};

/** Ce qui arrive en plus, une fois sur deux ou trois : un accident, jamais le même d'une graine à l'autre. */
function accident(p: Plan, d: Dice, family: string): void {
  const flat = p.solids.map((s, k) => ({ s, k })).filter(({ s, k }) => !s.thin && !s.bounce && !s.hill && s.w >= 300 && s.y > 300 && !p.fragile.includes(k));
  const big = flat.length ? d.pick(flat) : null;
  switch (d.under(7)) {
    case 0:
      // Un trou dans un sol large.
      if (big && big.s.w >= 420) {
        const hole = d.from(120, 150);
        const at = big.s.x + Math.round((big.s.w * d.pick([35, 50, 65])) / 100);
        const end = big.s.x + big.s.w;
        p.solids.push({ ...big.s, x: at + hole / 2, w: end - at - hole / 2 });
        big.s.w = at - hole / 2 - big.s.x;
      }
      return;
    case 1:
      // Un muret : on s'y adosse, on s'y cogne.
      if (big) p.block(big.s.x + Math.round((big.s.w * d.pick([30, 50, 70])) / 100) - 18, big.s.y - d.from(70, 100), 36, 110);
      return;
    case 2:
      // Un bout de plafond.
      if (big && family !== "couloir") p.block(big.s.x + d.from(0, Math.max(0, big.s.w - 280)), big.s.y - d.from(270, 310), 280, 44);
      return;
    case 3: {
      // Une toile au bord du vide, qui en rattrape un sur deux.
      const x = Math.min(...p.solids.map((s) => s.x));
      if (x > 60) p.net(x - 170, d.from(780, 840), 130);
      return;
    }
    case 4: {
      // Une planche qui ne tient plus.
      const k = p.solids.findIndex((s, q) => s.thin && !p.fragile.includes(q));
      if (k >= 0) p.fragile.push(k);
      return;
    }
    case 5:
      // Un tapis roulant.
      if (big && big.s.h < 300) big.s.slide = d.from(120, 180) * (d.chance(50) ? 1 : -1);
      return;
    default:
      if (big) p.loose.push({ kind: d.pick([21, 22]), x: big.s.x + Math.round(big.s.w / 2), y: big.s.y - 60 });
  }
}

/** Plus large ou plus ramassé, plus haut ou plus plat, et une fois sur deux retourné. */
function shape(p: Plan, d: Dice): void {
  const wide = d.pick([90, 95, 100, 105]);
  const high = d.pick([90, 95, 100, 106]);
  const flip = d.chance(50);
  const X = (x: number, w = 0) => {
    const l = mid + ((x - mid) * wide) / 100;
    return flip ? WIDTH - l - w : l;
  };
  const Y = (y: number) => 760 + ((y - 760) * high) / 100;
  for (const s of p.solids) {
    const w = (s.w * wide) / 100;
    // Une masse descend toujours sous l'écran ; un plafond monte toujours au-dessus.
    const foot = s.y + s.h >= 1100 ? 1200 : Y(s.y + s.h);
    const y = s.y < -100 ? s.y : Y(s.y);
    Object.assign(s, { x: X(s.x, w), y, w, h: s.thin || s.bounce ? s.h : foot - y });
    if (s.slide && flip) s.slide = -s.slide;
  }
  for (const m of p.movers) {
    const w = (m.w * wide) / 100;
    if (m.kind === "swing") Object.assign(m, { x: X(m.x), length: m.length + (Y(m.y + m.length) - m.y - m.length), w });
    else if (m.kind === "lift") Object.assign(m, { x: X(m.x, w), y: Y(m.y), w });
    // Retournée, une poutre penche de l'autre côté : chaque tronçon garde sa course.
    else if (m.kind === "tilt") Object.assign(m, { x: X(m.x, w), y: Y(m.y), w });
  }
  // Les tronçons d'une poutre se suivent toujours de gauche à droite.
  if (flip) p.movers.reverse();
  for (const list of [p.spawns, p.itemSpawns, p.loose]) for (const o of list) Object.assign(o, { x: X(o.x), y: Y(o.y) });
}

/** Pose les départs sur le sol le plus proche, à distance les uns des autres. */
function settleIn(p: Plan, seats: number): void {
  const solid = p.solids.map((s) => s);
  for (const m of p.movers) if (m.kind === "lift") solid.push({ x: m.x, y: m.y - m.travel, w: m.w, h: 14, thin: true });
    else if (m.kind === "tilt") solid.push({ x: m.x - 20, y: m.y, w: m.w + 40, h: 36 });
  /** Le sol à cet endroit, au plus près de cette hauteur, avec la place de s'y tenir debout. */
  const floor = (x: number, y: number, frail: boolean): number | null => {
    let best: number | null = null;
    for (const [k, s] of solid.entries()) {
      if (s.bounce || (!frail && p.fragile.includes(k)) || s.w < 60 || x < s.x + 14 || x > s.x + s.w - 14 || s.y < 60 || s.y > 900) continue;
      if (solid.some((o) => o !== s && !o.thin && x + 20 > o.x && x - 20 < o.x + o.w && o.y < s.y - 1 && o.y + o.h > s.y - 90)) continue;
      if (best === null || Math.abs(s.y - y) < Math.abs(best - y)) best = s.y;
    }
    return best;
  };
  const lifted = p.movers.some((m) => m.kind === "lift" || m.kind === "tilt");
  p.spawns.forEach((s, k) => {
    // D'abord du solide, tout près ; sur une planche qui casse seulement s'il n'y a rien d'autre.
    for (let n = 0; n < 48; n++) {
      const q = n % 24;
      const x = s.x + (q % 2 ? 1 : -1) * Math.ceil(q / 2) * 45;
      const y = floor(x, s.y, n >= 24);
      if (y === null || p.spawns.slice(0, k).some((o) => Math.abs(o.x - x) < 88 && Math.abs(o.y - y) < 100)) continue;
      Object.assign(s, { x, y: lifted ? y - 40 : y });
      return;
    }
  });
  // Nombre impair : les paires d'abord, elles se valent. Puis, pour le dernier, la place la plus loin des autres,
  // sur du solide et loin d'un bord.
  if (seats % 2 === 0) return;
  const pairs = p.spawns.slice(0, seats - 1);
  let last = p.spawns[seats - 1] ?? pairs[0]!;
  let far = 0;
  for (const s of solid)
    for (let x = Math.ceil(s.x) + 48; x <= s.x + s.w - 48; x += 40) {
      if (s.w < 100 || floor(x, s.y, false) !== s.y) continue;
      const gap = Math.min(...pairs.map((o) => (x - o.x) ** 2 + (s.y - o.y) ** 2));
      if (gap > far) (far = gap), (last = { x, y: lifted ? s.y - 40 : s.y });
    }
  p.spawns = [...pairs, last];
}

export const FAMILY_IDS = Object.keys(FAMILIES);

export const terrainId = (family: string, place: string, seed: number, seats: number): string => `${family}.${place}.${seed}.${seats}`;

/** Le terrain décrit par ce texte, ou rien s'il n'en décrit aucun. */
export function buildTerrain(id: string): ArenaDef | null {
  const [family, place, seed, seats] = id.split(".");
  const f = Object.hasOwn(FAMILIES, family ?? "") ? FAMILIES[family!] : undefined;
  if (!f || !place || !f.places.includes(place) || !/^\d{1,10}$/.test(seed ?? "") || !/^[2-6]$/.test(seats ?? "")) return null;
  const d = new Dice(Number(seed));
  const p = f.build(d, Number(seats));
  if (d.chance(60)) accident(p, d, f.id);
  shape(p, d);
  settleIn(p, Number(seats));
  const down = (s: Spot): Spot => ({ x: Math.round(s.x), y: Math.round(s.y) });
  return {
    id,
    name: f.name,
    hint: f.hint,
    family: f.id,
    place,
    // On arrondit les bords, pas les largeurs : deux morceaux voisins se touchent toujours.
    solids: p.solids.map((s) => ({ ...s, x: Math.round(s.x), y: Math.round(s.y), w: Math.round(s.x + s.w) - Math.round(s.x), h: Math.round(s.h) })),
    ...(p.fragile.length ? { fragile: p.fragile } : {}),
    ...(p.movers.length ? { movers: p.movers.map((m) => (m.kind === "line" ? m : { ...m, x: Math.round(m.x), y: Math.round(m.y), w: Math.round(m.x + m.w) - Math.round(m.x) })) } : {}),
    ...(p.clouds.length ? { clouds: p.clouds } : {}),
    ...(p.loose.length ? { loose: p.loose.map((o) => ({ kind: o.kind, ...down(o) })) } : {}),
    ...(p.without.length ? { without: p.without } : {}),
    spawns: p.spawns.map(down),
    itemSpawns: p.itemSpawns.map(down),
  };
}
