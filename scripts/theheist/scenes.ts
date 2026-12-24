#!/usr/bin/env tsx
/* Les classes, la cible et les sorties dans le vrai jeu : tsx scripts/theheist/scenes.ts <dossier> [--q=haute]. Une page, plusieurs scènes. */
import { mkdirSync } from "node:fs";
import { studio } from "./plateau.ts";

const out = process.argv[2] ?? "/tmp/scenes";
const q = (process.argv.find((a) => a.startsWith("--q="))?.slice(4) ?? "haute") as "haute";
mkdirSync(out, { recursive: true });
type Place = [x: number, y: number, face: number, cls: number, st?: number, pitch?: number];
const PI = Math.PI;
/** Le premier est le joueur filmé ; `prise` : porteur de la cible ; `sortie` ouverte ; `coupe` : courant coupé ; `geste` joué par tous. */
const SCENES: { nom: string; vue: [yaw: number, pitch: number]; gens: Place[]; prise?: number; sortie?: number; coupe?: boolean; geste?: string }[] = [
  { nom: "1-cible", vue: [PI / 2 - 0.25, -0.1], gens: [[22, 11.2, PI / 2, 0], [24.2, 13.2, -PI / 2 - 0.4, 1], [21.0, 13.6, -0.6, 2], [25.6, 12.6, 2.6, 3]] },
  { nom: "2-tir", vue: [0.35, -0.05], gens: [[14, 12.2, 0.35, 0], [17.2, 13.2, 0.35, 1], [20.4, 13.6, PI + 0.4, 3], [19.6, 12.0, PI, 2]], geste: "fire" },
  { nom: "3-chute", vue: [0, -0.22], gens: [[14, 11, 0, 2], [17, 11.6, 0.3, 1, 4], [17.4, 9.6, 2.6, 3, 4], [19, 12.4, PI, 0]] },
  { nom: "4-porteur", vue: [PI, -0.08], gens: [[6.4, 26.4, PI, 3], [4.8, 26.9, PI, 2], [5.0, 25.4, 0.3, 0], [8.4, 26, PI, 1]], prise: 1, sortie: 0 },
  { nom: "5-sortie-fermee", vue: [0, -0.05], gens: [[40, 26.2, 0, 1], [42, 25.2, 0.4, 0], [41.6, 27.2, -0.3, 2], [38.6, 25.2, 0, 3]] },
  { nom: "6-tableau", vue: [PI, 0], gens: [[36.6, 26.6, PI, 3], [36, 25.0, PI, 0], [37.2, 27.4, PI, 2], [38, 26, PI, 1]], coupe: true },
];
const st = await studio();
try {
  const s = await st.open({ map: "casino", names: ["Ana", "Bo", "Cléo", "Dan"], play: true, calm: true, quality: q });
  for (const c of SCENES) {
    await s.page.evaluate(([gens, prise, sortie, coupe]) => {
      const w = (window as any).__world;
      const B = (window as any).__B;
      Object.assign(w.def, B.mapDef ? {} : {});
      gens.forEach((g: any, i: number) => {
        const a = w.actors[i];
        a.team = w.actors[0].team;
        Object.assign(a.body, { x: g[0], y: g[1], z: 0, vx: 0, vy: 0, vz: 0, yaw: g[2], face: g[2], pitch: g[5] ?? 0, cls: g[3], st: g[4] ?? 0, k: -1, lamp: 1, t: 999999 });
        a.gone = false;
      });
      Object.assign(w.prizes[0], prise >= 0 ? { st: B.Prize.Carried, by: prise } : { st: B.Prize.Home, by: -1 });
      w.exit = sortie;
      w.cut = coupe;
    }, [c.gens, c.prise ?? -1, c.sortie ?? -1, !!c.coupe] as const);
    await s.look(...c.vue);
    await s.run(900, 45);
    if (c.geste) {
      await s.page.evaluate((g) => { const p = (window as any).__heist.stage().people; for (let i = 0; i < 4; i++) p.gesture(i, g); }, c.geste);
      await s.run(80, 40);
    }
    await s.photo(`${out}/${c.nom}.png`);
    console.log(c.nom, JSON.stringify(await s.page.evaluate(async () => { const p = (await (Function("return import('/src/perf.ts')")() as Promise<any>)).readPerf(); return { appels: p.calls, triangles: p.triangles, small: (window as any).__world.small }; })));
  }
} finally {
  await st.close();
}
