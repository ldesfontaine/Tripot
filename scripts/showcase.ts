#!/usr/bin/env tsx
/*
 * Captures et films du showcase, pris dans Chromium sur la build de production. Les plateaux sont
 * filmés à horloge virtuelle : la cadence du film est celle du jeu, même si le rendu logiciel de
 * cette machine est lent. Usage : pnpm build && pnpm showcase [partie…] (voir PARTS, en bas)
 */
import { mkdirSync, readFileSync } from "node:fs";
import type { Page } from "playwright-core";
import { Act, Drawing, Hz, ITEMS, Item, TILES, type JourDePaie, type MonoFlop } from "../packages/shared/src/index.ts";
import { COASTS, REEFS } from "../apps/client/src/games/monoflop/scene/caledonie-data.ts";
import { BotClient } from "./lib/bot-client.ts";
import { gif } from "./lib/gif.ts";
import { click, createRoom, launchBrowser, ready, start, withTripot } from "./lib/harness.mjs";
import { jourDePaieStep, monoflopStep } from "./lib/robots.ts";
import { openPlateau } from "./lib/plateau.ts";
import { JDP, MONOFLOP, seedTakes, type Hook } from "./lib/takes.ts";
import { stickStage } from "./lib/stick-stage.ts";
import { joueur, writeScene, type Scene } from "./lib/stage.ts";
import { blind, installBlinds, recorder, skip, step } from "./lib/tape.mjs";

const OUT = "docs/showcase";
mkdirSync(OUT, { recursive: true });
const VIEW = { width: 1440, height: 900 };
const NAMES = ["Ana", "Bob", "Cleo", "Dan"];

const friends = (base: string) => Promise.all(NAMES.slice(1).map((n, k) => BotClient.join(joueur(base, k + 1), n, Infinity)));

/** Photos en grand ; `film` : le GIF ; `webm` : le même tour en pleine taille. Une prise par lancement. */
type Prise = "photos" | "film" | "webm";

async function shootBoard<S>(tag: "monoflop" | "jour-de-paie", scene: Scene<S>, extra: (p: Page, shot: (name: string) => Promise<void>) => Promise<void>, only: Prise): Promise<void> {
  const seed = (dir: string) => writeScene(dir, scene);
  const photos = () => withTripot(tag, async ({ browser, base, log }) => {
    const bots = await friends(base);
    const page = await openPlateau(browser, base);
    const shot = async (name: string) => {
      await page.screenshot({ path: `${OUT}/${name}.png` });
      log(name);
    };
    await shot(tag);
    await extra(page, shot);
    for (const b of bots) b.close();
  }, { seed });
  const film = () => withTripot(`${tag}:film`, async ({ browser, base, log }) => {
    const bots = await friends(base);
    const large = only === "webm";
    const page = await openPlateau(browser, base, { viewport: { width: 1120, height: 700 }, scale: large ? 0.8 : 0.6 });
    const FPS = 10;
    // Le GIF passe aussi par le film : il s'enregistre à côté, hors du dépôt.
    const rec = recorder(page, large ? `${OUT}/${tag}.webm` : `e2e-out/${tag}.webm`, { fps: FPS, bitrate: "4M" });
    const kept: Buffer[] = [];
    rec.onFrame = (jpg) => void kept.push(jpg);
    await rec.roll(500);
    // La partie avance au pas de la caméra : un coup (d'Ana, sinon d'un autre) dès que l'écran a fini le précédent.
    for (let k = 0; k < (large ? 17 : 20); k++) {
      const played = await page.evaluate(() => {
        if (document.querySelector(".table")!.getAttribute("aria-busy") === "true") return "occupé";
        // Le bouton principal, sinon le premier choix proposé.
        const b = document.querySelector<HTMLButtonElement>(".actions button.primary:not([disabled]), .actions > .btn:not([disabled])");
        b?.click();
        return b ? "Ana" : null;
      });
      if (played === null) for (const b of bots) b.once();
      if (played !== "occupé") await page.waitForTimeout(200);
      await rec.roll(500);
    }
    await rec.end();
    if (!large) await gif(browser, kept.slice(0, 100), `${OUT}/${tag}.gif`, 520, FPS, tag === "jour-de-paie" ? 2_000_000 : undefined);
    log("film");
    for (const b of bots) b.close();
  }, { seed });
  if (await (only === "photos" ? photos() : film())) throw new Error(`échec : ${tag}`);
}

