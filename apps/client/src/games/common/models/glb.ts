import * as THREE from "three";

/*
 * Lecteur des modèles de l'atelier (docs/MODELES.md) : glTF binaire, sans texture ni compression, donc rien
 * à décoder hors de ce fichier. Il ne sait lire que ce que l'atelier écrit, et rend des géométries prêtes à dessiner :
 * position, normal, color, plus `glow` (lumière émise), `tint` (part qui prend la couleur du joueur) et
 * `kind` (matière et sens du fil, common/matter/kinds.ts).
 */

/** Empreinte du dossier des modèles, posée par Vite à la construction : le navigateur peut les garder un an. */
declare const __MODELES__: string | undefined;

interface Accessor {
  bufferView: number;
  componentType: number;
  count: number;
  type: "SCALAR" | "VEC2" | "VEC3" | "VEC4" | "MAT4";
  normalized?: boolean;
}
interface GltfNode {
  name: string;
  mesh?: number;
  skin?: number;
  children?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}
interface Gltf {
  nodes: GltfNode[];
  scenes: { nodes: number[] }[];
  materials?: { name: string }[];
  meshes?: { primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[];
  skins?: { joints: number[]; inverseBindMatrices: number }[];
  accessors: Accessor[];
  bufferViews: { byteOffset?: number; byteLength: number; byteStride?: number }[];
  extras?: { points?: Record<string, { os: string; at: [number, number, number]; vers: [number, number, number] }> };
  animations?: { name: string; extras: ClipInfo; channels: { sampler: number; target: { node: number; path: string } }[]; samplers: { input: number; output: number }[] }[];
}

export interface ClipInfo {
  loop: boolean;
  duration: number;
  /** Vitesse au sol (m/s) pour laquelle les pieds ne glissent pas. */
  speed?: number;
  /** Phases (0 à 1) où un pied se pose. */
  steps?: number[];
  /** La dernière image tient. */
  hold?: boolean;
  [mark: string]: unknown;
}

/** Un clip à pas fixe, déplié : `rot` a quatre valeurs par os et par image, `hips` trois par image. */
export interface Clip {
  name: string;
  info: ClipInfo;
  frames: number;
  rot: Float32Array;
  hips: Float32Array;
}

export interface Rig {
  names: string[];
  parent: Int8Array;
  /** Articulations dans le repère du parent, et rotations de repos. */
  offset: Float32Array;
  rest: Float32Array;
  clips: Map<string, Clip>;
  /** Ce qui touche le décor, depuis l'os qui le porte, quand le corps n'a pas les proportions habituelles. */
  palms?: Map<string, THREE.Vector3>;
}

/** Point d'attache, dans le repère de son os au repos zéro : `to` est la direction du tir ou du faisceau. */
export interface Anchor {
  bone: string;
  at: THREE.Vector3;
  to: THREE.Vector3;
}

export interface Model {
  points: Map<string, Anchor>;
  /** Une géométrie par nœud, sous son nom. */
  parts: Map<string, THREE.BufferGeometry>;
}

const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 } as const;
const READ: Record<number, { bytes: number; max: number; get(d: DataView, o: number): number }> = {
  5120: { bytes: 1, max: 127, get: (d, o) => d.getInt8(o) },
  5121: { bytes: 1, max: 255, get: (d, o) => d.getUint8(o) },
  5122: { bytes: 2, max: 32767, get: (d, o) => d.getInt16(o, true) },
  5123: { bytes: 2, max: 65535, get: (d, o) => d.getUint16(o, true) },
  5125: { bytes: 4, max: 1, get: (d, o) => d.getUint32(o, true) },
  5126: { bytes: 4, max: 1, get: (d, o) => d.getFloat32(o, true) },
};

