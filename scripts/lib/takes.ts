/*
 * Événements de plateau à rejouer dans la vraie page, un par animation : ils partent de la vue affichée, la
 * modifient et rendent ce qu'il faut raconter. Servent aux planches (`pnpm planches`) et au showcase.
 */
import { CAMP, JourDePaie, MAIL, TILES, netWorth, regionTiles, type JEvent, type JView, type MEvent, type MView, type MonoFlop } from "../../packages/shared/src/index.ts";
import { jourDePaieStep, monoflopStep } from "./robots.ts";
import { writeScene } from "./stage.ts";

export interface Take<V, E> {
  /** Durée filmée et pas entre deux vignettes (ms). */
  ms: number;
  every: number;
  /** Ce qui doit être vrai avant la scène : posé d'un coup, sans animation. */
  from?: (v: V) => void;
  /** Modifie la vue et rend les événements à jouer. */
  act: (v: V) => E[];
}

const me = <P extends { name: string }>(v: { players: P[] }): P => v.players.find((p) => p.name === "Ana")!;
const free = (v: MView) => v.tiles.findIndex((t, i) => t.owner === null && TILES[i]!.kind === "land");
const landOf = (v: MView, k: number, level: (n: number) => boolean) => v.tiles.findIndex((t, i) => t.owner === v.players[k]!.id && TILES[i]!.kind === "land" && level(t.level) && !t.pledged);

/** Une région entière d'Ana : là seulement on bâtit. */
const mine = (v: MView) => TILES.filter((t) => t.kind === "land" && regionTiles(t.region!).every((i) => v.tiles[i]!.owner === me(v).id && !v.tiles[i]!.pledged)).map((t) => t.i);
const raise = (v: MView, level: number) => mine(v).forEach((i) => (v.tiles[i]!.level = level));

const gather = (v: MView, n: number): MEvent[] => {
  const to = v.tiles.findIndex((t, i) => t.level > 0 && i > 25);
  const p = me(v);
  for (const o of v.players.filter((x) => x !== p).slice(0, n - 1)) o.pos = to;
  p.pos = to;
  return [{ e: "move", p: p.id, from: to - 1, to, steps: 1 }];
};

