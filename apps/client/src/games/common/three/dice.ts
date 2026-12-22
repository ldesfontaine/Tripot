import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { ease } from "./ease.js";
import { canvasTexture, makeCanvas } from "./textures.js";

/* Dé en résine ivoire aux points creusés, et simulation physique d'un vrai lancer. */

export const DIE = 0.5;

/** Normales locales des faces (valeurs opposées qui font 7). */
export const FACE_NORMALS: Record<number, THREE.Vector3> = {
  1: new THREE.Vector3(0, 1, 0),
  6: new THREE.Vector3(0, -1, 0),
  2: new THREE.Vector3(1, 0, 0),
  5: new THREE.Vector3(-1, 0, 0),
  3: new THREE.Vector3(0, 0, 1),
  4: new THREE.Vector3(0, 0, -1),
};

const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

/** Faces dans l'ordre des côtés d'un cube : +x, −x, +y, −y, +z, −z. */
const SIDES = [2, 5, 1, 6, 3, 4];
const S = 256;

/** Les six faces sur une seule planche, couleur et relief : un dé, un appel de dessin. */
function sheet(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [c, g] = makeCanvas(S * 3, S * 2);
  const [b, k] = makeCanvas(S * 3, S * 2);
  g.fillStyle = "#f6eddc";
  g.fillRect(0, 0, S * 3, S * 2);
  k.fillStyle = "#fff";
  k.fillRect(0, 0, S * 3, S * 2);
  SIDES.forEach((v, side) => {
    const r = v === 1 ? 32 : 23;
    for (const [x, y] of PIPS[v]!) {
      const cx = S * (side % 3) + S / 2 + x * 60;
      const cy = S * Math.floor(side / 3) + S / 2 + y * 60;
      // Le fond du creux est plus sombre en haut, là où la lumière n'entre pas.
      const ink = g.createLinearGradient(cx, cy - r, cx, cy + r);
      const [dark, light] = v === 1 ? ["#9c2f1c", "#d6543a"] : ["#1c0f24", "#43294f"];
      ink.addColorStop(0, dark!);
      ink.addColorStop(1, light!);
      g.fillStyle = ink;
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.fill();
      const bowl = k.createRadialGradient(cx, cy, 0, cx, cy, r + 4);
      bowl.addColorStop(0, "#000");
      bowl.addColorStop(0.7, "#333");
      bowl.addColorStop(1, "#fff");
      k.fillStyle = bowl;
      k.beginPath();
      k.arc(cx, cy, r + 4, 0, Math.PI * 2);
      k.fill();
    }
  });
  return { map: canvasTexture(c), bumpMap: canvasTexture(b, false) };
}

/** Cube arrondi, chaque face sur sa case de la planche. */
export function dieGeometry(): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(DIE, DIE, DIE, 5, DIE * 0.17);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (const { start, count, materialIndex = 0 } of g.groups)
    for (let i = start; i < start + count; i++) uv.setXY(i, ((materialIndex % 3) + 0.004 + uv.getX(i) * 0.992) / 3, 1 - (Math.floor(materialIndex / 3) + 0.996 - uv.getY(i) * 0.992) / 2);
  g.clearGroups();
  return g;
}

export const dieMaterial = (): THREE.Material => new THREE.MeshPhysicalMaterial({ ...sheet(), bumpScale: 3, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.12 });

/** Un dé isolé, pour les affiches. */
export function makeDie(): { group: THREE.Group; mesh: THREE.Mesh } {
  const mesh = new THREE.Mesh(dieGeometry(), dieMaterial());
  mesh.castShadow = mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.add(mesh);
  return { group, mesh };
}

export interface DieThrow {
  /** Hauteur de la surface de réception. */
  top: number;
  /** Demi-côté de la zone où le dé reste (bords invisibles), centrée en `center`. */
  bound: number;
  /** Demi-largeur en x si la zone n'est pas carrée. */
  boundX?: number;
  center: { x: number; z: number };
  start: THREE.Vector3;
  vel: THREE.Vector3;
  /** Orientation au départ, celle qu'a le dé dans la main ; au hasard sinon. */
  turn?: THREE.Quaternion;
}

