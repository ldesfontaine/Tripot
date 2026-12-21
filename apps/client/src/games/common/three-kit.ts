import * as THREE from "three";

/*
 * Briques 3D partagées par les plateaux (MonoFlop, Jour de paie) : courbes d'easing, pion
 * tourné, dé à faces dessinées, billets, et simulation physique d'un lancer de dé.
 */

export const ease = {
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  out: (t: number) => 1 - (1 - t) ** 3,
  outBack: (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2,
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
};

export const DIE = 0.46;

/** Normales locales des faces d'un dé (valeurs opposées qui font 7). */
export const FACE_NORMALS: Record<number, THREE.Vector3> = {
  1: new THREE.Vector3(0, 1, 0),
  6: new THREE.Vector3(0, -1, 0),
  2: new THREE.Vector3(1, 0, 0),
  5: new THREE.Vector3(-1, 0, 0),
  3: new THREE.Vector3(0, 0, 1),
  4: new THREE.Vector3(0, 0, -1),
};


/** Pion « de jeu de société » tourné (LatheGeometry). */
export function makePawn(color: number): THREE.Group {

  const profile = [
    [0, 0],
    [0.2, 0],
    [0.21, 0.03],
    [0.17, 0.07],
    [0.1, 0.12],
    [0.075, 0.3],
    [0.11, 0.34],
    [0.06, 0.37],
    [0, 0.37],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.05 });
  const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 40), mat);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 32, 16), mat);
  head.position.y = 0.46;
  const g = new THREE.Group();
  for (const m of [body, head]) {
    m.castShadow = true;
    g.add(m);
  }
  g.scale.setScalar(1.15);
  return g;
  }

export function dieFace(v: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fbf7ef";
  g.fillRect(0, 0, 128, 128);
  const P: Record<number, [number, number][]> = {
    1: [[0, 0]],
    2: [[-1, -1], [1, 1]],
    3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
    6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
  };
  g.fillStyle = v === 1 ? "#d96542" : "#2a1f33";
  for (const [x, y] of P[v]!) {
    g.beginPath();
    g.arc(64 + x * 32, 64 + y * 32, v === 1 ? 17 : 12, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const BILL_GEO = new THREE.PlaneGeometry(0.56, 0.3);
const billCache = new Map<string, THREE.MeshStandardMaterial>();
export function billMaterial(currency: string): THREE.MeshStandardMaterial {
  const hit = billCache.get(currency);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 136;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f1dcae";
  g.fillRect(0, 0, 256, 136);
  g.strokeStyle = "#69407b";
  g.lineWidth = 6;
  g.strokeRect(10, 10, 236, 116);
  g.fillStyle = "#d96542";
  g.beginPath();
  g.arc(128, 68, 30, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#2a1f33";
  g.font = "800 34px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(currency, 128, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide, roughness: 0.9 });
  billCache.set(currency, m);
  return m;
}


export interface DieThrow {
  /** Hauteur de la surface de réception. */
  top: number;
  /** Demi-côté de la zone où le dé reste (murs invisibles), centrée en `center`. */
  bound: number;
  center?: { x: number; z: number };
  /** Point de départ et vitesse initiale (le dé k est décalé latéralement). */
  start: THREE.Vector3;
  vel: THREE.Vector3;
}

/**
 * Simulation physique d'un dé (corps rigide simplifié) : gravité, rebonds amortis sur le plateau,
 * murs invisibles autour du centre, frottements, puis pose à plat. Retourne les images clés et
 * la rotation locale qui fait apparaître `value` sur la face du dessus.
 */
export function simulateDie(k: number, value: number, opt: DieThrow): { frames: { p: THREE.Vector3; q: THREE.Quaternion }[]; fix: THREE.Quaternion } {
  const dt = 1 / 120;
  const half = DIE / 2;
  const TOP = opt.top;
  const L = opt.bound;
  const cx = { x: opt.center?.x ?? 0, z: opt.center?.z ?? 0 };
  const p = opt.start.clone().add(new THREE.Vector3(k ? 0.35 : -0.35, 0, 0));
  const v = opt.vel.clone().add(new THREE.Vector3(-Math.random() * 1.2, 0, -Math.random() * 1.4));
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
  const w = new THREE.Vector3((Math.random() - 0.5) * 22, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 22);
  const frames: { p: THREE.Vector3; q: THREE.Quaternion }[] = [];
  const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => new THREE.Vector3(x * half, y * half, z * half))));
  const tmp = new THREE.Vector3();
  let rest = 0;
  for (let step = 0; step < 600; step++) {
    v.y -= 34 * dt;
    p.addScaledVector(v, dt);
    const dq = new THREE.Quaternion(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 0).multiply(q);
    q.set(q.x + dq.x, q.y + dq.y, q.z + dq.z, q.w + dq.w).normalize();
    // Contact avec le plateau : coin le plus bas.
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
    if (bottom < TOP) {
      p.y += TOP - bottom;
      if (v.y < 0) {
        const impact = -v.y;
        v.y = impact * 0.38;
        v.x *= 0.78;
        v.z *= 0.78;
        // Le choc sur un coin fait basculer le dé : couple ∝ bras de levier × vitesse.
        const arm = tmp.copy(low).applyQuaternion(q);
        w.multiplyScalar(0.72).add(new THREE.Vector3(arm.z * impact * 2.2 - v.z * 0.6, 0, -arm.x * impact * 2.2 + v.x * 0.6));
      }
      v.x *= 0.985;
      v.z *= 0.985;
      w.multiplyScalar(0.975);
    }
    for (const axis of ["x", "z"] as const) {
      if (Math.abs(p[axis] - cx[axis]) > L) {
        p[axis] = cx[axis] + Math.sign(p[axis] - cx[axis]) * L;
        v[axis] *= -0.5;
        w.multiplyScalar(0.8);
      }
    }
    frames.push({ p: p.clone(), q: q.clone() });
    if (bottom <= TOP + 0.002 && v.length() < 0.25 && w.length() < 1.2) {
      if (++rest > 8) break;
    } else rest = 0;
  }
  // Pose à plat : on aligne la face la plus haute sur la verticale en douceur.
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
  const worldN = FACE_NORMALS[best]!.clone().applyQuaternion(q);
  const target = new THREE.Quaternion().setFromUnitVectors(worldN, up).multiply(q);
  const start = q.clone();
  const pEnd = p.clone();
  pEnd.y = TOP + half;
  const pStart = p.clone();
  for (let s = 1; s <= 24; s++) {
    const t = ease.out(s / 24);
    frames.push({ p: pStart.clone().lerp(pEnd, t), q: start.clone().slerp(target, t) });
  }
  // La face « best » finit en haut ; on fait correspondre la valeur voulue à cette face.
  const fix = new THREE.Quaternion().setFromUnitVectors(FACE_NORMALS[value]!, FACE_NORMALS[best]!);
  return { frames, fix };
}
