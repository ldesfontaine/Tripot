#!/usr/bin/env tsx
/*
 * Étude 3D : de combien un pied posé glisse au sol, avant et après mouvement.ts. Le corps suit un vrai trajet : départ, course, virage serré,
 * arrêt. Un pied compte comme posé quand sa cheville est à moins de 13 cm du sol et ne monte pas.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Animator } from "../../apps/client/src/games/common/models/figures.ts";
import { loadRig } from "../../apps/client/src/games/common/models/glb.ts";
import { Mouvement, type Marche } from "../../apps/client/src/art/etude/mouvement.ts";

globalThis.fetch = (async (u: string) => {
  const f = join("apps/client/public", u.split("?")[0]!);
  return existsSync(f) ? new Response(readFileSync(f)) : new Response(null, { status: 404 });
}) as typeof fetch;
const rig = await loadRig("theheist/animations");

/** Vitesse voulue et direction, selon le temps ; le corps y va comme dans les règles, à 28 m/s² au plus. */
const TRAJETS: Record<string, { duree: number; veut(t: number): [v: number, dir: number] }> = {
  "course droite": { duree: 2, veut: () => [5.6, 0] },
  "départ": { duree: 1, veut: (t) => (t < 0.2 ? [0, 0] : [5.6, 0]) },
  "virage à 90°": { duree: 1.6, veut: (t) => [5.6, t < 0.8 ? 0 : Math.PI / 2] },
  "arrêt": { duree: 1.6, veut: (t) => (t < 0.8 ? [5.6, 0] : [0, 0]) },
  "marche": { duree: 2, veut: () => [2.3, 0] },
};
export interface Pas { m: Marche; vitesse: number }
export function* trajet(nom: string, dt = 1 / 60): Generator<Pas> {
  const { duree, veut } = TRAJETS[nom]!;
  const [v0, d0] = veut(0);
  const m: Marche = { x: 0, y: 0, dir: d0, vx: v0 * Math.cos(d0), vy: v0 * Math.sin(d0) };
  for (let t = 0; t < duree; t += dt) {
    const [v, d] = veut(t);
    const [ex, ey] = [v * Math.cos(d) - m.vx, v * Math.sin(d) - m.vy];
    const e = Math.hypot(ex, ey);
    const k = e > 0 ? Math.min(1, (28 * dt) / e) : 0;
    m.vx += ex * k;
    m.vy += ey * k;
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    // Le jeu tourne le corps vers sa course, à 14 rad/s.
    const cap = Math.hypot(m.vx, m.vy) > 0.4 ? Math.atan2(m.vy, m.vx) : m.dir;
    const a = Math.atan2(Math.sin(cap - m.dir), Math.cos(cap - m.dir));
    m.dir += Math.max(-14 * dt, Math.min(14 * dt, a));
    yield { m: { ...m }, vitesse: Math.hypot(m.vx, m.vy) };
  }
}
if (process.argv[1]?.endsWith("pieds.ts")) {
  const table: Record<string, Record<string, string>> = {};
  let cout = 0;
  let images = 0;
  for (const nom of Object.keys(TRAJETS)) for (const apres of [false, true]) {
    const a = new Animator(rig);
    const geste = new Mouvement(rig);
    const lecteur = new Mouvement(rig);
    // On laisse l'allure s'établir avant de mesurer.
    const pas = [...trajet(nom)];
    const [v0] = TRAJETS[nom]!.veut(0);
    for (let i = 0; i < 60; i++) a.update(1 / 60, v0);
    let glisse = 0;
    let pire = 0;
    let appuis = 0;
    const avant: ([number, number, number] | null)[] = [null, null];
    const cumul = [0, 0];
    pas.forEach((p) => {
      a.update(1 / 60, p.vitesse);
      if (apres) {
        const t = performance.now();
        geste.applique(a, 1 / 60, p.m);
        cout += performance.now() - t;
        images++;
      }
      ["pied_g", "pied_d"].forEach((os, k) => {
        const q = lecteur.place(a, os, p.m);
        const b = avant[k];
        const pose = b && q[2] < 0.13 && q[2] <= b[2] + 0.004;
        if (pose) (cumul[k]! += Math.hypot(q[0] - b[0], q[1] - b[1]));
        else if (cumul[k]! > 0) (glisse += cumul[k]!), (pire = Math.max(pire, cumul[k]!)), appuis++, (cumul[k] = 0);
        avant[k] = q;
      });
    });
    for (const c of cumul) if (c > 0) (glisse += c), (pire = Math.max(pire, c)), appuis++;
    (table[nom] ??= {})[apres ? "après, par appui (cm)" : "avant, par appui (cm)"] = ((100 * glisse) / Math.max(1, appuis)).toFixed(1);
    table[nom]![apres ? "après, au pire" : "avant, au pire"] = (100 * pire).toFixed(1);
  }
  console.table(table);
  console.log(`Coût : ${((1000 * cout) / images).toFixed(1)} µs par personnage et par image.`);
}
