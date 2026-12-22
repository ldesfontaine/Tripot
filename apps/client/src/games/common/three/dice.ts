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

/** Couleur et relief d'une face : le relief creuse chaque point (bord franc, fond arrondi). */
function face(v: number): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const S = 256;
  const [c, g] = makeCanvas(S, S);
  const [b, k] = makeCanvas(S, S);
  g.fillStyle = "#f6eddc";
  g.fillRect(0, 0, S, S);
  k.fillStyle = "#fff";
  k.fillRect(0, 0, S, S);
  const r = v === 1 ? 32 : 23;
  for (const [x, y] of PIPS[v]!) {
    const cx = S / 2 + x * 60;
    const cy = S / 2 + y * 60;
    g.fillStyle = v === 1 ? "#c8452a" : "#2b1a33";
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
  return { map: canvasTexture(c), bumpMap: canvasTexture(b, false) };
}

/** Un dé : `group` porte la trajectoire, `mesh` la rotation qui amène la bonne face en haut. */
export function makeDie(): { group: THREE.Group; mesh: THREE.Mesh } {
  const mats = [2, 5, 1, 6, 3, 4].map((v) => new THREE.MeshPhysicalMaterial({ ...face(v), bumpScale: 3, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.12 }));
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(DIE, DIE, DIE, 6, DIE * 0.17), mats);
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
}

export interface DieRun {
  frames: { p: THREE.Vector3; q: THREE.Quaternion }[];
  /** Rotation locale fixe qui fait apparaître la valeur voulue sur la face du dessus. */
  fix: THREE.Quaternion;
  /** Instants (indices d'image) et force des chocs, pour le son. */
  hits: { frame: number; force: number }[];
}

export const DIE_HZ = 120;

/**
 * Corps rigide simplifié : gravité, rebonds amortis sur les coins, bords, frottements, puis pose à
 * plat. Le serveur a déjà tiré la valeur : on simule un lancer libre, puis on tourne le dé sur
 * lui-même pour que la face qui finit en haut soit la bonne. `others` : dés déjà simulés, évités.
 */
export function simulateDie(value: number, opt: DieThrow, others: DieRun[] = []): DieRun {
  const dt = 1 / DIE_HZ;
  const half = DIE / 2;
  const { top, bound, center } = opt;
  const p = opt.start.clone();
  const v = opt.vel.clone();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
  const w = new THREE.Vector3((Math.random() - 0.5) * 24, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 24);
  const frames: DieRun["frames"] = [];
  const hits: DieRun["hits"] = [];
  const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => new THREE.Vector3(x * half, y * half, z * half))));
  const tmp = new THREE.Vector3();
  let rest = 0;
  for (let step = 0; step < 5 * DIE_HZ; step++) {
    v.y -= 30 * dt;
    p.addScaledVector(v, dt);
    const dq = new THREE.Quaternion(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 0).multiply(q);
    q.set(q.x + dq.x, q.y + dq.y, q.z + dq.z, q.w + dq.w).normalize();
    // Contact : coin le plus bas.
    let minY = Infinity;
    let low = corners[0]!;
    for (const c of corners) {
      tmp.copy(c).applyQuaternion(q);
      if (tmp.y < minY) {
        minY = tmp.y;
        low = c;
      }
    }
    const bottom = p.y + minY;
    if (bottom < top) {
      p.y += top - bottom;
      if (v.y < 0) {
        const impact = -v.y;
        if (impact > 0.9) hits.push({ frame: step, force: impact });
        v.y = impact * 0.4;
        v.x *= 0.8;
        v.z *= 0.8;
        // Le choc sur un coin fait basculer le dé : couple ∝ bras de levier × vitesse.
        const arm = tmp.copy(low).applyQuaternion(q);
        w.multiplyScalar(0.74).add(new THREE.Vector3(arm.z * impact * 2.2 - v.z * 0.6, 0, -arm.x * impact * 2.2 + v.x * 0.6));
      }
      v.x *= 0.985;
      v.z *= 0.985;
      w.multiplyScalar(0.975);
    }
    for (const axis of ["x", "z"] as const) {
      const d = p[axis] - center[axis];
      if (Math.abs(d) > (axis === "x" ? (opt.boundX ?? bound) : bound) && Math.sign(v[axis]) === Math.sign(d)) {
        v[axis] *= -0.5;
        w.multiplyScalar(0.8);
      }
    }
    for (const o of others) {
      const f = o.frames[Math.min(o.frames.length - 1, step)]!;
      const d = tmp.copy(p).sub(f.p);
      const gap = DIE * 1.25 - d.length();
      if (gap > 0) {
        d.y = 0;
        // L'un pile au-dessus de l'autre : n'importe quel côté fait l'affaire.
        if (d.lengthSq() < 1e-6) d.set(1, 0, 0);
        d.normalize();
        p.addScaledVector(d, gap);
        v.addScaledVector(d, 0.8);
      }
    }
    frames.push({ p: p.clone(), q: q.clone() });
    // Pas de pose tant qu'un autre dé roule encore : il pourrait venir s'arrêter ici.
    const alone = others.every((o) => step >= o.frames.length - 1);
    if (alone && bottom <= top + 0.002 && v.length() < 0.25 && w.length() < 1.2) {
      if (++rest > 8) break;
    } else rest = 0;
  }
  // Pose à plat : la face la plus haute s'aligne en douceur sur la verticale.
  const up = new THREE.Vector3(0, 1, 0);
  let best = 1;
  let bestDot = -2;
  for (const [val, n] of Object.entries(FACE_NORMALS)) {
    const d = tmp.copy(n).applyQuaternion(q).dot(up);
    if (d > bestDot) {
      bestDot = d;
      best = Number(val);
    }
  }
  const flat = new THREE.Quaternion().setFromUnitVectors(FACE_NORMALS[best]!.clone().applyQuaternion(q), up).multiply(q);
  const from = { p: p.clone(), q: q.clone() };
  const to = p.clone().setY(top + half);
  for (let s = 1; s <= 24; s++) {
    const t = ease.inOutSine(s / 24);
    frames.push({ p: from.p.clone().lerp(to, t), q: from.q.clone().slerp(flat, t) });
  }
  return { frames, hits, fix: new THREE.Quaternion().setFromUnitVectors(FACE_NORMALS[value]!, FACE_NORMALS[best]!) };
}
