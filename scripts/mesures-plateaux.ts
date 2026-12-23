#!/usr/bin/env tsx
/*
 * Coût réel des plateaux pendant leurs animations, dans la vraie page, sans calculer les pixels (pas de carte
 * graphique ici) : processeur par image, appels de dessin, triangles, mémoire allouée par image, textures, et
 * images encore dessinées quand plus rien ne bouge. `--root` mesure une autre construction, pour comparer.
 * Usage : pnpm build && tsx scripts/mesures-plateaux.ts <monoflop|jour-de-paie> <haute|moyenne|basse> [--root=dossier]
 */
import type { JView, JourDePaie, MView, MonoFlop } from "../packages/shared/src/index.ts";
import { withTripot } from "./lib/harness.mjs";
import { jourDePaieStep, monoflopStep } from "./lib/robots.ts";
import { beJoueur, writeScene } from "./lib/stage.ts";
import { blind, installBlinds } from "./lib/tape.mjs";

interface Node { callFrame: { functionName: string; url: string; lineNumber: number; columnNumber: number }; selfSize: number; children: Node[] }
interface Perf { cpu: number; cpuMax: number; calls: number; triangles: number; geometries: number; textures: number }
interface W { tripotPerf(): Perf; __drawn: number; __plateau: { board: any; view(): any; play(v: any, e: any[]): void; busy(): boolean } }

