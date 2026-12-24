import { Space, bakeField, type LightState, type MapDef, type Solid, type Torch } from "@tripot/shared/theheist";
import { AMBIANCES, Pat, type Skin } from "../../games/theheist/ambiance.js";
import { MATIERES, type Matiere } from "./matiere.glsl.js";
import type { Piece } from "./pieces.js";

/*
 * Étude 3D : un coin de casino de 6 × 6 m, décrit une fois pour toutes les versions et tous les moteurs. C'est une vraie map
 * pour le moteur de lumière du jeu : ses murs arrêtent les lampes, ses grilles se calculent de la même façon.
 * x vers l'est, y vers le nord, z vers le haut ; à l'image : (x, z, -y).
 */

const [A, B, HAUT] = [1, 7, 3.25];
const mur = (x0: number, y0: number, x1: number, y1: number, z0 = 0, z1 = HAUT + 0.3, look = "mur"): Solid => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, hw: (x1 - x0) / 2, hd: (y1 - y0) / 2, z0, z1, look });
export const LAMPES = [{ x: 4.2, y: 4.5, z: 2.15, r: 4.6, color: 0xffd59a, power: 0.95 }, { x: 6.72, y: 3.2, z: 2.0, r: 2.6, color: 0xffc878, power: 0.42 }];

export function coin(): MapDef {
  const spot = { x: 4, y: 2, z: 0, dir: 0 };
  return {
    id: "casino", name: "Le coin d'essai", w: 8, d: 8, small: true, ceiling: HAUT, event: "jackpot",
    solids: [mur(A - 0.3, A - 0.3, B + 0.3, A), mur(A - 0.3, B, B + 0.3, B + 0.3), mur(A - 0.3, A, A, B), mur(B, A, B + 0.3, B), mur(A, A, B, B, HAUT, HAUT + 0.3, "dalle"), mur(3.2, 3.95, 5.2, 5.05, 0.67, 0.80, "tapis"), mur(3.55, 4.2, 3.75, 4.8, 0, 0.67, "tapis"), mur(4.65, 4.2, 4.85, 4.8, 0, 0.67, "tapis")],
    lamps: LAMPES.map((l) => ({ ...l, mains: true, zone: 0, solid: true })),
    zones: [{ name: "coin", box: [0, 0, 8, 8, 0, 9] }], switches: [], signs: [], gates: [], ladders: [], byways: [], lanes: [], thieves: [spot], guards: [spot], pool: [], target: spot, breaker: spot,
    exits: [{ ...spot, r: 1, name: "" }, { ...spot, r: 1, name: "" }, { ...spot, r: 1, name: "" }], out: [0, 0, 8, 8], entries: [], backs: [spot],
  };
}
export const espace = (d: MapDef): Space => new Space(d.w, d.d, d.solids);
export const cuit = (d: MapDef): boolean => bakeField(d);

/** Meubles : place, avant du modèle, et ce qu'il faut pour leur ombre : demi-largeur, demi-profondeur, hauteur du plateau, plein. */
export const MEUBLES = [
  { id: "table_cartes", x: 4.2, y: 4.5, z: 0, dir: -Math.PI / 2, sol: [1.0, 0.55, 0.80, 0] },
  { id: "chaise", x: 3.75, y: 3.45, z: 0, dir: Math.PI / 2 + 0.35, sol: [0.25, 0.25, 0.48, 0] },
  { id: "chaise", x: 5.0, y: 5.6, z: 0, dir: -Math.PI / 2 - 0.2, sol: [0.25, 0.25, 0.48, 0] },
  { id: "vase", x: 6.4, y: 6.35, z: 0, dir: 0.4, sol: [0.20, 0.20, 0.55, 1] },
  { id: "vase", x: 1.75, y: 6.4, z: 0, dir: 1.2, sol: [0.20, 0.20, 0.55, 1] },
  // L'objet vedette : posé sur le tapis de jeu, la serrure vers la caméra.
  { id: "coffret", x: 3.86, y: 4.44, z: 0.778, dir: -2.25, sol: [0.13, 0.20, 0.10, 1] },
] as const;
/** Vues rapprochées, à la distance où l'œil juge une matière. */
export const VUES: Record<string, { de: [number, number, number]; vers: [number, number, number]; fov: number }> = {
  jeu: { de: [1.45, 1.35, 1.95], vers: [4.6, 4.9, 0.75], fov: 60 },
  coffret: { de: [3.36, 3.80, 1.16], vers: [3.86, 4.44, 0.86], fov: 40 },
  mur: { de: [5.1, 5.3, 1.35], vers: [6.6, 6.7, 0.70], fov: 50 },
  perso: { de: [2.0, 3.55, 1.45], vers: [3.15, 2.75, 1.12], fov: 46 },
  rasant: { de: [4.6, 5.2, 1.5], vers: [6.2, 6.8, 0.75], fov: 62 },
  sol: { de: [2.9, 2.1, 0.75], vers: [2.1, 4.6, 0.05], fov: 50 },
};
export const JOUEUR = { x: 3.15, y: 2.75, dir: 0.98, couleur: 0x4f8fd6 };

