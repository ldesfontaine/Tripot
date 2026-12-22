#!/usr/bin/env tsx
/*
 * Planches d'animation : rejoue un événement dans la vraie page, à horloge virtuelle, et range ses images
 * dans une planche (une vignette toutes les `pas` millisecondes). Sert à juger chaque animation à l'œil.
 * Usage : pnpm build && tsx scripts/planches.ts <monoflop|jour-de-paie> [noms…] [--root=dossier] [--qualite=haute]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import type { Browser, Page } from "playwright-core";
import { CAMP, TILES, type JEvent, type JView, type JourDePaie, type MEvent, type MView, type MonoFlop } from "../packages/shared/src/index.ts";
import { withTripot } from "./lib/harness.mjs";
import { openPlateau } from "./lib/plateau.ts";
import { jourDePaieStep, monoflopStep } from "./lib/robots.ts";
import { writeScene } from "./lib/stage.ts";
import { blind, skip, step } from "./lib/tape.mjs";

interface Take<V, E> {
  /** Durée filmée et pas entre deux vignettes (ms). */
  ms: number;
  every: number;
  /** Modifie la vue et rend les événements à jouer. */
  act: (v: V) => E[];
}

const me = <P extends { name: string }>(v: { players: P[] }): P => v.players.find((p) => p.name === "Ana")!;
const free = (v: MView) => v.tiles.findIndex((t, i) => t.owner === null && TILES[i]!.kind === "land");
const landOf = (v: MView, k: number, level: (n: number) => boolean) => v.tiles.findIndex((t, i) => t.owner === v.players[k]!.id && TILES[i]!.kind === "land" && level(t.level) && !t.pledged);

const MONOFLOP: Record<string, Take<MView, MEvent>> = {
  repos: { ms: 100, every: 100, act: () => [] },
  des: { ms: 3600, every: 150, act: (v) => [{ e: "dice", p: v.players[1]!.id, d: [3, 5], why: "move" }] },
  pas: { ms: 4200, every: 140, act: (v) => ((me(v).pos = (me(v).pos + 7) % 38), [{ e: "move", p: me(v).id, from: (me(v).pos + 31) % 38, to: me(v).pos, steps: 7 }]) },
  vol: { ms: 3000, every: 150, act: (v) => { const p = me(v); const from = p.pos; p.pos = 0; return [{ e: "move", p: p.id, from, to: 0, steps: 0 }]; } },
  achat: { ms: 4400, every: 185, act: (v) => { const i = free(v); v.tiles[i]!.owner = me(v).id; return [{ e: "pay", from: me(v).id, to: null, amount: 1200, why: "achat" }, { e: "buy", p: me(v).id, tile: i, price: 1200 }]; } },
  chantier: { ms: 3000, every: 125, act: (v) => { const i = landOf(v, v.turn, (l) => l < 3); const t = v.tiles[i]!; t.level += 1; return [{ e: "build", p: t.owner!, tile: i, level: t.level }]; } },
  hotel: { ms: 3000, every: 125, act: (v) => { const i = landOf(v, v.turn, (l) => l < 4); const t = v.tiles[i]!; t.level = 4; return [{ e: "build", p: t.owner!, tile: i, level: 4 }]; } },
  vente: { ms: 3000, every: 170, act: (v) => { const i = v.tiles.findIndex((t) => t.level > 0); const t = v.tiles[i]!; t.level -= 1; return [{ e: "sell", p: t.owner!, tile: i, level: t.level }]; } },
  loyer: { ms: 2400, every: 120, act: (v) => ((me(v).cash -= 2400), (v.players[2]!.cash += 2400), [{ e: "pay", from: me(v).id, to: v.players[2]!.id, amount: 2400, why: "loyer" }]) },
  cagnotte: { ms: 2400, every: 120, act: (v) => ((v.pot += 3000), [{ e: "pay", from: me(v).id, to: null, amount: 3000, why: "taxe", pot: true }]) },
  carte: { ms: 8000, every: 340, act: (v) => [{ e: "card", p: me(v).id, deck: "event", card: 1 }] },
  prison: { ms: 3600, every: 150, act: (v) => { const p = me(v); const from = p.pos; Object.assign(p, { pos: CAMP, held: true }); return [{ e: "move", p: p.id, from, to: CAMP, steps: 0 }, { e: "camp", p: p.id }]; } },
  faillite: { ms: 5000, every: 210, act: (v) => { const p = v.players[1]!; const tiles = v.tiles.flatMap((t, i) => (t.owner === p.id ? [i] : [])); for (const i of tiles) Object.assign(v.tiles[i]!, { owner: null, level: 0, pledged: false }); p.bankrupt = true; return [{ e: "bankrupt", p: p.id, to: null, tiles: [], freed: tiles }]; } },
  encheres: { ms: 8000, every: 340, act: (v) => { const i = free(v); v.tiles[i]!.owner = v.players[2]!.id; return [{ e: "auction", tile: i }, { e: "bid", p: v.players[1]!.id, amount: 400 }, { e: "bid", p: v.players[2]!.id, amount: 600 }, { e: "sold", tile: i, p: v.players[2]!.id, amount: 600 }]; } },
  echange: { ms: 4200, every: 180, act: (v) => { const a = me(v); const b = v.players.find((p) => p !== a); const x = landOf(v, v.players.indexOf(a), () => true); const y = landOf(v, v.players.indexOf(b!), () => true); v.tiles[x]!.owner = b!.id; v.tiles[y]!.owner = a!.id; return [{ e: "pay", from: a!.id, to: b!.id, amount: 900, why: "échange" }, { e: "trade", trade: { id: 1, from: a!.id, to: b!.id, give: { cash: 900, tiles: [x], exits: 0 }, get: { cash: 0, tiles: [y], exits: 0 } }, how: "accepted" }]; } },
  gage: { ms: 2800, every: 160, act: (v) => { const i = landOf(v, v.turn, () => true); Object.assign(v.tiles[i]!, { pledged: true, level: 0 }); return [{ e: "pledge", p: me(v).id, tile: i, on: true }]; } },
  tour: { ms: 1600, every: 100, act: (v) => ((v.turn = (v.turn + 1) % v.players.length), [{ e: "turn", p: v.players[v.turn]!.id, round: v.round }]) },
  victoire: { ms: 7200, every: 300, act: (v) => ((v.ended = { winner: v.players[2]!.id, ranking: v.players.map((p) => p.id), reason: "rounds" } as MView["ended"]), (v.stage = { k: "ended" }), [{ e: "end", winner: v.players[2]!.id, reason: "rounds" }]) },
};

