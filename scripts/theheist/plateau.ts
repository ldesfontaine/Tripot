/*
 * Plateau de tournage de TheHeist : le vrai écran du jeu branché sur le vrai moteur, dans la page, à horloge
 * virtuelle. Le rendu logiciel de cette machine est lent, l'image garde sa vraie cadence. Sert aux photos,
 * aux GIF et à l'affiche. PERSOS=anciens : avec les personnages d'avant.
 */
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Browser, Page } from "playwright-core";
import { PLAYER_COLORS } from "../../packages/shared/src/constants.ts";
import { launchBrowser } from "../lib/harness.mjs";
import { blind, freeze, installBlinds, installClock, step } from "../lib/tape.mjs";
import { viteCache } from "../lib/cache.ts";

export interface Setup {
  map: "rue" | "casino" | "metro";
  names?: string[];
  round?: number;
  seed?: number;
  /** Montre les conseils de jeu, coupés sinon. */
  advice?: boolean;
  quality?: "haute" | "moyenne" | "basse";
  width?: number;
  height?: number;
  /** Mise en place dans la page, au clap : `w` est le monde, `B` le module du jeu. */
  set?: (w: any, B: any) => void;
  /** Passe le briefing. */
  play?: boolean;
  /** Luminosité réglée par le joueur. */
  bright?: number;
  /** Personne d'autre que les joueurs n'agit. */
  calm?: boolean;
}

export interface Studio {
  browser: Browser;
  open(s: Setup): Promise<Set_>;
  close(): Promise<void>;
}
export interface Set_ {
  page: Page;
  /** Avance de `ms`, par images de `by` ms ; seule la dernière est dessinée. */
  run(ms: number, by?: number): Promise<void>;
  press(action: string, down: boolean): Promise<void>;
  look(yaw: number, pitch: number): Promise<void>;
  /** Exécute dans la page avec le monde et le module. */
  world<T>(f: (w: any, B: any) => T): Promise<T>;
  photo(file: string): Promise<void>;
}

