#!/usr/bin/env tsx
/*
 * Photos de moments choisis, sans attendre une vraie partie (temps virtuel, vrai moteur).
 * Usage : tsx scripts/bernards/atelier.ts nom:night=1,t=60,seed=7,players=3 [autre:…] [--out=dossier]
 */
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../lib/harness.mjs";
import { blind, installBlinds } from "../lib/tape.mjs";

/** Mises en scène : tout le casting face caméra, toutes les coquilles rangées, le village plein. */
const SCENES: Record<string, () => void> = {
  /** Combien de mètres on voit devant soi, en marchant dans chaque direction (à lire dans la console). */
  vue: () => {
    const st = (window as any).__still;
    const w = st.host.world;
    st.still.on = true;
    w.humans.forEach((h: any) => (h.st = 20));
    const el = document.querySelector("#stage canvas")!.getBoundingClientRect();
    const out: Record<string, string> = {};
    for (const [name, dx, dy, px, py] of [["nord", 0, 1, 0.5, 0.02], ["sud", 0, -1, 0.5, 0.92], ["est", 1, 0, 0.98, 0.5], ["ouest", -1, 0, 0.02, 0.5]] as const) {
      const c = w.crabs[0];
      const real = st.net.tickInput.bind(st.net);
      Object.assign(c, { x: -dx * 5, y: 21 - dy * 5, vx: 0, vy: 0, shell: -1, st: 0 });
      for (let k = 0; k < 22; k++) {
        st.net.tickInput = (_: unknown, now: number) => real({ b: 1, dir: Math.round((Math.atan2(dy, dx) / 6.2832) * 256) & 255, aim: 0, choice: 0 }, now);
        st.step(80);
      }
      st.net.tickInput = real;
      const at = st.stage.crabs.at[0];
      const g = st.stage.ground(el.left + el.width * px, el.top + el.height * py);
      out[name] = g ? (Math.abs(dx) ? (g.x - at.x) * dx : (g.y + at.z) * dy).toFixed(1) + " m" : "?";
    }
    document.title = JSON.stringify(out);
  },
  /** Ce qui pèse le plus dans l'image, en triangles, ombres comprises (à lire dans la console). */
  poids: () => {
    const rows: { n: number; what: string }[] = [];
    (window as any).__still.stage.scene.traverse((o: any) => {
      if (!o.isMesh || !o.visible) return;
      const tris = (o.geometry.index?.count ?? o.geometry.attributes.position?.count ?? 0) / 3;
      const n = tris * (o.isInstancedMesh ? o.count : 1) * (o.castShadow ? 2 : 1);
      rows.push({ n: Math.round(n), what: `${Math.round(tris)}x${o.isInstancedMesh ? o.count : 1}${o.castShadow ? " ombre" : ""}` });
    });
    rows.sort((x, y) => y.n - x.n);
    document.title = JSON.stringify([rows.reduce((s, r) => s + r.n, 0), ...rows.slice(0, 14).map((r) => `${r.n} (${r.what})`)]);
  },
  /** Mon crabe juste derrière un étal, puis derrière une boutique. */
  auvent: () => {
    const st = (window as any).__still;
    const w = st.host.world;
    const o = w.city.obstacles.find((x: any) => x.k === "etal" && Math.abs(x.x) < 12);
    st.still.on = true;
    Object.assign(w.crabs[0], { x: o.x + 0.3, y: o.y + 1.5, vx: 0, vy: 0, shell: -1, st: 0 });
    for (let k = 0; k < 16; k++) st.step(40);
  },
  facade: () => {
    const st = (window as any).__still;
    const w = st.host.world;
    const o = w.city.obstacles.find((x: any) => x.k === "boutique" && Math.abs(x.x) < 12);
    st.still.on = true;
    Object.assign(w.crabs[0], { x: o.x, y: o.y + 2.6, vx: 0, vy: 0, shell: -1, st: 0 });
    for (let k = 0; k < 16; k++) st.step(40);
  },
  /** Le vol plané, à 1100 ms du départ. */
  vol: () => {
    const st = (window as any).__still;
    st.still.on = true;
    Object.assign(st.host.world.crabs[0], { st: 2, shell: -1, fly: 170, flyFrom: { x: 2, y: 18 }, flyTo: { x: -3, y: -2.4 } });
    st.step(1100 - 480, false);
    for (let k = 0; k < 12; k++) st.step(40);
  },
  /** Le vol plané, à 2150 ms du départ. */
  plouf: () => {
    const st = (window as any).__still;
    st.still.on = true;
    Object.assign(st.host.world.crabs[0], { st: 2, shell: -1, fly: 170, flyFrom: { x: 2, y: 18 }, flyTo: { x: -3, y: -2.4 } });
    st.step(2150 - 480, false);
    for (let k = 0; k < 12; k++) st.step(40);
  },
  /** Le vol plané, à 2700 ms du départ. */
  quai: () => {
    const st = (window as any).__still;
    st.still.on = true;
    Object.assign(st.host.world.crabs[0], { st: 2, shell: -1, fly: 170, flyFrom: { x: 2, y: 18 }, flyTo: { x: -3, y: -2.4 } });
    st.step(2700 - 480, false);
    for (let k = 0; k < 12; k++) st.step(40);
  },
  casting: () => {
    const st = (window as any).__still;
    const w = st.host.world;
    const states = [0, 2, 3, 6, 8, 9, 11, 14, 17, 19, 5, 10, 7, 4, 15, 18];
    w.humans.forEach((h: any, i: number) => Object.assign(h, i < 16 ? { x: -5.2 + (i % 8) * 1.5, y: 20 - Math.floor(i / 8) * 2.4, dir: -Math.PI / 2, st: states[i], k: i % 8, prop: -1, t: 0, until: 9999, look: -Math.PI / 2, target: 0, gauge: w.crabs.map(() => (i === 2 ? 0.6 : 0)) } : { st: 20 }));
    w.props.forEach((p: any) => (p.st = 3));
    // Le temps des règles s'arrête, l'image continue.
    st.host.step = () => (w.tick++, w.tick % 3 === 0 && st.host.capture(), false);
    st.stage.zoom = 0.62;
    for (let k = 0; k < 9; k++) st.step(60);
  },
  coquilles: () => {
    const st = (window as any).__still;
    const w = st.host.world;
    w.humans.forEach((h: any) => (h.st = 20));
    w.props.forEach((p: any, i: number) => Object.assign(p, i < 32 ? { k: i, st: 0, guest: -1, x: -7.6 + (i % 8) * 2.25, y: 22 - Math.floor(i / 8) * 2.5, dir: -Math.PI / 2 + 0.35 } : { st: 3 }));
    st.stage.zoom = 0.9;
    for (let k = 0; k < 9; k++) st.step(60);
  },
  village: () => {
    const st = (window as any).__still;
    const w = st.host.world;
    for (let i = 0; i < 46; i++) w.loot.push({ k: (i * 7) % 32, by: 0, night: 0, guest: false });
    w.humans.slice(0, 4).forEach((h: any, i: number) => Object.assign(h, { st: 18, x: -3 + i * 2, y: -1.4 }));
    w.phase = 1;
    w.phaseEnd = w.tick + 900;
    st.stage.zoom = 1.25;
    st.step(2500, false);
    for (let k = 0; k < 8; k++) st.step(40);
  },
};

