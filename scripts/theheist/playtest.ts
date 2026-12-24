#!/usr/bin/env tsx
/*
 * Jouer à TheHeist au ralenti, pour un agent : vrai serveur, vrai navigateur, vraies touches. Le temps ne
 * coule que pendant les gestes ; entre deux, la partie est en pause et l'agent regarde la capture. Il ne voit
 * que l'écran : ni l'état du serveur, ni le code, ni les réponses.
 *
 *   tsx scripts/theheist/playtest.ts serve <nom> [--lieu=Casino] [--manches=2] [--duree=180]
 *   tsx scripts/theheist/playtest.ts do <nom> "Z 800 ; souris 40 -5 ; Z+D 400 90 ; E 300 ; clic ; attends 500"
 *   tsx scripts/theheist/playtest.ts stop <nom>
 *
 * À plusieurs : `--avec=tom,ines` ; `--automates=2` ajoute des joueurs sans navigateur, qui passent par le même protocole.
 * À deux : `serve lea --avec=tom --rtt=300`. Tom joue avec 300 ms d'aller-retour, gigue et pertes. Le temps
 * coule quand les deux ont donné leurs gestes (ou après une minute et demie : l'autre joue seul).
 *
 * Un geste : des touches jointes par +, une durée en millisecondes (120 par défaut), puis, au besoin, les degrés
 * dont le regard tourne pendant ce temps (positif : à droite). `souris 40 -5` tourne le regard sur place, en degrés :
 * à droite, puis vers le haut. `plan` garde le plan ouvert jusqu'au geste suivant. `clic` et `clicdroit` acceptent une durée. `molette 1` ou `molette -1`. Au plus 8 s par commande.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import type { AddressInfo } from "node:net";
import type { Page } from "playwright-core";
import { click, createRoom, ready, setToLimit, start, withTripot } from "../lib/harness.mjs";
import { BotClient } from "../lib/bot-client.ts";
import { lagProxy } from "../lib/lag-proxy.ts";
import { blind, installBlinds } from "../lib/tape.mjs";

const [mode, name = "joueur", ...rest] = process.argv.slice(2);
const dir = path(tmpdir(), "tripot-heist-playtest", name);
const file = path(dir, "session.json");
const opt = (k: string, d: string) => rest.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const CODES: Record<string, string> = { z: "KeyW", q: "KeyA", s: "KeyS", d: "KeyD", e: "KeyE", c: "KeyC", f: "KeyF", "1": "Digit1", "2": "Digit2", espace: "Space", maj: "ShiftLeft", "échap": "Escape", echap: "Escape", haut: "ArrowUp", bas: "ArrowDown", gauche: "ArrowLeft", droite: "ArrowRight" };

interface Seat {
  name: string;
  page: Page;
  shots: number;
  waiting: { line: string; reply: (t: string) => void } | null;
}

const folder = (who: string) => path(tmpdir(), "tripot-heist-playtest", who);

async function serve(): Promise<void> {
  const mates = opt("avec", "").split(",").filter(Boolean);
  const names = [name, ...mates];
  for (const n of names) {
    rmSync(folder(n), { recursive: true, force: true });
    mkdirSync(folder(n), { recursive: true });
  }
  const code = await withTripot(`playtest:${name}`, async ({ join, hostLink, log, base, invite }) => {
    const enter = (who: string, link: string, via = base): Promise<Page> =>
      join(who.slice(0, 16), link, { query: "debug", via, viewport: { width: 960, height: 600 }, before: async (p: Page) => { await installBlinds(p); await p.addInitScript(() => { localStorage.setItem("tripot.qualite", "basse"); Object.defineProperty(navigator, "language", { get: () => "fr-FR" }); Object.defineProperty(navigator, "keyboard", { get: () => undefined }); }); } });
    const host = await enter(name, hostLink);
    const link = await createRoom(host, "theheist");
    for (const [label, want, min, step] of [["Manches", Number(opt("manches", "2")), 1, 1], ["Durée d'une manche", Number(opt("duree", "180")), 60, 30]] as const) {
      await setToLimit(host, label);
      for (let k = 0; k < (want - min) / step; k++) {
        await click(host.locator(".field", { hasText: label }) as never, "button[aria-label=plus]");
        await host.waitForTimeout(40);
      }
    }
    await click(host, `.seg:text-is("${opt("lieu", "Casino")}")`);
    const seats: Seat[] = [{ name, page: host, shots: 0, waiting: null }];
    let relay: { close: () => void } | null = null;
    // Le premier invité joue de loin ; les suivants, sans latence ajoutée.
    for (const [i, mate] of mates.entries()) {
      const far = i ? null : await lagProxy(base, Number(opt("rtt", "300")));
      if (far) relay = far;
      const page = await enter(mate, link, far?.base);
      await ready(page);
      seats.push({ name: mate, page, shots: 0, waiting: null });
    }
    for (let i = 0; i < Number(opt("automates", "0")); i++) await BotClient.join(await invite(["Max", "Eva", "Sam", "Lou"][i]!), ["Max", "Eva", "Sam", "Lou"][i]!, 0, link);
    await host.waitForTimeout(1500);
    await start(host);
    const veil = (p: Page) => p.evaluate(() => {
      const v = document.querySelector<HTMLElement>(".pause-veil")!;
      v.style.opacity = "0";
      v.style.pointerEvents = "none";
    });
    const ended = () => host.evaluate(() => !!document.querySelector(".heist-board.podium:not([hidden])"));
    const paused = async (on: boolean): Promise<void> => {
      if (await ended()) return;
      await host.evaluate((want) => {
        const is = !document.querySelector<HTMLElement>(".pause-veil")!.hidden;
        if (is !== want) [...document.querySelectorAll<HTMLButtonElement>(".bar-btn")].find((b) => b.textContent === (want ? "Pause" : "Reprendre"))?.click();
      }, on);
      for (const s of seats) await s.page.waitForFunction((want) => !document.querySelector<HTMLElement>(".pause-veil")!.hidden === want || !!document.querySelector(".heist-board.podium:not([hidden])"), on, { timeout: 8000 }).catch(() => {});
      for (const s of seats) await veil(s.page);
    };
    const look = async (s: Seat): Promise<string> => {
      // En pause, le jeu cesse de dessiner : on le réveille, et on attend une image faite après.
      await blind(s.page, false);
      for (let k = 0; k < 3; k++) await s.page.evaluate(() => ((window as any).__heist.stage().wake(), new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))), await s.page.waitForTimeout(250);
      const png = path(folder(s.name), `${String(++s.shots).padStart(3, "0")}.png`);
      await s.page.screenshot({ path: png, timeout: 150_000 });
      await blind(s.page, true);
      const text = await s.page.evaluate(() => [...document.querySelectorAll(".heist-role:not(.off), .heist-lesson:not([hidden]), .heist-held:not([hidden]) .heist-sheet, .chat-toggle:not([hidden]), .heist-top, .heist-body:not([hidden]), .heist-crew, .heist-big:not([hidden]), .heist-tip:not([hidden]), .heist-prompt:not([hidden]), .heist-acts:not([hidden]) .heist-act:not(.off), .heist-mark:not([hidden]) span, .heist-board:not([hidden]) .heist-card, .toast")].filter((e) => (e as HTMLElement).offsetParent !== null || e.className === "toast").map((e) => (e as HTMLElement).innerText.replace(/\s*\n+\s*/g, " | ")).filter(Boolean).join("\n"));
      return `${text}\ncapture : ${png}`;
    };
    /** Tourne le regard en douceur, comme une main sur la souris. */
    const turn = (p: Page, dx: number, dy: number, ms: number) =>
      p.evaluate(([x, y, t]) => new Promise<void>((done) => {
        const n = Math.max(1, Math.round(t! / 16));
        let k = 0;
        const id = setInterval(() => {
          (window as any).__heist.turn((-x! * Math.PI) / 180 / n, (y! * Math.PI) / 180 / n);
          if (++k >= n) clearInterval(id), done();
        }, 16);
      }), [dx, dy, ms] as const);
    /** Joue une ligne de gestes. Retourne une erreur de saisie, ou null. */
    const play = async (p: Page, line: string): Promise<string | null> => {
      let budget = 8000;
      const key = (type: "keydown" | "keyup", codes: string[]) => p.evaluate(([t, list]) => (list as string[]).forEach((c) => window.dispatchEvent(new KeyboardEvent(t as string, { code: c }))), [type, codes] as const);
      // Le plan reste ouvert pour la capture ; il se ferme au geste suivant.
      await key("keyup", ["Tab"]);
      for (const step of line.split(";").map((x) => x.trim()).filter(Boolean)) {
        const [what = "", ...args] = step.toLowerCase().split(/\s+/);
        if (what === "souris" || what === "molette") {
          const [dx = 0, dy = 0] = args.map(Number);
          if (!Number.isFinite(dx) || !Number.isFinite(dy)) return `« ${step} » : deux nombres, en degrés ; « souris 40 -5 » regarde à droite et vers le bas.`;
          if (what === "molette") await p.evaluate((d) => void document.querySelector(".heist-stage")!.dispatchEvent(new WheelEvent("wheel", { deltaY: d as number, bubbles: true, cancelable: true })), dx);
          else await turn(p, dx, dy, 120);
          budget -= 120;
          continue;
        }
        if (what === "plan") {
          await key("keydown", ["Tab"]);
          await p.waitForTimeout(200);
          budget -= 200;
          continue;
        }
        const ms = Math.max(30, Math.min(budget, Number(args[0] ?? 120)));
        budget -= ms;
        if (what === "attends") {
          await p.waitForTimeout(ms);
          continue;
        }
        const parts = what.split("+");
        const mouse = parts.filter((k) => k === "clic" || k === "clicdroit").map((k) => (k === "clic" ? "main" : "alt"));
        const codes = parts.filter((k) => k !== "clic" && k !== "clicdroit").map((k) => CODES[k]);
        const press = (down: boolean) => p.evaluate(([list, d]) => (list as string[]).forEach((a) => (window as any).__heist.press(a, d)), [mouse, down] as const);
        if (codes.some((c) => !c)) return `Touche inconnue dans « ${step} ». Connues : ${Object.keys(CODES).join(", ")}, clic, clicdroit, attends, plan.`;
        await key("keydown", codes as string[]);
        await press(true);
        if (args[1]) await turn(p, Number(args[1]), 0, ms);
        else await p.waitForTimeout(ms);
        await press(false);
        await key("keyup", codes as string[]);
      }
      return null;
    };
    // Le temps ne coule que par petits bouts tant que tout le monde n'est pas là : la première manche les attend.
    const here = (p: Page) => p.evaluate(() => !!(window as any).__heist?.local?.()).catch(() => false);
    await host.waitForFunction(() => !!(window as any).__heist?.local?.(), null, { timeout: 60_000 });
    for (let k = 0; k < 60; k++) {
      await paused(true);
      if ((await Promise.all(seats.map((s) => here(s.page)))).every(Boolean)) break;
      await host.waitForTimeout(1500);
      await paused(false);
      await host.waitForTimeout(250);
    }
    await paused(true);
    let busy = false;
    let alone: NodeJS.Timeout | null = null;
    const flush = async (): Promise<void> => {
      if (busy) return;
      busy = true;
      if (alone) clearTimeout(alone);
      alone = null;
      const acting = seats.filter((s) => s.waiting);
      try {
        await paused(false);
        const errors = await Promise.all(acting.map((s) => play(s.page, s.waiting!.line)));
        await paused(true);
        for (const [i, s] of acting.entries()) {
          const text = await look(s);
          s.waiting!.reply(errors[i] ? `${errors[i]}\n${text}` : text);
          s.waiting = null;
        }
      } catch (e) {
        for (const s of acting) (s.waiting?.reply(`erreur du banc : ${(e as Error).message}`), (s.waiting = null));
      }
      busy = false;
    };
    let done: () => void = () => {};
    const over = new Promise<void>((r) => (done = r));
    const http = createServer((req, res) => {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        if (body === "stop") return void (res.end("fini"), done());
        const s = seats.find((x) => x.name === decodeURIComponent((req.url ?? "/").slice(1))) ?? seats[0]!;
        s.waiting = { line: body, reply: (t) => res.end(t) };
        if (seats.every((x) => x.waiting)) void flush();
        else alone ??= setTimeout(() => void flush(), 90_000);
      });
    });
    http.requestTimeout = 0;
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    for (const s of seats) {
      writeFileSync(path(folder(s.name), "session.json"), JSON.stringify({ port: (http.address() as AddressInfo).port, pid: process.pid }));
      await look(s);
    }
    log("prêt");
    await over;
    http.close();
    http.closeAllConnections();
    relay?.close();
  });
  for (const n of names) rmSync(path(folder(n), "session.json"), { force: true });
  process.exit(code);
}

if (mode === "serve") await serve();
else {
  const { port } = JSON.parse(readFileSync(file, "utf8")) as { port: number };
  console.log(await (await fetch(`http://127.0.0.1:${port}/${encodeURIComponent(name)}`, { method: "POST", body: mode === "stop" ? "stop" : rest.join(" ") })).text());
}
