/*
 * Lecture de vraies captures de mouvement (BVH) et de clips glTF, ramenés au repère de l'atelier : x devant, y à gauche, z en haut, en mètres.
 * Rien ici ne sert au jeu : seulement à fabriquer art/blender/mouvement/theheist.json.
 */
import { readFileSync } from "node:fs";
import * as THREE from "../../apps/client/src/games/common/three/tools.ts";

export type V = THREE.Vector3;
export type Q = THREE.Quaternion;
export const V = THREE.Vector3;
export const Q = THREE.Quaternion;

/** Une capture : place et orientation de chaque articulation, image par image, et au repos. */
export interface Take {
  name: string;
  fps: number;
  frames: number;
  joints: string[];
  p: V[][];
  q: Q[][];
  restP: V[];
  restQ: Q[];
}
/** y en haut, z devant, x à gauche → repère de l'atelier. */
const point = (v: V, k = 1): V => new V(v.z * k, v.x * k, v.y * k);
const turn = (q: Q): Q => new Q(q.z, q.x, q.y, q.w);

export function readBvh(file: string, from = 0, to = Infinity): Take {
  const text = readFileSync(file, "utf8").split(/\r?\n/);
  const joints: string[] = [];
  const parent: number[] = [];
  const offset: V[] = [];
  const order: string[][] = [];
  const stack: number[] = [];
  let i = 0;
  let end = false;
  for (; !text[i]!.startsWith("MOTION"); i++) {
    const w = text[i]!.trim().split(/\s+/);
    if (w[0] === "ROOT" || w[0] === "JOINT") parent.push(stack.at(-1) ?? -1), joints.push(w[1]!), stack.push(joints.length - 1), (end = false);
    else if (w[0] === "End") end = true;
    else if (w[0] === "OFFSET" && !end) offset.push(new V(+w[1]!, +w[2]!, +w[3]!));
    else if (w[0] === "CHANNELS") order.push(w.slice(2));
    else if (w[0] === "}") end ? (end = false) : stack.pop();
  }
  const total = Number(text[i + 1]!.split(":")[1]);
  const fps = Math.round(1 / Number(text[i + 2]!.split(":")[1]));
  const take: Take = { name: file, fps, frames: 0, joints, p: [], q: [], restP: [], restQ: [] };
  const axis = { X: new V(1, 0, 0), Y: new V(0, 1, 0), Z: new V(0, 0, 1) } as Record<string, V>;
  const cm = 0.01;
  const chain = (rot: Q[], root: V): [V[], Q[]] => {
    const p: V[] = [];
    const q: Q[] = [];
    joints.forEach((_, j) => {
      const up = parent[j]!;
      if (up < 0) return void (p.push(root.clone()), q.push(rot[j]!.clone()));
      p.push(offset[j]!.clone().applyQuaternion(q[up]!).add(p[up]!));
      q.push(q[up]!.clone().multiply(rot[j]!));
    });
    return [p.map((v) => point(v, cm)), q.map(turn)];
  };
  [take.restP, take.restQ] = chain(joints.map(() => new Q()), new V());
  for (let f = from; f < Math.min(total, to); f++) {
    const n = text[i + 3 + f]!.trim().split(/\s+/).map(Number);
    let c = 0;
    const root = new V();
    const rot = order.map((ch) => {
      const q = new Q();
      for (const k of ch) {
        const v = n[c++]!;
        if (k.endsWith("position")) root[k[0]!.toLowerCase() as "x"] = v;
        else q.multiply(new Q().setFromAxisAngle(axis[k[0]!]!, (v * Math.PI) / 180));
      }
      return q;
    });
    const [p, q] = chain(rot, root);
    take.p.push(p), take.q.push(q);
  }
  take.frames = take.p.length;
  return take;
}

