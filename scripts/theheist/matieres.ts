#!/usr/bin/env tsx
/*
 * Les matières travaillées du casino, à côté de celles d'avant : mêmes places, même lumière, dans le vrai jeu.
 *   tsx scripts/theheist/matieres.ts --out=<dossier> [--q=haute,basse] [--vues=scene,bar] [--etats=lampes,coupe] [--grande]
 *   tsx scripts/theheist/matieres.ts --marche=<fichier.gif>     le même trajet à la torche, avant puis après
 * Chaque ligne donne appels de dessin et triangles. x est, y nord, z haut.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gif } from "../lib/gif.ts";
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
  roulette: { moi: [32, 19, 0, 2.57, -0.16], gens: [[27.2, 22.2, 0, -0.8]] },
  cartes: { moi: [31.8, 13, 0, 2.55, -0.16], gens: [[27.6, 13.2, 0, 0.8]] },
  /** Contre le mur du fond, la torche presque à plat sur le papier et le lambris. */
  rasante: { moi: [30.4, 26.7, 0, PI - 0.5, -0.3] },
};
/** Clarté moyenne d'une image, de 0 à 255 : l'œil doit retrouver la même pièce. */
const clarity = (page: { evaluate: Function }, file: string): Promise<number> => page.evaluate(async (src: string) => {
  const i = await createImageBitmap(await (await fetch(src)).blob());
  const c = new OffscreenCanvas(i.width, i.height).getContext("2d")!;
  c.drawImage(i, 0, 0);
  const d = c.getImageData(0, 100, i.width, i.height - 200).data;
  let n = 0;
  for (let k = 0; k < d.length; k += 4) n += d[k]! * 0.3 + d[k + 1]! * 0.55 + d[k + 2]! * 0.15;
  return n / (d.length / 4);
}, `data:image/png;base64,${readFileSync(file).toString("base64")}`);
const out = arg("out", "e2e-out/matieres");
mkdirSync(out, { recursive: true });
const st = await studio();
/** Passe à l'autre jeu de matières, et prend la sonde quand les feuilles sont là. */
async function matter(s: Awaited<ReturnType<typeof st.open>>, mode: string): Promise<void> {
  await s.page.evaluate((m) => (m === "avant" ? localStorage.setItem("tripot.theheist.matieres", "avant") : localStorage.removeItem("tripot.theheist.matieres"), (window as any).__heist.stage().applyMatter()), mode);
  await s.run(200, 50);
  if (mode === "avant") return void (await s.page.waitForTimeout(1200));
  // Les feuilles se décodent en temps réel, dans un ouvrier ; puis la sonde a besoin de vraies images.
  await s.page.waitForFunction(() => (window as any).__heist.stage().surface?.sheets.ready, null, { timeout: 60_000, polling: 200 });
  await s.page.waitForTimeout(1500);
  await s.run(100, 50);
  await blind(s.page, false);
  await s.page.evaluate(() => { const g = (window as any).__heist; g.stage().probeAt = 0; g.stage().probe(g.scene()); });
  await blind(s.page, true);
}
const film = arg("marche");
if (film) {
  const s = await st.open({ map: "casino", names: ["Ana"], play: true, calm: true, quality: arg("q", "haute") as "haute", width: 800, height: 450, learned: ["objet", "vitrine", "issue", "leurre", "tourne", "tir", "scanner", "fumee"] });
  const frames: Buffer[] = [];
  const [x0, y0, cap] = arg("de", "31.4,26.5,3.14").split(",").map(Number) as [number, number, number];
  for (const mode of ["avant", "nouvelles"]) {
    await matter(s, mode);
    await s.page.evaluate(([x, y, cap, mode]) => {
      const w = (window as any).__world;
      const B = (window as any).__B;
      const h = (window as any).__heist;
      w.cut = true;
      Object.assign(w.actors[0].body, { x, y, z: 0, vx: 0, vy: 0, vz: 0, yaw: cap, face: cap, k: -1, lamp: 1, st: 0, t: 0 });
      Object.assign(h.look, { yaw: cap, pitch: -0.12 });
      const t0 = w.tick;
      h.hold(true);
      h.auto(() => {
        const t = (w.tick - t0) / 60;
        // Il longe le mur, et sa torche balaie du lambris au tapis.
        const yaw = (cap as number) + Math.sin(t * 1.3) * 0.45;
        Object.assign(h.look, { yaw, pitch: -0.16 + Math.sin(t * 0.9) * 0.12 });
        return { b: B.Key.Move | B.Key.Walk, dir: Math.round(((cap as number) / 6.283185) * 256) & 255, yaw: B.toTurn(yaw), pitch: B.toTurn(h.look.pitch) };
      });
      const e = document.getElementById("mode") ?? document.body.appendChild(Object.assign(document.createElement("div"), { id: "mode" }));
      e.textContent = mode === "avant" ? "Matières d'avant" : "Nouvelles matières";
      const css = new CSSStyleSheet();
      css.replaceSync("#mode { position: fixed; left: 0; top: 0; z-index: 99; padding: 7px 14px; font: 600 17px system-ui, sans-serif; color: #fff; background: #17120fdd; border-radius: 0 0 10px 0 } .heist-hud, .heist-keys, .heist-top { opacity: 0 }");
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, css];
    }, [x0, y0, cap, mode] as const);
    await s.run(300, 50);
    for (let i = 0; i < Number(arg("images", "36")); i++) await s.run(100, 50), frames.push(await s.page.screenshot({ type: "jpeg", quality: 92 }));
    console.log(mode, frames.length, "images");
  }
  await gif(st.browser, frames, film, 680);
  for (const i of [0.12, 0.3, 0.45, 0.62, 0.8, 0.95]) writeFileSync(`${film}.${Math.round(i * 100)}.jpg`, frames[Math.floor(i * frames.length)]!);
  await st.close();
  process.exit(0);
}
try {
  for (const q of arg("q", "haute").split(",")) {
    const s = await st.open({ map: "casino", names: process.argv.includes("--grande") ? ["Ana", "Bo", "Cléo", "Dan"] : ["Ana", "Bo", "Cléo"], play: true, calm: true, quality: q as "haute", learned: ["objet", "vitrine", "issue", "leurre", "tourne", "tir", "scanner", "fumee"] });
    for (const mode of ["avant", "nouvelles"]) {
      await matter(s, mode);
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
        const file = `${out}/${nom}-${etat}-${q}-${mode}.png`;
        await s.photo(file);
        const p = await s.page.evaluate(async () => (await (Function("return import('/src/perf.ts')")() as Promise<any>)).readPerf());
        console.log(`${nom} ${etat} ${q} ${mode}`.padEnd(34), `${p.calls} appels, ${p.triangles} triangles, ${p.textures} textures, clarté ${(await clarity(s.page, file)).toFixed(1)}`);
      }
    }
    await s.page.context().close();
  }
} finally {
  await st.close();
}
