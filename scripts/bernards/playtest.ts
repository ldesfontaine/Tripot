#!/usr/bin/env tsx
/*
 * Jouer au jeu surprise au ralenti, pour un agent : vrai serveur, vrai navigateur, vraies touches. Le
 * temps ne coule que pendant les gestes ; entre deux, la nuit est en pause et l'agent regarde la capture.
 * Il ne voit que l'écran : ni l'état du serveur, ni le code, ni les réponses.
 *
 *   tsx scripts/bernards/playtest.ts serve <nom> [--nuits=2] [--duree=180] [--gens=Normaux]
 *   tsx scripts/bernards/playtest.ts do <nom> "Z 800 ; Z+D 400 ; E ; Espace 1500 ; clic 600 300 ; attends 500"
 *   tsx scripts/bernards/playtest.ts stop <nom>
 *
 * Un geste : des touches jointes par +, puis une durée en millisecondes (120 par défaut).
 * `clic x y` et `clicdroit x y durée` visent un point de la capture. Au plus 6 s par commande.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import type { AddressInfo } from "node:net";
import type { Page } from "playwright-core";
import { click, createRoom, setToLimit, start, withTripot } from "../lib/harness.mjs";
import { blind, installBlinds } from "../lib/tape.mjs";

const [mode, name = "joueur", ...rest] = process.argv.slice(2);
const dir = path(tmpdir(), "tripot-surprise-playtest", name);
const file = path(dir, "session.json");
const opt = (k: string, d: string) => rest.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const CODES: Record<string, string> = { z: "KeyW", q: "KeyA", s: "KeyS", d: "KeyD", e: "KeyE", c: "KeyC", f: "KeyF", espace: "Space", maj: "ShiftLeft", "échap": "Escape", echap: "Escape", "1": "Digit1", "2": "Digit2", "3": "Digit3", haut: "ArrowUp", bas: "ArrowDown", gauche: "ArrowLeft", droite: "ArrowRight" };

async function serve(): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const code = await withTripot(`playtest:${name}`, async ({ join, hostLink, log }) => {
    const page: Page = await join(name.slice(0, 16), hostLink, { query: "debug", viewport: { width: 1100, height: 700 }, before: async (p) => { await installBlinds(p); await p.addInitScript(() => localStorage.setItem("tripot.qualite", "moyenne")); } });
    await createRoom(page, "bernards");
    for (const [label, want] of [["Nuits", Number(opt("nuits", "2"))], ["Durée d'une nuit", Number(opt("duree", "180"))]] as const) {
      await setToLimit(page, label);
      const [min, step] = label === "Nuits" ? [2, 1] : [60, 30];
      for (let k = 0; k < (want - min) / step; k++) {
        await click(page.locator(".field", { hasText: label }) as never, "button[aria-label=plus]");
        await page.waitForTimeout(40);
      }
    }
    await click(page, ".seg", { hasText: opt("gens", "Normaux") } as never);
    await start(page);
    await page.waitForFunction(() => !!(window as any).__bernards?.local?.(), null, { timeout: 60_000 });
    const paused = (on: boolean) => page.evaluate(async (want) => {
      const veil = document.querySelector<HTMLElement>(".pause-veil")!;
      veil.style.opacity = "0";
      veil.style.pointerEvents = "none";
      const is = () => !veil.hidden;
      if (is() === want || document.querySelector(".podium:not([hidden])")) return;
      [...document.querySelectorAll<HTMLButtonElement>(".bar-btn")].find((b) => b.textContent === (want ? "Pause" : "Reprendre"))!.click();
      while (is() !== want) await new Promise((r) => setTimeout(r, 5));
    }, on);
    const key = (type: "keydown" | "keyup", codes: string[]) => page.evaluate(([t, list]) => (list as string[]).forEach((c) => window.dispatchEvent(new KeyboardEvent(t as string, { code: c }))), [type, codes] as const);
    let shots = 0;
    const look = async (): Promise<string> => {
      await blind(page, false);
      await page.waitForTimeout(900);
      const png = path(dir, `${String(++shots).padStart(3, "0")}.png`);
      await page.screenshot({ path: png });
      await blind(page, true);
      const text = await page.evaluate(() => [...document.querySelectorAll(".bern-score, .bern-clock, .bern-whim, .bern-tip:not([hidden]), .bern-acts, .bern-way:not([hidden]) span, .bern-moult:not([hidden]), .podium:not([hidden]), .toast")].map((e) => (e as HTMLElement).innerText.replace(/\s*\n+\s*/g, " | ")).filter(Boolean).join("\n"));
      return `${text}\ncapture : ${png}`;
    };
    await page.waitForTimeout(1200);
    await paused(true);
    let done: () => void = () => {};
    const over = new Promise<void>((r) => (done = r));
    const run = async (line: string): Promise<string> => {
      let budget = 6000;
      const steps = line.split(";").map((x) => x.trim()).filter(Boolean);
      await paused(false);
      for (const s of steps) {
        const [what = "", ...args] = s.toLowerCase().split(/\s+/);
        if (what === "clic" || what === "clicdroit") {
          const [x = 550, y = 350, ms = 120] = args.map(Number);
          await page.mouse.move(x, y);
          await page.waitForTimeout(40);
          const button = what === "clic" ? "left" : "right";
          await page.mouse.down({ button });
          await page.waitForTimeout(Math.min(ms, budget));
          await page.mouse.up({ button });
          budget -= ms;
          continue;
        }
        const ms = Math.max(30, Math.min(budget, Number(args[0] ?? 120)));
        budget -= ms;
        if (what === "attends") await page.waitForTimeout(ms);
        else {
          const codes = what.split("+").map((k) => CODES[k]);
          if (codes.some((c) => !c)) {
            await paused(true);
            return `Touche inconnue dans « ${s} ». Connues : ${Object.keys(CODES).join(", ")}, clic, clicdroit, attends.`;
          }
          await key("keydown", codes as string[]);
          await page.waitForTimeout(ms);
          await key("keyup", codes as string[]);
        }
      }
      await paused(true);
      return look();
    };
    const http = createServer((req, res) => {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        if (body === "stop") return void (res.end("fini"), done());
        run(body).then((t) => res.end(t), (e) => res.end(`erreur du banc : ${(e as Error).message}`));
      });
    });
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    writeFileSync(file, JSON.stringify({ port: (http.address() as AddressInfo).port, pid: process.pid }));
    await look();
    log("prêt");
    await over;
    http.close();
  });
  rmSync(file, { force: true });
  process.exit(code);
}

if (mode === "serve") await serve();
else {
  const { port } = JSON.parse(readFileSync(file, "utf8")) as { port: number };
  console.log(await (await fetch(`http://127.0.0.1:${port}`, { method: "POST", body: mode === "stop" ? "stop" : rest.join(" ") })).text());
}
