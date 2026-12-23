#!/usr/bin/env tsx
/*
 * Étude 3D : reporte une vraie course sur notre squelette, et en découpe une foulée qui boucle.
 *   tsx scripts/etude/capture.ts <fichier.bvh> <sortie.json> [début fin]
 * Source : « The 100STYLE Dataset », Ian Mason, CC BY 4.0, https://zenodo.org/records/8127870. Les deux squelettes ont le même repère
 * (x à gauche, y en haut, z devant) et des axes alignés au repos ; seuls les bras diffèrent : écartés chez eux, pendants chez nous.
 */
import { readFileSync, writeFileSync } from "node:fs";

type Q = [number, number, number, number];
type V = [number, number, number];
const mul = (a: Q, b: Q): Q => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const inv = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
const rot = (q: Q, v: V): V => { const r = mul(mul(q, [v[0], v[1], v[2], 0]), inv(q)); return [r[0], r[1], r[2]]; };
const axe = (i: number, deg: number): Q => { const a = (deg * Math.PI) / 360; const q: Q = [0, 0, 0, Math.cos(a)]; q[i] = Math.sin(a); return q; };
const [fichier, sortie, a0, a1] = process.argv.slice(2);
const lignes = readFileSync(fichier!, "utf8").split(/\r?\n/);
const os: { nom: string; parent: number; off: V }[] = [];
const pile: number[] = [];
let k = 0;
let bout = false;
for (; !lignes[k]!.startsWith("MOTION"); k++) {
  const m = lignes[k]!.trim().split(/\s+/);
  if (m[0] === "ROOT" || m[0] === "JOINT") os.push({ nom: m[1]!, parent: pile.at(-1) ?? -1, off: [0, 0, 0] }), pile.push(os.length - 1);
  else if (m[0] === "End") (bout = true), pile.push(-1);
  else if (m[0] === "OFFSET" && !bout) os.at(-1)!.off = m.slice(1).map(Number) as V;
  else if (m[0] === "}") pile.pop(), (bout = false);
}
const images = lignes.slice(k + 3).filter(Boolean).map((l) => l.trim().split(/\s+/).map(Number));
const I = Object.fromEntries(os.map((o, i) => [o.nom, i]));
/** Rotations et places dans le monde, en mètres. */
const monde = (f: number[]): { q: Q[]; p: V[] } => {
  const q: Q[] = [];
  const p: V[] = [];
  os.forEach((o, i) => {
    const c = 3 + i * 3;
    const l = mul(mul(axe(1, f[c]!), axe(0, f[c + 1]!)), axe(2, f[c + 2]!));
    if (o.parent < 0) q.push(l), p.push([f[0]! / 100, f[1]! / 100, f[2]! / 100]);
    else {
      const d = rot(q[o.parent]!, o.off);
      q.push(mul(q[o.parent]!, l));
      p.push(p[o.parent]!.map((v, j) => v + d[j]! / 100) as V);
    }
  });
  return { q, p };
};
const [deb, fin] = [Number(a0 ?? 357), Number(a1 ?? images.length - 1)];
const tout = images.slice(deb, fin).map(monde);
const hanche = (i: number): V => tout[i]!.p[I.Hips!]!;
// Attaques du pied gauche : la cheville passe devant le bassin puis cesse d'avancer. On prend les creux de hauteur du pied.
const talon = tout.map((t) => t.p[I.LeftToe!]![1]);
const poses: number[] = [];
for (let i = 8; i < talon.length - 8; i++) if (talon[i]! < 0.06 && talon[i - 1]! >= 0.06 && (!poses.length || i - poses.at(-1)! > 24)) poses.push(i);
/** Meilleure foulée : rapide, droite, et qui se referme sur elle-même. */
let mieux = { i: 0, j: 0, note: Infinity, v: 0, cap: 0 };
for (let n = 1; n < poses.length; n++) {
  const [i, j] = [poses[n - 1]!, poses[n]!];
  if (j - i > 60) continue;
  const [a, b] = [hanche(i), hanche(j)];
  const v = Math.hypot(b[0] - a[0], b[2] - a[2]) / ((j - i) / 60);
  const cap = Math.atan2(b[0] - a[0], b[2] - a[2]);
  let ecart = 0;
  for (let o = 0; o < os.length; o++) { const [p, q] = [tout[i]!.q[o]!, tout[j]!.q[o]!]; ecart += 1 - Math.abs(p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3]); }
  const note = ecart * 30 - v * 0.6;
  if (note < mieux.note) mieux = { i, j, note, v, cap };
}
const { i, j, v, cap } = mieux;
const n = j - i;
const redresse = axe(1, (-cap * 180) / Math.PI);
const ECH = 0.72 / 0.869;
const G: Q = axe(2, 90);
const D: Q = axe(2, -90);
const NOMS: [string, string, Q?][] = [["bassin", "Hips"], ["dos", "Chest2"], ["torse", "Chest4"], ["cou", "Neck"], ["tete", "Head"], ...(["g", "d"] as const).flatMap((c): [string, string, Q?][] => { const s = c === "g" ? "Left" : "Right"; const m = c === "g" ? G : D; return [[`epaule_${c}`, `${s}Collar`], [`bras_${c}`, `${s}Shoulder`, m], [`avantbras_${c}`, `${s}Elbow`, m], [`main_${c}`, `${s}Wrist`, m], [`cuisse_${c}`, `${s}Hip`], [`tibia_${c}`, `${s}Knee`], [`pied_${c}`, `${s}Ankle`], [`orteils_${c}`, `${s}Toe`]]; })];
const PARENT: Record<string, string> = { dos: "bassin", torse: "dos", cou: "torse", tete: "cou" };
for (const c of ["g", "d"]) Object.assign(PARENT, { [`epaule_${c}`]: "torse", [`bras_${c}`]: `epaule_${c}`, [`avantbras_${c}`]: `bras_${c}`, [`main_${c}`]: `avantbras_${c}`, [`cuisse_${c}`]: "bassin", [`tibia_${c}`]: `cuisse_${c}`, [`pied_${c}`]: `tibia_${c}`, [`orteils_${c}`]: `pied_${c}` });
const pose = (f: number): { r: Record<string, Q>; h: V } => {
  const t = tout[f]!;
  const w = Object.fromEntries(NOMS.map(([a, b, m]) => { const q = mul(redresse, t.q[I[b]!]!); return [a, m ? mul(q, m) : q]; }));
  const r = Object.fromEntries(NOMS.map(([a]) => [a, PARENT[a] ? mul(inv(w[PARENT[a]!]!), w[a]!) : w[a]!]));
  const [p, d] = [hanche(f), hanche(i)];
  const l = rot(redresse, [p[0] - d[0], 0, p[2] - d[2]]);
  return { r, h: [l[0] * ECH, p[1] * ECH, (l[2] - v * ((f - i) / 60)) * ECH] };
};
// La dernière image rejoint la première : l'écart se répartit sur la foulée.
const [p0, pn] = [pose(i), pose(j)];
const rotations: Record<string, Q[]> = Object.fromEntries(NOMS.map(([a]) => [a, []]));
const hanches: V[] = [];
for (let f = 0; f <= n; f++) {
  const u = f / n;
  const c = pose(i + f);
  for (const [a] of NOMS) {
    const manque = mul(inv(pn.r[a]!), p0.r[a]!);
    const s = manque[3] < 0 ? -1 : 1;
    const part: Q = [manque[0] * s * u, manque[1] * s * u, manque[2] * s * u, 1 - u + manque[3] * s * u];
    const q = mul(c.r[a]!, part);
    const l = Math.hypot(...q);
    rotations[a]!.push(q.map((x) => +(x / l).toFixed(5)) as Q);
  }
  hanches.push(c.h.map((x, e) => +(x + (p0.h[e]! - pn.h[e]!) * u).toFixed(5)) as V);
}
const clip = { source: "The 100STYLE Dataset, Ian Mason, CC BY 4.0", ips: 60, duree: n / 60, vitesse: +(v * ECH).toFixed(3), rotations, hanches };
writeFileSync(sortie!, JSON.stringify(clip));
console.log(`foulée ${deb + i} à ${deb + j} : ${(n / 60).toFixed(2)} s, ${v.toFixed(2)} m/s d'origine, ${(v * ECH).toFixed(2)} m/s à notre taille ; ${poses.length} attaques trouvées ; ${(JSON.stringify(clip).length / 1024).toFixed(0)} Ko`);
