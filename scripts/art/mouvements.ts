#!/usr/bin/env tsx
/*
 * Adapte des clips libres (Quaternius, Universal Animation Library 1 et 2, CC0 : docs/CREDITS.md) à notre squelette, et les range dans
 * art/blender/mouvement/theheist.json, que l'atelier relit. À refaire seulement si l'on change de gestes.
 *   tsx scripts/art/mouvements.ts <dossier des deux archives ouvertes>
 * Pour les allures, on ne garde de la source que le style : la foulée est refaite à la vitesse du jeu, dans huit directions, et le pied posé recule
 * exactement à cette vitesse. De côté, les hanches tournent vers la course et le buste reste de face.
 */
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { Q, V, jointOf, readGlb, type Take } from "./mouvements-lib.ts";

/** Les deux corps, comme dans art/blender/tripot/squelette.py : l'atelier vérifie que ces longueurs sont les siennes. */
interface Build { hanche: number; cuisse: number; tibia: number; cheville: number; bras: number; avantbras: number; orteils: [number, number]; aine: number; tronc: [number, number, number][]; epaule: [number, number, number]; bras_: [number, number, number]; ouvre: number }
export const CORPS: Record<"jouet" | "vrai", Build> = {
  jouet: { hanche: 0.8, cuisse: 0.37, tibia: 0.35, cheville: 0.085, bras: 0.255, avantbras: 0.235, orteils: [0.115, 0.035], aine: 0.092, tronc: [[0, 0, 0.84], [0, 0, 0.93], [0, 0, 1.07], [-0.005, 0, 1.3], [0, 0, 1.365], [-0.13, 0, 1.24]], epaule: [0, 0.05, 1.235], bras_: [-0.005, 0.175, 1.235], ouvre: 4 },
  vrai: { hanche: 0.892, cuisse: 0.398, tibia: 0.402, cheville: 0.098, bras: 0.25, avantbras: 0.228, orteils: [0.12, 0.037], aine: 0.092, tronc: [[0, 0, 0.935], [-0.012, 0, 1.04], [-0.018, 0, 1.19], [-0.022, 0, 1.46], [0.002, 0, 1.535], [-0.15, 0, 1.36]], epaule: [0, 0.035, 1.385], bras_: [-0.004, 0.162, 1.375], ouvre: 9 },
};
const TRUNK = ["bassin", "dos", "torse", "cou", "tete", "sac"] as const;
export const NAMES = ["racine", ...TRUNK, ...["g", "d"].flatMap((k) => ["epaule", "bras", "avantbras", "main", "cuisse", "tibia", "pied", "orteils"].map((n) => `${n}_${k}`))];
const PARENT: Record<string, string> = { bassin: "racine", dos: "bassin", torse: "dos", cou: "torse", tete: "cou", sac: "torse" };
for (const k of ["g", "d"]) Object.assign(PARENT, { [`epaule_${k}`]: "torse", [`bras_${k}`]: `epaule_${k}`, [`avantbras_${k}`]: `bras_${k}`, [`main_${k}`]: `avantbras_${k}`, [`cuisse_${k}`]: "bassin", [`tibia_${k}`]: `cuisse_${k}`, [`pied_${k}`]: `tibia_${k}`, [`orteils_${k}`]: `pied_${k}` });
/** Articulations debout, bras le long du corps. */
export function zero(c: Build): Record<string, V> {
  const z: Record<string, V> = { racine: new V() };
  TRUNK.forEach((n, i) => (z[n] = new V(...c.tronc[i]!)));
  for (const [k, s] of [["g", 1], ["d", -1]] as const) {
    const [bx, by, bz] = c.bras_;
    Object.assign(z, {
      [`epaule_${k}`]: new V(c.epaule[0], c.epaule[1] * s, c.epaule[2]), [`bras_${k}`]: new V(bx, by * s, bz), [`avantbras_${k}`]: new V(bx, by * s, bz - c.bras), [`main_${k}`]: new V(bx, by * s, bz - c.bras - c.avantbras),
      [`cuisse_${k}`]: new V(0, c.aine * s, c.hanche), [`tibia_${k}`]: new V(0, c.aine * s, c.hanche - c.cuisse), [`pied_${k}`]: new V(0, c.aine * s, c.hanche - c.cuisse - c.tibia), [`orteils_${k}`]: new V(c.orteils[0], c.aine * s, c.orteils[1]),
    });
  }
  return z;
}
const FROM: Record<string, string> = { bassin: "pelvis", dos: "spine_02", torse: "spine_03", cou: "neck_01", tete: "Head" };
for (const [k, l] of [["g", "l"], ["d", "r"]]) Object.assign(FROM, { [`epaule_${k}`]: `clavicle_${l}`, [`bras_${k}`]: `upperarm_${l}`, [`avantbras_${k}`]: `lowerarm_${l}`, [`main_${k}`]: `hand_${l}`, [`cuisse_${k}`]: `thigh_${l}`, [`tibia_${k}`]: `calf_${l}`, [`pied_${k}`]: `foot_${l}`, [`orteils_${k}`]: `ball_${l}` });