export interface DieRun {
  /** Position (3) puis orientation (4) à chaque pas. */
  path: Float32Array;
  steps: number;
  /** Rotation locale fixe qui fait apparaître la valeur voulue sur la face du dessus. */
  fix: THREE.Quaternion;
  /** Instants (indices de pas) et force des chocs, pour le son. */
  hits: { frame: number; force: number }[];
  /** Redressement final, en radians : plus il est faible, plus la pose est naturelle. */
  tilt: number;
}

export const DIE_HZ = 120;
const N = 7;
const MAX = 5 * DIE_HZ;
/** Pas de la pose à plat. */
const SETTLE = 26;

/** Dé plein : moment d'inertie rapporté à sa masse, rebond et frottement de la table. */
const INERTIA = (DIE * DIE) / 6;
const BOUNCE = 0.42;
const GRIP = 0.34;

const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => new THREE.Vector3((x * DIE) / 2, (y * DIE) / 2, (z * DIE) / 2))));
const arms = corners.map(() => new THREE.Vector3());
const UP = new THREE.Vector3(0, 1, 0);

/** Pose du dé au pas `at` (à virgule), écrite dans `p` et `q`. */
export function poseDie(run: DieRun, at: number, p: THREE.Vector3, q: THREE.Quaternion): void {
  const i = Math.min(run.steps - 1, Math.max(0, Math.floor(at)));
  const j = Math.min(run.steps - 1, i + 1);
  const t = Math.min(1, Math.max(0, at - i));
  const { path } = run;
  const a = i * N;
  const b = j * N;
  p.set(path[a]! + (path[b]! - path[a]!) * t, path[a + 1]! + (path[b + 1]! - path[a + 1]!) * t, path[a + 2]! + (path[b + 2]! - path[a + 2]!) * t);
  q.fromArray(path, a + 3).slerp(tmpQ.fromArray(path, b + 3), t);
}
const tmpQ = new THREE.Quaternion();

/**
 * Corps rigide : gravité, chocs et frottements à chaque coin, bords, puis pose à plat. Le serveur a déjà tiré la valeur : on simule un lancer libre, puis on tourne le dé sur
 * lui-même pour que la face qui finit en haut soit la bonne. `others` : dés déjà simulés, évités.
 */
