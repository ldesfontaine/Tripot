import { INK, type Brush } from "./brush.js";

/*
 * Étincelles, poussière, ondes de choc : un stock fixe, rangé dans des tableaux de nombres. Quand il est
 * plein, le plus ancien cède sa place. Tout avance avec le temps écoulé.
 */

const SIZE = 220;
const Kind = { Spark: 1, Dust: 2, Ring: 3, Star: 4, Shard: 5, Glow: 6 } as const;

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

  /** Coup porté : éclat bref, traits dans le sens du coup, onde si c'est fort. */
  hit(x: number, y: number, dir: number, power: number, color: number): void {
    const k = Math.min(1.6, 0.55 + power / 700);
    this.add(Kind.Star, x, y, Math.random() * 6.28, 0, 25 * k, 95, 0xfff6e6);
    const n = Math.round((5 + 7 * k) * this.density);
    for (let q = 0; q < n; q++) {
      const a = (Math.random() - 0.5) * 2.1;
      const v = (260 + Math.random() * 560) * k;
      this.add(Kind.Spark, x, y, Math.cos(a) * v * dir, Math.sin(a) * v - 90, 3 + Math.random() * 2.4, 170 + Math.random() * 150, q % 3 ? color : 0xfff6e6);
    }
    if (power > 430) this.add(Kind.Ring, x, y, 0, 0, 58 * k, 210, 0xfff6e6);
  }

  dust(x: number, y: number, vx: number, n: number, color: number, size = 9): void {
    for (let q = 0; q < Math.ceil(n * this.density); q++)
      this.add(Kind.Dust, x + (Math.random() - 0.5) * 16, y - 2 - Math.random() * 5, vx * (0.5 + Math.random()) + (Math.random() - 0.5) * 70, -20 - Math.random() * 60, size * (0.6 + Math.random() * 0.7), 260 + Math.random() * 240, color);
  }

  /** Gerbe ronde : explosion, KO, échange de places. */
  burst(x: number, y: number, n: number, speed: number, color: number, light = 0): void {
    for (let q = 0; q < Math.ceil(n * this.density); q++) {
      const a = Math.random() * 6.28;
      const v = speed * (0.35 + Math.random() * 0.75);
      this.add(q % 3 ? Kind.Spark : Kind.Shard, x, y, Math.cos(a) * v, Math.sin(a) * v, 3.5 + Math.random() * 3, 320 + Math.random() * 320, q % 4 ? color : 0xfff6e6);
    }
    this.add(Kind.Ring, x, y, 0, 0, speed * 0.24, 320, 0xfff6e6);
    if (light) this.add(Kind.Glow, x, y, 0, 0, light, 260, color);
  }

  /** Sorti de l'arène : une gerbe qui revient du bord. */
  column(x: number, y: number, ux: number, uy: number, color: number): void {
    for (let q = 0; q < 26 * this.density; q++) {
      const a = (Math.random() - 0.5) * 0.7;
      const v = 380 + Math.random() * 1150;
      this.add(q % 2 ? Kind.Spark : Kind.Shard, x + (Math.random() - 0.5) * 50, y + (Math.random() - 0.5) * 50, (ux * Math.cos(a) - uy * Math.sin(a)) * v, (uy * Math.cos(a) + ux * Math.sin(a)) * v, 5 + Math.random() * 5, 380 + Math.random() * 380, q % 3 ? color : 0xfff6e6);
    }
    this.add(Kind.Ring, x, y, 0, 0, 130, 340, color);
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
      if (kind === Kind.Star) {
        star(b, this.x[i]!, this.y[i]!, size * (0.6 + k * 0.6), this.vx[i]!, color, k);
        continue;
      }
      if (kind === Kind.Ring) {
        const e = 1 - (1 - k) ** 3;
        b.ring(this.x[i]!, this.y[i]!, 8 + size * e, 9 * (1 - k) + 0.5, color, 0.8 * (1 - k));
        continue;
      }
      if (kind === Kind.Glow) {
        b.halo(this.x[i]!, this.y[i]!, size * (0.7 + k * 0.3), color, 0.8 * (1 - k));
        continue;
      }
      const vx = (this.vx[i] = this.vx[i]! * slow);
      const vy = (this.vy[i] = this.vy[i]! * slow + (kind === Kind.Dust ? -30 : 620) * dt);
      const x = (this.x[i] = this.x[i]! + vx * dt);
      const y = (this.y[i] = this.y[i]! + vy * dt);
      if (kind === Kind.Dust) b.disc(x, y, size * (0.7 + k * 0.9), color, 0.5 * (1 - k) ** 1.4);
      else if (kind === Kind.Spark) {
        // La longueur suit la vitesse : la même traînée à 30 ou 144 images par seconde.
        const l = 0.032 * (1 - k * 0.5);
        b.move(x, y).line(x - vx * l, y - vy * l).stroke(size * (1 - k * 0.7), color);
      } else {
        b.at(x, y, age * 0.012 + i, size * (1 - k * 0.6)).points(SHARD).fill(color).home();
      }
    }
  }

  clear(): void {
    this.kind.fill(0);
  }
}

const SHARD = [-1, -0.8, 1.1, -0.3, 0.6, 1, -0.7, 0.7];
const STAR = Array.from({ length: 16 }, (_, k) => {
  const a = (k / 16) * Math.PI * 2;
  const r = k % 2 ? 0.42 : k % 4 ? 0.8 : 1.15;
  return [Math.cos(a) * r, Math.sin(a) * r];
}).flat();

/** Éclat d'impact, deux dixièmes de seconde à peine. */
function star(b: Brush, x: number, y: number, r: number, a: number, color: number, k: number): void {
  b.at(x, y, a, r + 5).points(STAR).fill(INK, 1 - k);
  b.at(x, y, a, r).points(STAR).fill(color, 1 - k * 0.6).home();
}

/**
 * Secousse d'écran : une énergie qui retombe vite, jamais un tremblement aléatoire à chaque image. Le
 * réglage du joueur la réduit ou la coupe.
 */
export class Shake {
  private energy = 0;
  private t = 0;
  x = 0;
  y = 0;
  strength = 1;

  add(v: number): void {
    this.energy = Math.min(1, Math.max(this.energy, v));
  }

  update(ms: number): void {
    this.t += ms / 1000;
    this.energy *= Math.exp(-ms / 105);
    const e = this.energy ** 1.5 * 15 * this.strength;
    this.x = Math.sin(this.t * 71) * e;
    this.y = Math.sin(this.t * 89 + 1.3) * e * 0.75;
  }
}
