#!/usr/bin/env tsx
/*
 * Coût de TheStick par image et par arène, dans une vraie page, à quatre combattants : temps processeur
 * du fil principal (temps de calcul, pas temps écoulé : la charge de la machine n'y change rien),
 * mémoire allouée, appels de dessin, triangles, textures, temps de fabrication du décor.
 * Rien ici ne dit combien d'images par seconde fera une vraie carte graphique.
 *
 *   pnpm build && pnpm bench:stick [arènes, séparées par des virgules] [qualité]
 */
import { ARENA_IDS } from "../packages/shared/src/index.ts";
import { BotClient } from "./lib/bot-client.ts";
import { ready, withTripot } from "./lib/harness.mjs";
import { blind, installBlinds } from "./lib/tape.mjs";

const wanted = process.argv[2] && process.argv[2] !== "toutes" ? process.argv[2].split(",") : ARENA_IDS;
const quality = process.argv[3] ?? "haute";
const SECONDS = 4;

interface Row { arena: string; cpu: number; fps: number; alloc: number; calls: number; triangles: number; textures: number; build: number; paint: number }
const rows: Row[] = [];

async function one(arena: string): Promise<void> {
  const code = await withTripot(`bench:${arena}`, async ({ join, invite, hostLink }) => {
    const host = await BotClient.join(hostLink, "Bob");
    await host.act({ t: "room.create", game: "thestick" });
    await host.act({ t: "room.settings", settings: { arena, lives: 9, roundSec: 600 } as never });
    const link = `${hostLink.split("/#")[0]}/#salon=${host.room!.salon}`;
    const bots = await Promise.all(["Cleo", "Dan"].map(async (n) => BotClient.join(await invite(n), n, 0, link)));
    const page = await join("Ana", link, {
      query: "debug", viewport: { width: 1920, height: 1080 },
      before: async (p) => {
        await installBlinds(p);
        await p.addInitScript((q) => {
          localStorage.setItem("tripot.qualite", q);
          // Cadence tenue à 60 Hz : sans carte graphique, le navigateur ne se cale sur rien.
          const raf = window.requestAnimationFrame.bind(window);
          let due = 0;
          let queue: FrameRequestCallback[] = [];
          const turn = (t: number) => {
            if (t < due - 2) return void raf(turn);
            due = Math.max(due + 1000 / 60, t);
            const run = queue;
            queue = [];
            const at = performance.now();
            for (const f of run) f(t);
            // Peinture : on force la fin du dessin en relisant un pixel. Sans carte graphique, c'est le processeur qui peint.
            const s = window as unknown as { __paint?: { ms: number; n: number }; __gl?: WebGL2RenderingContext };
            if (!s.__paint || !run.length) return;
            s.__gl ??= document.querySelector<HTMLCanvasElement>(".stick-stage canvas")!.getContext("webgl2")!;
            s.__gl.readPixels(0, 0, 1, 1, s.__gl.RGBA, s.__gl.UNSIGNED_BYTE, new Uint8Array(4));
            s.__paint.ms += performance.now() - at;
            s.__paint.n++;
          };
          window.requestAnimationFrame = (f) => (queue.push(f) === 1 && raf(turn), 1);
          // Octets envoyés à la carte graphique en textures.
          const w = window as unknown as { __tex: number };
          w.__tex = 0;
          const P = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: any[]) => unknown>;
          const real = P.texImage2D!;
          P.texImage2D = function (...a: any[]) {
            const src = a.at(-1);
            const [wd, h] = a.length > 6 ? [a[3], a[4]] : [src?.width ?? 0, src?.height ?? 0];
            if (a[1] === 0) w.__tex += wd * h * 4;
            return real.apply(this, a);
          };
        }, quality);
      },
    });
    await ready(page);
    await host.until(() => host.room!.players.length === 4 && host.room!.players.every((p) => p.host || p.ready), 15_000);
    await host.act({ t: "room.start" });
    await page.waitForFunction(() => !!(window as any).__thestick?.local(), null, { timeout: 40_000 });
    await blind(page, true);
    // Un joueur qui martèle ses touches en restant vers le milieu : rien d'autre que le jeu dans la page.
    await page.evaluate(() => {
      const w = window as any;
      const held = new Set<string>();
      const set = (code: string, on: boolean) => {
        if (on === held.has(code)) return;
        window.dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code }));
        if (on) held.add(code);
        else held.delete(code);
      };
      let k = 0;
      setInterval(() => {
        const x = w.__thestick?.local()?.x ?? 800;
        k++;
        const right = x < 600 || (x < 1000 && k % 14 < 7);
        set("KeyD", right && k % 5 > 0);
        set("KeyA", !right && k % 5 > 0);
        set("Space", k % 9 < 3 || x < 300 || x > 1300);
        set("KeyI", k % 4 === 0);
        set("KeyO", k % 11 === 0);
      }, 90);
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable", { timeDomain: "threadTicks" });
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      const w = window as any;
      w.__frames = 0;
      const count = () => (w.__frames++, requestAnimationFrame(count));
      requestAnimationFrame(count);
    });
    const task = async () => (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "ScriptDuration")!.value * 1000;
    // Le relevé des allocations coûte un peu : on mesure le temps d'abord, la mémoire ensuite.
    const [t0, f0] = [await task(), await page.evaluate(() => (window as any).__frames)];
    let calls = 0;
    let triangles = 0;
    for (let k = 0; k < SECONDS; k++) {
      await page.waitForTimeout(1000);
      const p = await page.evaluate(() => (window as any).tripotPerf());
      calls = Math.max(calls, p.calls);
      triangles = Math.max(triangles, p.triangles);
    }
    const [t1, f1] = [await task(), await page.evaluate(() => (window as any).__frames)];
    await cdp.send("HeapProfiler.startSampling", { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true } as never);
    const f2 = await page.evaluate(() => (window as any).__frames);
    await page.waitForTimeout(3000);
    const f3 = await page.evaluate(() => (window as any).__frames);
    const { profile } = await cdp.send("HeapProfiler.stopSampling");
    const size = (n: any): number => n.selfSize + n.children.reduce((a: number, c: any) => a + size(c), 0);
    await blind(page, false);
    await page.waitForTimeout(500);
    await page.evaluate(() => ((window as any).__paint = { ms: 0, n: 0 }));
    await page.waitForTimeout(4000);
    const paint = await page.evaluate(() => { const p = (window as any).__paint; (window as any).__paint = undefined; return p.ms / Math.max(1, p.n); });
    await blind(page, true);
    rows.push({ paint, arena, cpu: (t1 - t0) / (f1 - f0), fps: (f1 - f0) / SECONDS, alloc: size(profile.head) / (f3 - f2) / 1024, calls, triangles, textures: (await page.evaluate(() => (window as any).__tex)) / 1e6, build: await page.evaluate(() => (performance.getEntriesByName("décor").at(-1)?.duration ?? 0)) });
    if (process.env.PROFIL) {
      const mem = new Map<string, number>();
      const walk = (n: any) => { const c = n.callFrame; const key = `${c.functionName || "(anonyme)"} ${c.url.split("/").pop()}:${c.columnNumber}`; mem.set(key, (mem.get(key) ?? 0) + n.selfSize); n.children.forEach(walk); };
      walk(profile.head);
      console.log([...mem].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k, v]) => `${(v / 1024 / (f3 - f2)).toFixed(1).padStart(7)} Ko/image  ${k}`).join("\n"));
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
      await cdp.send("Profiler.start");
      await page.waitForTimeout(4000);
      const { profile: p } = await cdp.send("Profiler.stop");
      const self = new Map<string, number>();
      const by = new Map(p.nodes.map((n) => [n.id, n.callFrame]));
      p.samples!.forEach((id, i) => { const c = by.get(id)!; const key = `${c.functionName || "(anonyme)"} ${c.url.split("/").pop()}:${c.lineNumber}:${c.columnNumber}`; self.set(key, (self.get(key) ?? 0) + p.timeDeltas![i]! / 1000); });
      console.log([...self].sort((a, b) => b[1] - a[1]).slice(0, 22).map(([k, v]) => `${v.toFixed(0).padStart(6)} ms  ${k}`).join("\n"));
    }
    host.close();
    for (const b of bots) b.close();
  });
  if (code) throw new Error(`échec : ${arena}`);
}

// Une page à la fois : la peinture occupe tous les cœurs qu'on lui laisse.
for (const a of wanted) await one(a);
const n = (v: number, d = 0) => v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
console.log(`qualité ${quality}, 1920 × 1080, quatre combattants\n| Arène | Calcul par image | Mémoire allouée par image | Appels de dessin | Triangles | Textures envoyées | Peinture sans carte graphique |\n|---|---:|---:|---:|---:|---:|---:|`);
for (const r of rows.sort((a, b) => wanted.indexOf(a.arena) - wanted.indexOf(b.arena))) console.log(`| ${r.arena} | ${n(r.cpu, 2)} ms | ${n(r.alloc, 1)} Ko | ${n(r.calls)} | ${n(r.triangles)} | ${n(r.textures, 1)} Mo | ${n(r.paint, 0)} ms |`);
console.error(rows.map((r) => `${r.arena} ${r.fps.toFixed(0)} images/s mesurées`).join(", "));
process.exit(0);