export function simulateDie(value: number, opt: DieThrow, others: DieRun[] = []): DieRun {
  const dt = 1 / DIE_HZ;
  const half = DIE / 2;
  const { top, bound, center } = opt;
  const p = opt.start.clone();
  const v = opt.vel.clone();
  const q = opt.turn?.clone() ?? new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
  const w = new THREE.Vector3((Math.random() - 0.5) * 24, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 24);
  const path = new Float32Array((MAX + SETTLE) * N);
  let steps = 0;
  const record = () => {
    p.toArray(path, steps * N);
    q.toArray(path, steps * N + 3);
    steps++;
  };
  const hits: DieRun["hits"] = [];
  const tmp = new THREE.Vector3();
  const kick = new THREE.Vector3();
  const dq = new THREE.Quaternion();
  let rest = 0;
  for (let step = 0; step < MAX; step++) {
    v.y -= 30 * dt;
    p.addScaledVector(v, dt);
    dq.set(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 0).multiply(q);
    q.set(q.x + dq.x, q.y + dq.y, q.z + dq.z, q.w + dq.w).normalize();
    // Contact : chaque coin sous la table reçoit une poussée et un frottement, au bout de son bras de levier.
    let deep = 0;
    let gap = Infinity;
    let shock = 0;
    corners.forEach((c, k) => arms[k]!.copy(c).applyQuaternion(q));
    for (const arm of arms) {
      const under = top - p.y - arm.y;
      gap = Math.min(gap, -under);
      if (under <= 0) continue;
      deep = Math.max(deep, under);
      // Vitesse du coin : celle du dé, plus sa rotation.
      const vx = v.x + w.y * arm.z - w.z * arm.y;
      const vy = v.y + w.z * arm.x - w.x * arm.z;
      const vz = v.z + w.x * arm.y - w.y * arm.x;
      if (vy >= 0) continue;
      shock = Math.max(shock, -vy);
      const push = (-(1 + (vy < -0.8 ? BOUNCE : 0)) * vy) / (1 + (arm.x * arm.x + arm.z * arm.z) / INERTIA);
      const slide = Math.hypot(vx, vz);
      const grip = slide > 1e-4 ? Math.min(GRIP * push, slide / (1 + (arm.y * arm.y) / INERTIA)) / slide : 0;
      kick.set(-vx * grip, push, -vz * grip);
      v.add(kick);
      w.addScaledVector(tmp.crossVectors(arm, kick), 1 / INERTIA);
    }
    if (deep > 0) {
      p.y += deep * 0.8;
      w.multiplyScalar(0.992);
      if (shock > 0.9 && step - (hits.at(-1)?.frame ?? -9) > 5) hits.push({ frame: step, force: shock });
    }
    for (const axis of ["x", "z"] as const) {
      const d = p[axis] - center[axis];
      if (Math.abs(d) > (axis === "x" ? (opt.boundX ?? bound) : bound) && Math.sign(v[axis]) === Math.sign(d)) {
        v[axis] *= -0.5;
        w.multiplyScalar(0.8);
      }
    }
    for (const o of others) {
      const f = Math.min(o.steps - 1, step) * N;
      const d = tmp.set(p.x - o.path[f]!, p.y - o.path[f + 1]!, p.z - o.path[f + 2]!);
      const near = DIE * 1.25 - d.length();
      if (near > 0) {
        d.y = 0;
        // L'un pile au-dessus de l'autre : n'importe quel côté fait l'affaire.
        if (d.lengthSq() < 1e-6) d.set(1, 0, 0);
        d.normalize();
        p.addScaledVector(d, near);
        v.addScaledVector(d, 0.8);
      }
    }
    // Presque arrêté, à plat ventre : il s'endort au lieu de trembler.
    if (gap < 0.006 && v.lengthSq() < 0.35 && w.lengthSq() < 4) {
      v.multiplyScalar(0.86);
      w.multiplyScalar(0.86);
    }
    record();
    // Pas de pose tant qu'un autre dé roule encore : il pourrait venir s'arrêter ici.
    const alone = others.every((o) => step >= o.steps - 1);
    if (alone && gap < 0.006 && v.lengthSq() < 0.09 && w.lengthSq() < 0.3) {
      if (++rest > 8) break;
    } else rest = 0;
  }
  // Pose à plat : la face la plus haute s'aligne en douceur sur la verticale.
  let best = 1;
  let bestDot = -2;
  for (const [val, n] of Object.entries(FACE_NORMALS)) {
    const d = tmp.copy(n).applyQuaternion(q).dot(UP);
    if (d > bestDot) {
      bestDot = d;
      best = Number(val);
    }
  }
  const flat = new THREE.Quaternion().setFromUnitVectors(tmp.copy(FACE_NORMALS[best]!).applyQuaternion(q), UP).multiply(q);
  const from = p.clone();
  const turn = q.clone();
  for (let s = 1; s <= SETTLE; s++) {
    // Il bascule de tout son poids, puis se cale.
    const t = ease.inOutSine(s / SETTLE);
    p.copy(from).setY(from.y + (top + half - from.y) * t);
    q.slerpQuaternions(turn, flat, t);
    record();
  }
  return { path: path.slice(0, steps * N), steps, hits, fix: new THREE.Quaternion().setFromUnitVectors(FACE_NORMALS[value]!, FACE_NORMALS[best]!), tilt: Math.acos(Math.min(1, bestDot)) };
}

/** Parmi quelques lancers, garde le plus naturel : presque plat de lui-même, ni expédié ni interminable. */
export function bestThrow(value: number, opt: DieThrow, others: DieRun[] = [], tries = 6): DieRun {
  let best: DieRun | null = null;
  let score = Infinity;
  for (let k = 0; k < tries; k++) {
    const run = simulateDie(value, opt, others);
    const s = run.tilt * 2 + Math.abs(run.steps / DIE_HZ - 1.5) * 0.5 + (run.hits.length < 3 ? 0.4 : 0);
    if (s < score) [best, score] = [run, s];
    if (score < 0.25) break;
  }
  return best!;
}