/** La même caméra pour toutes les photos : derrière l'épaule, à la distance du jeu. */
export const VUE = { de: [1.45, 1.35, 1.95], vers: [4.6, 4.9, 0.75], fov: 60 } as const;
export type Etat = "allumee" | "eteinte" | "torche" | "rasante";
export const ETATS: Etat[] = ["allumee", "eteinte", "torche"];

/** La torche du personnage, comme celle d'un vigile du jeu (portée 14 m, demi-angle 14°). */
export function torche(yaw = JOUEUR.dir, pitch = -0.13): Torch {
  const { x, y } = JOUEUR;
  return { slot: 0, x: x + Math.cos(yaw) * 0.45 + Math.sin(yaw) * 0.22, y: y + Math.sin(yaw) * 0.45 - Math.cos(yaw) * 0.22, z: 1.25, yaw, pitch, range: 14, cos: Math.cos((14 * Math.PI) / 180), power: 1.1 };
}
/** Une torche qui longe le mur et le tapis : c'est là qu'un relief se voit, ou manque. */
const RASANTE: Torch = { slot: 0, x: 4.5, y: 6.1, z: 1.25, yaw: 0.36, pitch: -0.2, range: 14, cos: Math.cos((30 * Math.PI) / 180), power: 1.1 };
export const lumiere = (e: Etat, balaie = 0): LightState => ({ lamps: new Uint8Array(LAMPES.length).fill(e === "allumee" ? 1 : 0), torches: e === "torche" ? [torche(JOUEUR.dir + balaie)] : e === "rasante" ? [RASANTE] : [], flashes: [] });

// --- Le lieu d'aujourd'hui : boîtes nues et motif dessiné par place.ts ------------------------------------------------

