import type { Brush } from "./brush.js";
import { crescent } from "./figures.js";

/*
 * Effets de TheStick : des éclats blancs, un arc net au moment du coup, un peu de poussière, des morceaux
 * du décor. Un stock fixe, rangé dans des tableaux de nombres ; plein, le plus ancien cède sa place. Tout
 * avance avec le temps écoulé.
 */

const SIZE = 220;
const Kind = { Shard: 1, Dust: 2, Arc: 3, Chip: 4, Flash: 5, Star: 6 } as const;
const WHITE = 0xffffff;

export class Effects {
  private readonly kind = new Uint8Array(SIZE);
  private readonly color = new Uint32Array(SIZE);
  private readonly x = new Float32Array(SIZE);
  private readonly y = new Float32Array(SIZE);
  private readonly vx = new Float32Array(SIZE);
  private readonly vy = new Float32Array(SIZE);
  private readonly size = new Float32Array(SIZE);
  /** Temps vécu et durée (ms). */
  private readonly age = new Float32Array(SIZE);
  private readonly life = new Float32Array(SIZE);
  private next = 0;
  /** Part des particules gardées : moins au cran bas. */
  density = 1;

  private add(kind: number, x: number, y: number, vx: number, vy: number, size: number, life: number, color: number): void {
    const i = this.next;
    this.next = (i + 1) % SIZE;
    this.kind[i] = kind;
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.size[i] = size;
    this.life[i] = life;
    this.age[i] = 0;
    this.color[i] = color;
  }

  /** Éclats blancs qui partent dans la direction (ux, uy). */
  private shards(x: number, y: number, ux: number, uy: number, n: number, speed: number, size: number, color = WHITE): void {
    const dir = Math.atan2(uy, ux);
    for (let q = 0; q < Math.ceil(n * this.density); q++) {
      const a = dir + (Math.random() - 0.5) * 1.7;
      const v = speed * (0.35 + Math.random() * 0.9);
      this.add(Kind.Shard, x, y, Math.cos(a) * v, Math.sin(a) * v - 60, size * (0.5 + Math.random() * 0.8), 200 + Math.random() * 260, color);
    }
  }

  /**
   * Coup porté. Trois forces qui se distinguent d'un coup d'œil : 0 un éclat bref, 1 un arc net, 2 un arc
   * immense, un éclair et une gerbe. `color` : celle de qui encaisse.
   */
  hit(x: number, y: number, ux: number, uy: number, level: 0 | 1 | 2, color: number): void {
    const dir = Math.atan2(uy, ux);
    this.shards(x, y, ux, uy, [8, 12, 20][level]!, [520, 700, 1050][level]!, [3.2, 3.7, 4.4][level]!);
    this.shards(x, y, ux, uy, [2, 4, 7][level]!, [340, 460, 760][level]!, 3, color);
    this.add(Kind.Arc, x - ux * 18, y - uy * 18, dir, 0, [44, 64, 104][level]!, [130, 155, 190][level]!, WHITE);
    this.add(Kind.Star, x, y, dir, 0, [19, 32, 46][level]!, [70, 85, 100][level]!, WHITE);
  }

  dust(x: number, y: number, vx: number, n: number, color: number, size = 7): void {
    for (let q = 0; q < Math.ceil(n * this.density); q++)
      this.add(Kind.Dust, x + (Math.random() - 0.5) * 16, y - 2 - Math.random() * 4, vx * (0.5 + Math.random()) + (Math.random() - 0.5) * 90, -20 - Math.random() * 70, size * (0.4 + Math.random() * 0.7), 240 + Math.random() * 260, color);
  }

  /** Éclats du décor : morceaux de sol qui sautent et retombent. */
  chips(x: number, y: number, ux: number, n: number, color: number): void {
    for (let q = 0; q < Math.ceil(n * this.density); q++)
      this.add(Kind.Chip, x + (Math.random() - 0.5) * 40, y - 3, ux * (60 + Math.random() * 260) + (Math.random() - 0.5) * 260, -180 - Math.random() * 420, 2.6 + Math.random() * 4, 420 + Math.random() * 300, color);
  }

  /** Gerbe ronde : explosion, échange de places. */
  burst(x: number, y: number, n: number, speed: number, color: number, flash = 0): void {
    for (let q = 0; q < Math.ceil(n * this.density); q++) {
      const a = Math.random() * 6.28;
      const v = speed * (0.35 + Math.random() * 0.75);
      this.add(q % 3 ? Kind.Shard : Kind.Chip, x, y, Math.cos(a) * v, Math.sin(a) * v, 3 + Math.random() * 3, 320 + Math.random() * 320, q % 3 ? WHITE : color);
    }
    if (flash) this.add(Kind.Flash, x, y, 0, 0, flash, 100, WHITE);
  }