/** Une animation choisie, filmée à sa vraie cadence, dans son GIF. */
async function clips(game: "monoflop" | "jour-de-paie", list: [take: string, ms: number][]): Promise<void> {
  const FPS = 10;
  const code = await withTripot(`${game}:animations`, async ({ browser, base, log }) => {
    const page = await openPlateau(browser, base, { viewport: { width: 1120, height: 700 }, scale: 0.5 });
    const play = (v: unknown, e: unknown[]) => page.evaluate(([v, e]) => (window as unknown as Hook).__plateau.play(v, e as unknown[]), [v, e] as const);
    const first = await page.evaluate(() => (window as unknown as Hook).__plateau.view());
    for (const [name, ms] of list) {
      const view = structuredClone(first);
      const take = (game === "monoflop" ? MONOFLOP : JDP)[name]!;
      if (take.from) {
        take.from(view as never);
        await play(view, []);
        await skip(page, 4000, 90);
      }
      const events = take.act(view as never);
      await play(view, events);
      const frames: Buffer[] = [];
      const began = Date.now();
      for (let t = 0; t < ms; t += 1000 / FPS) {
        // L'image intermédiaire fait vivre les ressorts, sans être dessinée.
        await page.evaluate(() => void Object.assign(window, { __blind: true }));
        await step(page, 500 / FPS);
        await page.evaluate(() => void Object.assign(window, { __blind: false }));
        await step(page, 500 / FPS);
        frames.push(await page.screenshot({ type: "jpeg", quality: 90 }));
      }
      await gif(browser, frames, `${OUT}/${game}-${name}.gif`, 520, FPS, game === "jour-de-paie" ? 2_000_000 : undefined);
      log(`${name}, ${((Date.now() - began) / frames.length / 1000).toFixed(1)} s par image`);
      if (list.length === 1) break;
      await skip(page, 9000, 90);
      await play(first, []);
      await skip(page, 4000, 90);
    }
  }, { seed: (d) => seedTakes(game, d) });
  if (code) throw new Error(`échec : animations de ${game}`);
}

async function water(): Promise<void> {
  const FPS = 8;
  const code = await withTripot("monoflop:eau", async ({ browser, base, log }) => {
    const page = await openPlateau(browser, base, { viewport: { width: 1120, height: 700 }, scale: 0.65 });
    // Le plateau à sa taille de tous les jours, sans la table autour.
    await page.evaluate(() => document.querySelectorAll<HTMLElement>(".column").forEach((e) => (e.style.visibility = "hidden")));
    const clip = { x: 185, y: 52, width: 800, height: 500 };
    type Sea = { __blind: boolean; __plateau: { board: { clock: number; wake(): void; rig: { shoot(s: object, stiffness: number): void }; at: { clone(): { set(x: number, y: number, z: number): object } } } } };
    // Les dauphins sautent dans la baie de gauche à la fin de la vue normale : la caméra va les voir.
    await page.evaluate(() => void ((window as unknown as Sea).__plateau.board.clock = 51_500));
    await skip(page, 1000, 50);
    const frames: Buffer[] = [];
    for (let k = 0; k < 10 * FPS; k++) {
      await page.evaluate((near) => {
        const w = window as unknown as Sea;
        const { board } = w.__plateau;
        w.__blind = true;
        board.wake();
        if (near) board.rig.shoot({ target: board.at.clone().set(-2.2, 0, 1.1), dist: 7.2, pitch: 0.8, aperture: 0 }, 2.6);
      }, k === 5 * FPS);
      await step(page, 500 / FPS);
      await page.evaluate(() => void ((window as unknown as Sea).__blind = false));
      await step(page, 500 / FPS);
      frames.push(await page.screenshot({ type: "jpeg", quality: 92, clip }));
    }
    await gif(browser, frames, `${OUT}/monoflop-eau.gif`, 520, FPS);
    log("eau");
  }, { seed: (d) => seedTakes("monoflop", d) });
  if (code) throw new Error("échec : mer de MonoFlop");
}