const X = new V(1, 0, 0);
const Z = new V(0, 0, 1);
const deg = Math.PI / 180;
const about = (axis: V, a: number): Q => new Q().setFromAxisAngle(axis, a);

/** Une pose : orientations dans le repère du personnage, place du bassin, et où vont les pieds (boule posée, orientation). */
interface Pose { q: Record<string, Q>; hips: V; ball: Record<string, V>; }
/** Lit une image d'un clip. `k` : hauteur de notre hanche sur la sienne. */
function read(t: Take, c: Build, time: number): Pose {
  const f = Math.max(0, Math.min(t.frames - 1, time * t.fps));
  const a = Math.floor(f);
  const b = Math.min(t.frames - 1, a + 1);
  const u = f - a;
  const j = (n: string): number => jointOf(t, n);
  const p = (n: string): V => t.p[a]![j(n)]!.clone().lerp(t.p[b]![j(n)]!, u);
  const root = p("root");
  const k = c.hanche / t.restP[j("thigh_l")]!.z;
  const q: Record<string, Q> = { racine: new Q() };
  for (const [ours, theirs] of Object.entries(FROM)) {
    const d = t.q[a]![j(theirs)]!.clone().slerp(t.q[b]![j(theirs)]!, u).multiply(t.restQ[j(theirs)]!.clone().invert());
    // Au repos, ses bras sont à l'horizontale ; les nôtres pendent.
    if (/^(bras|avantbras|main)_/.test(ours)) d.multiply(about(X, (ours.endsWith("g") ? 1 : -1) * 90 * deg));
    q[ours] = d;
  }
  q.sac = q.torse!.clone();
  const hipJoint = p("thigh_l").add(p("thigh_r")).multiplyScalar(0.5).sub(root).multiplyScalar(k);
  // Du milieu des hanches au bassin, chez nous.
  const hips = hipJoint.add(new V(...c.tronc[0]!).sub(new V(0, 0, c.hanche)).applyQuaternion(q.bassin!));
  const ball: Record<string, V> = {};
  for (const [s, l] of [["g", "l"], ["d", "r"]] as const) {
    ball[s] = p(`ball_${l}`).sub(root).multiplyScalar(k);
    ball[s]!.z += c.orteils[1] - t.restP[j(`ball_${l}`)]!.z * k;
  }
  return { q, hips, ball };
}

