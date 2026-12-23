import * as THREE from "three";
import { PROPS, Walls, type MapDef } from "@tripot/shared/theheist";

/*
 * Ce qu'un mur cache n'a pas à être dessiné. Chaque pièce du mobilier, chaque objet et chaque pan d'habillage a quelques points d'essai : si aucun ne se
 * voit depuis la caméra, la pièce attend. Seuls comptent les volumes pleins et opaques du lieu : une vitre, une grille ou une palissade à claire-voie
 * ne cachent rien. Un vrai objet et un joueur déguisé passent par le même essai, à la même place : l'absence de l'un ne dit rien de plus que celle de l'autre.
 */
const OPAQUE = new Set(["mur", "salon", "coulisse", "cloison", "dalle", "podium", "paravent", "ilot", "facade", "boutique", "edicule", "conteneur", "quai", "tunnel", "carrelage", "technique", "panneau"]);
/** Un rayon arrêté si près du but l'est par ce que l'objet touche : il compte comme vu. */
const NEAR = 0.3;
/** Tout ce qui est dans le champ est revu en ce nombre d'images. */
const TURN = 8;
/** Une pièce reste dessinée ce temps après s'être cachée (s). */
const HOLD = 0.4;
/** Rayons par image, au plus ou presque : le reste attend la suivante. */
const RAYS = 1200;

interface Item {
  /** Points d'essai, repère des règles. */
  pts: Float32Array;
  ball: THREE.Sphere;
  shown: boolean;
  /** Dernière fois vue, dernier essai. */
  seen: number;
  tried: number;
  inside: boolean;
  /** Point vu la dernière fois : on commence par lui. */
  hit: number;
  /** D'où l'essai a été fait : sans bouger, la réponse ne change pas. */
  from: THREE.Vector3;
}
interface Fixed {
  mesh: THREE.InstancedMesh;
  at: Float32Array;
  color: Float32Array | null;
  items: Item[];
  /** Instances dessinées à la dernière image. */
  drawn: string;
}
const box = new THREE.Box3();
const one = new THREE.Box3();
const m = new THREE.Matrix4();
const v = new THREE.Vector3();

