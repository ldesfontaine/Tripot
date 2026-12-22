#!/usr/bin/env tsx
/*
 * Mesure des sons, sans oreille : chaque son est rendu hors ligne par le navigateur, puis on relève sa
 * crête et son niveau (RMS de la demi-seconde la plus forte). Les autres jeux servent d'étalon. Puis les
 * pires superpositions de la rue. Usage : tsx scripts/bernards/sons.ts
 */
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../lib/harness.mjs";

const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false }, cacheDir: `/tmp/vite-sons-${process.pid}`, logLevel: "error" });
await vite.listen();
const browser = await launchBrowser();
let bad = 0;
try {
  const page = await browser.newPage();
  // tsx nomme les fonctions envoyées dans la page avec cette aide.
  await page.addInitScript("globalThis.__name ??= (f) => f");
  await page.addInitScript((p) => void ((window as any).__shared = p), resolve("packages/shared/src/games/bernards/props.ts"));
  await page.goto(`${vite.resolvedUrls!.local[0]}art.html`);
  await page.waitForTimeout(2500); // préparation des dépendances
  const rows = (await page.evaluate(async () => {
    const SR = 44_100;
    let off: OfflineAudioContext;
    // Le jeu croit parler aux haut-parleurs ; chaque mesure lui donne un contexte neuf.
    (window as any).AudioContext = function () {
      return new Proxy({}, { get: (_, k) => { const v = (off as any)[k]; return k === "state" ? "running" : typeof v === "function" ? v.bind(off) : v; } });
    };
    const load = (p: string) => import(/* @vite-ignore */ p);
    const { sfx } = await load("/src/sound.ts");
    const { say, hear, Sneak } = await load("/src/games/bernards/sounds.ts");
    const { PROPS } = await load("/@fs" + (window as any).__shared);
    const measure = async (run: () => void) => {
      off = new OfflineAudioContext(1, SR * 4, SR);
      const real = window.setTimeout;
      // Un son différé par minuterie se joue tout de suite : on mesure le cas le plus dense.
      (window as any).setTimeout = (f: () => void) => (f(), 0);
      let peak = 0, best = 0;
      try { run(); } finally { window.setTimeout = real; }
      const d = (await off.startRendering()).getChannelData(0);
      const W = SR / 2;
      let sum = 0;
      for (let i = 0; i < d.length; i++) {
        peak = Math.max(peak, Math.abs(d[i]!));
        sum += d[i]! ** 2 - (i >= W ? d[i - W]! ** 2 : 0);
        best = Math.max(best, sum);
      }
      return { peak, rms: Math.sqrt(best / W) };
    };
    // Le bruit est tiré au hasard : on garde le pire de cinq essais.
    const worst = async (run: () => void) => {
      const all = [];
      for (let k = 0; k < 5; k++) all.push(await measure(run));
      return { peak: Math.max(...all.map((x) => x.peak)), rms: Math.max(...all.map((x) => x.rms)) };
    };
    const out: { group: string; name: string; peak: number; rms: number }[] = [];
    const add = async (group: string, name: string, run: () => void) => out.push({ group, name, ...(await worst(run)) });
    for (const [n, f] of Object.entries(sfx) as [string, (x: number) => void][]) await add("autres jeux", n, () => f(n === "knock" ? 7 : n === "bow" ? 80 : 900));
    const powers = new Map<string, number>();
    PROPS.forEach((p: { power: string; size: number }, k: number) => powers.has(p.power) || powers.set(p.power, k));
    for (const [n, k] of powers) await add("mes gestes", `pouvoir ${n}`, () => say.power(k));
    for (const size of [1, 4, 6]) { const k = PROPS.findIndex((p: { size: number }) => p.size === size); await add("mes gestes", `s'installer, taille ${size}`, () => say.enter(k)); }
    for (const [n, f] of Object.entries({ leave: () => say.leave(), duck: () => say.duck(20), tooBig: () => say.tooBig(), pinch: () => say.pinch(), home: () => say.home(60), grow: () => say.grow(), bump: () => say.bump(), signal: () => say.signal(), step: () => say.step(6, false), doubt: () => say.doubt(3, 1), over: () => say.over(), dawn: () => say.dawn() })) await add("mes gestes", n, f);
    for (const e of ["scream", "bark", "love", "spotted", "reach", "trip", "pinched", "kick", "caught", "splash", "crush", "missing", "shrug", "sat", "locked", "putback", "patrol", "thunder", "music"]) await add("la rue", e, () => hear({ e, h: 1, n: 0 }, 1));
    localStorage.setItem("tripot.bernards.musique", "1");
    const music = (danger: number) => { const s = new Sneak(); s.on = true; let t = 1000; const real = off; void real; for (let k = 0; k < 8; k++) s.tick((t += 1200), danger, 0); };
    for (const d of [0, 1, 2]) await add("musique", `danger ${d}, une mesure d'un coup`, () => music(d));
    const mix = (...f: (() => void)[]) => () => f.forEach((x) => x());
    const clang = powers.get("clang")!;
    await add("superpositions", "trois chutes et un vacarme", mix(() => say.power(clang), ...[1, 2, 3].map((h) => () => hear({ e: "trip", h, n: 0 }, 1))));
    await add("superpositions", "on m'attrape dans la foule", mix(...["spotted", "reach", "caught", "scream", "bark"].map((e, h) => () => hear({ e, h, n: 0 }, 1)), () => say.bump()));
    await add("superpositions", "une voiture écrase un étal", mix(() => say.power(PROPS.length - 1), () => hear({ e: "crush", h: 0, n: 0 }, 1), () => hear({ e: "crush", h: 1, n: 0 }, 1), () => hear({ e: "scream", h: 2, n: 0 }, 1)));
    await add("superpositions", "six livraisons ensemble", mix(...Array.from({ length: 6 }, () => () => say.home(60)), () => say.grow()));
    return out;
  })) as { group: string; name: string; peak: number; rms: number }[];
  const db = (v: number) => (20 * Math.log10(Math.max(1e-5, v))).toFixed(1).replace(".", ",");
  const ref = rows.filter((r) => r.group === "autres jeux").map((r) => r.rms).sort((a, b) => a - b);
  const loud = ref.at(-1)!;
  console.log(`Étalon (autres jeux) : niveau médian ${db(ref[ref.length >> 1]!)} dB, le plus fort ${db(loud)} dB\n`);
  console.log("| Groupe | Son | Crête | Niveau | |\n|---|---|---:|---:|---|");
  for (const r of rows) {
    const flag = r.peak > 0.99 ? "SATURE" : r.group !== "autres jeux" && r.group !== "superpositions" && r.rms > loud * 1.26 ? "trop fort" : "";
    if (flag) bad++;
    if (r.group !== "autres jeux" || process.argv.includes("--tout")) console.log(`| ${r.group} | ${r.name} | ${r.peak.toFixed(2).replace(".", ",")} | ${db(r.rms)} dB | ${flag} |`);
  }
} finally {
  await browser.close();
  await vite.close();
}
console.log(bad ? `\n${bad} son(s) à reprendre.` : "\nAucun son ne sature, aucun ne dépasse les autres jeux de plus de 2 dB.");
process.exit(bad ? 1 : 0);