interface Out { rot: Record<string, Q>; hips: V; short: number }
/** Rotations locales : le tronc et les bras tels quels, les jambes par leurs deux os jusqu'au pied. */
function solve(p: Pose, c: Build, z: Record<string, V>): Out {
  const w: Record<string, Q> = { ...p.q };
  let short = 0;
  for (const [s, side] of [["g", 1], ["d", -1]] as const) {
    const foot = w[`pied_${s}`]!;
    const ankle = p.ball[s]!.clone().sub(new V(c.orteils[0], 0, c.orteils[1] - c.cheville).applyQuaternion(foot));
    // Le talon ne passe jamais sous le sol ; devant, ce sont les orteils qui plient.
    const low = ankle.z + new V(-0.05, 0, -c.cheville).applyQuaternion(foot).z;
    if (low < 0) ankle.z -= low;
    // Couché ou en glissade, la cheville garde son épaisseur.
    ankle.z = Math.max(ankle.z, 0.05);
    const hip = p.hips.clone().add(z[`cuisse_${s}`]!.clone().sub(z.bassin!).applyQuaternion(w.bassin!));
    const v = ankle.clone().sub(hip);
    const most = (c.cuisse + c.tibia) * 0.999;
    short = Math.max(short, v.length() - most);
    const l = Math.min(v.length(), most);
    v.normalize();
    // Le genou reste dans le plan où la source l'a mis.
    const front = new V(1, 0, 0).applyQuaternion(w[`cuisse_${s}`]!).add(new V(0.6, 0, 0).applyQuaternion(w[`tibia_${s}`]!)).add(new V(0.5, 0.08 * side, 0).applyQuaternion(foot));
    front.addScaledVector(v, -front.dot(v)).normalize();
    const a = Math.acos(Math.max(-1, Math.min(1, (c.cuisse ** 2 + l * l - c.tibia ** 2) / (2 * c.cuisse * l))));
    const knee = hip.clone().addScaledVector(v, Math.cos(a) * c.cuisse).addScaledVector(front, Math.sin(a) * c.cuisse);
    const end = hip.clone().addScaledVector(v, l);
    const left = new V().crossVectors(front, v).multiplyScalar(-1).normalize().multiplyScalar(-1);
    const along = (up: V): Q => {
      up.normalize();
      const y = left.clone().addScaledVector(up, -left.dot(up)).normalize();
      const x = new V().crossVectors(y, up);
      return new Q().setFromRotationMatrix(new Matrix4().makeBasis(x, y, up));
    };
    w[`cuisse_${s}`] = along(hip.clone().sub(knee));
    w[`tibia_${s}`] = along(knee.clone().sub(end));
    // Vestes et étuis : les bras tombent un peu plus loin du corps.
    const open = about(new V(1, 0, 0).applyQuaternion(w[`epaule_${s}`]!), side * c.ouvre * deg);
    for (const n of ["bras", "avantbras", "main"]) w[`${n}_${s}`] = open.clone().multiply(w[`${n}_${s}`]!);
  }
  const rot: Record<string, Q> = {};
  for (const n of NAMES) if (n !== "racine") rot[n] = w[PARENT[n]!]!.clone().invert().multiply(w[n]!);
  return { rot, hips: p.hips.clone().sub(z.bassin!), short };
}
import { Matrix4 } from "../../apps/client/src/games/common/three/tools.ts";

interface Clip { ips: number; frames: Out[]; extras: Record<string, unknown> }
const IPS = 30;
const smooth = (x: number): number => ((x = Math.max(0, Math.min(1, x))), x * x * (3 - 2 * x));

/** Un geste : la source de `from` à `to` (s), jouée en `long` secondes. `drop` : bassin plus bas (m) ; `loop` : boucle déjà bouclée. */
function gesture(t: Take, c: Build, o: { from?: number; to?: number; long?: number; drop?: number; loop?: boolean; hold?: boolean; ips?: number; warp?: (u: number) => number; mark?: Record<string, unknown> }): Clip {
  const end = (t.frames - 1) / t.fps;
  const [a, b] = [o.from ?? 0, o.to ?? end];
  const long = o.long ?? b - a;
  const ips = o.ips ?? IPS;
  const n = Math.max(1, Math.round(long * ips));
  const z = zero(c);
  const frames: Out[] = [];
  for (let i = 0; i <= n; i++) {
    const u = o.loop ? (i % n) / n : i / n;
    const p = read(t, c, a + (b - a) * (o.warp ? o.warp(u) : u));
    p.hips.z = Math.max(0.125, p.hips.z - (o.drop ?? 0));
    frames.push(solve(p, c, z));
  }
  return { ips: n / long, frames, extras: { loop: !!o.loop, duration: +long.toFixed(4), ...(o.hold ? { hold: true } : {}), ...o.mark } };
}

/** Fait partir un geste de la dernière pose d'un autre : l'écart s'efface pendant la première moitié. */
function after(clip: Clip, before: Clip): Clip {
  const last = before.frames.at(-1)!;
  const first = clip.frames[0]!;
  const off = Object.fromEntries(Object.keys(first.rot).map((b) => [b, last.rot[b]!.clone().multiply(first.rot[b]!.clone().invert())]));
  const way = last.hips.clone().sub(first.hips);
  return { ...clip, frames: clip.frames.map((f, i, all) => {
    const k = 1 - smooth(i / ((all.length - 1) * 0.5));
    return { ...f, hips: f.hips.clone().addScaledVector(way, k), rot: Object.fromEntries(Object.entries(f.rot).map(([b, q]) => [b, new Q().slerp(off[b]!, k).multiply(q)])) };
  }) };
}