  /** Sorti de l'arène : une gerbe à sa couleur, qui revient du bord. */
  column(x: number, y: number, ux: number, uy: number, color: number): void {
    this.shards(x, y, ux, uy, 26, 1500, 6, color);
    this.shards(x, y, ux, uy, 12, 1100, 5);
  }

  draw(b: Brush, ms: number): void {
    const dt = Math.min(0.1, ms / 1000);
    b.home();
    const slow = Math.exp(-dt * 4.2);
    for (let i = 0; i < SIZE; i++) {
      const kind = this.kind[i]!;
      if (!kind) continue;
      const age = (this.age[i] = this.age[i]! + ms);
      const k = age / this.life[i]!;
      if (k >= 1) {
        this.kind[i] = 0;
        continue;
      }
      const color = this.color[i]!;
      const size = this.size[i]!;
      if (kind === Kind.Arc) {
        const open = 1 - (1 - Math.min(1, k * 2.6)) ** 2;
        crescent(b, this.x[i]!, this.y[i]!, this.vx[i]!, size * (0.7 + 0.5 * open), 0.95, size * 0.24 * (1 - k) + 1, color);
        continue;
      }
      if (kind === Kind.Star) {
        star(b, this.x[i]!, this.y[i]!, this.vx[i]!, size * (0.75 + 0.45 * Math.min(1, k * 3)), Math.max(0.15, 1 - k * k), color);
        continue;
      }
      if (kind === Kind.Flash) {
        b.disc(this.x[i]!, this.y[i]!, size * (1 - k), color);
        continue;
      }
      const chip = kind === Kind.Chip;
      const vx = (this.vx[i] = this.vx[i]! * (chip ? 1 - dt : slow));
      const vy = (this.vy[i] = this.vy[i]! * (chip ? 1 : slow) + (kind === Kind.Dust ? -20 : chip ? 1700 : 700) * dt);
      const x = (this.x[i] = this.x[i]! + vx * dt);
      const y = (this.y[i] = this.y[i]! + vy * dt);
      if (kind === Kind.Dust) b.disc(x, y, size * (1 - k * 0.7), color, 0.8);
      else if (chip) b.at(x, y, age * 0.012 + i, size * (1 - k * 0.5)).points(CHIP).fill(color).home();
      else {
        // La longueur suit la vitesse : la même traînée à 30 ou 144 images par seconde.
        const l = 0.024;
        b.move(x, y).line(x - vx * l, y - vy * l).stroke(size * (1 - k), color);
      }
    }
  }

  clear(): void {
    this.kind.fill(0);
  }
}

/** Étoile d'impact : des pointes longues dans l'axe du coup, courtes en travers. `left` : ce qu'il en reste (1 à 0). */
function star(b: Brush, x: number, y: number, a: number, r: number, left: number, color: number): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  b.start();
  for (let q = 0; q < 16; q++) {
    const t = (q / 16) * Math.PI * 2;
    const axis = Math.abs(Math.cos(t));
    const long = q % 2 ? 0.34 * left : (0.55 + 0.75 * axis ** 3) * (q % 4 ? 0.8 : 1);
    const [u, v] = [Math.cos(t) * long * r, Math.sin(t) * long * r];
    b.line(x + u * c - v * s, y + u * s + v * c);
  }
  b.close().fill(color);
}

const CHIP = [-1, -0.8, 1.1, -0.3, 0.6, 1, -0.7, 0.7];

/**
 * Secousse d'écran : l'image recule d'un coup dans le sens du choc, puis revient en vibrant. Jamais un
 * tremblement au hasard à chaque image. Le réglage du joueur la réduit ou la coupe.
 */
export class Shake {
  private energy = 0;
  private t = 0;
  private ux = 0;
  private uy = 0;
  x = 0;
  y = 0;
  strength = 1;

  add(v: number, ux = 0, uy = 0): void {
    if (v < this.energy) return;
    this.energy = Math.min(1, v);
    this.t = 0;
    this.ux = ux;
    this.uy = uy;
  }

  update(ms: number): void {
    this.t += ms / 1000;
    this.energy *= Math.exp(-ms / 115);
    const e = this.energy ** 1.4 * 20 * this.strength;
    const kick = Math.cos(this.t * 62) * e;
    const side = Math.sin(this.t * 83) * e * 0.55;
    const free = this.ux || this.uy ? 0 : 1;
    this.x = kick * this.ux - side * this.uy + free * side * 1.6;
    this.y = kick * this.uy + side * this.ux + free * kick * 0.6;
  }
}