const [game = "monoflop", quality = "haute"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const root = process.argv.find((a) => a.startsWith("--root="))?.slice(7);
const names = ["Ana", "Bob", "Cleo", "Dan"];
const seed = (d: string) =>
  game === "monoflop"
    ? writeScene<MonoFlop.MState>(d, { game: "monoflop", names, seed: 7, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 22 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" })
    : writeScene<JourDePaie.JState>(d, { game: "jour-de-paie", names, seed: 7, settings: { idleSec: 0 }, step: jourDePaieStep, until: (s) => s.month >= 2 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" });

const code = await withTripot("mesures", async ({ browser, base }) => {
  const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  await page.addInitScript("globalThis.__name ??= (f) => f");
  await installBlinds(page);
  await page.addInitScript(() => {
    const w = window as unknown as W & { __blind: boolean };
    w.__blind = true;
    w.__drawn = 0;
  });
  await beJoueur(page, base, 0, { "tripot.qualite": quality, "tripot.anim": "normale" });
  const t0 = Date.now();
  await page.goto(`${base}/?debug`);
  await page.waitForFunction(() => !!(window as unknown as W).__plateau, null, { timeout: 60_000, polling: 100 });
  const open = Date.now() - t0;
  await blind(page, true);
  await page.evaluate(() => {
    const w = window as unknown as W;
    const { board } = w.__plateau;
    const draw = board.draw.bind(board);
    board.draw = () => (w.__drawn++, draw());
  });
  await page.locator(".pause-veil button").first().dispatchEvent("click");
  await page.waitForTimeout(4000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.enable");

  /** Joue des événements et relève la pire image et la moyenne pendant qu'ils durent. */
  const run = async (label: string, events: (v: any) => any[]) => {
    const view = await page.evaluate(() => (window as unknown as W).__plateau.view());
    const e = events(view);
    await cdp.send("HeapProfiler.startSampling", { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true } as never);
    const r = await page.evaluate(async ([v, ev]) => {
      const w = window as unknown as W;
      let frames = 0;
      let on = true;
      const count = () => (frames++, on && requestAnimationFrame(count));
      requestAnimationFrame(count);
      w.__plateau.play(v, ev as any[]);
      const all: Perf[] = [];
      while (w.__plateau.busy() && all.length < 80) {
        await new Promise((ok) => setTimeout(ok, 100));
        all.push(w.tripotPerf());
      }
      on = false;
      const med = (f: (p: Perf) => number) => all.map(f).sort((a, b) => a - b)[all.length >> 1]!;
      return { cpu: med((p) => p.cpu), calls: med((p) => p.calls), callsMax: Math.max(...all.map((p) => p.calls)), triangles: med((p) => p.triangles), trianglesMax: Math.max(...all.map((p) => p.triangles)), frames };
    }, [view, e] as const);
    const { profile } = (await cdp.send("HeapProfiler.stopSampling")) as { profile: { samples: { size: number }[]; head: Node } };
    const bytes = profile.samples.reduce((a, s) => a + s.size, 0);
    if (process.env.DETAIL) {
      const by = new Map<string, number>();
      const walk = (n: Node) => {
        const k = `${n.callFrame.functionName || "?"}:${n.callFrame.url.split("/").pop()}:${n.callFrame.lineNumber}:${n.callFrame.columnNumber}`;
        by.set(k, (by.get(k) ?? 0) + n.selfSize);
        n.children.forEach(walk);
      };
      walk(profile.head);
      console.log(label, [...by].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k, v]) => `\n  ${(v / 1024 / r.frames).toFixed(2)} Ko ${k}`).join(""));
    }
    return { label, ...r, koParImage: bytes / 1024 / r.frames };
  };

  const rows = [];
  if (game === "monoflop") {
    rows.push(await run("trajet", (v: MView) => { const p = v.players[0]!; const from = p.pos; p.pos = (from + 9) % 38; return [{ e: "move", p: p.id, from, to: p.pos, steps: 9 }]; }));
    rows.push(await run("dés", (v: MView) => [{ e: "dice", p: v.players[1]!.id, d: [3, 5], why: "move" }]));
    rows.push(await run("chantier", (v: MView) => { const i = v.tiles.findIndex((t) => t.owner && t.level > 0 && t.level < 5); const t = v.tiles[i]!; t.level++; return [{ e: "build", p: t.owner, tile: i, level: t.level }]; }));
  } else {
    rows.push(await run("trajet", (v: JView) => { const p = v.players[0]!; const from = p.pos; p.pos = from > 18 ? from - 9 : from + 9; return [{ e: "move", p: p.id, from, to: p.pos }]; }));
    rows.push(await run("dé", (v: JView) => [{ e: "dice", p: v.players[1]!.id, d: [5], why: "déplacement" }]));
    rows.push(await run("loyer", (v: JView) => [{ e: "pay", from: v.players[0]!.id, to: v.players[1]!.id, amount: 300, why: "" }]));
  }

  // Repos : combien d'images dans les vingt secondes qui suivent la dernière action ?
  const rest = await page.evaluate(async () => {
    const w = window as unknown as W;
    const from = w.__drawn;
    await new Promise((ok) => setTimeout(ok, 14_000));
    const mid = w.__drawn;
    await new Promise((ok) => setTimeout(ok, 6000));
    return { first: mid - from, last: w.__drawn - mid };
  });
  const memory = await page.evaluate(() => {
    const scene = (window as unknown as W).__plateau.board.scene;
    const seen = new Set<any>();
    let gpu = 0;
    let canvas = 0;
    scene.traverse((o: any) => {
      for (const m of [o.material].flat())
        for (const t of Object.values(m ?? {}) as any[]) {
          if (!t?.isTexture || seen.has(t.source)) continue;
          seen.add(t.source);
          const { width = 0, height = 0 } = t.image ?? {};
          const size = t.userData.size ?? width * height;
          gpu += size * 4 * (t.generateMipmaps ? 4 / 3 : 1);
          canvas += width * height * 4;
        }
    });
    return { gpu: gpu / 2 ** 20, canvas: canvas / 2 ** 20 };
  });
  await cdp.send("HeapProfiler.collectGarbage");
  const { usedSize } = (await cdp.send("Runtime.getHeapUsage")) as { usedSize: number };
  const n = (v: number, d = 0) => v.toLocaleString("fr-FR", { maximumFractionDigits: d });
  console.log(`\n${game}, ${quality}${root ? ` (${root})` : ""}`);
  console.log("| Animation | Processeur par image | Appels (pire) | Triangles (pire) | Alloué par image |\n|---|---:|---:|---:|---:|");
  for (const r of rows) console.log(`| ${r.label} | ${n(r.cpu, 2)} ms | ${n(r.calls)} (${n(r.callsMax)}) | ${n(r.triangles)} (${n(r.trianglesMax)}) | ${n(r.koParImage, 1)} Ko |`);
  console.log(`Repos : ${rest.first} images en 14 s, puis ${rest.last} en 6 s. Textures ${n(memory.gpu, 1)} Mo sur la carte, ${n(memory.canvas, 1)} Mo de copies en mémoire. Tas ${n(usedSize / 2 ** 20, 1)} Mo. Ouverture ${n(open)} ms.`);
}, { seed, ...(root ? { root } : {}) });
process.exit(code);
