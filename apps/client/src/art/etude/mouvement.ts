import type { Rig } from "../../games/common/models/glb.js";
import type { Animator } from "../../games/common/models/figures.js";

/*
 * Étude 3D : ce qui donne du poids à un personnage, par-dessus les animations d'aujourd'hui. À appeler après `animator.update` ; la pose est
 * retouchée sur place. Rien de ceci ne change la partie : ni la place du corps, ni l'instant d'un tir.
 *
 *  - Le corps penche dans ses accélérations et ses virages, et s'abaisse quand il freine.
 *  - Un pied posé reste où il s'est posé. La jambe le suit par le calcul (cuisse et tibia), puis il rejoint l'animation en douceur.
 *  - La tête regarde où l'on va avant que le buste n'y tourne.
 *  - Un tir pousse l'épaule, le buste suit, la tête revient en dernier : trois ressorts, pas une animation de plus.
 */
type Q = [number, number, number, number];
type V = [number, number, number];
const mul = (a: Q, b: Q): Q => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const inv = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
const rot = (q: Q, v: V): V => {
  const [x, y, z, w] = q;
  const [tx, ty, tz] = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const long = (a: V): number => Math.hypot(a[0], a[1], a[2]);
const axe = (x: number, y: number, z: number, a: number): Q => { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; };
/** Plus court chemin d'une direction à l'autre. */
function arc(a: V, b: V): Q {
  const [la, lb] = [long(a), long(b)];
  const w = la * lb + dot(a, b);
  const q: Q = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], w];
  const l = Math.hypot(...q);
  return l < 1e-9 ? [0, 0, 0, 1] : [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
const borne = (v: number, m: number): number => Math.max(-m, Math.min(m, v));

/** Ressort amorti : `f` en hertz, `z` amortissement (1 : sans dépasser). */
class Ressort {
  x = 0;
  v = 0;
  constructor(private readonly f: number, private readonly z: number) {}
  suit(but: number, dt: number): number {
    const w = this.f * 2 * Math.PI;
    for (let r = dt; r > 0; r -= 0.004) {
      const h = Math.min(r, 0.004);
      this.v += (w * w * (but - this.x) - 2 * this.z * w * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

export interface Marche {
  /** Place et direction du corps, comme dans les règles. */
  x: number;
  y: number;
  dir: number;
  vx: number;
  vy: number;
  /** Où il regarde ; par défaut, où il va. */
  regard?: number;
}
interface Pied {
  cuisse: number;
  tibia: number;
  pied: number;
  pose: boolean;
  /** Où il s'est posé (plan des règles), et l'écart qui s'efface après le lever. */
  at: [number, number];
  ecart: [number, number];
}

/** Hauteur de cheville sous laquelle un pied porte le corps (m), et écart au-delà duquel il lâche prise. */
const PORTE = 0.135;
const LACHE = 0.24;

export class Mouvement {
  private readonly pieds: Pied[];
  private readonly n: number;
  private readonly os: Record<"bassin" | "dos" | "torse" | "cou" | "tete" | "sac", number>;
  private readonly penche = new Ressort(2.4, 0.85);
  private readonly roule = new Ressort(2.6, 0.85);
  private readonly baisse = new Ressort(3.0, 0.7);
  private readonly tourne = new Ressort(3.4, 0.9);
  private readonly recul = new Ressort(6.5, 0.42);
  private readonly tete = new Ressort(4.2, 0.4);
  private readonly balance = new Ressort(2.1, 0.22);
  private avant: { vx: number; vy: number; dir: number } | null = null;
  private readonly w: Q[];
  private readonly p: V[];

  constructor(private readonly rig: Rig) {
    this.n = rig.names.length;
    const i = (s: string): number => rig.names.indexOf(s);
    this.os = { bassin: i("bassin"), dos: i("dos"), torse: i("torse"), cou: i("cou"), tete: i("tete"), sac: i("sac") };
    this.pieds = ["g", "d"].map((c) => ({ cuisse: i(`cuisse_${c}`), tibia: i(`tibia_${c}`), pied: i(`pied_${c}`), pose: false, at: [0, 0], ecart: [0, 0] }));
    this.w = Array.from({ length: this.n }, (): Q => [0, 0, 0, 1]);
    this.p = Array.from({ length: this.n }, (): V => [0, 0, 0]);
  }

  /** Un tir vient de partir : l'image le montre tout de suite. `force` : 1 pour un fusil, 2 pour le canon. */
  tir(force = 1): void {
    this.recul.v += 5.2 * force;
    this.tete.v += 3.6 * force;
  }

  private lit(pose: Float32Array, b: number): Q {
    return [pose[b * 4]!, pose[b * 4 + 1]!, pose[b * 4 + 2]!, pose[b * 4 + 3]!];
  }
  /** Orientations et places de tous les os, dans le repère du personnage. */
  private chaine(pose: Float32Array): void {
    const { rig, n } = this;
    for (let b = 0; b < n; b++) {
      const q = this.lit(pose, b);
      const o: V = b === this.os.bassin ? [pose[n * 4]!, pose[n * 4 + 1]!, pose[n * 4 + 2]!] : [rig.offset[b * 3]!, rig.offset[b * 3 + 1]!, rig.offset[b * 3 + 2]!];
      const a = rig.parent[b]!;
      this.w[b] = a < 0 ? q : mul(this.w[a]!, q);
      this.p[b] = a < 0 ? o : add(this.p[a]!, rot(this.w[a]!, o));
    }
  }
  /** Tourne un os de `r`, donné dans le repère du personnage, autour de sa propre articulation. */
  private pivote(pose: Float32Array, b: number, r: Q): void {
    const a = this.rig.parent[b]!;
    const pa = a < 0 ? ([0, 0, 0, 1] as Q) : this.w[a]!;
    pose.set(mul(inv(pa), mul(r, mul(pa, this.lit(pose, b)))), b * 4);
  }

  applique(anime: Animator, dt: number, m: Marche): void {
    const { pose } = anime;
    const { n, os } = this;
    const v = this.avant ?? { vx: m.vx, vy: m.vy, dir: m.dir };
    const pas = Math.max(dt, 1e-3);
    // Accélération ressentie, dans le repère du corps : devant, et vers la gauche.
    const [ax, ay] = [(m.vx - v.vx) / pas, (m.vy - v.vy) / pas];
    const [c, s] = [Math.cos(m.dir), Math.sin(m.dir)];
    const devant = borne(ax * c + ay * s, 40);
    const gauche = borne(-ax * s + ay * c, 40);
    this.avant = { vx: m.vx, vy: m.vy, dir: m.dir };

    this.chaine(pose);
    // Les chevilles telles que l'animation les place, avant toute retouche.
    const buts = this.pieds.map((f) => [...this.p[f.pied]!] as V);
    const orient = this.pieds.map((f) => [...this.w[f.pied]!] as Q);

    // --- Poids : le corps penche où il pousse, et s'abaisse quand les jambes encaissent ---
    const tangage = borne(this.penche.suit(devant * 0.011, dt), 0.30);
    const roulis = borne(this.roule.suit(-gauche * 0.010, dt), 0.26);
    const bas = borne(this.baisse.suit((devant < 0 ? -devant * 0.0028 : devant * 0.0012) + Math.abs(gauche) * 0.0014, dt), 0.11);
    pose[n * 4 + 1]! -= Math.max(0, bas);
    // Le bassin avance ou recule sous le buste : le poids passe devant les appuis au départ, derrière au freinage.
    pose[n * 4 + 2]! += tangage * 0.16;
    this.pivote(pose, os.bassin, mul(axe(1, 0, 0, tangage * 0.55), axe(0, 0, 1, roulis * 0.6)));
    this.chaine(pose);
    this.pivote(pose, os.torse, mul(axe(1, 0, 0, tangage * 0.45), axe(0, 0, 1, roulis * 0.4)));

    // --- Regard : la tête d'abord, le buste ensuite ---
    const cap = m.regard ?? (Math.hypot(m.vx, m.vy) > 0.6 ? Math.atan2(m.vy, m.vx) : m.dir);
    const ecart = borne(Math.atan2(Math.sin(cap - m.dir), Math.cos(cap - m.dir)), 1.1);
    const lacet = this.tourne.suit(ecart, dt);
    this.chaine(pose);
    this.pivote(pose, os.torse, axe(0, 1, 0, lacet * 0.25));
    this.chaine(pose);
    // La tête garde l'horizon : elle rend une partie de ce que le corps a penché.
    this.pivote(pose, os.tete, mul(axe(0, 1, 0, borne(ecart - lacet * 0.25, 0.9) * 0.7), mul(axe(1, 0, 0, -tangage * 0.6), axe(0, 0, 1, -roulis * 0.7))));

    // --- Tir : épaule, buste, tête, chacun à son rythme ---
    const k = this.recul.suit(0, dt);
    const h = this.tete.suit(0, dt);
    if (Math.abs(k) + Math.abs(h) > 1e-4) {
      pose[n * 4 + 2]! -= k * 0.10;
      this.chaine(pose);
      this.pivote(pose, os.torse, mul(axe(1, 0, 0, -k * 0.55), axe(0, 1, 0, -k * 0.35)));
      this.chaine(pose);
      this.pivote(pose, os.tete, axe(1, 0, 0, k * 0.35 - h * 0.45));
    }
    // Ce qui pend (queue de cheval, sac, cape) retarde sur les virages.
    const b = borne(this.balance.suit(borne(-gauche * 0.03 - Math.atan2(Math.sin(m.dir - v.dir), Math.cos(m.dir - v.dir)) / pas * 0.05, 0.6), dt), 0.7);
    this.chaine(pose);
    this.pivote(pose, os.sac, axe(0, 0, 1, b));

    // --- Appuis ---
    this.chaine(pose);
    this.pieds.forEach((f, i) => {
      const but = buts[i]!;
      // La cheville de l'animation, dans le plan des règles.
      const gx = m.x + c * but[2] - s * but[0];
      const gy = m.y + s * but[2] + c * but[0];
      const porte = but[1] < PORTE;
      if (porte && !f.pose) (f.pose = true), (f.at = [gx + f.ecart[0], gy + f.ecart[1]]);
      if (f.pose) {
        f.ecart = [f.at[0] - gx, f.at[1] - gy];
        if (!porte || Math.hypot(...f.ecart) > LACHE) f.pose = false;
      }
      if (!f.pose) {
        const e = Math.exp(-dt / 0.07);
        f.ecart = [f.ecart[0] * e, f.ecart[1] * e];
      }
      this.jambe(pose, f, [but[0] - s * f.ecart[0] + c * f.ecart[1], but[1], but[2] + c * f.ecart[0] + s * f.ecart[1]], orient[i]!);
    });
  }

  /** Mène une cheville à sa place : le genou garde son plan, le pied garde son orientation. */
  private jambe(pose: Float32Array, f: Pied, but: V, pied: Q): void {
    const [H, K, A] = [this.p[f.cuisse]!, this.p[f.tibia]!, this.p[f.pied]!];
    const [l1, l2] = [long(add(K, H, -1)), long(add(A, K, -1))];
    const v = add(but, H, -1);
    const l = Math.max(0.12, Math.min(long(v), (l1 + l2) * 0.999));
    const u: V = [v[0] / long(v), v[1] / long(v), v[2] / long(v)];
    const g = add(K, H, -1);
    let e = add(g, u, -dot(g, u));
    if (long(e) < 1e-3) e = [0, 0, 1];
    const le = long(e);
    const cos = Math.max(-1, Math.min(1, (l1 * l1 + l * l - l2 * l2) / (2 * l1 * l)));
    const sin = Math.sqrt(1 - cos * cos);
    const genou: V = [u[0] * cos * l1 + (e[0] / le) * sin * l1, u[1] * cos * l1 + (e[1] / le) * sin * l1, u[2] * cos * l1 + (e[2] / le) * sin * l1];
    const fin: V = [u[0] * l, u[1] * l, u[2] * l];
    const q1 = arc(g, genou);
    const cuisse = mul(q1, this.w[f.cuisse]!);
    const q2 = arc(rot(q1, add(A, K, -1)), add(fin, genou, -1));
    const tibia = mul(q2, mul(q1, this.w[f.tibia]!));
    pose.set(mul(inv(this.w[this.rig.parent[f.cuisse]!]!), cuisse), f.cuisse * 4);
    pose.set(mul(inv(cuisse), tibia), f.tibia * 4);
    pose.set(mul(inv(tibia), pied), f.pied * 4);
  }

  /** Pour les mesures : place d'un os après retouche, dans le plan des règles, et sa hauteur. */
  place(anime: Animator, nom: string, m: Marche): [number, number, number] {
    this.chaine(anime.pose);
    const q = this.p[this.rig.names.indexOf(nom)]!;
    const [c, s] = [Math.cos(m.dir), Math.sin(m.dir)];
    return [m.x + c * q[2] - s * q[0], m.y + s * q[2] + c * q[0], q[1]];
  }
}