class File {
  readonly g: Gltf;
  private readonly bin: DataView;
  constructor(buf: ArrayBuffer) {
    const d = new DataView(buf);
    if (d.getUint32(0, true) !== 0x46546c67) throw new Error("Modèle illisible.");
    const n = d.getUint32(12, true);
    this.g = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))) as Gltf;
    this.bin = new DataView(buf, 28 + n);
  }
  read(i: number): Float32Array {
    const a = this.g.accessors[i]!;
    const v = this.g.bufferViews[a.bufferView]!;
    const r = READ[a.componentType]!;
    const n = SIZE[a.type];
    const stride = v.byteStride ?? n * r.bytes;
    const k = a.normalized ? 1 / r.max : 1;
    const out = new Float32Array(a.count * n);
    for (let e = 0; e < a.count; e++) for (let c = 0; c < n; c++) out[e * n + c] = r.get(this.bin, (v.byteOffset ?? 0) + e * stride + c * r.bytes) * k;
    return out;
  }
}

/** Relief cuit dans Blender, images à l'endroit de glTF (origine en haut) : three.js lit alors le vert à l'envers. */
export const RELIEF_CUIT = new THREE.Vector2(1, -1);

export const modelUrl = (path: string, ext = "glb"): string => `/models/${path}.${ext}${typeof __MODELES__ === "string" ? `?v=${__MODELES__}` : ""}`;

/** Une coupure réseau ne doit pas laisser un modèle manquant : on réessaie, de plus en plus tard. */
async function open(path: string): Promise<File> {
  for (let wait = 400; ; wait *= 2) {
    try {
      const r = await fetch(modelUrl(path));
      if (r.ok) return new File(await r.arrayBuffer());
      if (r.status < 500) throw new Gone(`Modèle ${path} : ${r.status}`);
    } catch (e) {
      if (e instanceof Gone || wait > 30_000) throw e;
    }
    await new Promise((ok) => setTimeout(ok, wait));
  }
}
/** Range un modèle dans le cache du navigateur, sans le lire. */
export const fetchModel = async (path: string): Promise<void> => void (await (await fetch(modelUrl(path), { priority: "low" } as RequestInit)).arrayBuffer());
/** Le serveur répond que ce modèle n'existe pas : inutile d'insister. */
class Gone extends Error {}

const local = (n: GltfNode): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(...(n.translation ?? [0, 0, 0])), new THREE.Quaternion(...(n.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(n.scale ?? [1, 1, 1])));

/** Charge un modèle, `theheist/poubelle` par exemple. Les deux matières sont fondues : un seul appel de dessin. */
export async function loadModel(path: string): Promise<Model> {
  const f = await open(path);
  const parts = new Map<string, THREE.BufferGeometry>();
  for (const node of f.g.nodes) {
    if (node.mesh === undefined) continue;
    const prims = f.g.meshes![node.mesh]!.primitives;
    const total = prims.reduce((s, p) => s + f.g.accessors[p.attributes.POSITION!]!.count, 0);
    const skinned = node.skin !== undefined;
    const col = { position: new Float32Array(total * 3), normal: new Float32Array(total * 3), color: new Float32Array(total * 3), glow: new Float32Array(total), tint: new Float32Array(total), kind: new Float32Array(total) };
    const uv = prims[0]!.attributes.TEXCOORD_0 !== undefined ? new Float32Array(total * 2) : null;
    const bones = skinned ? { index: new Uint8Array(total * 4), weight: new Float32Array(total * 4) } : null;
    const index: number[] = [];
    let at = 0;
    for (const p of prims) {
      col.position.set(f.read(p.attributes.POSITION!), at * 3);
      col.normal.set(f.read(p.attributes.NORMAL!), at * 3);
      // Un modèle à images n'a pas de couleur par sommet : blanc.
      if (p.attributes.COLOR_0 === undefined) col.color.fill(1);
      else col.color.set(f.read(p.attributes.COLOR_0), at * 3);
      uv?.set(f.read(p.attributes.TEXCOORD_0!), at * 2);
      const fx = f.read(p.attributes._EFFET!);
      // Pièces de plateau : la matière dit ce qui prend la couleur du joueur, pleine ou assombrie.
      const own = f.g.materials![p.material]!.name.startsWith("joueur");
      if (f.g.materials![p.material]!.name === "joueur_ombre") for (let i = at * 3; i < at * 3 + (fx.length / 4) * 3; i++) col.color[i]! *= 0.45;
      for (let i = 0; i < fx.length / 4; i++) {
        col.tint[at + i] = own ? 1 : fx[i * 4]!;
        col.glow[at + i] = fx[i * 4 + 1]! * 4;
        col.kind[at + i] = Math.round(fx[i * 4 + 3]! * 255);
      }
      bones?.index.set(f.read(p.attributes.JOINTS_0!), at * 4);
      bones?.weight.set(f.read(p.attributes.WEIGHTS_0!), at * 4);
      for (const v of f.read(p.indices)) index.push(v + at);
      at += fx.length / 4;
    }
    const geo = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(col)) geo.setAttribute(k, new THREE.BufferAttribute(a, a.length / total));
    if (uv) geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    if (bones) {
      geo.setAttribute("skinIndex", new THREE.BufferAttribute(bones.index, 4));
      geo.setAttribute("skinWeight", new THREE.BufferAttribute(bones.weight, 4));
    }
    geo.setIndex(total < 65536 ? new THREE.BufferAttribute(new Uint16Array(index), 1) : index);
    if (skinned) {
      // Les sommets quantifiés reviennent à l'échelle : os au repos × matrice inverse de l'os.
      const skin = f.g.skins![node.skin!]!;
      geo.applyMatrix4(world(f.g, skin.joints[0]!).multiply(new THREE.Matrix4().fromArray(f.read(skin.inverseBindMatrices))));
      geo.normalizeNormals();
    } else {
      const m = local(node);
      col.position.forEach((_, i) => i % 3 || new THREE.Vector3().fromArray(col.position, i).applyMatrix4(m).toArray(col.position, i));
    }
    geo.computeBoundingSphere();
    parts.set(node.name, geo);
  }
  const points = new Map(Object.entries(f.g.extras?.points ?? {}).map(([k, p]) => [k, { bone: p.os, at: new THREE.Vector3(...p.at), to: new THREE.Vector3(...p.vers) }]));
  return { parts, points };
}