interface Gait { speed: number; time: number; /** Part du cycle où un pied porte. */ duty: number; bob?: number; drop?: number; lean?: number; reach?: number; back?: boolean }
/** Une allure à cette vitesse, vers `dir` (degrés, à gauche). La source ne donne que le style. */
function gait(t: Take, c: Build, g: Gait, dir: number): Clip {
  const N = Math.round(g.time * 45);
  const z = zero(c);
  const long = (t.frames - 1) / t.fps;
  const abs = Math.abs(dir);
  const back = abs > 100;
  // Hanches : vers la course, sans se tordre ; en reculant, elles restent plutôt de face.
  const hipYaw = Math.sign(dir) * (back ? -(180 - abs) * 0.62 : Math.min(56, abs * 0.66)) * deg;
  const FINE = 240;
  const at = (u: number): Pose => read(t, c, (((back ? 1 - u : u) % 1) + 1) % 1 * long);
  const src = Array.from({ length: FINE }, (_, i) => at(i / FINE));
  const mean = src.reduce((s, p) => s + p.hips.z, 0) / FINE;
  // Où chaque pied touche, chez la source : la boule à moins de 4,5 cm de son point le plus bas.
  const span: Record<string, { a: number; b: number }> = {};
  for (const s of ["g", "d"]) {
    const low = Math.min(...src.map((p) => p.ball[s]!.z));
    const on = src.map((p) => p.ball[s]!.z < low + 0.045);
    let best = { a: 0, b: 0 };
    for (let i = 0; i < FINE; i++) if (on[i] && !on[(i + FINE - 1) % FINE]) { let k = 0; while (on[(i + k + 1) % FINE] && k < FINE) k++; if (k > best.b - best.a) best = { a: i, b: i + k }; }
    span[s] = { a: best.a / FINE, b: best.b / FINE };
  }
  const reach = g.reach ?? 0.74;
  const mids = ["g", "d"].map((s) => (span[s]!.a + span[s]!.b) / 2);
  const apart = ((((mids[1]! - mids[0]!) % 1) + 1) % 1) - 0.5;
  const half = Math.min(g.duty, reach / (g.speed * g.time)) / 2;
  // Deux pas égaux, quel que soit le petit déhanchement de la source.
  for (const [s, mid] of [["g", mids[0]! + apart / 2], ["d", mids[0]! + apart / 2 + 0.5]] as const) span[s] = { a: mid - half, b: mid + half };
  const sign = back ? -1 : 1;
  const frac = (x: number): number => ((x % 1) + 1) % 1;
  const lerpAt = (s: string, u: number): V => { const f = frac(u) * FINE; const i = Math.floor(f); return src[i % FINE]!.ball[s]!.clone().lerp(src[(i + 1) % FINE]!.ball[s]!, f - i); };
  /** Chemin de la boule du pied : le long de la course, puis hauteur ; collé au sol pendant l'appui. */
  const path = (s: string, u: number): { along: number; up: number } => {
    const w = span[s]!;
    const L = g.speed * g.time;
    const since = frac(u - w.a);
    const dur = w.b - w.a;
    const mid = 0.02;
    if (since <= dur) return { along: mid + L * (dur / 2 - since), up: 0 };
    // En l'air : le geste de la source, étiré pour finir exactement là où l'appui commence.
    const v = (since - dur) / (1 - dur);
    const x = (k: number): number => lerpAt(s, w.a + dur + (1 - dur) * k).x * sign;
    const [x0, x1] = [x(0), x(1)];
    const [y0, y1] = [mid - (L * dur) / 2, mid + (L * dur) / 2];
    const shape = Math.abs(x1 - x0) > 0.05 ? (x(v) - x0) / (x1 - x0) : v;
    // Départ et arrivée à la vitesse du sol : le pied ne se pose pas en marche.
    const m = -L * (1 - dur);
    const herm = (2 * v ** 3 - 3 * v * v + 1) * y0 + (v ** 3 - 2 * v * v + v) * m + (3 * v * v - 2 * v ** 3) * y1 + (v ** 3 - v * v) * m;
    const like = y0 + (y1 - y0) * shape;
    const edge = smooth((v - 0.06) / 0.3) * smooth((0.94 - v) / 0.3);
    const lift = lerpAt(s, w.a + dur + (1 - dur) * v).z - c.orteils[1];
    return { along: herm + (like - herm) * edge * 0.8, up: Math.max(0.05 * Math.sin(Math.PI * v) ** 0.6, lift) * smooth(v / 0.08) * smooth((1 - v) / 0.08) };
  };
  const start = span.g!.a;
  const pose = (u: number, extra: number): Pose => {
    const p = at(u);
    const turn = (n: string, a: number): void => void p.q[n]!.premultiply(about(Z, a));
    turn("bassin", hipYaw), turn("dos", hipYaw * 0.5);
    for (const s of ["g", "d"]) for (const n of ["cuisse", "tibia", "pied", "orteils"]) turn(`${n}_${s}`, hipYaw + (n === "pied" || n === "orteils" ? wrapDeg(dir - (back ? 180 * Math.sign(dir || 1) : 0)) * deg * 0.12 : 0));
    if (back) for (const n of ["bassin", "dos", "torse", "cou", "tete", "sac", "epaule_g", "epaule_d", "bras_g", "bras_d", "avantbras_g", "avantbras_d", "main_g", "main_d"]) p.q[n]!.premultiply(about(new V(0, 1, 0), (g.lean ?? 0) * deg * (n === "tete" || n === "cou" ? 0.5 : 1)));
    const side = p.hips.y;
    p.hips.set(back ? -p.hips.x : p.hips.x, side, mean + (p.hips.z - mean) * (g.bob ?? 1) - (g.drop ?? 0) - extra);
    p.hips.applyAxisAngle(Z, hipYaw);
    for (const s of ["g", "d"]) {
      const { along, up } = path(s, u);
      const y = p.ball[s]!.y;
      const b = new V(along, 0, 0).applyAxisAngle(Z, (back ? dir : dir) * deg).add(new V(0, y, 0).applyAxisAngle(Z, hipYaw));
      p.ball[s]!.set(b.x, b.y, c.orteils[1] + up);
    }
    return p;
  };
  // Jambes trop courtes pour cette foulée : le bassin descend, le pied ne décolle pas.
  let extra = 0;
  for (let k = 0; k < 12; k++) {
    const miss = Math.max(...Array.from({ length: 60 }, (_, i) => { const u = i / 60; return ["g", "d"].some((s) => frac(u - span[s]!.a) <= span[s]!.b - span[s]!.a) ? solve(pose(u, extra), c, z).short : 0; }));
    if (miss < 0.003) break;
    extra += Math.max(0.006, miss * 1.2);
  }
  const frames = Array.from({ length: N + 1 }, (_, i) => solve(pose(start + (i % N) / N, extra), c, z));
  if (process.argv.includes("--bavard")) console.log(`  ${t.name} ${g.speed} m/s vers ${dir}° : appui ${((span.g!.b - span.g!.a) * 100).toFixed(0)} %, pied droit à ${(frac(span.d!.a - start) * 100).toFixed(0)} %, bassin ${(mean - (g.drop ?? 0) - extra).toFixed(2)} m, baissé de ${(extra * 100).toFixed(0)} cm`);
  return { ips: N / g.time, frames, extras: { loop: true, duration: +g.time.toFixed(4), speed: g.speed, steps: [0, +frac(span.d!.a - start).toFixed(3)], dir } };
}
const wrapDeg = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180;

