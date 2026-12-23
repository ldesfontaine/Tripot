#!/usr/bin/env tsx
/*
 * Les matières travaillées d'un lieu, à côté de celles d'avant : mêmes places, même lumière, dans le vrai jeu.
 *   tsx scripts/theheist/matieres.ts --out=<dossier> [--lieu=rue] [--q=haute,basse] [--vues=scene,bar] [--etats=lampes,coupe] [--grande]
 *   … --regles     et, à côté, la même vue marquée au sol : blanc là où un corps se voit selon les règles, noir ailleurs
 *   tsx scripts/theheist/matieres.ts --marche=<dossier> --mode=avant|nouvelles     un trajet à la torche, une image par dixième de seconde
 *   tsx scripts/theheist/matieres.ts --marche=<dossier> --montage=<fichier.gif>    les deux trajets à la suite
 * Chaque ligne donne appels de dessin et triangles. x est, y nord, z haut.
 */
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { gif } from "../lib/gif.ts";
import { launchBrowser } from "../lib/harness.mjs";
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
  /** Le clair de lune et les veilleuses ; un mur, une cloison et une torche. */
  lune: { moi: [27.4, 16.4, 0, 2.35, -0.1], gens: [[23.2, 22.6, 0, -0.6]] },
  torche: { moi: [21.6, 23.4, 0, 2.1, -0.12] },
  /** Contre le mur du fond, la torche presque à plat sur le papier et le lambris. */
  rasante: { moi: [30.4, 26.7, 0, PI - 0.5, -0.3] },
};
const VUES_RUE: typeof VUES = {
  /** Grande rue vers l'est, sous les lampadaires ; vers l'ouest ; la ruelle ; une boutique de près, à la torche. */
  est: { moi: [9, 8.4, 0, 0.06, -0.08], gens: [[15, 9.6, 0, 3]] },
  ouest: { moi: [38, 7.4, 0, PI - 0.08, -0.1], gens: [[31, 9.4, 0, 0.4]] },
  ruelle: { moi: [9, 25.4, 0, 0.02, -0.08], gens: [[15.4, 25.8, 0, 3]] },
  vitrine: { moi: [21, 9.4, 0, 1.15, -0.1] },
  cour: { moi: [27, 30.4, 0, PI - 0.3, -0.06] },
};
const VUES_METRO: typeof VUES = {
  quai: { moi: [11, 12.4, 1.1, 0.02, -0.08], gens: [[18, 13, 1.1, 3]] },
  fosse: { moi: [28, 9, 1.1, -1.5, -0.12] },
  salle: { moi: [12, 26.9, 1.1, 0.02, -0.08], gens: [[18, 26.6, 1.1, 3]] },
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
const lieu = arg("lieu", "casino") as "casino" | "rue" | "metro";
const vues = lieu === "rue" ? VUES_RUE : lieu === "metro" ? VUES_METRO : VUES;
const out = arg("out", "e2e-out/matieres");
mkdirSync(out, { recursive: true });
const film = arg("marche");
if (arg("montage")) {
  const browser = await launchBrowser();
  await gif(browser, ["avant", "nouvelles"].flatMap((m) => readdirSync(film).filter((f) => f.startsWith(m)).sort().map((f) => readFileSync(`${film}/${f}`))), arg("montage"), 640);
  await browser.close();
  process.exit(0);
}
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
if (film) {
  mkdirSync(film, { recursive: true });
  const s = await st.open({ map: lieu, names: ["Ana", "Bo", "Cléo"], play: true, calm: true, quality: arg("q", "haute") as "haute", width: 640, height: 360, learned: ["objet", "vitrine", "issue", "leurre", "tourne", "tir", "scanner", "fumee"] });
  const [x0, y0, cap] = arg("de", "21.6,23.2,2.45").split(",").map(Number) as [number, number, number];
  for (const mode of arg("mode", "avant,nouvelles").split(",")) {
    await matter(s, mode);
    await s.page.evaluate(([x, y, cap, mode]) => {
      const w = (window as any).__world;
      const B = (window as any).__B;
      const h = (window as any).__heist;
      w.cut = true;
      [1, 2].forEach((i) => Object.assign(w.actors[i].body, { x: 2, y: 2 + i, z: 0, k: -1 }));
      Object.assign(w.actors[0].body, { x, y, z: 0, vx: 0, vy: 0, vz: 0, yaw: cap, face: cap, k: -1, lamp: 1, st: 0, t: 0 });
      Object.assign(h.look, { yaw: cap, pitch: -0.12 });
      const t0 = w.tick;
      h.hold(true);
      h.auto(() => {
        const t = (w.tick - t0) / 60;
        // Il longe le mur, et sa torche balaie du lambris au tapis.
        const yaw = (cap as number) - 0.25 + Math.sin(t * 1.7) * 0.45;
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
    for (let i = 0; i < Number(arg("images", "28")); i++) await s.run(100, 50), await s.page.screenshot({ type: "jpeg", quality: 92, path: `${film}/${mode}-${String(i).padStart(2, "0")}.jpg` });
  }
  await st.close();
  process.exit(0);
}
try {
  for (const q of arg("q", "haute").split(",")) {
    const s = await st.open({ map: lieu, names: process.argv.includes("--grande") ? ["Ana", "Bo", "Cléo", "Dan"] : ["Ana", "Bo", "Cléo"], play: true, calm: true, quality: q as "haute", width: Number(arg("w", "1280")), height: Number(arg("h", "720")), learned: ["objet", "vitrine", "issue", "leurre", "tourne", "tir", "scanner", "fumee"] });
    for (const mode of arg("modes", "avant,nouvelles").split(",")) {
      await matter(s, mode);
      // allege1 à allege3 : ce que coupe la qualité automatique, l'une après l'autre.
      await s.page.evaluate((n) => (window as any).__heist.stage().surface?.trim(n), Number(/^allege(\d)$/.exec(mode)?.[1] ?? 0));
      for (const nom of arg("vues", Object.keys(vues).join(",")).split(",")) for (const etat of arg("etats", "lampes").split(",")) {
        const v = vues[nom]!;
        await s.page.evaluate(([v, coupe, fusee]) => {
          const w = (window as any).__world;
          const B = (window as any).__B;
          w.cut = coupe;
          w.glows.length = 0;
          if (fusee) w.glows.push({ x: v.moi[0] + Math.cos(v.moi[3]) * 5, y: v.moi[1] + Math.sin(v.moi[3]) * 5, z: v.moi[2] + 0.7, r: B.FLARE.r, power: B.FLARE.power, until: w.tick + 1e5, kind: 1 });
          const put = (i: number, x: number, y: number, z: number, yaw: number): void => { const a = w.actors[i]; if (a) Object.assign(a.body, { x, y, z, vx: 0, vy: 0, vz: 0, yaw, face: yaw, k: -1, lamp: coupe && i === 0 ? 1 : 0, t: 0, st: 0 }), (a.team = w.actors[0].team); };
          put(0, v.moi[0], v.moi[1], v.moi[2], v.moi[3]);
          [1, 2].forEach((i) => (v.gens?.[i - 1] ? put(i, ...v.gens[i - 1]!) : put(i, 2, 2, 0, 0)));
        }, [v, etat !== "lampes", etat === "fusee"] as const);
        await s.look(v.moi[3], v.moi[4]);
        await s.run(1400, 100);
        const file = `${out}/${nom}-${etat}-${q}-${mode}.png`;
        await s.photo(file);
        if (process.argv.includes("--regles")) {
          const n = await s.page.evaluate(() => {
            const [w, B] = [(window as any).__world, (window as any).__B];
            const stage = (window as any).__heist.stage();
            const cam = stage.camera;
            const field = B.fieldOf(w.def);
            const r = stage.renderer.domElement.getBoundingClientRect();
            const veil = document.body.appendChild(Object.assign(document.createElement("div"), { id: "regles" }));
            const seen = [0, 0];
            for (let x = 0.75; x < w.def.w; x += 0.5) for (let y = 0.75; y < w.def.d; y += 0.5) {
              const z = w.space.groundAt(x, y, cam.position.y - 0.6, 0.05);
              const p = cam.position.clone().set(x, z + 0.03, -y);
              const far = p.distanceTo(cam.position);
              const q = p.clone().project(cam);
              if (far > 22 || q.z > 1 || Math.abs(q.x) > 1 || Math.abs(q.y) > 1) continue;
              const [cx, cy, cz] = [cam.position.x, -cam.position.z, cam.position.y];
              if (w.space.ray(cx, cy, cz, x, y, z + 0.06, true) < far - 0.25) continue;
              const lit = field.at(x, y, z + 1.2, w.light) >= B.LIT ? 1 : 0;
              seen[lit]!++;
              const d = veil.appendChild(document.createElement("i"));
              const side = Math.max(4, 90 / far);
              d.style.cssText = `position:fixed;z-index:99;left:${r.left + ((q.x + 1) / 2) * r.width - side / 2}px;top:${r.top + ((1 - q.y) / 2) * r.height - side / 4}px;width:${side}px;height:${side / 2}px;border-radius:50%;background:${lit ? "#fff" : "#000"};outline:1px solid ${lit ? "#000" : "#fff"}`;
            }
            return seen;
          });
          await s.photo(file.replace(".png", "-regles.png"));
          await s.page.evaluate(() => document.getElementById("regles")!.remove());
          console.log(`  sol en vue : ${n[1]} points éclairés pour les règles, ${n[0]} à l'ombre`);
        }
        const p = await s.page.evaluate(async () => (await (Function("return import('/src/perf.ts')")() as Promise<any>)).readPerf());
        console.log(`${nom} ${etat} ${q} ${mode}`.padEnd(34), `${p.calls} appels, ${p.triangles} triangles, ${p.textures} textures, clarté ${(await clarity(s.page, file)).toFixed(1)}`);
      }
    }
    await s.page.context().close();
  }
} finally {
  await st.close();
}