const S = AMBIANCES.casino.skins;
const lin = (c: number): number[] => [16, 8, 0].map((k) => { const v = ((c >> k) & 255) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
type P3 = [number, number, number];

/** Les attributs qu'attend `placeMaterial(light, { still: true })`. */
export function lieuActuel(): Record<"position" | "normal" | "color" | "alt" | "pat", { a: Float32Array; n: number }> {
  const out = { position: [] as number[], normal: [] as number[], color: [] as number[], alt: [] as number[], pat: [] as number[] };
  const quad = (q: [P3, P3, P3, P3], s: Skin): void => {
    const [a, b, , d] = q;
    const u = [0, 1, 2].map((i) => b[i]! - a[i]!);
    const v = [0, 1, 2].map((i) => d[i]! - a[i]!);
    const c = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const l = Math.hypot(...c);
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = q[i]!;
      out.position.push(p[0], p[2], -p[1]);
      out.normal.push(c[0]! / l, c[2]! / l, -c[1]! / l);
      out.color.push(...lin(s.color));
      out.alt.push(...lin(s.alt ?? s.color), s.lamp === undefined ? 1 : s.lamp + 2);
      out.pat.push(s.pat);
    }
  };
  const boite = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, s: Skin): void => {
    quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], s), quad([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], s);
    quad([[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], s), quad([[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], s);
    quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], s), quad([[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]], s);
  };
  quad([[A, A, 0], [B, A, 0], [B, B, 0], [A, B, 0]], AMBIANCES.casino.floor);
  quad([[A, A, 0.01], [2.4, A, 0.01], [2.4, B, 0.01], [A, B, 0.01]], { color: 0xddd3c0, alt: 0xb9ab92, pat: Pat.Marble });
  quad([[2.4, A, 0.012], [2.5, A, 0.012], [2.5, B, 0.012], [2.4, B, 0.012]], { color: 0xb68b40, pat: Pat.Plain });
  const m = S.mur!;
  for (const [a, b] of [[[B, A], [A, A]], [[B, B], [B, A]], [[A, B], [B, B]], [[A, A], [A, B]]] as [number, number][][]) {
    const pan = (z0: number, z1: number, s: Skin): void => quad([[a![0]!, a![1]!, z0], [b![0]!, b![1]!, z0], [b![0]!, b![1]!, z1], [a![0]!, a![1]!, z1]], s);
    pan(0, 0.95, { color: m.base!, pat: Pat.Plain });
    pan(0.95, HAUT, m);
  }
  quad([[A, B, HAUT], [B, B, HAUT], [B, A, HAUT], [A, A, HAUT]], { color: 0x5a4030, alt: 0x3d2a1f, pat: Pat.Plaster });
  boite(3.82, A, 4.18, B, HAUT - 0.35, HAUT, { color: 0x3d2a1f, pat: Pat.Plain });
  LAMPES.forEach((l, lamp) => {
    const z = l.z + 0.12;
    boite(l.x - 0.3, l.y - 0.3, l.x + 0.3 > B ? B : l.x + 0.3, l.y + 0.3, z, z + 0.06, { color: 0xb68b40, pat: Pat.Plain });
    boite(l.x - 0.22, l.y - 0.22, Math.min(B, l.x + 0.22), l.y + 0.22, z - 0.05, z, { color: l.color, pat: Pat.Glow, lamp });
    if (!lamp) boite(l.x - 0.015, l.y - 0.015, l.x + 0.015, l.y + 0.015, z + 0.06, HAUT, { color: 0xb68b40, pat: Pat.Plain });
  });
  return { position: { a: Float32Array.from(out.position), n: 3 }, normal: { a: Float32Array.from(out.normal), n: 3 }, color: { a: Float32Array.from(out.color), n: 3 }, alt: { a: Float32Array.from(out.alt), n: 4 }, pat: { a: Float32Array.from(out.pat), n: 1 } };
}

// --- Le lieu réaliste : les mêmes murs, avec des moulures qui prennent la lumière -------------------------------------

/** Assemble des faces en une pièce, à l'image : la matière dit le reste. */
class Atelier {
  private readonly p: number[] = [];
  private readonly n: number[] = [];
  private readonly c: number[] = [];
  private readonly m: number[] = [];
  private readonly i: number[] = [];