/** Suites de noms : `walk` vers l'avant, `walk_45` à gauche en avant, `walk_-90` à droite. */
const DIRS = [0, 45, 90, 135, 180, -135, -90, -45];
export function build(dir: string, body: "jouet" | "vrai"): Map<string, Clip> {
  const c = CORPS[body];
  const file = (n: 1 | 2): string => {
    const top = readdirSync(dir, { recursive: true }).map(String).find((f) => f.endsWith(`UAL${n}_Standard.glb`));
    if (!top) throw new Error(`UAL${n}_Standard.glb introuvable dans ${dir}`);
    return `${dir}/${top}`;
  };
  const u1 = (k: string): Take => readGlb(file(1), k);
  const u2 = (k: string): Take => readGlb(file(2), k);
  const out = new Map<string, Clip>();
  const gaits: [string, Take, Gait, Partial<Gait>][] = [
    ["walk", u1("Walk_Loop"), { speed: 2.2, time: 0.8, duty: 0.56, bob: 1.1 }, { time: 0.74, lean: -4, drop: 0.02 }],
    ["jog", u1("Jog_Fwd_Loop"), { speed: 3.8, time: 0.72, duty: 0.34, bob: 0.62 }, { time: 0.62, bob: 0.4, lean: -14, drop: 0.05 }],
    ["run", u1("Sprint_Loop"), { speed: 5.6, time: 0.64, duty: 0.25, bob: 0.8, reach: 0.86 }, { time: 0.56, bob: 0.45, lean: -26, drop: 0.05 }],
    ["crouch_walk", u1("Crouch_Fwd_Loop"), { speed: 1.8, time: 0.86, duty: 0.6, reach: 0.8, drop: 0.03 }, { time: 0.8, lean: 0 }],
  ];
  for (const [name, take, g, aside] of gaits) for (const d of DIRS) out.set(d ? `${name}_${d}` : name, gait(take, c, Math.abs(d) > 100 ? { ...g, ...aside } : Math.abs(d) > 60 ? { ...g, time: ((aside.time ?? g.time) + g.time) / 2 } : g, d));
  out.set("idle", gesture(u1("Idle_Loop"), c, { loop: true, ips: 15 }));
  out.set("crouch", gesture(u1("Crouch_Idle_Loop"), c, { loop: true, ips: 15, drop: 0.03 }));
  // Le corps quitte le sol tout de suite : l'appel tient dans les premières images, puis la jambe avant monte.
  out.set("jump", gesture(u1("Jump_Start"), c, { from: 0.09, to: 0.62, long: 0.3, hold: true, warp: (u) => 1 - (1 - u) ** 1.5 }));
  // En pleine course, le saut prolonge la foulée : une jambe devant, l'autre derrière.
  out.set("bond", gesture(u1("Sprint_Loop"), c, { from: 0.19, to: 0.29, long: 0.2, hold: true, warp: (u) => 1 - (1 - u) ** 1.6 }));
  out.set("fall", gesture(u1("Jump_Loop"), c, { loop: true, ips: 15 }));
  out.set("land", gesture(u1("Jump_Land"), c, { from: 0.04, to: 0.86, long: 0.34, warp: (u) => (u < 0.3 ? u * 0.62 : 0.186 + (u - 0.3) * 1.163) }));
  out.set("slide", gesture(u2("Slide_Start"), c, { from: 0.1, to: 0.6, long: 0.2, ips: 60, hold: true, mark: { height: 0.9 } }));
  out.set("tombe_arriere", gesture(u1("Death01"), c, { from: 0.35, to: 1.5, long: 0.72, hold: true }));
  out.set("releve_arriere", after(gesture(u2("LayToIdle"), c, { from: 0.1, long: 0.6 }), out.get("tombe_arriere")!));
  out.set("matraque_coup", gesture(u2("Sword_Regular_A"), c, { from: 0.06, to: 0.43, long: 0.3, mark: { hit: 0.14 } }));
  return out;
}

