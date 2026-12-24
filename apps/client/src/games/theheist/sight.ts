import * as THREE from "three";
import { PROPS, Walls, type GateDef, type MapDef, type Solid } from "@tripot/shared/theheist";

/*
 * Ce qu'un mur cache n'a pas à être dessiné. Chaque pièce du mobilier, chaque objet et chaque pan d'habillage a quelques points d'essai : si aucun ne se
 * voit depuis la caméra, la pièce attend. Seuls comptent les volumes pleins et opaques du lieu : une vitre, une grille ou une palissade à claire-voie
 * ne cachent rien. Un vrai objet et un joueur déguisé passent par le même essai, à la même place : l'absence de l'un ne dit rien de plus que celle de l'autre.
 */
const OPAQUE = new Set(["mur", "salon", "coulisse", "cloison", "dalle", "podium", "paravent", "ilot", "facade", "boutique", "hotel", "cabane", "pigeonnier", "conteneur", "quai", "tunnel", "carrelage", "technique", "panneau"]);
/** Marge : les bords libres des murs reculent d'autant, pour ce calcul seulement. Une pièce se dessine donc un peu avant de se voir, jamais après. */
const MARGIN = 0.2;
/** Un rayon arrêté si près du but l'est par ce que l'objet touche : il compte comme vu. */
const NEAR = 0.3;
/** Ce qui est dessiné est revu en ce nombre d'images, pour savoir s'il s'est caché. Ce qui est caché, lui, n'attend pas (frame). */
const TURN = 8;
/** Une pièce reste dessinée ce temps après s'être cachée (s). */
const HOLD = 0.4;
/** Rayons par image, au plus ou presque, pour chercher ce qui s'est caché. */
const RAYS = 900;
/** Au-delà, on ne cherche plus : ce qui n'a pas été revu se dessine. Jamais de retard pour gagner du temps. */
const LIMIT = 6000;

interface Item {
  /** Points d'essai, repère des règles. */
  pts: Float32Array;
  /** Par point, le dernier mur qui l'a caché : d'une image à l'autre c'est presque toujours le même, on l'essaie d'abord. */
  wall: Int16Array;
  ball: THREE.Sphere;
  shown: boolean;
  /** Dernière fois vue. */
  seen: number;
  inside: boolean;
  /** Point vu la dernière fois : on commence par lui. */
  hit: number;
  /** D'où l'essai a été fait : sans bouger, la réponse ne change pas. */
  from: THREE.Vector3;
  /** Image du dernier essai ; un objet, vrai ou déguisé, est revu à chacune. */
  turn: number;
  thing: boolean;
}
interface Fixed {
  mesh: THREE.InstancedMesh;
  at: Float32Array;
  color: Float32Array | null;
  items: Item[];
  /** Instances dessinées à la dernière image. */
  drawn: string;
  /** Ne sert que de tant à tant de mètres : un modèle et sa version de loin se partagent les mêmes places. */
  band: readonly [number, number];
}
/** Un grand modèle d'un seul tenant, découpé en carreaux : seuls les triangles des carreaux visibles sont envoyés à la carte. */
export interface Cell {
  /** Place dans la liste des triangles, et longueurs : ce qui compte au-delà de chaque distance de THIN, puis au cran bas de près, puis tout. */
  from: number;
  n: readonly number[];
}
/** De loin, un filet plus fin qu'un pixel ne sert à rien : passé cette distance (m), les triangles plus minces que cela (m) ne partent plus. */
export const THIN: readonly (readonly [number, number])[] = [[30, 0.05], [20, 0.03], [12, 0.02], [7.5, 0.0125]];
/** Rang, dans THIN, de la distance où un lustre laisse la place à sa version de loin. */
export const AWAY = 2;
/** Au cran bas, l'image a au plus 1,3 million de points (stage.ts) au lieu de 2,1 : la même finesse, en pixels, se perd plus tôt. */
const NEARER = 0.79;
/** Au cran haut, le petit détail s'arrête là (m). */
const FINE = 18;
interface Tiled {
  mesh: THREE.Mesh;
  source: Uint32Array;
  cells: readonly Cell[];
  items: Item[];
  /** Ce qui est parti de chaque carreau, et le poids du tout. */
  sent: Uint32Array;
  weight: number;
  stale: boolean;
  /** Ce qu'il fallait à la dernière image, et depuis combien d'images c'est pareil. */
  need: number;
  still: number;
}
/** Le même modèle sans ses triangles trop minces pour se voir au-delà de THIN[AWAY]. */
export function thinned(g: THREE.BufferGeometry, count: number): THREE.BufferGeometry {
  const { source, cells } = tile(g.getAttribute("position") as THREE.BufferAttribute, g.index!.array, [{ de: 0, bas: count, tout: count }], 1e3, 1e3);
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) out.setAttribute(name, a);
  const kept = cells.flatMap((c) => [...source.subarray(c.from, c.from + c.n[AWAY]!)]);
  out.setIndex(new THREE.BufferAttribute(Uint32Array.from(kept), 1));
  return out;
}
/** Un carreau qui ne se voit plus reste envoyé tant que le surplus ne pèse pas cette part de l'utile, ou tant que la vue bouge : on ne récrit pas la liste pour si peu. */
const WASTE = 0.15;
/** La vue ne change plus depuis ce nombre d'images : le surplus part. */
const STILL = 12;
const box = new THREE.Box3();
const one = new THREE.Box3();
const m = new THREE.Matrix4();
const v = new THREE.Vector3();