  sommet(p: P3, n: P3, mat: Matiere, fil: number, couleur: number, ao = 1, lueur = 0): number {
    const l = Math.hypot(...n) || 1;
    this.p.push(p[0], p[2], -p[1]);
    this.n.push(Math.round((n[0] / l) * 127), Math.round((n[2] / l) * 127), Math.round((-n[1] / l) * 127), 0);
    this.c.push(...lin(couleur).map((v) => Math.round(Math.sqrt(v) * 255)), 255);
    this.m.push(MATIERES.indexOf(mat) * 4 + fil, Math.round(ao * 255), 0, Math.round((lueur / 4) * 255));
    return this.p.length / 3 - 1;
  }
  face(q: [P3, P3, P3, P3], n: P3, mat: Matiere, fil: number, couleur: number, ao: [number, number, number, number] = [1, 1, 1, 1], lueur = 0): void {
    const k = q.map((p, j) => this.sommet(p, n, mat, fil, couleur, ao[j], lueur));
    this.i.push(k[0]!, k[1]!, k[2]!, k[0]!, k[2]!, k[3]!);
  }
  /** Profil (avancée depuis le mur, hauteur) mené tout autour de la pièce, coins en onglet. */
  moulure(profil: [number, number][], mat: Matiere, couleur: number): void {
    const coins = (d: number): [number, number][] => [[A + d, A + d], [B - d, A + d], [B - d, B - d], [A + d, B - d]];
    const dedans: [number, number][] = [[0, 1], [-1, 0], [0, -1], [1, 0]];
    const nor = profil.slice(1).map(([d, z], k) => { const [e, y] = profil[k]!; const l = Math.hypot(d - e, z - y) || 1; return [(z - y) / l, -(d - e) / l] as const; });
    // Deux faces presque dans le même plan partagent leur normale : une doucine, pas un escalier.
    const lisse = (k: number, autre: number): readonly [number, number] => {
      const [a, b] = [nor[k]!, nor[autre]];
      return b && a[0] * b[0] + a[1] * b[1] > 0.55 ? [a[0] + b[0], a[1] + b[1]] : a;
    };
    for (let s = 0; s < 4; s++) for (let k = 0; k + 1 < profil.length; k++) {
      const [d0, z0] = profil[k]!;
      const [d1, z1] = profil[k + 1]!;
      const [ix, iy] = dedans[s]!;
      const [a0, b0, a1, b1] = [coins(d0)[s]!, coins(d0)[(s + 1) % 4]!, coins(d1)[s]!, coins(d1)[(s + 1) % 4]!];
      const n = (q: readonly [number, number]): P3 => [ix * q[0], iy * q[0], q[1]];
      const fil = s % 2 ? 2 : 0;
      const creux = (d: number): number => 0.62 + 0.38 * Math.min(1, d / 0.02);
      const v = [this.sommet([...a0, z0], n(lisse(k, k - 1)), mat, fil, couleur, creux(d0)), this.sommet([...b0, z0], n(lisse(k, k - 1)), mat, fil, couleur, creux(d0)), this.sommet([...b1, z1], n(lisse(k, k + 1)), mat, fil, couleur, creux(d1)), this.sommet([...a1, z1], n(lisse(k, k + 1)), mat, fil, couleur, creux(d1))];
      this.i.push(v[0]!, v[2]!, v[1]!, v[0]!, v[3]!, v[2]!);
    }
  }
  /** Pièce tournée autour de la verticale : (rayon, hauteur). */
  tour(x: number, y: number, profil: [number, number][], seg: number, mat: Matiere, couleur: number, lueur = 0, fendu = 1): void {
    const base = this.p.length / 3;
    profil.forEach(([r, z], k) => {
      const [a, b] = [profil[Math.max(0, k - 1)]!, profil[Math.min(profil.length - 1, k + 1)]!];
      const [nr, nz] = [b[1] - a[1], -(b[0] - a[0])];
      for (let j = 0; j <= seg; j++) {
        const t = (j / seg) * Math.PI * 2 * fendu + (fendu < 1 ? Math.PI / 2 : 0);
        this.sommet([x + Math.cos(t) * r, y + Math.sin(t) * r, z], [Math.cos(t) * nr, Math.sin(t) * nr, nz], mat, 1, couleur, 1, lueur);
      }
    });
    for (let k = 0; k + 1 < profil.length; k++) for (let j = 0; j < seg; j++) {
      const a = base + k * (seg + 1) + j;
      this.i.push(a, a + 1, a + seg + 2, a, a + seg + 2, a + seg + 1);
    }
  }
  piece(): Piece {
    return { n: this.p.length / 3, position: Float32Array.from(this.p), normal: Int8Array.from(this.n), aCol: Uint8Array.from(this.c), aM: Uint8Array.from(this.m), index: Uint16Array.from(this.i) };
  }
}