const JDP: Record<string, Take<JView, JEvent>> = {
  repos: { ms: 100, every: 100, act: () => [] },
  de: { ms: 3400, every: 150, act: (v) => [{ e: "dice", p: v.players[1]!.id, d: [5], why: "déplacement" }] },
  pas: { ms: 3400, every: 120, act: (v) => { const p = me(v); const from = p.pos; p.pos = Math.min(31, from + 6); return [{ e: "move", p: p.id, from, to: p.pos }]; } },
  retour: { ms: 3000, every: 150, act: (v) => { const p = me(v); const from = p.pos; p.pos = 0; p.month += 1; return [{ e: "move", p: p.id, from, to: 0 }]; } },
  courrier: { ms: 7600, every: 320, act: (v) => [{ e: "card", p: me(v).id, deck: "courrier", title: "Électricité", text: "Le radiateur a tourné tout l'hiver.", rule: "Facture : 120" }] },
  facture: { ms: 2000, every: 100, act: (v) => [{ e: "bill", p: me(v).id, card: 0 }] },
  affaire: { ms: 2200, every: 120, act: (v) => ((me(v).cash += 400), [{ e: "deal", p: me(v).id, card: 0, price: 400, sold: true }]) },
  paie: { ms: 6400, every: 270, act: (v) => ((me(v).cash += 2000), [{ e: "payday", p: me(v).id, salary: 2000, bills: 300, interest: 0, month: v.month }]) },
  mois: { ms: 4600, every: 160, act: (v) => { v.month += 1; for (const p of v.players) Object.assign(p, { month: v.month, pos: 0 }); return [{ e: "month", month: v.month, first: v.players[1]!.id }]; } },
  tous: { ms: 2400, every: 120, act: (v) => [{ e: "pays", list: v.players.filter((p) => p !== me(v)).map((p) => ({ from: p.id, to: me(v).id, amount: 60 })), why: "cadeau" }] },
  cagnotte: { ms: 2400, every: 120, act: (v) => ((v.pot += 160), [{ e: "pay", from: me(v).id, to: null, amount: 160, why: "amende", pot: true }]) },
  vote: { ms: 4000, every: 200, act: (v) => [{ e: "vote", title: "Qui offre l'apéro ?", winner: v.players[1]!.id, tally: { [v.players[1]!.id]: 3, [me(v).id]: 1 } }] },
  tour: { ms: 1600, every: 100, act: (v) => ((v.turn = (v.turn + 1) % v.players.length), [{ e: "turn", p: v.players[v.turn]!.id }]) },
  victoire: { ms: 7200, every: 300, act: (v) => ((v.ended = { winner: me(v).id, ranking: v.players.map((p) => p.id), scores: {} } as JView["ended"]), [{ e: "end", winner: me(v).id }]) },
};