/** Où se pose le modèle d'un passage. */
export const seatOf = (g: GateDef): THREE.Matrix4 =>
  new THREE.Matrix4().makeRotationY(g.dir !== undefined ? g.dir + Math.PI / 2 : g.along === "x" ? 0 : Math.PI / 2).setPosition(g.x, g.kind === "trappe" ? g.z1 : g.z0, -g.y);
/** Tout ce qu'un passage peut occuper : la grille rangée à côté de sa bouche, les battants d'une entrée des deux côtés du mur. */
export function spanOf(g: GateDef, at = seatOf(g)): THREE.Box3 {
  const [wide, deep] = g.kind === "entree" ? [0.5, 0.9] : [1.45, 0.35];
  return new THREE.Box3(new THREE.Vector3(-wide * g.w, 0, -deep), new THREE.Vector3(wide * g.w, g.z1 - g.z0, deep)).applyMatrix4(at);
}
/** Points d'une boîte alignée, repère de l'image : coins un peu rentrés, milieu, et de quoi ne rien manquer sur une pièce longue. */
function pointsOf(b: THREE.Box3, fine: number, most: number): Float32Array {
  const size = [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z];
  const step = Math.max(fine, Math.max(...size) / most);
  const n = size.map((d) => Math.max(2, Math.ceil(d / step) + 1));
  const out: number[] = [];
  const at = (lo: number, hi: number, i: number, k: number): number => lo + (hi - lo) * (0.04 + (0.92 * i) / (k - 1));
  for (let i = 0; i < n[0]!; i++) for (let j = 0; j < n[1]!; j++) for (let k = 0; k < n[2]!; k++) {
    // Le dessus et les flancs suffisent.
    if (i && j && k && i < n[0]! - 1 && j < n[1]! - 1 && k < n[2]! - 1) continue;
    out.push(at(b.min.x, b.max.x, i, n[0]!), -at(b.min.z, b.max.z, k, n[2]!), at(b.min.y, b.max.y, j, n[1]!));
  }
  return Float32Array.from(out);
}
/** Range les triangles d'un modèle par carreaux de `side` mètres. `parts` : bouts de l'index, leur début en triangles « bas », puis tous. */
export function tile(at: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, index: ArrayLike<number>, parts: readonly { de: number; bas: number; tout: number }[], side: number, tall: number): { source: Uint32Array; cells: Cell[] } {
  const lists = new Map<string, number[][]>();
  const [u, w, t] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  /** Hauteur sur le plus grand côté. */
  const thick = (a: number, b: number, c: number): number => {
    u.fromBufferAttribute(at, a), w.fromBufferAttribute(at, b), t.fromBufferAttribute(at, c);
    const most = Math.max(u.distanceTo(w), w.distanceTo(t), t.distanceTo(u));
    return w.sub(u).cross(t.sub(u)).length() / Math.max(most, 1e-9);
  };
  for (const p of parts) for (let i = p.de; i < p.de + p.tout; i += 3) {
    const [a, b, c] = [index[i]!, index[i + 1]!, index[i + 2]!];
    const mid = (get: (k: number) => number, size: number): number => Math.floor((get(a) + get(b) + get(c)) / 3 / size);
    const k = `${mid((q) => at.getX(q), side)};${mid((q) => at.getZ(q), side)};${mid((q) => at.getY(q), tall)}`;
    let l = lists.get(k);
    if (!l) lists.set(k, (l = Array.from({ length: THIN.length + 2 }, () => [])));
    const h = i < p.de + p.bas ? thick(a, b, c) : -1;
    // Du plus épais au plus mince ; le détail des crans hauts en dernier.
    l[h < 0 ? THIN.length + 1 : THIN.filter(([, thin]) => h < thin).length]!.push(a, b, c);
  }
  const cells: Cell[] = [];
  const source = new Uint32Array(parts.reduce((n, p) => n + p.tout, 0));
  let n = 0;
  for (const l of lists.values()) {
    const from = n;
    const ends = l.map((some) => (source.set(some, n), (n += some.length) - from));
    cells.push({ from, n: ends });
  }
  return { source, cells };
}
/** Points d'essai d'un carreau : tous les 80 cm environ sur ses triangles, même les plus grands. */
function spotsOf(at: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, source: Uint32Array, c: Cell): { pts: Float32Array; ball: THREE.Sphere } {
  const taken = new Set<string>();
  const pts: number[] = [];
  const [a, b, d] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  one.makeEmpty();
  for (let i = c.from; i < c.from + c.n[THIN.length + 1]!; i += 3) {
    a.fromBufferAttribute(at, source[i]!), b.fromBufferAttribute(at, source[i + 1]!), d.fromBufferAttribute(at, source[i + 2]!);
    one.expandByPoint(a).expandByPoint(b).expandByPoint(d);
    const n = Math.min(12, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(d), d.distanceTo(a)) / 0.8));
    for (let j = 0; j <= n; j++) for (let k = 0; k <= n - j; k++) {
      v.copy(a).multiplyScalar(1 - (j + k) / n).addScaledVector(b, j / n).addScaledVector(d, k / n);
      const key = `${Math.round(v.x / 0.8)};${Math.round(v.y / 0.8)};${Math.round(v.z / 0.8)}`;
      if (!taken.has(key)) taken.add(key), pts.push(v.x, -v.z, v.y);
    }
  }
  return { pts: Float32Array.from(pts), ball: one.getBoundingSphere(new THREE.Sphere()) };
}