/** Le lieu, puis ce qui luit (une pièce par lampe, qu'on éteint avec elle). */
export function lieuRealiste(): { lieu: Piece; lampes: Piece[] } {
  const a = new Atelier();
  const NOYER = 0x4a2e20;
  a.face([[2.4, A, 0], [B, A, 0], [B, B, 0], [2.4, B, 0]], [0, 0, 1], "moquette", 0, 0x4a1c22);
  a.face([[A, A, 0], [2.36, A, 0], [2.36, B, 0], [A, B, 0]], [0, 0, 1], "marbre", 0, 0xd3c9b6);
  // Seuil de laiton, bombé d'un cheveu : il accroche la lumière sur toute sa longueur.
  for (const [x0, x1, nx] of [[2.36, 2.38, -0.5], [2.38, 2.40, 0.5]] as const) a.face([[x0, A, nx < 0 ? 0 : 0.004], [x1, A, nx < 0 ? 0.004 : 0], [x1, B, nx < 0 ? 0.004 : 0], [x0, B, nx < 0 ? 0 : 0.004]], [nx, 0, 1], "laiton", 2, 0xb68b40);
  const pans: [[number, number], [number, number], P3, number][] = [[[A, A], [B, A], [0, 1, 0], 0], [[B, A], [B, B], [-1, 0, 0], 2], [[B, B], [A, B], [0, -1, 0], 0], [[A, B], [A, A], [1, 0, 0], 2]];
  for (const [p, q, n, fil] of pans) {
    const pan = (z0: number, z1: number, m: Matiere, c: number): void => a.face([[...q, z0], [...p, z0], [...p, z1], [...q, z1]], n, m, fil, c);
    pan(0, 0.9, "lambris", NOYER);
    pan(0.9, HAUT, "papier", 0xc2b08f);
  }
  // Plinthe, cimaise, corniche.
  a.moulure([[0.022, 0], [0.022, 0.075], [0.019, 0.082], [0.010, 0.088], [0.008, 0.096], [0, 0.098]], "noyer", NOYER);
  a.moulure([[0, 0.868], [0.010, 0.874], [0.014, 0.886], [0.024, 0.894], [0.034, 0.900], [0.036, 0.912], [0.032, 0.922], [0.020, 0.926], [0.016, 0.936], [0.008, 0.944], [0, 0.946]], "noyer", 0x533424);
  a.moulure([[0, HAUT - 0.20], [0.012, HAUT - 0.195], [0.016, HAUT - 0.175], [0.030, HAUT - 0.150], [0.060, HAUT - 0.110], [0.095, HAUT - 0.065], [0.105, HAUT - 0.040], [0.125, HAUT - 0.030], [0.128, HAUT]], "platre", 0xd8ccb4);
  a.face([[A, B, HAUT], [B, B, HAUT], [B, A, HAUT], [A, A, HAUT]], [0, 0, -1], "platre", 0, 0x5a4030);
  const [bx0, bx1, bz] = [3.84, 4.16, HAUT - 0.24];
  a.face([[bx0, B, bz], [bx1, B, bz], [bx1, A, bz], [bx0, A, bz]], [0, 0, -1], "noyer", 2, NOYER);
  a.face([[bx0, A, bz], [bx0, B, bz], [bx0, B, HAUT], [bx0, A, HAUT]], [-1, 0, 0], "noyer", 2, NOYER);
  a.face([[bx1, B, bz], [bx1, A, bz], [bx1, A, HAUT], [bx1, B, HAUT]], [1, 0, 0], "noyer", 2, NOYER);
  const lampes = LAMPES.map((l, k) => {
    const g = new Atelier();
    const z = l.z;
    if (k === 0) {
      // Suspension de table de jeu : coupole de laiton, tige, verre laiteux.
      a.tour(l.x, l.y, [[0.34, z + 0.02], [0.345, z + 0.035], [0.325, z + 0.075], [0.27, z + 0.135], [0.18, z + 0.185], [0.08, z + 0.215], [0.035, z + 0.225], [0.03, z + 0.27], [0.012, z + 0.285], [0.012, HAUT]], 40, "laiton", 0xb68b40);
      a.tour(l.x, l.y, [[0.335, z + 0.022], [0.31, z + 0.075], [0.25, z + 0.13]].reverse() as [number, number][], 40, "peint", 0xe8dcc2);
      g.tour(l.x, l.y, [[0.0, z + 0.03], [0.13, z + 0.04], [0.21, z + 0.075], [0.25, z + 0.125]], 32, "lueur", 0xffe2b4, 1.5);
    } else {
      a.tour(B - 0.10, l.y, [[0.02, z - 0.20], [0.028, z - 0.17], [0.012, z - 0.14], [0.012, z - 0.06], [0.05, z - 0.05], [0.055, z - 0.035]], 16, "laiton", 0xb68b40);
      a.face([[B - 0.002, l.y + 0.05, z - 0.26], [B - 0.002, l.y - 0.05, z - 0.26], [B - 0.002, l.y - 0.05, z + 0.02], [B - 0.002, l.y + 0.05, z + 0.02]], [-1, 0, 0], "laiton", 1, 0xb68b40);
      g.tour(B - 0.10, l.y, [[0.045, z - 0.035], [0.075, z + 0.02], [0.080, z + 0.07], [0.072, z + 0.12], [0.060, z + 0.14]], 18, "lueur", 0xffd7a0, 1.3);
    }
    return g.piece();
  });
  return { lieu: a.piece(), lampes };
}
/** La boîte où se cherchent les reflets, à l'image. */
export const BOITE = { min: [A, 0, -B] as P3, max: [B, HAUT, -A] as P3, sonde: [3.6, 1.45, -3.7] as P3 };