type Hook = { __plateau: { view(): unknown; play(v: unknown, e: unknown[]): void } };

async function sheet(browser: Browser, frames: { t: number; jpg: Buffer }[], file: string, w: number): Promise<void> {
  const p = await browser.newPage({ viewport: { width: (w + 4) * Math.min(6, frames.length) + 4, height: 700 } });
  await p.setContent(`<body style="margin:0;background:#1b1420;display:grid;grid-template-columns:repeat(${Math.min(6, frames.length)},${w}px);gap:4px;padding:4px;width:max-content;font:12px sans-serif;color:#fff">${frames.map((f) => `<div style="position:relative"><img width="${w}" src="data:image/jpeg;base64,${f.jpg.toString("base64")}"><b style="position:absolute;left:4px;top:2px;text-shadow:0 0 3px #000">${f.t}</b></div>`).join("")}`);
  await p.waitForFunction(() => [...document.images].every((i) => i.complete));
  await p.screenshot({ path: file, fullPage: true, type: "jpeg", quality: 82 });
  await p.close();
}

async function film<V, E>(browser: Browser, page: Page, name: string, take: Take<V, E>, dir: string, width: number): Promise<void> {
  const view = (await page.evaluate(() => (window as unknown as Hook).__plateau.view())) as V;
  // Le premier rôle revient au joueur local : ses traits de crayon, ses comptes.
  const events = take.act(view);
  await page.evaluate(([v, e]) => (window as unknown as Hook).__plateau.play(v, e as unknown[]), [view, events] as const);
  const frames: { t: number; jpg: Buffer }[] = [];
  for (let t = 0; t < take.ms; t += take.every) {
    // Les animations vivent au rythme d'un écran lent, la vignette est prise au bout du pas.
    const n = Math.max(1, Math.round(take.every / 34));
    await blind(page, true);
    for (let k = 1; k < n; k++) await step(page, take.every / n);
    await blind(page, false);
    await step(page, take.every / n);
    frames.push({ t: t + take.every, jpg: await page.screenshot({ type: "jpeg", quality: 88 }) });
  }
  if (frames.length === 1) writeFileSync(`${dir}/${name}.jpg`, frames[0]!.jpg);
  else await sheet(browser, frames, `${dir}/${name}.jpg`, width);
}

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => a.slice(2).split("=") as [string, string]));
const [game = "monoflop", ...names] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const takes = (game === "monoflop" ? MONOFLOP : JDP) as Record<string, Take<unknown, unknown>>;
const NAMES = ["Ana", "Bob", "Cleo", "Dan"];
const seed = (d: string) =>
  game === "monoflop"
    ? writeScene<MonoFlop.MState>(d, { game: "monoflop", names: NAMES, seed: 7, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 14 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" && !s.players[s.turn]!.held })
    : writeScene<JourDePaie.JState>(d, { game: "jour-de-paie", names: NAMES, seed: 7, settings: { idleSec: 0 }, step: jourDePaieStep, until: (s) => s.month >= 2 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" && s.players[s.turn]!.pos >= 8, prep: (s) => void (s.pot = 90) });
const dir = flags.out ?? `e2e-out/planches/${game}`;
mkdirSync(dir, { recursive: true });
const code = await withTripot("planches", async ({ browser, base, log }) => {
  const viewport = { width: Number(flags.large ?? 1120), height: Number(flags.haut ?? 700) };
  const page = await openPlateau(browser, base, { viewport, scale: Number(flags.echelle ?? 0.5), query: "debug", faceless: true, prefs: { "tripot.qualite": flags.qualite ?? "basse", "tripot.anim": flags.anim ?? "normale" } });
  const start = await page.evaluate(() => (window as unknown as Hook).__plateau.view());
  for (const name of names.length ? names : Object.keys(takes)) {
    const t0 = Date.now();
    await film(browser, page, name, takes[name]!, dir, Number(flags.vignette ?? 320));
    // Retour à la position de départ : une vue sans événement s'applique d'un coup.
    await skip(page, 9000, 90);
    await page.evaluate((v) => (window as unknown as Hook).__plateau.play(v, []), start);
    await skip(page, 4000, 90);
    log(name, `${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
}, { seed, ...(flags.root ? { root: flags.root } : {}) });
process.exit(code);