export const MONOFLOP: Record<string, Take<MView, MEvent>> = {
  repos: { ms: 100, every: 100, act: () => [] },
  // La mer au repos, sur trente secondes.
  eau: { ms: 30000, every: 5000, act: () => [] },
  // Le pion vu de près, posé, à la distance où la caméra le suit.
  pres: { ms: 2600, every: 2600, act: (v) => ((me(v).pos = (me(v).pos + 3) % 38), [{ e: "move", p: me(v).id, from: (me(v).pos + 35) % 38, to: me(v).pos, steps: 3 }]) },
  // Les six couleurs, chacune sur un sol différent.
  six: { ms: 2900, every: 2900, act: (v) => (v.players.forEach((p, k) => (p.pos = [2, 9, 13, 21, 28, 33][k]!)), [{ e: "turn", p: me(v).id, round: v.round }]) },
  // Deux, puis quatre pions sur un même terrain bâti : le nom, le propriétaire et la maison restent lisibles.
  deux: { ms: 2900, every: 2900, act: (v) => gather(v, 2) },
  quatre: { ms: 2900, every: 2900, act: (v) => gather(v, 4) },
  des: { ms: 3600, every: 150, act: (v) => [{ e: "dice", p: v.players[1]!.id, d: [3, 5], why: "move" }] },
  pas: { ms: 4200, every: 140, act: (v) => ((me(v).pos = (me(v).pos + 7) % 38), [{ e: "move", p: me(v).id, from: (me(v).pos + 31) % 38, to: me(v).pos, steps: 7 }]) },
  vol: { ms: 3000, every: 150, act: (v) => { const p = me(v); const from = p.pos; p.pos = 0; return [{ e: "move", p: p.id, from, to: 0, steps: 0 }]; } },
  achat: { ms: 4400, every: 185, act: (v) => { const i = free(v); const price = TILES[i]!.price!; v.tiles[i]!.owner = me(v).id; me(v).cash -= price; return [{ e: "pay", from: me(v).id, to: null, amount: price, why: "achat" }, { e: "buy", p: me(v).id, tile: i, price }]; } },
  chantier: { ms: 3000, every: 125, from: (v) => raise(v, 1), act: (v) => { const i = mine(v)[0]!; v.tiles[i]!.level = 2; return [{ e: "build", p: me(v).id, tile: i, level: 2 }]; } },
  hotel: { ms: 3000, every: 125, from: (v) => raise(v, 4), act: (v) => { const i = mine(v)[0]!; v.tiles[i]!.level = 5; return [{ e: "build", p: me(v).id, tile: i, level: 5 }]; } },
  vente: { ms: 3000, every: 170, act: (v) => { const i = v.tiles.findIndex((t) => t.level > 0); const t = v.tiles[i]!; t.level -= 1; return [{ e: "sell", p: t.owner!, tile: i, level: t.level }]; } },
  loyer: { ms: 2400, every: 120, act: (v) => ((me(v).cash -= 2400), (v.players[2]!.cash += 2400), [{ e: "pay", from: me(v).id, to: v.players[2]!.id, amount: 2400, why: "loyer" }]) },
  cagnotte: { ms: 2400, every: 120, act: (v) => ((v.pot += 3000), [{ e: "pay", from: me(v).id, to: null, amount: 3000, why: "taxe", pot: true }]) },
  carte: { ms: 8000, every: 340, act: (v) => [{ e: "card", p: me(v).id, deck: "event", card: 1 }] },
  coutume: { ms: 8000, every: 340, act: (v) => [{ e: "card", p: me(v).id, deck: "custom", card: 13 }] },
  prison: { ms: 3600, every: 150, act: (v) => { const p = me(v); const from = p.pos; Object.assign(p, { pos: CAMP, held: true }); return [{ e: "move", p: p.id, from, to: CAMP, steps: 0 }, { e: "camp", p: p.id }]; } },
  faillite: { ms: 5000, every: 210, act: (v) => { const p = v.players[1]!; const tiles = v.tiles.flatMap((t, i) => (t.owner === p.id ? [i] : [])); for (const i of tiles) Object.assign(v.tiles[i]!, { owner: null, level: 0, pledged: false }); p.bankrupt = true; return [{ e: "bankrupt", p: p.id, to: null, tiles: [], freed: tiles }]; } },
  encheres: { ms: 8000, every: 340, act: (v) => { const i = free(v); v.tiles[i]!.owner = v.players[2]!.id; return [{ e: "auction", tile: i, lot: "land" }, { e: "bid", p: v.players[1]!.id, amount: 400 }, { e: "bid", p: v.players[2]!.id, amount: 600 }, { e: "sold", tile: i, lot: "land", p: v.players[2]!.id, amount: 600 }]; } },
  echange: { ms: 4200, every: 180, act: (v) => { const a = me(v); const b = v.players.find((p) => p !== a); const x = landOf(v, v.players.indexOf(a), () => true); const y = landOf(v, v.players.indexOf(b!), () => true); v.tiles[x]!.owner = b!.id; v.tiles[y]!.owner = a!.id; return [{ e: "pay", from: a!.id, to: b!.id, amount: 900, why: "échange" }, { e: "trade", trade: { id: 1, from: a!.id, to: b!.id, give: { cash: 900, tiles: [x], exits: 0 }, get: { cash: 0, tiles: [y], exits: 0 } }, how: "accepted" }]; } },
  gage: { ms: 2800, every: 160, act: (v) => { const i = landOf(v, v.turn, () => true); Object.assign(v.tiles[i]!, { pledged: true, level: 0 }); return [{ e: "pledge", p: me(v).id, tile: i, on: true }]; } },
  tour: { ms: 1600, every: 100, act: (v) => ((v.turn = (v.turn + 1) % v.players.length), [{ e: "turn", p: v.players[v.turn]!.id, round: v.round }]) },
  victoire: { ms: 7200, every: 300, from: (v) => void (v.round = v.settings.maxRounds), act: (v) => { const ranking = [...v.players].sort((a, b) => netWorth(v, b) - netWorth(v, a)).map((p) => p.id); v.ended = { winner: ranking[0]!, ranking, reason: "rounds" }; v.stage = { k: "ended" }; return [{ e: "end", winner: ranking[0]!, reason: "rounds" }]; } },
};