/** Les volumes pleins, leurs bords libres rognés ; un bord qui touche un autre mur reste, sinon la lumière du jour passerait par les angles. */
function trimmed(def: MapDef): Solid[] {
  const all = def.solids.filter((s) => OPAQUE.has(s.look) && !s.clear && !s.soft);
  const walls = new Walls(def.w, def.d, all);
  const held = (x: number, y: number, z: number): boolean => x < 0.1 || y < 0.1 || x > def.w - 0.1 || y > def.d - 0.1 || z < 0.05 || walls.around(x, y, z) >= 0;
  const spread = [-0.9, -0.45, 0, 0.45, 0.9];
  return all.map((s) => {
    if (s.ramp) return s;
    const mid = (s.z0 + s.z1) / 2;
    const tall = (s.z1 - s.z0) / 2;
    const free = (at: (u: number, v: number) => [number, number, number]): boolean => spread.some((u) => spread.some((v) => !held(...at(u, v))));
    let [x0, x1, y0, y1, z0, z1] = [s.x - s.hw, s.x + s.hw, s.y - s.hd, s.y + s.hd, s.z0, s.z1];
    // Une face mince n'a pas de bord : seuls reculent les bouts, le dessus et le dessous.
    if (s.hw > 0.3 && free((u, v) => [s.x - s.hw - 0.06, s.y + u * s.hd, mid + v * tall])) x0 += MARGIN;
    if (s.hw > 0.3 && free((u, v) => [s.x + s.hw + 0.06, s.y + u * s.hd, mid + v * tall])) x1 -= MARGIN;
    if (s.hd > 0.3 && free((u, v) => [s.x + u * s.hw, s.y - s.hd - 0.06, mid + v * tall])) y0 += MARGIN;
    if (s.hd > 0.3 && free((u, v) => [s.x + u * s.hw, s.y + s.hd + 0.06, mid + v * tall])) y1 -= MARGIN;
    if (tall > 0.3 && s.z1 < def.ceiling - 0.2 && free((u, v) => [s.x + u * s.hw, s.y + v * s.hd, s.z1 + 0.06])) z1 -= MARGIN;
    if (tall > 0.3 && s.z0 > 0.3 && free((u, v) => [s.x + u * s.hw, s.y + v * s.hd, s.z0 - 0.06])) z0 += MARGIN;
    return { ...s, x: (x0 + x1) / 2, hw: (x1 - x0) / 2, y: (y0 + y1) / 2, hd: (y1 - y0) / 2, z0, z1 };
  });
}
const itemOf = (pts: Float32Array, ball: THREE.Sphere): Item => ({ pts, wall: new Int16Array(pts.length / 3).fill(-1), ball, shown: true, seen: -9, inside: false, hit: 0, from: new THREE.Vector3(1e9, 0, 0), turn: -9, thing: false });