/** Un clip d'un fichier glTF binaire, échantillonné à 60 images par seconde. */
export function readGlb(file: string, clip: string, fps = 60): Take {
  const b = readFileSync(file);
  const n = b.readUInt32LE(12);
  const g = JSON.parse(b.subarray(20, 20 + n).toString()) as any;
  const bin = b.subarray(28 + n);
  const read = (k: number): Float32Array => {
    const a = g.accessors[k];
    const v = g.bufferViews[a.bufferView];
    const size = ({ SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 } as Record<string, number>)[a.type]!;
    if (a.componentType !== 5126) throw new Error("Accesseur non pris en charge.");
    const at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return Float32Array.from({ length: a.count * size }, (_, i) => bin.readFloatLE(at + i * 4));
  };
  const nodes = g.nodes as any[];
  const parent = nodes.map((_, i) => nodes.findIndex((x) => x.children?.includes(i)));
  const list = g.skins[0].joints as number[];
  const anim = g.animations.find((a: any) => a.name === clip);
  if (!anim) throw new Error(`Pas de clip ${clip}`);
  const tracks = new Map<string, { t: Float32Array; v: Float32Array; step: boolean }>();
  let long = 0;
  for (const c of anim.channels) {
    const s = anim.samplers[c.sampler];
    const t = read(s.input);
    long = Math.max(long, t.at(-1)!);
    tracks.set(`${c.target.node}.${c.target.path}`, { t, v: read(s.output), step: s.interpolation === "STEP" });
  }
  const key = (node: number, path: "translation" | "rotation", time: number): number[] => {
    const r = tracks.get(`${node}.${path}`);
    const w = path === "rotation" ? 4 : 3;
    if (!r) return nodes[node][path] ?? (w === 4 ? [0, 0, 0, 1] : [0, 0, 0]);
    let k = 0;
    while (k < r.t.length - 1 && r.t[k + 1]! <= time) k++;
    const m = Math.min(r.t.length - 1, k + 1);
    const u = m === k || r.step ? 0 : Math.min(1, (time - r.t[k]!) / (r.t[m]! - r.t[k]!));
    const at = (i: number): number[] => Array.from(r.v.subarray(i * w, i * w + w));
    if (w === 3) return new V(...(at(k) as [number, number, number])).lerp(new V(...(at(m) as [number, number, number])), u).toArray();
    return new Q(...(at(k) as [number, number, number, number])).slerp(new Q(...(at(m) as [number, number, number, number])), u).toArray() as number[];
  };
  const chain = (time: number | null): [V[], Q[]] => {
    const done = new Map<number, { p: V; q: Q }>();
    const get = (i: number): { p: V; q: Q } => {
      const had = done.get(i);
      if (had) return had;
      const t = new V(...((time === null ? (nodes[i].translation ?? [0, 0, 0]) : key(i, "translation", time)) as [number, number, number]));
      const r = new Q(...((time === null ? (nodes[i].rotation ?? [0, 0, 0, 1]) : key(i, "rotation", time)) as [number, number, number, number]));
      const s = nodes[i].scale?.[0] ?? 1;
      if (Math.abs(s - 1) > 1e-3) throw new Error("Échelle non prise en charge.");
      const up = parent[i]! >= 0 ? get(parent[i]!) : null;
      const out = up ? { p: t.applyQuaternion(up.q).add(up.p), q: up.q.clone().multiply(r) } : { p: t, q: r };
      done.set(i, out);
      return out;
    };
    const all = list.map(get);
    return [all.map((o) => point(o.p)), all.map((o) => turn(o.q))];
  };
  const [restP, restQ] = chain(null);
  const frames = Math.round(long * fps) + 1;
  const p: V[][] = [];
  const q: Q[][] = [];
  for (let f = 0; f < frames; f++) {
    const [a, c] = chain(Math.min(long, f / fps));
    p.push(a), q.push(c);
  }
  return { name: clip, fps, frames, joints: list.map((i) => nodes[i].name), p, q, restP, restQ };
}
export const jointOf = (t: Take, name: string): number => {
  const i = t.joints.indexOf(name);
  if (i < 0) throw new Error(`${t.name} : pas d'os ${name}`);
  return i;
};