const out = process.argv.find((a) => a.startsWith("--out="))?.slice(6) ?? "/tmp/atelier";
mkdirSync(out, { recursive: true });
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
await vite.listen();
const browser = await launchBrowser();
try {
  await Promise.all(process.argv.slice(2).filter((a) => !a.startsWith("--")).map(async (spec) => {
    const [name, rest = ""] = spec.split(":");
    const o = Object.fromEntries(rest.split(",").filter(Boolean).map((x) => x.split("=")));
    const page = await (await browser.newContext({ viewport: { width: Number(o.w ?? 1280), height: Number(o.h ?? 760) } })).newPage();
    page.on("pageerror", (e) => console.error(name, e.stack));
    page.on("console", (m) => m.type() === "error" && console.error(name, m.text()));
    await installBlinds(page);
    await page.addInitScript((q) => localStorage.setItem("tripot.qualite", q), o.q ?? "haute");
    await page.goto(`${vite.resolvedUrls!.local[0]}art.html?scene=bernards&${new URLSearchParams(o)}`);
    // Vite recharge parfois la page une fois, le temps de préparer ses dépendances.
    for (let k = 0; k < 2; k++) {
      await page.waitForFunction(() => (window as any).__still, null, { timeout: 60_000 });
      await page.waitForTimeout(1500);
    }
    // La mesure n'a pas besoin de pixels.
    if (o.do === "vue" || o.do === "poids") await blind(page, true);
    if (o.do) await page.evaluate(SCENES[o.do]!);
    if (o.do === "vue" || o.do === "poids") return void console.log(o.do, await page.title());
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log(name, JSON.stringify(await page.evaluate(() => { const w = (window as any).__still.host.world; return { shell: w.crabs[0].shell, x: w.crabs[0].x | 0, y: w.crabs[0].y | 0, level: w.level, loot: w.loot.length }; })));
  }));
} finally {
  await browser.close();
  await vite.close();
}
