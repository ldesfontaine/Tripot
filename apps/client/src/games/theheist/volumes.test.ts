import { describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { MAP_IDS, PROPS, Space, indoorsOf, loadMap, rayThing, type Solid } from "@tripot/shared/theheist";

/*
 * Ce qui arrête un tir, un regard ou la lumière doit avoir la forme de ce qu'on voit. Chaque meuble est regardé en ombre chinoise, de quatre côtés et
 * d'en haut : une case arrêtée sans dessin est un mur invisible, une case dessinée sans rien derrière se traverse.
 */

vi.stubGlobal("location", { search: "" });
vi.stubGlobal("localStorage", { getItem: () => null });
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {} }));
const PUBLIC = join(import.meta.dirname, "../../../public");
vi.stubGlobal("fetch", async (u: string) => {
  const f = join(PUBLIC, u.split("?")[0]!);
  return existsSync(f) ? new Response(readFileSync(f)) : new Response(null, { status: 404 });
});
const { model } = await import("./objects.js");
const { car, lots } = await import("./furnish.js");
const { shapeOf } = await import("./place.js");
const { covered } = await import("./salle/plan.js");
const { read } = await import("./salle/salle.js");

const STEP = 0.05;
/** Écart permis (m) : une moulure, un arrondi. */
const SLACK = 0.1;
type Tri = Float32Array;
type Stop = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean;

/** Les triangles d'une géométrie posée là, dans le repère des règles. */
function tris(g: THREE.BufferGeometry, m = new THREE.Matrix4()): Tri {
  const p = g.attributes.position!;
  const n = g.index?.count ?? p.count;
  const out = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(p, g.index ? g.index.getX(i) : i).applyMatrix4(m);
    out.set([v.x, -v.z, v.y], i * 3);
  }
  return out;
}
/** Les cinq vues : l'axe du regard, puis la largeur et la hauteur de l'image. */
const VIEWS = [
  ...[0, 1, 2, 3].map((k) => { const a = (k * Math.PI) / 4; return { name: `${k * 45}°`, d: [Math.cos(a), Math.sin(a), 0], u: [-Math.sin(a), Math.cos(a), 0], v: [0, 0, 1] }; }),
  { name: "dessus", d: [0, 0, -1], u: [1, 0, 0], v: [0, 1, 0] },
] as const;
const dot = (a: readonly number[], x: number, y: number, z: number): number => a[0]! * x + a[1]! * y + a[2]! * z;

function near(grid: Uint8Array, w: number, h: number, i: number, j: number): boolean {
  const r = Math.round(SLACK / STEP);
  for (let y = Math.max(0, j - r); y <= Math.min(h - 1, j + r); y++) for (let x = Math.max(0, i - r); x <= Math.min(w - 1, i + r); x++) if (grid[y * w + x]) return true;
  return false;
}
/** Plein sur au moins trois cases de côté : un tube ou une corde, plus fins, se laissent passer. */
const thick = (g: Uint8Array, w: number, i: number, j: number): boolean => [-1, 0, 1].every((b) => [-1, 0, 1].every((a) => g[(j + b) * w + i + a]));
/** Surfaces en trop (m²), au pire des cinq vues. */
function compare(drawn: Tri, stop: Stop, box: THREE.Box3): { air: number; through: number; from: string; past: string } {
  const worst = { air: 0, through: 0, from: "", past: "" };
  const all = box.clone();
  for (let i = 0; i < drawn.length; i += 3) all.expandByPoint(new THREE.Vector3(drawn[i]!, drawn[i + 1]!, drawn[i + 2]!));
  const c = all.getCenter(new THREE.Vector3());
  const R = all.getSize(new THREE.Vector3()).length() / 2 + 0.2;
  for (const view of VIEWS) {
    const w = Math.ceil((2 * R) / STEP);
    const seen = new Uint8Array(w * w);
    const held = new Uint8Array(w * w);
    const at = (k: number): [number, number] => {
      const [x, y, z] = [drawn[k]! - c.x, drawn[k + 1]! - c.y, drawn[k + 2]! - c.z];
      return [(dot(view.u, x, y, z) + R) / STEP, (dot(view.v, x, y, z) + R) / STEP];
    };
    for (let k = 0; k < drawn.length; k += 9) {
      const [a, b, d] = [at(k), at(k + 3), at(k + 6)];
      const area = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
      if (Math.abs(area) < 1e-6) continue;
      for (let j = Math.floor(Math.min(a[1], b[1], d[1])); j <= Math.max(a[1], b[1], d[1]); j++)
        for (let i = Math.floor(Math.min(a[0], b[0], d[0])); i <= Math.max(a[0], b[0], d[0]); i++) {
          const [x, y] = [i + 0.5, j + 0.5];
          const p = ((b[0] - x) * (d[1] - y) - (b[1] - y) * (d[0] - x)) / area;
          const q = ((d[0] - x) * (a[1] - y) - (d[1] - y) * (a[0] - x)) / area;
          if (p >= 0 && q >= 0 && p + q <= 1) seen[j * w + i] = 1;
        }
    }
    const [dx, dy, dz] = view.d;
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const [s, t] = [(i + 0.5) * STEP - R, (j + 0.5) * STEP - R];
        const [x, y, z] = [c.x + view.u[0]! * s + view.v[0]! * t, c.y + view.u[1]! * s + view.v[1]! * t, c.z + view.u[2]! * s + view.v[2]! * t];
        if (z > 0 && stop(x - dx! * R, y - dy! * R, z - dz! * R, x + dx! * R, y + dy! * R, Math.max(0.001, z + dz! * R))) held[j * w + i] = 1;
      }
    let [air, through] = [0, 0];
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
      if (held[j * w + i] && !near(seen, w, w, i, j)) air++;
      if (seen[j * w + i] && thick(seen, w, i, j) && !near(held, w, w, i, j)) through++;
    }
    if (air * STEP * STEP > worst.air) (worst.air = air * STEP * STEP), (worst.from = view.name);
    if (through * STEP * STEP > worst.through) (worst.through = through * STEP * STEP), (worst.past = view.name);
  }
  return worst;
}