if (process.argv[1]?.endsWith("mouvements.ts")) {
  const dir = process.argv[2];
  if (!dir) throw new Error("Donne le dossier où sont ouvertes les deux archives.");
  const all: Record<string, unknown> = { source: "Quaternius, Universal Animation Library 1 et 2 (version Standard), CC0 1.0", os: NAMES.slice(1) };
  for (const body of ["jouet", "vrai"] as const) {
    const clips: Record<string, unknown> = {};
    for (const [name, c] of build(dir, body)) {
      const n = NAMES.length - 1;
      const rot = new Int16Array(c.frames.length * n * 4);
      c.frames.forEach((f, i) => NAMES.slice(1).forEach((b, j) => f.rot[b]!.toArray().forEach((v: number, k: number) => (rot[(i * n + j) * 4 + k] = Math.round(v * 32767)))));
      clips[name] = { ips: +c.ips.toFixed(4), extras: c.extras, bassin: c.frames.map((f) => f.hips.toArray().map((v: number) => +v.toFixed(4))), rot: Buffer.from(rot.buffer).toString("base64") };
    }
    const { ouvre: _, ...longueurs } = CORPS[body];
    all[body] = { corps: longueurs, clips };
  }
  mkdirSync("art/blender/mouvement", { recursive: true });
  writeFileSync("art/blender/mouvement/theheist.json", JSON.stringify(all));
  console.log("art/blender/mouvement/theheist.json");
}