/** Coupe une géométrie sans index en pans, selon où tombe chaque triangle (repère des règles). */
export function split(g: THREE.BufferGeometry, zone: (x: number, y: number, z: number) => number): THREE.BufferGeometry[] {
  const at = g.getAttribute("position")!;
  const lists = new Map<number, number[]>();
  for (let i = 0; i + 2 < at.count; i += 3) {
    const k = zone((at.getX(i) + at.getX(i + 1) + at.getX(i + 2)) / 3, -(at.getZ(i) + at.getZ(i + 1) + at.getZ(i + 2)) / 3, (at.getY(i) + at.getY(i + 1) + at.getY(i + 2)) / 3);
    const l = lists.get(k);
    l ? l.push(i, i + 1, i + 2) : lists.set(k, [i, i + 1, i + 2]);
  }
  return [...lists.values()].map((list) => {
    const out = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) {
      const n = a.itemSize;
      const to = new Float32Array(list.length * n);
      list.forEach((from, k) => { for (let c = 0; c < n; c++) to[k * n + c] = a.getComponent(from, c); });
      out.setAttribute(name, new THREE.BufferAttribute(to, n));
    }
    out.computeBoundingSphere();
    return out;
  });
}

export class Sight {
  private readonly walls: Walls;
  private readonly fixed: Fixed[] = [];
  private readonly tiled: Tiled[] = [];
  private readonly parts: { mesh: THREE.Mesh; item: Item }[] = [];
  /** Endroits dont un autre dessine l'habillage (`place`) ; relus par `retard.ts`. */
  private readonly places: Item[] = [];
  private readonly things = new Map<string, Item & { x: number; y: number; z: number; k: number }>();
  private readonly all: Item[] = [];
  /** Tout ce qu'on essaie, objets compris ; refait quand un objet apparaît ou bouge. */
  private list: Item[] | null = null;
  private cursor = 0;
  private readonly eyes = Array.from({ length: 4 }, () => new THREE.Vector3());
  private readonly last = new THREE.Vector3();
  private readonly speed = new THREE.Vector3();
  private time = 0;
  private rays = 0;
  private count = 0;
  private low = false;
  /** Tout montrer : vue d'en haut, prise de vue, sonde de reflets. */
  off = false;

  constructor(def: MapDef) {
    this.walls = new Walls(def.w, def.d, trimmed(def));
  }

