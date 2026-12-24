#!/usr/bin/env tsx
/*
 * Visite d'une map à hauteur de joueur : les mêmes points de vue à chaque fois, pour comparer avant et après.
 *   tsx scripts/theheist/visite.ts metro --out=/tmp/visite [--q=haute] [--vues=nord,local3] [--ajout="x,y,z,yaw,pitch"] [--nue]
 * Une seule page pour toutes les vues ; chaque ligne donne appels de dessin et triangles, sans puis avec les petits détails.
 * `--nue` photographie aussi le lieu sans eux. x est, y nord, z haut.
 */
import { mkdirSync } from "node:fs";
import { studio } from "./plateau.ts";

const arg = (k: string, d = ""): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
type Vue = [nom: string, x: number, y: number, z: number, yaw: number, pitch: number, bas?: true];
const P = 1.1;
const T = 3.4;
const VUES: Record<string, Vue[]> = {
  casino: [
    ["01-lustre", 23, 10.4, 0, Math.PI / 2, 0.12], ["02-treuil", 22.4, 6.4, 3.6, 1.3, -0.12], ["03-gaine-entree", 21.4, 4.8, 0, 2.55, -0.08], ["04-gaine-machines", 8.9, 13.2, 0, 0.85, -0.04],
    ["05-bout-du-couloir", 40.2, 29.4, 0, 0, -0.06], ["06-coffre", 19.6, 32.4, 0, 0.9, 0], ["07-livraison", 41.4, 35.6, 0, -0.5, -0.04], ["08-reserve", 4.4, 37.8, 0, -0.6, -0.04],
    ["09-gaine-bar", 37.8, 14.8, 0, 2.5, -0.08], ["10-dans-la-gaine", 17.25, 7.35, 0, Math.PI, 0, true],
  ],
  rue: [
    ["01-enseigne", 18.6, 6.2, 0, Math.PI / 2, 0.1], ["02-toit-planche-ouest", 17.2, 17.9, T, Math.PI, -0.1], ["03-toit-planche-est", 20.4, 15.4, T, 0, -0.08], ["04-impasse", 1.8, 17.6, 0, 1.4, 0.04],
    ["05-ruelle-est", 27.2, 25.3, 0, Math.PI, -0.03], ["06-ruelle-ouest", 12.4, 25, 0, 0, -0.03], ["07-bar-comptoir", 26.8, 15.2, 0, 0.75, -0.05], ["08-terrasse", 32.8, 17.2, T, 2.8, -0.05],
    ["09-hotel", 10.6, 6.6, 0, -1.45, 0], ["09b-hall", 8.4, 1.4, 0, Math.PI, -0.04], ["10-galerie", 22.6, 2.9, 0, Math.PI, 0], ["11-derriere-occasion", 38.8, 26.8, 0, -Math.PI / 2, 0.08], ["12-toit-occasion", 37, 18, T, 0, -0.08],
    ["13-trottoir", 12.6, 12.2, 0, 0, -0.02], ["14-bijoux-toit", 4.4, 20.4, T, -0.5, -0.1],
  ],
  metro: [
    ["01-billets-ouest", 4.6, 4.6, P, -0.25, -0.05], ["02-billets-est", 51.4, 4.6, P, Math.PI + 0.25, -0.05], ["03-guichets", 27.6, 4.9, P, -1.2, -0.05],
    ["04-quai-a-ouest", 13, 11.6, P, 2.95, -0.04], ["05-quai-a-centre", 16.4, 8, P, 0.1, 0.02], ["06-quai-a-est", 41, 12, P, -0.3, -0.02],
    ["07-quai-b-ouest", 13, 19.4, P, 2.55, 0], ["08-quai-b-centre", 22, 19, P, 0.95, 0], ["09-quai-b-est", 42, 19.6, P, 0.5, 0],
    ["10-couloir-ouest", 13.5, 26.9, P, Math.PI, -0.03], ["11-couloir-est", 36, 26.9, P, 0, -0.03],
    ["12-local-1", 11.8, 29.8, P, 2.75, -0.05], ["13-local-2", 16.2, 29.6, P, 0.3, -0.05], ["14-local-3", 30, 29.8, P, 0.25, -0.05], ["15-local-4", 44.4, 30, P, 0.15, -0.05],
    ["19-voie-bouches", 22.25, 12.9, P, Math.PI / 2, -0.25], ["20-galerie-sud", 22.25, 9.8, 0, -Math.PI / 2, 0, true], ["21-galerie-est", 27.4, 7.75, 0, Math.PI, 0, true], ["22-trappe-quai", 24, 8.4, P, -0.3, -0.35], ["23-cafe", 40.4, 5, P, 3, -0.1], ["24-galerie-nord", 22.25, 20.6, 0, Math.PI / 2, 0, true], ["25-photomaton", 40.4, 11.4, P, 0.3, -0.03], ["26-vestiaire", 21.6, 31.2, P, 3, -0.03],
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
  const s = await st.open({ map: map as "metro", play: true, calm: true, quality: arg("q", "haute") as "haute", width: Number(arg("w", "1280")), height: Number(arg("h", "720")) });
  const nue = process.argv.includes("--nue");
  const perf = (): Promise<{ calls: number; triangles: number; level: string }> => s.page.evaluate(async () => (await (Function("return import('/src/perf.ts')")() as Promise<any>)).readPerf());
  const total = [0, 0, 0, 0];
  let worst = [0, 0];
  for (const [nom, x, y, z, yaw, pitch, bas] of vues) {
    await s.press("duck", !!bas);
    await s.page.evaluate(([x, y, z]) => {
      const b = (window as any).__world.actors[0].body;
      Object.assign(b, { x, y, z, vx: 0, vy: 0, vz: 0, k: -1 });
    }, [x, y, z] as const);
    await s.look(yaw, pitch);
    const show = (on: boolean): Promise<void> => s.page.evaluate((v) => void ((window as any).__heist.stage().details.group.visible = v), on);
    await show(false);
    await s.run(900, 60);
    const before = await perf();
    if (nue) await s.photo(`${out}/${nom}-nue.png`);
    await show(true);
    await s.run(60, 60);
    const after = await perf();
    await s.photo(`${out}/${nom}.png`);
    [before.calls, before.triangles, after.calls, after.triangles].forEach((v, i) => (total[i]! += v));
    worst = [Math.max(worst[0]!, after.calls - before.calls), Math.max(worst[1]!, after.triangles - before.triangles)];
    console.log(nom.padEnd(20), `appels ${before.calls} -> ${after.calls}`.padEnd(22), `triangles ${before.triangles} -> ${after.triangles}`, after.level);
  }
  const n = vues.length;
  console.log("moyenne".padEnd(20), `appels ${Math.round(total[0]! / n)} -> ${Math.round(total[2]! / n)}`.padEnd(22), `triangles ${Math.round(total[1]! / n)} -> ${Math.round(total[3]! / n)}`, `; au pire +${worst[0]} appels, +${worst[1]} triangles`);
} finally {
  await st.close();
}