const isLand = (i: number) => TILES[i]!.kind === "land";

/** Le pire cas de lecture : six joueurs, presque tout construit, des biens en gage, petit écran ; puis l'île vue de dessus. */
async function crowded(): Promise<void> {
  const scene: Scene<MonoFlop.MState> = {
    game: "monoflop", names: [...NAMES, "Eva", "Fred"], seed: 7, settings: { idleSec: 0 }, step: monoflopStep,
    until: (s) => s.round >= 20 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll",
    prep: (s) => s.tiles.forEach((t, i) => {
      if (TILES[i]!.price === undefined) return;
      t.pledged = i % 11 === 0 || i === 13;
      t.owner = s.players[(i * 7) % s.players.length]!.id;
      t.level = isLand(i) && !t.pledged ? 1 + (i % 5) : 0;
    }),
  };
  const code = await withTripot("monoflop:bâti", async ({ browser, base, log }) => {
    const small = await openPlateau(browser, base, { viewport: { width: 1366, height: 768 } });
    await small.screenshot({ path: `${OUT}/monoflop-construit.png` });
    await small.setViewportSize(VIEW);
    await skip(small, 1500, 90);
    // Un glisser vers le bas redresse la caméra jusqu'à la vue de dessus.
    await small.mouse.move(700, 430);
    await small.mouse.down();
    await small.mouse.move(700, 450);
    await small.mouse.move(700, 580);
    await small.mouse.up();
    await skip(small, 5000, 90);
    await step(small, 60);
    await step(small, 60);
    await small.screenshot({ path: `${OUT}/monoflop-dessus.png` });
    log("plateau construit, vue de dessus");
  }, { seed: (dir) => writeScene(dir, scene) });
  if (code) throw new Error("échec : plateau construit");
}

/** Deux planches : l'île à côté de la vraie carte, et La Brousse avant et après. */
async function compare(): Promise<void> {
  const path = (r: readonly number[]) => Array.from({ length: r.length / 2 }, (_, i) => `${i ? "L" : "M"}${(r[i * 2]! / 10).toFixed(1)} ${(-r[i * 2 + 1]! / 10).toFixed(1)}`).join("");
  const offset: Record<string, [number, number]> = { "Grande Terre": [-62, 48], "Île des Pins": [8, 16], Bélep: [10, 4] };
  const label = (name: string, r: readonly number[]) => {
    const mean = (k: number, sign: number) => r.reduce((a, v, i) => (i % 2 === k ? a + (sign * v) / 10 : a), 0) / (r.length / 2);
    const [dx, dy] = offset[name] ?? [16, -14];
    return name === "Île Ouen" ? "" : `<text x="${mean(0, 1) + dx}" y="${mean(1, -1) + dy}">${name}</text>`;
  };
  const map = `<svg viewBox="-215 -205 520 405" width="620" height="482"><g fill="#d9c9a8" stroke="#5b4a3c" stroke-width=".8">${COASTS.map((c) => `<path d="${path(c.ring)}Z"/>`).join("")}</g><g fill="none" stroke="#8c9cff" stroke-width="1.1">${REEFS.map((r) => `<path d="${path(r)}"/>`).join("")}</g><g fill="#fbf1de" font-size="11">${COASTS.map((c) => label(c.name, c.ring)).join("")}</g></svg>`;
  const crop = (file: string, w: number, h: number, zoom: number, x: number, y: number) => `<div style="width:${w}px;height:${h}px;overflow:hidden;position:relative"><img style="position:absolute;width:${1440 * zoom}px;left:${-x * zoom}px;top:${-y * zoom}px" src="data:image/png;base64,${readFileSync(`${OUT}/${file}.png`).toString("base64")}"></div>`;
  const sheet = (cells: [string, string][]) => `<body style="margin:0"><main style="padding:14px;width:max-content;background:#1b1420;color:#fbf1de;font:16px 'DM Sans',sans-serif;display:flex;gap:14px">${cells.map(([t, c]) => `<div><p style="margin:0 0 10px">${t}</p>${c}</div>`).join("")}`;
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  for (const [name, html] of [
    ["monoflop-carte", sheet([["Carte réelle : côtes et récifs de Natural Earth", map], ["Le plateau vu de dessus", crop("monoflop-dessus", 860, 482, 1.05, 330, 170)]])],
    ["monoflop-quartier", sheet([["La Brousse avant (0.7.1)", crop("monoflop-plateau-avant", 640, 800, 2, 215, 330)], ["La Brousse après (0.7.2)", crop("monoflop", 640, 800, 2, 215, 330)]])],
  ] as const) {
    await page.setContent(html);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete));
    await page.locator("main").screenshot({ path: `${OUT}/${name}.png` });
  }
  await browser.close();
}