function world(g: Gltf, i: number): THREE.Matrix4 {
  const m = local(g.nodes[i]!);
  const up = g.nodes.findIndex((n) => n.children?.includes(i));
  return up < 0 ? m : world(g, up).multiply(m);
}

/** Charge le squelette et les animations. */
export async function loadRig(path: string): Promise<Rig> {
  const f = await open(path);
  const nodes = f.g.nodes;
  const n = nodes.length;
  const rig: Rig = { names: nodes.map((x) => x.name), parent: new Int8Array(n).fill(-1), offset: new Float32Array(n * 3), rest: new Float32Array(n * 4), clips: new Map() };
  nodes.forEach((x, i) => {
    for (const c of x.children ?? []) rig.parent[c] = i;
    rig.offset.set(x.translation ?? [0, 0, 0], i * 3);
    rig.rest.set(x.rotation ?? [0, 0, 0, 1], i * 4);
  });
  if (f.g.extras?.points) rig.palms = new Map(Object.values(f.g.extras.points).map((p) => [p.os, new THREE.Vector3(...p.at)]));
  const hips = rig.names.indexOf("bassin");
  for (const a of f.g.animations ?? []) {
    const frames = Math.max(...a.samplers.map((s) => f.g.accessors[s.output]!.count));
    const clip: Clip = { name: a.name, info: a.extras, frames, rot: new Float32Array(frames * n * 4), hips: new Float32Array(frames * 3) };
    for (let k = 0; k < frames; k++) {
      clip.rot.set(rig.rest, k * n * 4);
      clip.hips.set(rig.offset.subarray(hips * 3, hips * 3 + 3), k * 3);
    }
    for (const c of a.channels) {
      const v = f.read(a.samplers[c.sampler]!.output);
      const w = c.target.path === "rotation" ? 4 : 3;
      for (let k = 0; k < frames; k++) {
        const from = v.length === w ? 0 : k * w;
        const to = w === 4 ? clip.rot : clip.hips;
        const at = w === 4 ? (k * n + c.target.node) * 4 : k * 3;
        for (let j = 0; j < w; j++) to[at + j] = v[from + j]!;
      }
    }
    rig.clips.set(a.name, clip);
  }
  return rig;
}