/** Points d'une boîte alignée, repère de l'image : coins un peu rentrés, milieu, et de quoi ne rien manquer sur une pièce longue. */
function pointsOf(b: THREE.Box3): Float32Array {
  const size = [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z];
  const step = Math.max(0.5, Math.max(...size) / 6);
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
const itemOf = (pts: Float32Array, ball: THREE.Sphere): Item => ({ pts, ball, shown: true, seen: -9, tried: -9, inside: false, hit: 0, from: new THREE.Vector3(1e9, 0, 0) });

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
  private readonly parts: { mesh: THREE.Mesh; item: Item }[] = [];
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
  private low = false;
  /** Tout montrer : vue d'en haut, prise de vue, sonde de reflets. */
  off = false;

  constructor(def: MapDef) {
    this.walls = new Walls(def.w, def.d, def.solids.filter((s) => OPAQUE.has(s.look) && !s.clear && !s.soft));
  }

  /** Un modèle répété, posé une fois pour toutes. */
  adopt(mesh: THREE.InstancedMesh): void {
    const g = mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const items: Item[] = [];
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      one.copy(g.boundingBox!).applyMatrix4(m);
      // Un module encastré dans son mur se cherche un peu devant lui.
      const flush = (mesh.userData.flush as number | undefined) ?? 0;
      if (flush) (one.min.x -= flush), (one.max.x += flush), (one.min.z -= flush), (one.max.z += flush);
      items.push(itemOf(pointsOf(one), one.getBoundingSphere(new THREE.Sphere())));
    }
    this.all.push(...items);
    this.list = null;
    this.fixed.push({ mesh, at: Float32Array.from(mesh.instanceMatrix.array), color: mesh.instanceColor ? Float32Array.from(mesh.instanceColor.array) : null, items, drawn: "" });
    this.swap(mesh);
    // Le tri se fait ici, instance par instance.
    mesh.frustumCulled = false;
  }
  /** Cran bas : les modèles qui ont une version allégée la prennent. */
  setLow(low: boolean): void {
    this.low = low;
    for (const f of this.fixed) this.swap(f.mesh);
  }
  private swap(mesh: THREE.InstancedMesh): void {
    const u = mesh.userData as { light?: THREE.BufferGeometry; full?: THREE.BufferGeometry };
    if (u.light) (u.full ??= mesh.geometry), (mesh.geometry = this.low ? u.light : u.full);
  }
  /** Rend les versions que rien n'affiche ; les autres partent avec le lieu. */
  dispose(): void {
    for (const { mesh } of this.fixed) for (const g of [mesh.userData.light, mesh.userData.full] as (THREE.BufferGeometry | undefined)[]) if (g && g !== mesh.geometry) g.dispose();
  }

  /** Un pan d'habillage d'un seul tenant : un de ses sommets par mètre sert d'essai. */
  part(mesh: THREE.Mesh): void {
    const at = mesh.geometry.getAttribute("position")!;
    const pts: number[] = [];
    const taken = new Set<string>();
    for (let i = 0; i < at.count; i++) {
      const [x, y, z] = [at.getX(i), -at.getZ(i), at.getY(i)];
      const cell = `${Math.round(x)};${Math.round(y)};${Math.round(z / 0.8)}`;
      if (!taken.has(cell)) taken.add(cell), pts.push(x, y, z);
    }
    box.setFromBufferAttribute(at as THREE.BufferAttribute);
    const item = itemOf(Float32Array.from(pts), box.getBoundingSphere(new THREE.Sphere()));
    this.all.push(item);
    this.list = null;
    this.parts.push({ mesh, item });
  }

  /** Cet objet se voit-il ? `at` : sa pose à l'image. */
  thing(key: string, k: number, x: number, y: number, z: number): boolean {
    if (this.off) return true;
    let t = this.things.get(key);
    if (!t || t.k !== k || Math.hypot(t.x - x, t.y - y, t.z - z) > 0.15) {
      const p = PROPS[k]!;
      // Quel que soit son angle : un carré qui le contient.
      const r = p.round ? p.hw : Math.hypot(p.hw, p.hd);
      one.min.set(x - r, z, -y - r);
      one.max.set(x + r, z + p.h, -y + r);
      const was = t;
      t = Object.assign(itemOf(pointsOf(one), one.getBoundingSphere(new THREE.Sphere())), { x, y, z, k });
      // Déplacé : on le montre tant qu'on ne sait pas, sauf s'il vient de bouger à peine.
      if (was && was.k === k) t.shown = was.shown;
      this.things.set(key, t);
      this.list = null;
      t.inside = true;
      this.test(t);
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
    if (!this.off) {
      // D'abord ce qui entre dans le champ, puis chacun son tour.
      this.rays = 0;
      const all = now || jump;
      let left = all ? list.length : Math.max(24, Math.ceil(inside / TURN));
      for (const i of list) if (left > 0 && i.inside && (all || (this.rays < RAYS && this.time - i.tried > 0.6))) this.test(i, all), left--;
      for (let n = 0; n < list.length && left > 0 && this.rays < RAYS; n++) {
        const i = list[this.cursor++ % list.length]!;
        if (i.inside && i.tried !== this.time) this.test(i), left--;
      }
    }
    for (const p of this.parts) p.mesh.visible = this.off || p.item.shown;
    for (const f of this.fixed) this.fill(f);
  }

  private test(i: Item, sure = false): void {
    i.tried = this.time;
    // Même œil, même réponse ; reste à laisser passer le délai avant de cacher.
    const still = i.from.distanceToSquared(this.eyes[0]!) < 0.0025 && this.eyes[1]!.distanceToSquared(this.eyes[0]!) < 0.003;
    if (still && !i.shown) return;
    i.from.copy(this.eyes[0]!);
    if (this.clear(i)) (i.shown = true), (i.seen = this.time);
    else if (sure || this.time - i.seen > HOLD) i.shown = false;
  }
  private clear(i: Item): boolean {
    const p = i.pts;
    if (this.sees(this.eyes[0]!, p, i.hit)) return true;
    for (let n = 0; n < this.eyes.length; n++) {
      const e = this.eyes[n]!;
      // À l'arrêt, l'œil de demain est celui d'aujourd'hui.
      if (n === 1 && e.distanceToSquared(this.eyes[0]!) < 0.003) continue;
      for (let k = 0; k < p.length; k += 3) if (this.sees(e, p, k)) return (i.hit = k), true;
    }
    return false;
  }
  private sees(e: THREE.Vector3, p: Float32Array, k: number): boolean {
    const dx = p[k]! - e.x;
    const dy = p[k + 1]! + e.z;
    const dz = p[k + 2]! - e.y;
    const far = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (far < 1.5) return true;
    this.rays++;
    const t = 1 - NEAR / far;
    return !this.walls.blocks(e.x, -e.z, e.y, e.x + dx * t, -e.z + dy * t, e.y + dz * t);
  }

  /** Range en tête les instances à dessiner ; ne réécrit que si la liste change. */
  private fill(f: Fixed): void {
    let key = "";
    for (let i = 0; i < f.items.length; i++) if (f.items[i]!.inside && (this.off || f.items[i]!.shown)) key += `${i},`;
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
