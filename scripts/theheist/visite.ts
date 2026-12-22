#!/usr/bin/env tsx
/*
 * Visite d'une map à hauteur de joueur : les mêmes points de vue à chaque fois, pour comparer avant et après.
 *   tsx scripts/theheist/visite.ts metro --out=/tmp/visite [--q=haute] [--vues=nord,local3] [--ajout="x,y,z,yaw,pitch"] [--calme]
 * Une seule page pour toutes les vues ; chaque ligne donne les appels de dessin et les triangles. x est, y nord, z haut.
 */
import { mkdirSync } from "node:fs";
import { studio } from "./plateau.ts";

const arg = (k: string, d = ""): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
type Vue = [nom: string, x: number, y: number, z: number, yaw: number, pitch: number];
const P = 1.1;
const VUES: Record<string, Vue[]> = {
  metro: [
    ["01-billets-ouest", 4.6, 4.6, P, -0.25, -0.05], ["02-billets-est", 51.4, 4.6, P, Math.PI + 0.25, -0.05], ["03-guichets", 27.6, 4.9, P, -1.2, -0.05],
    ["04-quai-a-ouest", 13, 11.6, P, 2.95, -0.04], ["05-quai-a-centre", 16.4, 8, P, 0.1, 0.02], ["06-quai-a-est", 41, 12, P, -0.3, -0.02],
    ["07-quai-b-ouest", 13, 19.4, P, 2.55, 0], ["08-quai-b-centre", 22, 19, P, 0.95, 0], ["09-quai-b-est", 42, 19.6, P, 0.5, 0],
    ["10-couloir-ouest", 13.5, 26.9, P, Math.PI, -0.03], ["11-couloir-est", 36, 26.9, P, 0, -0.03],
    ["12-local-1", 11.8, 29.8, P, 2.75, -0.05], ["13-local-2", 16.2, 29.6, P, 0.3, -0.05], ["14-local-3", 30, 29.8, P, 0.25, -0.05], ["15-local-4", 44.4, 30, P, 0.15, -0.05],
    ["16-passerelle", 28.9, 11, 5.1, 1.75, -0.2], ["17-fosse", 22, 13.2, P, 2.75, -0.1], ["18-traversee", 7, 12.4, P, 0.55, 0.05],
  ],
};
const [map = "metro"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const out = arg("out", "/tmp/visite");
mkdirSync(out, { recursive: true });
const only = arg("vues").split(",").filter(Boolean);
const extra = arg("ajout").split(";").filter(Boolean).map((s, i): Vue => [`plus-${i}`, ...(s.split(",").map(Number) as [number, number, number, number, number])]);
const vues = [...(extra.length && !only.length ? [] : (VUES[map] ?? []).filter(([n]) => !only.length || only.some((o) => n.includes(o)))), ...extra];
const st = await studio();
try {
  const s = await st.open({ map: map as "metro", play: true, calm: true, quality: arg("q", "haute") as "haute", width: Number(arg("w", "1280")), height: Number(arg("h", "720")), learned: ["objet", "vitrine", "issue", "leurre", "tourne", "tir", "scanner", "fumee"] });
  const total = { calls: 0, triangles: 0 };
  for (const [nom, x, y, z, yaw, pitch] of vues) {
    await s.page.evaluate(([x, y, z]) => Object.assign((window as any).__world.actors[0].body, { x, y, z, vx: 0, vy: 0, vz: 0, k: -1 }), [x, y, z] as const);
    await s.look(yaw, pitch);
    await s.run(1200, 60);
    await s.photo(`${out}/${nom}.png`);
    const p = (await s.page.evaluate(async () => (await (Function("return import('/src/perf.ts')")() as Promise<any>)).readPerf())) as { calls: number; triangles: number; level: string };
    total.calls += p.calls, total.triangles += p.triangles;
    console.log(nom.padEnd(20), p.calls, p.triangles, p.level);
  }
  console.log("moyenne".padEnd(20), Math.round(total.calls / vues.length), Math.round(total.triangles / vues.length));
} finally {
  await st.close();
}