export const JDP: Record<string, Take<JView, JEvent>> = {
  six: { ms: 2900, every: 2900, act: (v) => (v.players.forEach((p, k) => (p.pos = [7, 9, 17, 19, 21, 24][k]!)), [{ e: "turn", p: me(v).id }]) },
  repos: { ms: 100, every: 100, act: () => [] },
  pres: { ms: 1700, every: 1700, act: (v) => { const p = me(v); const from = p.pos; p.pos = from + 3; return [{ e: "move", p: p.id, from, to: p.pos }]; } },
  de: { ms: 3400, every: 150, act: (v) => [{ e: "dice", p: v.players[1]!.id, d: 5 }] },
  pas: { ms: 3400, every: 120, act: (v) => { const p = me(v); const from = p.pos; p.pos = Math.min(31, from + 6); return [{ e: "move", p: p.id, from, to: p.pos }]; } },
  retour: { ms: 3000, every: 150, act: (v) => { const p = me(v); const from = p.pos; p.pos = 0; p.month += 1; return [{ e: "move", p: p.id, from, to: 0 }]; } },
  courrier: { ms: 7600, every: 320, act: (v) => { const c = MAIL.find((x) => x.titre === "Loyer du mois")!; return [{ e: "card", p: me(v).id, deck: "courrier", title: c.titre, text: c.texte, rule: JourDePaie.mailRule(c) }]; } },
  facture: { ms: 2000, every: 100, act: (v) => [{ e: "bill", p: me(v).id, card: 0 }] },
  affaire: { ms: 2200, every: 120, act: (v) => ((me(v).cash += 400), [{ e: "deal", p: me(v).id, card: 0, price: 400, sold: true }]) },
  paie: { ms: 6400, every: 270, act: (v) => ((me(v).cash += 1650), [{ e: "payday", p: me(v).id, salary: 1500, earned: 150, bills: 650, interest: 0, month: v.month }]) },
  mois: { ms: 4600, every: 160, from: (v) => v.players.forEach((p) => (p.pos = 0)), act: (v) => { v.month += 1; for (const p of v.players) p.month = v.month; v.turn = 1; return [{ e: "month", month: v.month }]; } },
  tous: { ms: 2400, every: 120, act: (v) => [{ e: "pays", list: v.players.filter((p) => p !== me(v)).map((p) => ({ from: p.id, to: me(v).id, amount: 60 })), why: "cadeau" }] },
  cagnotte: { ms: 2400, every: 120, act: (v) => ((v.pot += 600), [{ e: "pays", list: v.players.map((p) => ({ from: p.id, to: null, amount: 150 })), why: "caisse électorale", pot: true }]) },
  commission: { ms: 3400, every: 170, act: (v) => [{ e: "commission", rounds: [v.players.map((p, k) => ({ p: p.id, d: [3, 5, 5, 2, 1, 4][k]! })), v.players.slice(1, 3).map((p, k) => ({ p: p.id, d: [6, 2][k]! }))], winner: v.players[1]!.id, prize: 300 }] },
  loterie: { ms: 6200, every: 250, act: (v) => { const [a, b, c] = v.players; b!.cash += 1200; return [{ e: "lottery", bets: { [a!.id]: 4, [b!.id]: 2, [c!.id]: 6 }, rolls: [5, 1, 2].map((d, k) => ({ p: v.players[k]!.id, d })), winner: b!.id, prize: 1300 }]; } },
  heure: { ms: 4200, every: 200, act: (v) => { const moves = v.players.filter((p) => p.pos > 1).map((p) => ({ p: p.id, from: p.pos, to: --p.pos })); return [{ e: "clock", p: me(v).id, moves, again: [] }]; } },
  six6: { ms: 3000, every: 150, act: (v) => { const amount = v.pot; v.pot = 0; me(v).cash += amount; return [{ e: "jackpot", p: me(v).id, amount }]; } },
  tour: { ms: 1600, every: 100, act: (v) => ((v.turn = (v.turn + 1) % v.players.length), [{ e: "turn", p: v.players[v.turn]!.id }]) },
  victoire: { ms: 7200, every: 300, from: (v) => { v.month = v.settings.months; for (const p of v.players) p.month = v.month; me(v).cash = 6400; }, act: (v) => { const scores = Object.fromEntries(v.players.map((p) => [p.id, JourDePaie.score(p)])); const ranking = [...v.players].sort((a, b) => scores[b.id]! - scores[a.id]!).map((p) => p.id); v.ended = { winner: ranking[0]!, ranking, scores }; return [{ e: "end", winner: ranking[0]! }]; } },
};

/** Une partie bien avancée, au tour d'Ana. */
export const seedTakes = (game: "monoflop" | "jour-de-paie", d: string, NAMES = ["Ana", "Bob", "Cleo", "Dan"]): unknown =>
  game === "monoflop"
    ? writeScene<MonoFlop.MState>(d, { game: "monoflop", names: NAMES, seed: 7, settings: { idleSec: 0 }, step: monoflopStep, until: (s) => s.round >= 14 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" && !s.players[s.turn]!.held })
    : writeScene<JourDePaie.JState>(d, { game: "jour-de-paie", names: NAMES, seed: 7, settings: { idleSec: 0 }, step: jourDePaieStep, until: (s) => s.month >= 2 && s.players[s.turn]!.name === "Ana" && s.stage.k === "roll" && s.players[s.turn]!.pos >= 8, prep: (s) => void (s.pot = 900) });

export type Hook = { __plateau: { view(): unknown; play(v: unknown, e: unknown[]): void } };