const boxOf = (l: readonly Solid[]): THREE.Box3 => l.reduce((b, s) => b.expandByPoint(new THREE.Vector3(s.x - s.hw, s.y - s.hd, s.z0)).expandByPoint(new THREE.Vector3(s.x + s.hw, s.y + s.hd, Math.max(s.z0, s.z1))), new THREE.Box3());
const touch = (a: Solid, b: Solid): boolean => Math.abs(a.x - b.x) < a.hw + b.hw + 1.1 && Math.abs(a.y - b.y) < a.hd + b.hd + 0.8;

/** Des volumes de la même sorte, posés par un seul modèle. */
const WHOLE = new Set(["echafaud", "portique"]);
/** Surface (m²) qui trahit un écart : un carré de 25 cm de côté. */
const LEAK = 0.065;
const UP = new THREE.Vector3(0, 1, 0);
const size = (l: readonly Solid[]): THREE.Vector3 => boxOf(l).getSize(new THREE.Vector3());

describe("ce qui arrête un tir a la forme du dessin", () => {
  it.each(MAP_IDS)("%s : chaque meuble", async (id) => {
    const wrong: string[] = [];
    const done = new Set<string>();
    for (const small of [false, true]) {
      const def = indoorsOf(loadMap(id, small).def);
      const all = lots(def);
      const geo = new Map<string, THREE.BufferGeometry>();
      for (const l of all.filter((q) => q.look)) {
        const parts = l.model === "voiture" ? null : await model(l.model);
        geo.set(l.model + (l.node ?? ""), parts ? (l.node ? parts.get(l.node) : parts.values().next().value)! : car());
      }
      const left = new Set(def.solids.filter((s) => !s.clear && s.look !== "vitrine" && !covered(s, id)));
      for (const s of left) {
        const group = [s];
        if (WHOLE.has(s.look)) for (const g of group) for (const o of left) if (o.look === s.look && !group.includes(o) && touch(g, o)) group.push(o);
        for (const g of group) left.delete(g);
        const key = `${s.look} ${group.map((g) => [g.hw, g.hd, g.z0, g.z1, g.ramp ?? 0].map((v) => v.toFixed(2))).join("|")}`;
        // Un mur ou un plancher n'est pas un meuble : il se dessine de sa boîte.
        if (done.has(key) || Math.max(size(group).x, size(group).y) > 8) continue;
        done.add(key);
        const box = boxOf(group);
        const mine = all.filter((l) => l.look === s.look);
        const m = new THREE.Matrix4();
        const list = mine.length
          ? mine.flatMap((l) => l.pieces.filter((p) => p.x > box.min.x - 0.3 && p.x < box.max.x + 0.3 && p.y > box.min.y - 0.6 && p.y < box.max.y + 0.6 && p.z > box.min.z - 3 && p.z < box.max.z)
              .map((p) => tris(geo.get(l.model + (l.node ?? ""))!, m.compose(new THREE.Vector3(p.x, p.z, -p.y), new THREE.Quaternion().setFromAxisAngle(UP, p.rot), new THREE.Vector3(...(p.scale ?? [1, 1, 1]))))))
          : group.map((g) => tris(shapeOf(def, g)));
        // L'horloge de la colonne du milieu est dessinée avec les détails du casino.
        if (s.look === "colonne" && s.hw > 0.5) list.push(tris(new THREE.BoxGeometry(1.36, 1.08, 1.36), m.makeTranslation(s.x, 3.2, -s.y)));
        // Une plaque au ras du sol n'arrête rien.
        const drawn = Float32Array.from(list.flatMap((t) => Array.from({ length: t.length / 9 }, (_, i) => t.subarray(i * 9, i * 9 + 9)).filter((q) => [2, 5, 8].some((i) => Math.abs(q[i]! - box.min.z) > 0.04))).flatMap((q) => [...q]));
        // Les autres volumes attendent hors du lieu : le rang de chacun compte (une voiture sur deux est retournée).
        const space = new Space(def.w, def.d, def.solids.filter((o) => o.look === s.look).map((o) => (group.includes(o) ? o : { ...o, x: -99 })));
        const r = compare(drawn, (ax, ay, az, bx, by, bz) => space.ray(ax, ay, az, bx, by, bz, true) < Math.hypot(bx - ax, by - ay, bz - az) - 1e-3, box);
        if (r.air > LEAK) wrong.push(`${s.look} en ${s.x.toFixed(1)} ; ${s.y.toFixed(1)} : ${r.air.toFixed(2)} m² arrêtés dans le vide, vu à ${r.from}`);
        if (r.through > LEAK) wrong.push(`${s.look} en ${s.x.toFixed(1)} ; ${s.y.toFixed(1)} : ${r.through.toFixed(2)} m² dessinés se laissent traverser, vu à ${r.past}`);
      }
    }
    // Au métro, presque tout est d'un seul tenant : l'épreuve suivante le juge.
    expect(done.size).toBeGreaterThan(id === "metro" ? 2 : 15);
    expect(wrong).toEqual([]);
  }, 60_000);

  it.each([["casino", ["salle/casino", "salle/autour"]], ["rue", ["rue/rue"]], ["metro", ["metro/metro"]]] as const)("%s, d'un seul tenant : chaque meuble que le modèle dessine", (id, files) => {
    const all = new Float32Array(files.flatMap((f) => {
      const raw = readFileSync(join(PUBLIC, `models/${f}.glb`));
      return [...tris(read(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer).geo)];
    }));
    // Un mur est une suite de morceaux : ses bouts se touchent, on ne les juge pas un par un.
    const pieces = new Set({ casino: [], rue: ["hotel", "facade", "boutique", "dalle", "acrotere", "zinc"], metro: ["dalle", "mur", "tunnel", "quai", "carrelage", "technique"] }[id] as string[]);
    const wrong: string[] = [];
    const def = indoorsOf(loadMap(id).def);
    const done = new Set<string>();
    // Une grille ou un garde-corps se voit et se tire au travers : ses barreaux n'ont pas à arrêter quoi que ce soit.
    // Dans la rue, le haut d'un pilier est noyé dans la poutre des arcades, un volume des règles elle aussi : on le juge jusqu'à elle.
    // Au métro, il se perd dans la voûte : au-dessus de 8,15 m, personne n'arrive, même en sautant de la passerelle. Au casino, on le juge en entier.
    const over = (q: Solid): Solid | undefined => def.solids.find((o) => o !== q && o.z0 > q.z0 && o.z0 < q.z1 && o.z1 >= q.z1 && Math.abs(o.x - q.x) + q.hw <= o.hw && Math.abs(o.y - q.y) + q.hd <= o.hd);
    const top = (q: Solid): number => (q.look !== "pilier" ? q.z1 : id === "metro" ? Math.min(q.z1, 8.15) : ((id === "rue" && over(q)?.z0) || q.z1));
    const seen = def.solids.map((q) => ({ ...q, z1: top(q) }));
    for (const s of seen.filter((q) => covered(q, id) && !pieces.has(q.look) && !q.ramp && !q.clear && Math.max(q.hw, q.hd) < 4)) {
      const key = `${s.look} ${[s.hw, s.hd, s.z0, s.z1].map((v) => v.toFixed(2)).join()}`;
      if (done.has(key)) continue;
      done.add(key);
      const box = boxOf([s]);
      const reach = box.clone().expandByScalar(0.35);
      // Une colonne monte plus haut que sa boîte, jusqu'au plafond.
      if (s.look === "colonne") reach.max.z = 7.3;
      const drawn: number[] = [];
      const own: number[] = [];
      for (let i = 0; i < all.length; i += 9) {
        const [lo, hi] = [0, 1, 2].map((a) => [Math.min(all[i + a]!, all[i + 3 + a]!, all[i + 6 + a]!), Math.max(all[i + a]!, all[i + 3 + a]!, all[i + 6 + a]!)]).reduce<[number[], number[]]>(([l, h], [a, b]) => [[...l, a!], [...h, b!]], [[], []]);
        if (lo[0]! > reach.max.x || hi[0]! < reach.min.x || lo[1]! > reach.max.y || hi[1]! < reach.min.y || lo[2]! > reach.max.z || hi[2]! < box.min.z + 0.04) continue;
        const t = all.subarray(i, i + 9);
        drawn.push(...t);
        if (lo[0]! > box.min.x - 0.12 && hi[0]! < box.max.x + 0.12 && lo[1]! > box.min.y - 0.12 && hi[1]! < box.max.y + 0.12 && hi[2]! < box.max.z + (s.look === "colonne" ? 3 : 0.06)) own.push(...t);
      }
      const space = new Space(def.w, def.d, [s]);
      const stop: Stop = (ax, ay, az, bx, by, bz) => space.ray(ax, ay, az, bx, by, bz, true) < Math.hypot(bx - ax, by - ay, bz - az) - 1e-3;
      // Le bout d'une cloison voisine touche celle-ci : c'est son volume à elle qui l'arrête.
      // Le panneau au-dessus d'une vitrine s'emboîte entre deux paravents, dont les montants descendent jusqu'au sol.
      const hung = s.look === "paravent" && s.z0 > 1;
      const near = def.solids.filter((o) => (id === "metro" || s.look === "gaine" || hung) && Math.abs(o.x - s.x) < o.hw + s.hw + 0.02 && Math.abs(o.y - s.y) < o.hd + s.hd + 0.02 && o.z0 < s.z1 + 0.02 && o.z1 > s.z0 - 0.02 && o.look === s.look && !(o.x === s.x && o.y === s.y));
      const beside = near.map((o) => { const alone = new Space(def.w, def.d, [o]); return (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => alone.ray(ax, ay, az, bx, by, bz, true) < Math.hypot(bx - ax, by - ay, bz - az) - 1e-3; });
      const any: Stop = (...r) => stop(...r) || beside.some((f) => f(...r));
      // Une gaine en porte une autre, plus haute : là où elle est posée, c'est l'autre qu'on voit, et l'épreuve la juge à son tour.
      const bare: Stop = s.look === "gaine" ? (...r) => stop(...r) && !beside.some((f) => f(...r)) : stop;
      const [a, b] = [compare(Float32Array.from(drawn), bare, box), compare(Float32Array.from(own), any, box)];
      if (a.air > LEAK) wrong.push(`${s.look} en ${s.x.toFixed(1)} ; ${s.y.toFixed(1)} : ${a.air.toFixed(2)} m² arrêtés dans le vide, vu à ${a.from}`);
      if (b.through > LEAK) wrong.push(`${s.look} en ${s.x.toFixed(1)} ; ${s.y.toFixed(1)} : ${b.through.toFixed(2)} m² dessinés se laissent traverser, vu à ${b.past}`);
    }
    expect(done.size).toBeGreaterThan(8);
    expect(wrong).toEqual([]);
  }, 60_000);

  it("chaque objet posé, vrai ou imité", async () => {
    const wrong: string[] = [];
    for (const [k, p] of PROPS.entries()) {
      const parts = await model(p.id);
      const geo = parts?.get(p.id) ?? parts?.values().next().value;
      expect(geo, p.id).toBeDefined();
      const t = { k, x: 10, y: 10, z: 0, dir: -Math.PI / 2 };
      const box = new THREE.Box3(new THREE.Vector3(10 - p.hw, 10 - p.hd, 0), new THREE.Vector3(10 + p.hw, 10 + p.hd, p.h));
      const r = compare(tris(geo!, new THREE.Matrix4().makeTranslation(10, 0, -10)), (ax, ay, az, bx, by, bz) => {
        const n = Math.hypot(bx - ax, by - ay, bz - az);
        return rayThing(t, ax, ay, az, (bx - ax) / n, (by - ay) / n, (bz - az) / n, 0) < n;
      }, box);
      if (r.air > LEAK) wrong.push(`${p.id} : ${r.air.toFixed(2)} m² arrêtés dans le vide, vu à ${r.from}`);
      if (r.through > LEAK) wrong.push(`${p.id} : ${r.through.toFixed(2)} m² dessinés se laissent traverser, vu à ${r.past}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it("un objet tourné arrête du même côté que son dessin", () => {
    // Le dossier du banc est derrière lui : à hauteur de dossier, un tir de face va plus loin qu'un tir de dos.
    const k = PROPS.findIndex((p) => p.id === "banc");
    for (const dir of [0, 1, 2.5, -2]) {
      const [c, q] = [Math.cos(dir), Math.sin(dir)];
      const hit = (way: number): number => rayThing({ k, x: 0, y: 0, z: 0, dir }, c * way, q * way, 0.7, -c * way, -q * way, 0, 0);
      expect(hit(1) - hit(-1), `${dir}`).toBeGreaterThan(0.25);
    }
  });
});