const monoflop = (only: Prise) =>
  shootBoard<MonoFlop.MState>(
      "monoflop",
      { game: "monoflop", names: NAMES, seed: 7, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 16 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" && !s.players[s.turn]!.held },
      async (page, shot) => {
        await page.locator(".seat .chip").nth(1).dispatchEvent("click");
        await skip(page, 400, 90);
        await step(page, 60);
        await shot("monoflop-dossier");
        // La fiche d'un terrain, ouverte depuis ce dossier.
        await page.locator(".seat.pinned .estate").first().dispatchEvent("click");
        await skip(page, 900, 90);
        await step(page, 60);
        await step(page, 60);
        await shot("monoflop-fiche");
        await page.keyboard.press("Escape");
        await page.locator(".actions .primary").dispatchEvent("click");
        await page.waitForTimeout(250);
        await skip(page, 2300, 50);
        await step(page, 45);
        await shot("monoflop-des");
        await skip(page, 1900, 50);
        await step(page, 45);
        await shot("monoflop-pion");
      },
      only,
    );

const jourDePaie = (only: Prise) =>
  shootBoard<JourDePaie.JState>(
      "jour-de-paie",
      { game: "jour-de-paie", names: NAMES, seed: 7, settings: { idleSec: 0 }, step: jourDePaieStep, until: (s) => s.month >= 2 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" && s.players[s.turn]!.pos >= 8, prep: (s) => void (s.pot = 900) },
      async (page, shot) => {
        await page.locator(".seat.me .chip").dispatchEvent("click");
        await skip(page, 400, 90);
        await step(page, 60);
        await shot("jour-de-paie-dossier");
      },
      only,
    );

/** Un GIF par lancement : chacun tient en quelques minutes, même sans carte graphique. */
const clipParts = (game: "monoflop" | "jour-de-paie", takes: Record<string, number>): Record<string, () => Promise<void>> =>
  Object.fromEntries(Object.entries(takes).map(([name, ms]) => [`${game}-${name}`, () => clips(game, [[name, ms]])]));

const PARTS: Record<string, () => Promise<void>> = {
  /** La porte (connexion, invitation), « mon compte » et l'administration des comptes. */
  async porte() {
    const code = await withTripot("porte", async ({ browser, join, invite, hostLink, base, log }) => {
      const a = await join("Lucio", hostLink, { viewport: VIEW });
      for (const n of ["Bob", "Cleo"]) await join(n, base, { query: "fast" });
      const door = await (await browser.newContext({ viewport: VIEW })).newPage();
      const shot = async (page: Page, name: string) => {
        await page.waitForFunction(() => [...document.images].every((i) => i.complete));
        await page.waitForTimeout(1200);
        await page.screenshot({ path: `${OUT}/${name}.png` });
        log(name);
      };
      await door.goto(`${base}/`);
      await door.fill("#pseudo", "Bob");
      await shot(door, "porte");
      await door.goto(await invite("Dan"));
      await door.locator("text=On t'attendait").waitFor();
      await door.fill("#mot-de-passe", "un mot de passe");
      await shot(door, "porte-invitation");
      await click(a, ".bar-btn:has-text('Lucio')");
      await shot(a, "compte");
      await click(a, ".account header button");
      await click(a, ".bar-btn:has-text('Administration')");
      await a.fill(".admin form input", "Eve");
      await a.keyboard.press("Enter");
      await a.locator(".modal-card .btn.danger", { hasText: "Créer le lien" }).click();
      await a.locator(".admin-link input").waitFor();
      await shot(a, "comptes-admin");
    });
    if (code) throw new Error("échec : porte");
  },

  async lobby() {
    const code = await withTripot("lobby", async ({ join, hostLink, log }) => {
      const a = await join("Ana", hostLink, { viewport: VIEW, before: installBlinds });
      await a.waitForFunction(() => [...document.images].every((i) => i.complete));
      await a.waitForTimeout(900);
      await a.screenshot({ path: `${OUT}/lobby.png` });
      const link = await createRoom(a, "monoflop", "Chez Ana");
      const b = await join("Bob", link, { query: "fast" });
      const c = await join("Cleo", link, { query: "fast" });
      for (const g of [b, c]) await ready(g);
      await click(b, ".chat-toggle");
      await b.fill(".chat-panel input", "Le perdant fait la vaisselle");
      await b.keyboard.press("Enter");
      await click(a, ".chat-toggle");
      await a.waitForTimeout(900);
      await a.screenshot({ path: `${OUT}/salle.png` });
      await click(a, ".chat-toggle");
      // Sans carte graphique, une image du plateau prend des secondes et bloque la page : passé les portraits
      // des joueurs, on installe tout sans dessiner, puis on dessine quelques images, et on garde la dernière le temps de la photo.
      await a.evaluate(() => localStorage.setItem("tripot.qualite", "haute"));
      await start(a);
      // Attente par minuterie : celle de Playwright compte les images, qui manquent justement ici.
      const there = (sel: string) => a.waitForFunction((q) => !!document.querySelector(q), sel, { polling: 200, timeout: 60_000 });
      await there(".seat:nth-child(3) .face canvas");
      await blind(a, true);
      await click(a, ".bar-btn:has-text('Administration')");
      await there(".admin-rooms li");
      await a.waitForTimeout(5000);
      await blind(a, false);
      for (let k = 0; k < 4; k++) await a.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50))));
      await blind(a, true);
      await a.waitForTimeout(500);
      await a.screenshot({ path: `${OUT}/admin.png` });
      log("lobby, salle, administration");
    });
    if (code) throw new Error("échec : lobby");
  },

  monoflop: () => monoflop("photos"),
  "monoflop-film": () => monoflop("film"),
  "monoflop-webm": () => monoflop("webm"),
  "monoflop-bati": crowded,

  /** Les animations refaites, une par une. */
  /** La mer à vitesse réelle : cinq secondes à la vue normale, puis la caméra s'approche. */
  "monoflop-eau": water,
  ...clipParts("monoflop", { achat: 4600, hotel: 3400, victoire: 5200, coutume: 4600 }),
  ...clipParts("jour-de-paie", { mois: 2200, courrier: 4600, loterie: 6400, heure: 3800, victoire: 5200 }),

  /** Les deux planches comparées, à partir des captures déjà prises. */
  planches: compare,

  "jour-de-paie": () => jourDePaie("photos"),
  "jour-de-paie-film": () => jourDePaie("film"),
  "jour-de-paie-webm": () => jourDePaie("webm"),

  /** Une scène par arène : la vraie simulation, filmée à horloge virtuelle, avec un événement choisi. `thestick:train` n'en fait qu'une. */
  async thestick() {
    const dice = (seed: number) => {
      let a = seed * 7919 + 3;
      return (n: number) => (a = (a * 48271) % 2147483647) % n;
    };
    // Une scène par lieu, une pour les objets, une pour les événements : des robots, des manches qui s'enchaînent.
    // `seed` retrouve toujours le même combat ; `cues` : à quel tick, quel événement.
    const all: { name: string; arena: string; seed: number; seats?: number; ticks?: number; cues?: [number, number][]; gifts?: number[] }[] = [
      ...["tour", "couloir", "pont", "colline", "balance", "moitie"].map((f, k) => ({ name: f, arena: new Drawing(dice(k * 31 + 5), 4, f).take(), seed: 11 + k })),
      { name: "terrains", arena: "", seed: 3, ticks: 840 },
      { name: "objets", arena: new Drawing(dice(8), 4, "bloc").take(), seed: 12, ticks: 560, gifts: [Item.Canon, Item.Grappin, Item.Boomerang, Item.Poisson, Item.Bombe, Item.Gant, Item.Pogo, Item.Epee, Item.Arc, Item.Parapluie, Item.Poele, Item.Chapeau] },
      { name: "evenements", arena: new Drawing(dice(21), 4, "pont").take(), seed: 13, ticks: 660, cues: [[4, Hz.Traverse], [180, Hz.Noir], [360, Hz.Rebond], [510, Hz.Averse]] },
    ];
    // Le tour des terrains : un autre toutes les deux secondes, tirés comme en vrai.
    const tour = new Drawing(dice(2026), 4);
    const chosen = process.argv.slice(2).filter((x) => x.startsWith("thestick:")).map((x) => x.slice(9));
    const scenes = chosen.length ? all.filter((x) => chosen.includes(x.name)) : all;
    const browser = await launchBrowser();
    const shoot = async (sc: (typeof scenes)[number]) => {
      const long = !!(sc.cues || sc.gifts);
      const s = await stickStage(browser, sc.arena || tour.take(), NAMES.slice(0, sc.seats ?? 4), { width: 1280, height: 720, seed: sc.seed, rounds: 9, settings: { events: "aucun", items: !sc.gifts, lives: long ? 9 : 1 } });
      s.page.setDefaultTimeout(120_000);
      await s.page.evaluate(() => document.querySelectorAll<HTMLElement>(".stick-keys, .stick-hint").forEach((e) => (e.style.display = "none")));
      await s.play(30);
      const frames: Buffer[] = [];
      let given = 0;
      for (let t = 0; t < (sc.ticks ?? 350); t += 4) {
        for (const [at, kind] of sc.cues ?? []) if (t >= at && t < at + 4) s.hazard(kind, 4321);
        if (sc.gifts && t % 44 === 0) {
          const f = s.world.fighters.find((x) => !x.item && x.act !== Act.Dead);
          const item = sc.gifts[given % sc.gifts.length]!;
          if (f) (given++, Object.assign(f, { item, uses: ITEMS[item]!.uses }));
        }
        if (!sc.arena && t && t % 120 === 0) await s.move(tour.take());
        await s.play(4);
        frames.push(await s.page.screenshot({ type: "jpeg", quality: 90, clip: { x: 0, y: 53, width: 1280, height: 667 } }));
      }
      await s.page.screenshot({ path: `${OUT}/thestick-${sc.name}.png`, clip: { x: 0, y: 53, width: 1280, height: 667 } });
      await gif(browser, frames, `${OUT}/thestick-${sc.name}.gif`, 540, 15);
      await s.close();
      console.log(`[thestick] ${sc.name}`);
    };
    for (let k = 0; k < scenes.length; k += 2) await Promise.all(scenes.slice(k, k + 2).map(shoot));
    await browser.close();
  },
};

const wanted = process.argv.slice(2);
for (const [name, run] of Object.entries(PARTS)) if (!wanted.length || wanted.some((w) => w.split(":")[0] === name)) await run();
process.exit(0);