/** `init` : à exécuter dans chaque page avant tout le reste. */
export async function studio(o: { init?: () => void } = {}): Promise<Studio> {
  const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
  const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null, fs: { allow: ["../.."] } }, cacheDir: viteCache("heist"), logLevel: "error" });
  await vite.listen();
  const base = vite.resolvedUrls!.local[0]!;
  const browser = await launchBrowser();
  return {
    browser,
    async open(s) {
      const page = await (await browser.newContext({ viewport: { width: s.width ?? 1280, height: s.height ?? 720 } })).newPage();
      page.on("pageerror", (e) => console.error("page :", e.message));
      page.on("console", (m) => m.type() === "error" && console.error("page :", m.text()));
      if (o.init) await page.addInitScript({ content: `globalThis.__name ??= (f) => f; (${o.init.toString()})();` });
      await installBlinds(page);
      await installClock(page);
      await page.addInitScript(([advice, quality, persos, bright]) => {
        (globalThis as any).__name ??= (f: unknown) => f;
        localStorage.setItem("tripot.qualite", quality as string);
        if (bright) localStorage.setItem("tripot.theheist.luminosite", String(bright));
        if (persos) localStorage.setItem("tripot.theheist.persos", persos as string);
        if (!advice) localStorage.setItem("tripot.conseils", "non");
        Object.defineProperty(navigator, "language", { get: () => "fr-FR" });
        Object.defineProperty(navigator, "keyboard", { get: () => undefined });
      }, [!!s.advice, s.quality ?? "moyenne", process.env.PERSOS ?? "", s.bright ?? 0] as const);
      await page.goto(`${base}art.html?debug`);
      await page.waitForFunction(() => (window as any).__ready, null, { timeout: 150_000 });
      await page.evaluate(async ([names, map, seed, round, root, calm, colors]) => {
        const load = (p: string) => import(/* @vite-ignore */ p);
        for (const css of ["base", "platform", "table", "stick"]) await load(`/src/styles/${css}.css`);
        const B = await load(`/@fs${root}/packages/shared/src/games/theheist/index.ts`);
        const D = await load(`/@fs${root}/packages/shared/src/games/theheist/definition.ts`);
        const { TheHeistScreen } = await load("/src/games/theheist/screen.ts");
        const ids = (names as string[]).map((_, i) => `p${i}`);
        const host = new B.HeistHost(ids.map((id, i) => ({ id, name: (names as string[])[i], color: colors[i] })), { maxPlayers: 6, map, rounds: 4, roundSec: 180 }, seed);
        const w = host.world;
        if (round) B.startRound(w, round);
        if (calm) w.actors.forEach((a: any) => a.bot && (a.bot = { think: () => ({ b: 0, dir: 0, yaw: 0, pitch: 0 }), listen() {} }));
        const view = () => D.theHeistGame.realtime.view(host, "p0");
        const onGame = new Set<(v: unknown) => void>();
        const onBinary = new Set<(d: Uint8Array) => void>();
        const on = (set: Set<any>) => (fn: any) => (set.add(fn), () => set.delete(fn));
        const client = { state: { playerId: "p0", room: { paused: false }, game: { view: view() } }, onGame: on(onGame), onBinary: on(onBinary), sendBinary: (d: Uint8Array) => host.input("p0", d), act: () => {} };
        const screen = new TheHeistScreen({ client, isHost: () => true, toast: () => {} });
        document.documentElement.style.setProperty("--bar", "0px");
        document.getElementById("stage")!.replaceChildren(screen.el);
        // La page n'a pas la souris : on cache l'invitation à cliquer.
        const css = new CSSStyleSheet();
        css.replaceSync(".heist-grab { display: none }");
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, css];
        let last = performance.now();
        let owed = 0;
        setInterval(() => {
          const now = performance.now();
          owed += now - last;
          last = now;
          for (; owed >= 1000 / 60; owed -= 1000 / 60) {
            (window as any).__each?.(w, B);
            const changed = host.step();
            if (host.fresh) for (const f of onBinary) f(host.snapshotFor("p0"));
            if (changed) for (const f of onGame) f(view());
          }
        }, 8);
        Object.assign(window, { __world: w, __B: B, __hostOf: host });
      }, [s.names ?? ["Ana"], s.map, s.seed ?? 7, s.round ?? 0, resolve("."), !!s.calm, PLAYER_COLORS] as const);
      await page.waitForFunction(() => !!(window as any).__heist?.scene(), null, { timeout: 60_000 });
      // Modèles et lumière se chargent en temps réel, avant de figer l'horloge.
      await blind(page, true);
      await page.waitForTimeout(2600);
      await freeze(page);
      await blind(page, true);
      const run = async (ms: number, by = 40): Promise<void> => {
        for (let t = 0; t < ms; t += by) {
          await blind(page, t + by < ms);
          // Les images sautées n'ont rien dessiné : la dernière refait aussi la somme des lampes.
          if (t + by >= ms) await page.evaluate(() => (window as any).__heist?.stage()?.place?.light.refresh());
          await step(page, by);
        }
      };
      const world = <T,>(f: (w: any, B: any) => T): Promise<T> => page.evaluate((src) => new Function("w", "B", `return (${src})(w, B)`)((window as any).__world, (window as any).__B) as T, f.toString());
      if (s.play) await world((w, B) => ((w.phase = B.Phase.Play), (w.phaseEnd = w.tick + 180 * 60), (w.met = w.tick), (w.fade = 0), (w.eventAt = Math.max(w.eventAt, w.tick + 30 * 60))));
      if (s.set) await world(s.set);
      await run(400);
      return {
        page, run, world,
        press: (a, d) => page.evaluate(([x, y]) => (window as any).__heist.press(x, y), [a, d] as const),
        look: (yaw, pitch) => page.evaluate(([y, p]) => Object.assign((window as any).__heist.look, { yaw: y, pitch: p }), [yaw, pitch] as const),
        photo: async (file) => void (await page.screenshot({ path: file, timeout: 150_000, ...(file.endsWith(".jpg") ? { type: "jpeg", quality: 92 } : {}) })),
      };
    },
    async close() {
      await browser.close();
      await vite.close();
    },
  };
}