  /** Un modèle répété, posé une fois pour toutes. */
  adopt(mesh: THREE.InstancedMesh, band: readonly [number, number] = [0, Infinity]): void {
    const g = mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const items: Item[] = [];
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      one.copy(g.boundingBox!).applyMatrix4(m);
      // Un module encastré dans son mur se cherche un peu devant lui.
      const flush = (mesh.userData.flush as number | undefined) ?? 0;
      if (flush) (one.min.x -= flush), (one.max.x += flush), (one.min.z -= flush), (one.max.z += flush);
      items.push(itemOf(pointsOf(one, 0.5, 6), one.getBoundingSphere(new THREE.Sphere())));
    }
    this.all.push(...items);
    this.list = null;
    this.fixed.push({ mesh, at: Float32Array.from(mesh.instanceMatrix.array), color: mesh.instanceColor ? Float32Array.from(mesh.instanceColor.array) : null, items, drawn: "", band });
    this.swap(mesh);
    // Le tri se fait ici, instance par instance.
    mesh.frustumCulled = false;
  }
  /** Cran bas : les modèles qui ont une version allégée la prennent. */
  setLow(low: boolean): void {
    this.low = low;
    for (const f of this.fixed) this.swap(f.mesh);
    for (const t of this.tiled) t.stale = true;
  }
  private swap(mesh: THREE.InstancedMesh): void {
    const u = mesh.userData as { light?: THREE.BufferGeometry; full?: THREE.BufferGeometry };
    if (u.light) (u.full ??= mesh.geometry), (mesh.geometry = this.low ? u.light : u.full);
  }
  /** Rend les versions que rien n'affiche ; les autres partent avec le lieu. */
  dispose(): void {
    for (const { mesh } of this.fixed) for (const g of [mesh.userData.light, mesh.userData.full] as (THREE.BufferGeometry | undefined)[]) if (g && g !== mesh.geometry) g.dispose();
  }

  /** Un pan d'habillage d'un seul tenant : un de ses sommets tous les 70 cm sert d'essai. */
  part(mesh: THREE.Mesh): void {
    const at = mesh.geometry.getAttribute("position")!;
    const pts: number[] = [];
    const taken = new Set<string>();
    for (let i = 0; i < at.count; i++) {
      const [x, y, z] = [at.getX(i), -at.getZ(i), at.getY(i)];
      const cell = `${Math.round(x / 0.7)};${Math.round(y / 0.7)};${Math.round(z / 0.6)}`;
      if (!taken.has(cell)) taken.add(cell), pts.push(x, y, z);
    }
    box.setFromBufferAttribute(at as THREE.BufferAttribute);
    const item = itemOf(Float32Array.from(pts), box.getBoundingSphere(new THREE.Sphere()));
    this.all.push(item);
    this.list = null;
    this.parts.push({ mesh, item });
  }

  /** Un grand modèle rangé par `tile` : sa géométrie reçoit une liste de triangles à elle, refaite quand la vue change. */
  tiles(mesh: THREE.Mesh, source: Uint32Array, cells: readonly Cell[]): void {
    const at = mesh.geometry.getAttribute("position")!;
    const items = cells.map((c) => {
      const { pts, ball } = spotsOf(at, source, c);
      return itemOf(pts, ball);
    });
    const index = new THREE.BufferAttribute(source.slice(), 1);
    index.setUsage(THREE.DynamicDrawUsage);
    mesh.geometry.setIndex(index);
    mesh.frustumCulled = false;
    this.all.push(...items);
    this.list = null;
    this.tiled.push({ mesh, source, cells, items, sent: new Uint32Array(cells.length), weight: 0, stale: true, need: 0, still: 0 });
  }

  /** Un endroit fixe dont l'habillage change (une bouche et sa grille) : rend de quoi savoir s'il se voit. */
  place(b: THREE.Box3): () => boolean {
    const item = itemOf(pointsOf(b, 0.5, 6), b.getBoundingSphere(new THREE.Sphere()));
    this.all.push(item);
    this.places.push(item);
    this.list = null;
    return () => this.off || (item.inside && item.shown);
  }

  /** Cet objet se voit-il ? `at` : sa pose à l'image. */
  thing(key: string, k: number, x: number, y: number, z: number): boolean {
    if (this.off) return true;
    let t = this.things.get(key);
    if (!t || t.k !== k || Math.hypot(t.x - x, t.y - y, t.z - z) > 0.02) {
      const p = PROPS[k]!;
      // Quel que soit son angle : un carré qui le contient.
      const r = p.round ? p.hw : Math.hypot(p.hw, p.hd);
      one.min.set(x - r, z, -y - r);
      one.max.set(x + r, z + p.h, -y + r);
      const was = t;
      t = Object.assign(itemOf(pointsOf(one, 0.35, 7), one.getBoundingSphere(new THREE.Sphere())), { x, y, z, k, thing: true });
      // Déplacé : on le revoit tout de suite, à sa nouvelle place.
      if (was && was.k === k) (t.shown = was.shown), (t.seen = was.seen);
      this.things.set(key, t);
      this.list = null;
      t.inside = true;
      // Avant la première image, l'œil n'est nulle part : rien à chercher, tout se montre.
      if (this.count) this.look(t);
    }
    return t.shown;
  }

  /** Une image. `now` : tout revoir d'un coup (prise de vue, mesure). */
  frame(camera: THREE.PerspectiveCamera, frustum: THREE.Frustum, sec: number, now = false): void {
    this.time += sec;
    const c = camera.position;
    const jump = c.distanceTo(this.last) > 1.5;
    this.speed.copy(jump || sec <= 0 ? v.set(0, 0, 0) : v.copy(c).sub(this.last).divideScalar(sec)).clampLength(0, 8);
    this.last.copy(c);
    // L'œil, là où il sera dans un quart de seconde, et un peu de chaque côté.
    const [e0, e1, e2, e3] = this.eyes as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    e0.copy(c);
    e1.copy(c).addScaledVector(this.speed, 0.25);
    v.setFromMatrixColumn(camera.matrixWorld, 0);
    e2.copy(c).addScaledVector(v, 0.35);
    e3.copy(c).addScaledVector(v, -0.35);

    const list = (this.list ??= [...this.all, ...this.things.values()]);
    let inside = 0;
    for (const i of list) if ((i.inside = frustum.intersectsSphere(i.ball))) inside++;
    this.count++;
    this.rays = 0;
    if (!this.off && (now || jump)) for (const i of list) i.inside && this.test(i, true);
    else if (!this.off) {
      // Ce qui est caché ne doit jamais sortir en retard : un objet est revu à chaque image, le décor une sur deux, et tout ce qui entre dans le champ aussitôt.
      for (const i of list) if (i.inside && !i.shown && (i.thing || this.count - i.turn > 1)) this.look(i);
      // Ce qui est dessiné peut attendre son tour pour disparaître.
      let left = Math.max(24, Math.ceil(inside / TURN));
      const most = this.rays + RAYS;
      for (let n = 0; n < list.length && left > 0 && this.rays < most; n++) {
        const i = list[this.cursor++ % list.length]!;
        if (i.inside && i.shown) this.test(i), left--;
      }
    }
    for (const p of this.parts) p.mesh.visible = this.off || p.item.shown;
    for (const f of this.fixed) this.fill(f);
    for (const t of this.tiled) this.gather(t, now);
  }

  /** Refait la liste des triangles si un carreau manque, ou s'il y en a trop. */
  private gather(t: Tiled, now: boolean): void {
    const eye = this.eyes[0]!;
    const size = (i: number): number => {
      const { inside, shown, ball } = t.items[i]!;
      const { n } = t.cells[i]!;
      if (this.off) return n[THIN.length + (this.low ? 0 : 1)]!;
      if (!inside || !shown) return 0;
      const d = eye.distanceTo(ball.center) - ball.radius;
      const k = THIN.findIndex(([far]) => d > far * (this.low ? NEARER : 1));
      return n[k >= 0 ? k : this.low || d > FINE ? THIN.length : THIN.length + 1]!;
    };
    let [need, missing] = [0, t.stale];
    for (let i = 0; i < t.cells.length; i++) {
      const k = size(i);
      need += k;
      if (k > t.sent[i]!) missing = true;
    }
    t.still = need === t.need ? t.still + 1 : 0;
    t.need = need;
    const extra = t.weight - need;
    if (!missing && (extra <= 0 || (!now && t.still < STILL && extra <= need * WASTE))) return;
    const index = t.mesh.geometry.index!;
    let n = 0;
    for (let i = 0; i < t.cells.length; i++) {
      const k = size(i);
      const { from } = t.cells[i]!;
      t.sent[i] = k;
      if (k) (index.array as Uint32Array).set(t.source.subarray(from, from + k), n), (n += k);
    }
    t.stale = false;
    t.weight = n;
    t.mesh.geometry.setDrawRange(0, n);
    t.mesh.visible = n > 0;
    index.clearUpdateRanges();
    if (n) index.addUpdateRange(0, n), (index.needsUpdate = true);
  }

  /** Une pièce cachée se voit-elle, d'ici ou de là où l'œil va ? */
  private look(i: Item): void {
    i.turn = this.count;
    const [here, soon] = [this.eyes[0]!, this.eyes[1]!];
    // Même œil, même réponse.
    if (!i.shown && i.from.distanceToSquared(here) < 1e-4) return;
    i.from.copy(here);
    if (this.rays > LIMIT || this.any(here, i) || (soon.distanceToSquared(here) > 0.003 && this.any(soon, i))) (i.shown = true), (i.seen = this.time);
    else if (this.time - i.seen > HOLD) i.shown = false;
  }
  /** Une pièce dessinée s'est-elle cachée ? On regarde aussi d'un peu de chaque côté, pour qu'elle ne clignote pas. */
  private test(i: Item, sure = false): void {
    i.turn = this.count;
    i.from.copy(this.eyes[0]!);
    if (this.sees(this.eyes[0]!, i, i.hit) || this.eyes.some((e) => this.any(e, i))) (i.shown = true), (i.seen = this.time);
    else if (sure || this.time - i.seen > HOLD) i.shown = false;
  }
  private any(e: THREE.Vector3, i: Item): boolean {
    for (let k = 0; k < i.pts.length; k += 3) if (this.sees(e, i, k)) return (i.hit = k), true;
    return false;
  }
  private sees(e: THREE.Vector3, i: Item, k: number): boolean {
    const p = i.pts;
    const dx = p[k]! - e.x;
    const dy = p[k + 1]! + e.z;
    const dz = p[k + 2]! - e.y;
    const far = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (far < 1.5) return true;
    const t = 1 - NEAR / far;
    const [x, y, z] = [e.x + dx * t, -e.z + dy * t, e.y + dz * t];
    const was = i.wall[k / 3]!;
    if (was >= 0 && this.walls.stops(was, e.x, -e.z, e.y, x, y, z)) return false;
    this.rays++;
    if (!this.walls.blocks(e.x, -e.z, e.y, x, y, z)) return true;
    i.wall[k / 3] = this.walls.by;
    return false;
  }

  /** Range en tête les instances à dessiner ; ne réécrit que si la liste change. */
  private fill(f: Fixed): void {
    let key = "";
    const [near, far] = f.band;
    const whole = near === 0 && far === Infinity;
    for (let i = 0; i < f.items.length; i++) {
      const { inside, shown, ball } = f.items[i]!;
      if (!inside || !(this.off || shown)) continue;
      const d = whole || this.off ? 0 : Math.max(0, this.eyes[0]!.distanceTo(ball.center) - ball.radius) / (this.low ? NEARER : 1);
      if (d >= near && d < far) key += `${i},`;
    }
    if (key === f.drawn) return;
    f.drawn = key;
    const to = f.mesh.instanceMatrix;
    let n = 0;
    for (const s of key.split(",")) {
      if (!s) continue;
      const i = Number(s);
      (to.array as Float32Array).set(f.at.subarray(i * 16, i * 16 + 16), n * 16);
      if (f.color) (f.mesh.instanceColor!.array as Float32Array).set(f.color.subarray(i * 3, i * 3 + 3), n * 3);
      n++;
    }
    f.mesh.count = n;
    f.mesh.visible = n > 0;
    if (!n) return;
    to.needsUpdate = true;
    if (f.color) f.mesh.instanceColor!.needsUpdate = true;
  }
}
