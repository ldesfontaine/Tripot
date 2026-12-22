#!/usr/bin/env tsx
/*
 * Les matières travaillées du casino, à côté de celles d'avant : mêmes places, même lumière, dans le vrai jeu.
 *   tsx scripts/theheist/matieres.ts --out=<dossier> [--q=haute,basse] [--vues=scene,bar] [--etats=lampes,coupe] [--grande]
 * Chaque ligne donne appels de dessin et triangles. x est, y nord, z haut.
 */
import { mkdirSync } from "node:fs";
import { blind } from "../lib/tape.mjs";
import { studio } from "./plateau.ts";

const arg = (k: string, d = ""): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const PI = Math.PI;
/** Joueur, regard, puis deux autres personnages. */
const VUES: Record<string, { moi: [number, number, number, number, number]; gens?: [number, number, number, number][] }> = {
  scene: { moi: [23, 10.8, 0, PI / 2, -0.06], gens: [[20.4, 14.6, 0, -1.2], [26, 14.2, 0, 3.4]] },
  tables: { moi: [14, 24.6, 0, -0.5, -0.1], gens: [[17.6, 22.2, 0, 2.6]] },
  bar: { moi: [36.4, 13.4, 0, 0.35, -0.05], gens: [[41, 15.4, 0, 3.2]] },
  machines: { moi: [9.6, 16, 0, PI - 0.2, -0.05] },
  mur: { moi: [31.6, 25.4, 0, 0.6, -0.12] },
};
const out = arg("out", "e2e-out/matieres");
mkdirSync(out, { recursive: true });
const st = await studio();
try {
  for (const q of arg("q", "haute").split(",")) {
    const s = await st.open({ map: "casino", names: process.argv.includes("--grande") ? ["Ana", "Bo", "Cléo", "Dan"] : ["Ana", "Bo", "Cléo"], play: true, calm: true, quality: q as "haute", learned: ["objet", "vitrine", "issue", "leurre", "tourne", "tir", "scanner", "fumee"] });
    for (const mode of ["avant", "nouvelles"]) {
      await s.page.evaluate((m) => (m === "avant" ? localStorage.setItem("tripot.theheist.matieres", "avant") : localStorage.removeItem("tripot.theheist.matieres"), (window as any).__heist.stage().applyMatter()), mode);
      await s.run(200, 50);
      if (mode === "nouvelles") {
        // Les feuilles se décodent en temps réel, dans un ouvrier ; puis la sonde a besoin de vraies images.
        await s.page.waitForFunction(() => (window as any).__heist.stage().surface?.sheets.ready, null, { timeout: 60_000, polling: 200 });
        await s.page.waitForTimeout(1500);
        await s.run(100, 50);
        await blind(s.page, false);
        await s.page.evaluate(() => { const g = (window as any).__heist; g.stage().probe(g.scene()); });
        await blind(s.page, true);
      } else await s.page.waitForTimeout(1200);
      for (const nom of arg("vues", Object.keys(VUES).join(",")).split(",")) for (const etat of arg("etats", "lampes").split(",")) {
        const v = VUES[nom]!;
        await s.page.evaluate(([v, coupe]) => {
          const w = (window as any).__world;
          w.cut = coupe;
          const put = (i: number, x: number, y: number, z: number, yaw: number): void => { const a = w.actors[i]; if (a) Object.assign(a.body, { x, y, z, vx: 0, vy: 0, vz: 0, yaw, face: yaw, k: -1, lamp: coupe && i === 0 ? 1 : 0, t: 0, st: 0 }), (a.team = w.actors[0].team); };
          put(0, v.moi[0], v.moi[1], v.moi[2], v.moi[3]);
          [1, 2].forEach((i) => (v.gens?.[i - 1] ? put(i, ...v.gens[i - 1]!) : put(i, 2, 2, 0, 0)));
        }, [v, etat === "coupe"] as const);
        await s.look(v.moi[3], v.moi[4]);
        await s.run(1400, 100);
        await s.photo(`${out}/${nom}-${etat}-${q}-${mode}.png`);
        const p = await s.page.evaluate(async () => (await (Function("return import('/src/perf.ts')")() as Promise<any>)).readPerf());
        console.log(`${nom} ${etat} ${q} ${mode}`.padEnd(34), `${p.calls} appels, ${p.triangles} triangles, ${p.textures} textures`);
      }
    }
    await s.page.context().close();
  }
} finally {
  await st.close();
}
