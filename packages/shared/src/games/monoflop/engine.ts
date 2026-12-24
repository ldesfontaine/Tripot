import { announceAuto, type AutoEvent } from "../auto.js";
import type { GameCtx, GamePlayer } from "../types.js";
import {
  AUCTION_EXTEND_MS,
  AUCTION_MS,
  BID_STEP,
  BOX_MONEY,
  CAFAT_MIN,
  CAFAT_PER_TILE,
  CAMP,
  CURRENCY,
  DOUBLES,
  FINE,
  HOTELS,
  HOUSES,
  MAX_LEVEL,
  NIGHTS,
  QUICK_AUCTION_MS,
  QUICK_EXTEND_MS,
  REGION_BONUS,
  RUAMM,
  SIZE,
  SUGAR_TAX,
  TILES,
  TRIBE_MIN,
  TRIBE_SHARE,
  builtValue,
  interestOf,
  isBuyable,
  levelCost,
  pledgeOf,
  redeemOf,
  regionTiles,
  resaleOf,
  type Tile,
} from "./board.js";
import { CARDS, type CardEffect, type Deck, type Voucher } from "./cards.js";
import type { MonoFlopMove, Offer } from "./moves.js";
import { dropGone, type MonoFlopSettings } from "./settings.js";

/*
 * Moteur de règles de MonoFlop. Fonctions pures : (état, coup, contexte) → nouvel état + événements.
 * Aucune E/S, aucun hasard caché : le hasard vient de ctx.rng (crypto côté serveur, graine en test).
 * Les règles sont celles du Monopoly, notice par notice dans officiel/regles.test.ts ; seules les tribus, les taxes et les
 * effets des cartes sont à nous.
 */

export interface MPlayer {
  id: string;
  name: string;
  color: number;
  cash: number;
  pos: number;
  /** Retenu au Camp Est, et essais de double déjà ratés. */
  held: boolean;
  nights: number;
  vouchers: Record<Voucher, number>;
  bankrupt: boolean;
}

export interface Owned {
  owner: string | null;
  /** 0 terrain nu, 1 à 4 maisons, 5 hôtel. */
  level: number;
  /** Mis en gage : ne rapporte rien. */
  pledged: boolean;
  /** Reçu en gage pendant ce tour, les 10 % déjà payés : le lever tout de suite ne coûte que le prêt. */
  paid?: boolean;
}

export interface Debt {
  to: string | null;
  amount: number;
}

/** Ce qui est en vente : un terrain refusé, un bien d'un joueur ruiné, la dernière maison ou le dernier hôtel. */
export type Lot = "land" | "estate" | "build";

export interface Auction {
  k: "auction";
  /** Le bien vendu, ou le terrain où bâtirait le mieux-disant. */
  tile: number;
  lot: Lot;
  bid: number;
  bidder: string | null;
  active: string[];
  deadline: number;
  /** Vente d'une maison : où chacun la poserait. */
  sites?: Record<string, number>;
  /** Ce qui reprend après la vente. */
  back: Stage;
}

export interface DebtStage {
  k: "debt";
  /** Celui qui doit : le joueur du tour, ou un créancier qui reçoit des biens en gage. */
  p: string;
  debts: Debt[];
  reason: string;
  /** Taxe ou amende : elle va dans la cagnotte si la variante est active. */
  fine: boolean;
  /** Dernier essai au Camp Est : une fois l'amende payée, on avance d'autant. */
  walk?: number;
  /** Ce qui reprend une fois la dette réglée. */
  back: Stage;
}

export type Stage =
  | { k: "roll" }
  | { k: "buy"; tile: number }
  | Auction
  | DebtStage
  | { k: "done" }
  | { k: "ended" };

export interface Trade {
  id: number;
  from: string;
  to: string;
  /** Ce que donne `from`, puis ce qu'il reçoit. */
  give: Offer;
  get: Offer;
  /** Biens déjà en gage au moment de l'offre. S'ils changent d'état, l'offre tombe. */
  pledged?: number[];
}

/** Sorties du Camp Est. */
type Freed = "double" | "bail" | "exit" | "served";

export type EndReason = "last" | "rounds" | "time";

export type MEvent =
  | { e: "turn"; p: string; round: number }
  | { e: "dice"; p: string; d: number[]; why: "move" | "escape" | "card" }
  /** steps = 0 : trajet direct, sans passer par les cases. */
  | { e: "move"; p: string; from: number; to: number; steps: number }
  /** pot : le montant entre dans la cagnotte, ou en sort. */
  | { e: "pay"; from: string | null; to: string | null; amount: number; why: string; pot?: boolean }
  /** Banque limitée et caisse trop courte : `paid` versés au lieu de `due`. */
  | { e: "dry"; p: string; why: string; due: number; paid: number }
  | { e: "buy"; p: string; tile: number; price: number }
  | { e: "card"; p: string; deck: Deck; card: number }
  | { e: "voucher"; p: string; v: Voucher; used: boolean }
  /** Une taxe qui ne coûte rien : on le dit, sinon on arrive et il ne se passe rien. */
  | { e: "exempt"; p: string; why: string }
  /** doubles : trois doubles de suite. */
  | { e: "camp"; p: string; doubles?: boolean }
  | { e: "free"; p: string; how: Freed }
  | { e: "build"; p: string; tile: number; level: number }
  | { e: "sell"; p: string; tile: number; level: number }
  | { e: "pledge"; p: string; tile: number; on: boolean }
  | { e: "auction"; tile: number; lot: Lot; p?: string }
  | { e: "bid"; p: string; amount: number }
  | { e: "pass"; p: string }
  | { e: "sold"; tile: number; lot: Lot; p: string | null; amount: number }
  | { e: "offer"; trade: Trade }
  | { e: "trade"; trade: Trade; how: "accepted" | "refused" | "cancelled" }
  /** L'offre ne tient plus : un bien a changé de mains ou d'état. */
  | { e: "lapse"; trade: Trade; why: string }
  | { e: "debt"; p: string; amount: number }
  /** tiles : biens remis au créancier ; freed : biens repris par la banque, qui les vend aux enchères. */
  | { e: "bankrupt"; p: string; to: string | null; tiles?: number[]; freed?: number[] }
  | AutoEvent
  | { e: "end"; winner: string | null; reason: EndReason };

export interface MState {
  v: 4;
  settings: MonoFlopSettings;
  players: MPlayer[];
  tiles: Owned[];
  turn: number;
  round: number;
  dice: number[] | null;
  /** Doubles faits à la suite pendant ce tour ; `again` : il reste à relancer. */
  doubles: number;
  again: boolean;
  stage: Stage;
  /** Cagnotte de la Place des Cocotiers. */
  pot: number;
  /** Ce que contient la caisse de la banque ; absent : banque illimitée, elle ne fait jamais faillite. */
  bank?: number;
  decks: Record<Deck, number[]>;
  /** Cartes de sortie gardées en main : elles ont quitté leur paquet. */
  exits: Partial<Record<Deck, string>>;
  /** Biens d'un joueur ruiné, encore à vendre aux enchères, et ceux qui n'en veulent aucun. */
  estate: number[];
  sitOut: string[];
  trades: Trade[];
  nextTradeId: number;
  startedAt: number;
  bankruptOrder: string[];
  ended: { winner: string | null; ranking: string[]; reason: EndReason } | null;
  /** Derniers événements (journal visible après reconnexion). */
  log: MEvent[];
}

/** Vue envoyée aux clients : l'ordre des paquets reste secret. */
export type MView = Omit<MState, "decks">;

export type Ctx = GameCtx;
export type MoveResult = { ok: true; state: MState; events: MEvent[] } | { ok: false; error: string };

const LOG_SIZE = 200;

function shuffle(n: number, rng: Ctx["rng"]): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = rng(i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export function createGame(players: GamePlayer[], settings: MonoFlopSettings, ctx: Ctx): MState {
  // L'ordre de jeu est tiré au sort.
  const order = shuffle(players.length, ctx.rng).map((i) => players[i]!);
  return {
    v: 4,
    settings,
    players: order.map((p) => ({ ...p, cash: settings.startingCash, pos: 0, held: false, nights: 0, vouchers: { exit: 0 }, bankrupt: false })),
    tiles: TILES.map(() => ({ owner: null, level: 0, pledged: false })),
    turn: 0,
    round: 1,
    dice: null,
    doubles: 0,
    again: false,
    stage: { k: "roll" },
    pot: 0,
    ...(settings.bankMode === "unlimited" ? {} : { bank: settings.bankMode === "custom" ? settings.bankCash : Math.max(0, BOX_MONEY - players.length * settings.startingCash) }),
    decks: { event: shuffle(CARDS.event.length, ctx.rng), custom: shuffle(CARDS.custom.length, ctx.rng) },
    exits: {},
    estate: [],
    sitOut: [],
    trades: [],
    nextTradeId: 1,
    startedAt: ctx.now,
    bankruptOrder: [],
    ended: null,
    log: [{ e: "turn", p: order[0]!.id, round: 1 }],
  };
}

/**
 * Partie sauvegardée avant les vraies règles : elle reprend au même tour, avec les règles d'aujourd'hui. L'argent, les
 * biens, les gages et les réglages de la salle restent. Un hôtel reste un hôtel ; une case, une maison ou une villa valent
 * une, deux ou trois maisons. Les offres d'échange tombent, et le journal repart de zéro : il parlait des anciennes règles.
 */
export function upgradeState(old: MState): MState | null {
  const s = old as Omit<MState, "v" | "stage"> & { v: number; stage: { k: string; p?: string; lot?: Lot; back?: Stage } };
  if (s.v === 4) return old;
  if (s.v === 3) return dropPasses(old);
  // L'ancien plateau (avant 0.6) n'a pas d'équivalent : sa partie ne peut pas reprendre.
  if (s.v !== 2) return null;
  const { landedOwn: _gone, ...rest } = s as typeof s & { landedOwn?: number | null };
  const cur = s.players[s.turn]!;
  const st = s.stage;
  // Le bus n'existe plus : le tour se finit sur place.
  const stage = (st.k === "bus" ? { k: "done" } : st.k === "debt" ? { ...st, p: cur.id, back: { k: "done" } } : st.k === "auction" ? { ...st, lot: "land", back: { k: "done" } } : st) as Stage;
  return dropPasses({
    ...rest,
    v: 4,
    settings: dropGone(s.settings) as MonoFlopSettings,
    tiles: s.tiles.map(({ owner, level, pledged }) => ({ owner, level: level === 4 ? MAX_LEVEL : level, pledged })),
    doubles: 0,
    again: false,
    exits: {},
    estate: [],
    sitOut: [],
    trades: [],
    stage,
    log: s.ended ? [] : [{ e: "turn", p: cur.id, round: s.round }],
  });
}

/** Cartes retirées du paquet « Coutume » : les bons de loyer et de chantier n'étaient ni du vrai jeu ni des tribus. */
const PASSES = [9, 10];

/** Une partie qui les connaissait reprend sans eux : mains, paquet et journal. */
function dropPasses(s: MState): MState {
  const kept = (i: number) => !PASSES.includes(i);
  const shift = (i: number) => i - PASSES.filter((g) => g < i).length;
  return {
    ...s,
    v: 4,
    players: s.players.map((p) => ({ ...p, vouchers: { exit: p.vouchers.exit } })),
    decks: { ...s.decks, custom: s.decks.custom.filter(kept).map(shift) },
    log: s.log
      .filter((e) => !(e.e === "voucher" && e.v !== "exit") && !(e.e === "card" && e.deck === "custom" && !kept(e.card)))
      .map((e) => (e.e === "card" && e.deck === "custom" ? { ...e, card: shift(e.card) } : e)),
  };
}

export function toView(s: MState): MView {
  const { decks: _secret, ...view } = s;
  return view;
}

// ---------------------------------------------------------------------------
// Lecture (partagée avec l'écran et le client de playtest)

type Holdings = Pick<MState, "tiles">;

export const player = (s: Pick<MState, "players">, id: string | null): MPlayer | undefined => (id === null ? undefined : s.players.find((p) => p.id === id));
export const current = (s: Pick<MState, "players" | "turn">): MPlayer => s.players[s.turn]!;
export const ownedBy = (s: Holdings, pid: string): number[] => s.tiles.flatMap((o, i) => (o.owner === pid ? [i] : []));

/** Toute la région est-elle à ce joueur ? */
export const ownsRegion = (s: Holdings, pid: string, region: number): boolean => regionTiles(region).every((i) => s.tiles[i]!.owner === pid);

/** Les terrains de la même région au même propriétaire, lui compris. */
const siblings = (s: Holdings, i: number): number[] => (TILES[i]!.region === undefined ? [i] : regionTiles(TILES[i]!.region!).filter((r) => s.tiles[r]!.owner === s.tiles[i]!.owner));
/** Quelque chose est-il bâti dans la région de ce terrain, chez ce propriétaire ? Il ne peut alors ni se gager, ni s'échanger. */
export const regionBuilt = (s: Holdings, i: number): boolean => siblings(s, i).some((r) => s.tiles[r]!.level > 0);

const names = (list: number[]): string => {
  const n = list.map((i) => TILES[i]!.name);
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} et ${n.at(-1)}` : (n[0] ?? "");
};

const countTribes = (s: Holdings, pid: string): number => ownedBy(s, pid).filter((i) => TILES[i]!.kind === "tribe" && !s.tiles[i]!.pledged).length;

/** Ce que doit un visiteur sur cette case (0 si elle est libre ou en gage). */
export function rentFor(s: Holdings, i: number, visitorCash: number): number {
  const t = TILES[i]!;
  const o = s.tiles[i]!;
  if (!o.owner || o.pledged) return 0;
  if (t.kind === "tribe") return Math.max(TRIBE_MIN, Math.round((visitorCash * TRIBE_SHARE * countTribes(s, o.owner)) / 10) * 10);
  const base = t.rents?.[o.level] ?? 0;
  return o.level === 0 && ownsRegion(s, o.owner, t.region!) ? base * REGION_BONUS : base;
}

/** Maisons et hôtels encore à la banque : ce qui n'est pas posé sur le plateau. */
export function stock(s: Holdings): { houses: number; hotels: number } {
  let houses = HOUSES;
  let hotels = HOTELS;
  for (const { level } of s.tiles) level === MAX_LEVEL ? hotels-- : (houses -= level);
  // Une partie d'avant les vraies règles peut en avoir posé davantage.
  return { houses: Math.max(0, houses), hotels: Math.max(0, hotels) };
}

/**
 * Pourquoi on ne peut pas construire ici, argent mis à part (null = on peut). Il faut toute la région, sans gage, monter
 * tous ses terrains ensemble, et que la banque ait encore une maison, ou un hôtel.
 */
export function siteRefusal(s: Holdings, pid: string, i: number): string | null {
  const t = TILES[i]!;
  const o = s.tiles[i]!;
  if (t.kind !== "land") return "On ne construit que sur les terrains.";
  if (o.owner !== pid) return "Ce terrain n'est pas à toi.";
  if (o.level >= MAX_LEVEL) return "Il y a déjà un hôtel ici.";
  const region = regionTiles(t.region!);
  const missing = region.filter((r) => s.tiles[r]!.owner !== pid);
  if (missing.length) return `Il te manque ${names(missing)}.`;
  const pledged = region.filter((r) => s.tiles[r]!.pledged);
  if (pledged.length) return `Récupère d'abord ${names(pledged)} : un gage bloque les chantiers de la région.`;
  const lower = region.filter((r) => s.tiles[r]!.level < o.level);
  if (lower.length) return `Monte d'abord ${names(lower)} : la région se construit ensemble.`;
  const left = stock(s);
  if (o.level + 1 === MAX_LEVEL) return left.hotels ? null : `Les ${HOTELS} hôtels sont tous posés : attends qu'un joueur en revende un.`;
  return left.houses ? null : `Les ${HOUSES} maisons sont toutes posées : attends qu'un joueur en revende une.`;
}

/** La même chose, avec ce que ça coûte. */
export function buildRefusal(s: Pick<MState, "tiles" | "players">, pid: string, i: number): string | null {
  const p = player(s, pid);
  const no = siteRefusal(s, pid, i);
  if (no || !p) return no ?? "Tu ne joues pas.";
  const cost = levelCost(TILES[i]!, s.tiles[i]!.level + 1);
  return p.cash >= cost ? null : `Il te manque ${cost - p.cash} ${CURRENCY}.`;
}

/** Où ce joueur poserait la maison (ou l'hôtel) mise en vente, du moins cher au plus cher. */
export const sitesFor = (s: Holdings, pid: string, hotel: boolean): number[] =>
  ownedBy(s, pid).filter((i) => (s.tiles[i]!.level + 1 === MAX_LEVEL) === hotel && !siteRefusal(s, pid, i)).sort((a, b) => TILES[a]!.price! - TILES[b]!.price!);

/** Combien de maisons (ou d'hôtels) ce joueur peut poser et payer tout de suite, un par terrain. */
function wanted(s: Pick<MState, "tiles" | "players">, pid: string, hotel: boolean): number {
  let cash = player(s, pid)!.cash;
  return sitesFor(s, pid, hotel).filter((i) => (cash -= levelCost(TILES[i]!, s.tiles[i]!.level + 1)) >= 0).length;
}

/** Les autres joueurs qui en veulent aussi, et peuvent surenchérir. */
const rivals = (s: Pick<MState, "tiles" | "players">, pid: string, hotel: boolean, cost: number): string[] =>
  s.players.filter((q) => q.id !== pid && !q.bankrupt && q.cash >= cost + BID_STEP && sitesFor(s, q.id, hotel).length).map((q) => q.id);

/** Pourquoi ce bâtiment ne se revend pas maintenant (null = il se revend) : la région redescend ensemble, elle aussi. */
export function sellRefusal(s: Holdings, i: number): string | null {
  const o = s.tiles[i]!;
  if (!o.level) return "Rien à vendre ici.";
  const higher = siblings(s, i).filter((r) => s.tiles[r]!.level > o.level);
  if (higher.length) return `Vends d'abord à ${names(higher)} : la région redescend ensemble.`;
  // Un hôtel redevient quatre maisons : il faut que la banque les ait.
  const { houses } = stock(s);
  return o.level === MAX_LEVEL && houses < MAX_LEVEL - 1 ? `La banque n'a plus que ${houses} maison${houses > 1 ? "s" : ""} pour remplacer l'hôtel : vends toute la région d'un coup.` : null;
}

/** Ce que rapporte la vente de tous les bâtiments de la région de ce terrain. */
export const razeGain = (s: Holdings, i: number): number => siblings(s, i).reduce((a, r) => a + builtValue(TILES[r]!, s.tiles[r]!.level) / 2, 0);

/** Pourquoi on ne peut ni construire ni lever un gage pour l'instant (null = on peut, même pendant le tour d'un autre). */
export function manageRefusal(s: Pick<MState, "stage" | "players" | "turn">, pid: string): string | null {
  const st = s.stage;
  if (st.k === "auction") return "Attends la fin de l'enchère.";
  if (st.k === "debt") return st.p === pid ? "Règle d'abord ta dette." : `${player(s, st.p)!.name} cherche de quoi payer : un instant.`;
  if (st.k === "buy") return current(s).id === pid ? "Décide d'abord de cet achat." : `${current(s).name} décide d'un achat : un instant.`;
  return null;
}

export interface CoverStep {
  tile: number;
  /** raze : tous les bâtiments de la région d'un coup. */
  how: "sell" | "pledge" | "raze";
  gain: number;
}

/**
 * De quoi couvrir la dette en cours en perdant le moins possible : d'abord les gages (on ne perd que
 * 10 % du prêt), hors des régions complètes, puis les bâtiments. missing : ce qui manque même ainsi.
 */
export function coverPlan(s: Pick<MState, "tiles" | "stage" | "players" | "bank">): { steps: CoverStep[]; missing: number } | null {
  if (s.stage.k !== "debt") return null;
  const p = player(s, s.stage.p)!;
  const tiles = s.tiles.map((o) => ({ ...o }));
  const mine = ownedBy({ tiles }, p.id);
  const steps: CoverStep[] = [];
  let missing = Math.max(0, s.stage.debts.reduce((a, d) => a + d.amount, 0) - p.cash);
  /** Ce que la banque peut encore verser. */
  let till = s.bank ?? Infinity;
  while (missing > 0 && till > 0) {
    const bare = mine.filter((i) => !tiles[i]!.pledged && !regionBuilt({ tiles }, i));
    const kept = (i: number) => TILES[i]!.region !== undefined && ownsRegion({ tiles }, p.id, TILES[i]!.region!);
    const pledge = (list: number[]) => list.map((tile): CoverStep => ({ tile, how: "pledge", gain: pledgeOf(tile) }));
    const options = [
      pledge(bare.filter((i) => !kept(i))),
      pledge(bare.filter(kept)),
      mine.filter((i) => !sellRefusal({ tiles }, i)).map((tile): CoverStep => ({ tile, how: "sell", gain: resaleOf(TILES[tile]!, tiles[tile]!.level) })),
      mine.filter((i) => tiles[i]!.level).map((tile): CoverStep => ({ tile, how: "raze", gain: razeGain({ tiles }, tile) })),
    ].find((l) => l.length)?.map((o) => ({ ...o, gain: Math.min(o.gain, till) }));
    if (!options) break;
    // Le plus petit qui suffit, sinon le plus gros.
    const enough = options.filter((o) => o.gain >= missing);
    const pick = enough.length ? enough.reduce((a, b) => (b.gain < a.gain ? b : a)) : options.reduce((a, b) => (b.gain > a.gain ? b : a));
    steps.push(pick);
    if (pick.how === "sell") tiles[pick.tile]!.level--;
    else if (pick.how === "raze") for (const i of siblings({ tiles }, pick.tile)) tiles[i]!.level = 0;
    else tiles[pick.tile]!.pledged = true;
    missing -= pick.gain;
    till -= pick.gain;
  }
  // Un gage devenu inutile (la suite suffisait) est épargné.
  for (const step of steps.filter((x) => x.how === "pledge").sort((a, b) => b.gain - a.gain))
    if (missing + step.gain <= 0) {
      steps.splice(steps.indexOf(step), 1);
      missing += step.gain;
    }
  return { steps, missing: Math.max(0, missing) };
}

/** Pourquoi une offre ne tient plus du tout (null = elle tient). */
function lapseReason(s: Pick<MState, "tiles" | "players">, t: Trade): string | null {
  for (const [id, offer] of [[t.from, t.give], [t.to, t.get]] as const) {
    const p = player(s, id);
    if (!p || p.bankrupt) return `${p?.name ?? "Un joueur"} a fait faillite`;
    if (p.vouchers.exit < offer.exits) return `${p.name} n'a plus ses bons de sortie`;
    for (const i of offer.tiles) {
      const o = s.tiles[i]!;
      const name = TILES[i]!.name;
      if (o.owner !== id) return `${name} n'est plus à ${p.name}`;
      if (regionBuilt(s, i)) return `${p.name} a bâti ${o.level > 0 ? name : `la région de ${name}`}`;
      if (o.pledged !== (t.pledged ?? []).includes(i)) return o.pledged ? `${name} vient d'être mis en gage` : `${name} n'est plus en gage`;
    }
  }
  return null;
}

/** Les 10 % que doit à la banque celui qui reçoit ces biens, pour ceux qui sont en gage. */
export const tradeFee = (s: Holdings, tiles: number[]): number => tiles.reduce((a, i) => a + (s.tiles[i]!.pledged ? interestOf(i) : 0), 0);

/** Pourquoi une offre ne peut pas être acceptée maintenant : rompue, ou argent qui manque (elle reste alors ouverte). */
export function tradeRefusal(s: Pick<MState, "tiles" | "players">, t: Trade): string | null {
  const lapse = lapseReason(s, t);
  if (lapse) return `${lapse}.`;
  for (const [id, own, other] of [[t.from, t.give, t.get], [t.to, t.get, t.give]] as const) {
    const p = player(s, id)!;
    if (p.cash < own.cash) return `${p.name} n'a pas ${own.cash} ${CURRENCY} en ce moment.`;
    const fee = tradeFee(s, other.tiles);
    if (p.cash - own.cash + other.cash < fee) return `${p.name} n'a pas de quoi payer les ${fee} ${CURRENCY} dus à la banque sur les biens en gage.`;
  }
  return null;
}

/** Patrimoine : argent, prix des biens (la moitié s'ils sont en gage) et bâtiments au prix d'achat. Critère de victoire. */
export const netWorth = (s: Holdings, p: Pick<MPlayer, "id" | "cash">): number =>
  ownedBy(s, p.id).reduce((sum, i) => {
    const o = s.tiles[i]!;
    return sum + (TILES[i]!.price ?? 0) - (o.pledged ? pledgeOf(i) : 0) + builtValue(TILES[i]!, o.level);
  }, p.cash);

/** Pourquoi cet échange n'en est pas un (null = il se propose) : ni don, ni prêt, ni argent contre argent. */
export function offerRefusal(give: Offer, get: Offer): string | null {
  const goods = (o: Offer) => o.tiles.length + o.exits;
  if (!goods(give) && !give.cash) return "Donne quelque chose en échange : ni don, ni prêt entre joueurs.";
  if (!goods(get) && !get.cash) return "Demande quelque chose en échange : ni don, ni prêt entre joueurs.";
  return goods(give) + goods(get) ? null : "De l'argent contre de l'argent, ce serait un prêt : ajoute un bien ou un bon de sortie.";
}

/** Ce que coûte la levée d'un gage : le prêt et 10 %, ou le prêt seul si les 10 % viennent d'être payés. */
export const liftCost = (s: Holdings, i: number): number => (s.tiles[i]!.paid ? pledgeOf(i) : redeemOf(i));

/** Prochaine mise acceptée pour une enchère en cours. */
export const nextBid = (st: Auction): number => (st.bidder ? st.bid + BID_STEP : BID_STEP);

// ---------------------------------------------------------------------------
// Moteur

class Engine {
  readonly ev: MEvent[] = [];
  constructor(
    readonly s: MState,
    readonly ctx: Ctx,
  ) {}

  emit(e: MEvent): void {
    this.ev.push(e);
  }

  get cur(): MPlayer {
    return current(this.s);
  }

  get alive(): MPlayer[] {
    return this.s.players.filter((p) => !p.bankrupt);
  }

  next(p: MPlayer): MPlayer {
    const n = this.s.players.length;
    let i = this.s.players.indexOf(p);
    do i = (i + 1) % n;
    while (this.s.players[i]!.bankrupt);
    return this.s.players[i]!;
  }

  /** Le plus riche ou le plus pauvre des autres joueurs, à l'argent liquide. */
  extreme(p: MPlayer, richest: boolean): MPlayer {
    return this.alive.filter((q) => q !== p).reduce((a, b) => ((richest ? b.cash > a.cash : b.cash < a.cash) ? b : a));
  }

  /** Mouvement d'argent (null = la banque). Un achat ou une construction ne touche jamais la cagnotte. */
  transfer(from: MPlayer | null, to: MPlayer | null, amount: number, why: string): void {
    if (amount <= 0) return;
    if (!from && to) amount = this.draft(to, amount, why);
    if (amount <= 0) return;
    if (from) from.cash -= amount;
    if (to) to.cash += amount;
    else if (this.s.bank !== undefined) this.s.bank += amount;
    this.emit({ e: "pay", from: from?.id ?? null, to: to?.id ?? null, amount, why });
  }

  /** Ce que la caisse verse vraiment sur la somme due : tout, sauf avec la banque limitée et une caisse trop courte. */
  draft(p: MPlayer, due: number, why: string): number {
    if (this.s.bank === undefined) return due;
    const paid = Math.min(due, this.s.bank);
    this.s.bank -= paid;
    if (paid < due) this.emit({ e: "dry", p: p.id, why, due, paid });
    return paid;
  }

  /** Taxe ou amende : seule source de la cagnotte (si la règle est active). */
  payFine(p: MPlayer, amount: number, why: string): void {
    if (!this.s.settings.jackpot) return this.transfer(p, null, amount, why);
    if (amount <= 0) return;
    p.cash -= amount;
    this.s.pot += amount;
    this.emit({ e: "pay", from: p.id, to: null, amount, why, pot: true });
  }

  settle(p: MPlayer, debts: Debt[], reason: string, fine: boolean): void {
    for (const d of debts) {
      const to = player(this.s, d.to) ?? null;
      if (!to && fine) this.payFine(p, d.amount, reason);
      else this.transfer(p, to, d.amount, reason);
    }
  }

  /** Fait payer un joueur ; s'il ne peut pas, il doit d'abord trouver l'argent, puis la partie reprend à `back`. */
  owe(p: MPlayer, debts: Debt[], reason: string, { fine = false, walk, back = { k: "done" } }: { fine?: boolean; walk?: number; back?: Stage } = {}): void {
    const real = debts.filter((d) => d.amount > 0);
    const total = real.reduce((a, d) => a + d.amount, 0);
    const st: DebtStage = { k: "debt", p: p.id, debts: real, reason, fine, back, ...(walk ? { walk } : {}) };
    if (p.cash >= total) return this.acquit(p, st);
    this.s.stage = st;
    this.emit({ e: "debt", p: p.id, amount: total });
  }

  /** La somme est là : on paie, et ce qui attendait reprend. */
  acquit(p: MPlayer, st: DebtStage): void {
    this.s.stage = st.back;
    this.settle(p, st.debts, st.reason, st.fine);
    if (!st.walk) return;
    this.release(p, "served");
    this.walk(p, st.walk);
  }

  /** Reçoit de la banque (montant positif), ou paie une taxe ou une amende (négatif). */
  bank(p: MPlayer, amount: number, why: string): void {
    if (amount >= 0) this.transfer(null, p, amount, why);
    else this.owe(p, [{ to: null, amount: -amount }], why, { fine: true });
  }

  dice(p: MPlayer, n: number, why: Extract<MEvent, { e: "dice" }>["why"]): number[] {
    const d = Array.from({ length: n }, () => this.ctx.rng(6) + 1);
    this.emit({ e: "dice", p: p.id, d, why });
    return d;
  }

  // --- Déplacements ------------------------------------------------------------

  /** Avance ou recule case par case. */
  walk(p: MPlayer, n: number, land = true): void {
    const from = p.pos;
    const to = (((from + n) % SIZE) + SIZE) % SIZE;
    this.emit({ e: "move", p: p.id, from, to, steps: n });
    p.pos = to;
    if (n > 0 && to < from) this.transfer(null, p, this.s.settings.lapBonus, "retour à Tontouta");
    if (land) this.land(p);
  }

  jump(p: MPlayer, to: number): void {
    this.emit({ e: "move", p: p.id, from: p.pos, to, steps: 0 });
    p.pos = to;
  }

  toCamp(p: MPlayer, doubles = false): void {
    this.jump(p, CAMP);
    p.held = true;
    p.nights = 0;
    // Le tour s'arrête là, même après un double.
    this.s.again = false;
    this.emit({ e: "camp", p: p.id, ...(doubles ? { doubles } : {}) });
  }

  release(p: MPlayer, how: Freed): void {
    p.held = false;
    p.nights = 0;
    this.emit({ e: "free", p: p.id, how });
  }

  land(p: MPlayer): void {
    const t = TILES[p.pos]!;
    switch (t.kind) {
      case "land":
      case "tribe": {
        const o = this.s.tiles[t.i]!;
        if (!o.owner) this.s.stage = { k: "buy", tile: t.i };
        else if (o.owner !== p.id) this.rent(p, t, o.owner);
        return;
      }
      case "tax":
        return this.tax(p, t);
      case "event":
      case "custom":
        return this.draw(p, t.kind);
      case "police":
        return this.toCamp(p);
      case "plaza":
        return this.plaza(p);
      case "airport":
      case "camp":
        return;
    }
  }

  /** Place des Cocotiers : il ne se passe rien, sauf avec la variante de la cagnotte. */
  plaza(p: MPlayer): void {
    if (this.s.pot <= 0) return;
    const amount = this.s.pot;
    this.s.pot = 0;
    p.cash += amount;
    this.emit({ e: "pay", from: null, to: p.id, amount, why: "cagnotte de la Place des Cocotiers", pot: true });
  }

  rent(p: MPlayer, t: Tile, owner: string): void {
    const amount = rentFor(this.s, t.i, p.cash);
    if (amount <= 0) return;
    this.owe(p, [{ to: owner, amount }], t.kind === "tribe" ? `coutume, ${t.name}` : `loyer, ${t.name}`);
  }

  tax(p: MPlayer, t: Tile): void {
    const mine = ownedBy(this.s, p.id);
    switch (t.tax) {
      case "cafat":
        return this.bank(p, -Math.max(CAFAT_MIN, CAFAT_PER_TILE * mine.length), t.name);
      case "tgc": {
        // 22 % du plus cher de ses biens.
        const due = Math.round((Math.max(0, ...mine.map((i) => TILES[i]!.price ?? 0)) * 0.22) / 10) * 10;
        if (!due) return this.emit({ e: "exempt", p: p.id, why: t.name });
        return this.bank(p, -due, t.name);
      }
      case "sugar":
        return this.bank(p, -SUGAR_TAX, t.name);
      case "ruamm": {
        // Solidarité : chacun cotise (dans la limite de ce qu'il a) pour le plus pauvre.
        const poorest = this.alive.reduce((a, b) => (b.cash < a.cash ? b : a));
        for (const q of this.alive) if (q !== poorest) this.transfer(q, poorest, Math.min(q.cash, RUAMM), t.name);
      }
    }
  }

  // --- Cartes --------------------------------------------------------------------

  draw(p: MPlayer, deck: Deck): void {
    const pile = this.s.decks[deck];
    const idx = pile.shift()!;
    const c = CARDS[deck][idx]!;
    // Une carte de sortie se garde : elle ne revient sous le paquet qu'une fois utilisée.
    if (c.effect.k === "voucher" && c.effect.v === "exit") this.s.exits[deck] = p.id;
    else pile.push(idx);
    this.emit({ e: "card", p: p.id, deck, card: idx });
    this.apply(p, c.effect, c.title);
  }

  /** Cartes de sortie qui changent de main, ou retournent sous leur paquet (`to` null). */
  passExits(from: MPlayer, to: MPlayer | null, count: number): void {
    const { exits, decks } = this.s;
    from.vouchers.exit -= count;
    if (to) to.vouchers.exit += count;
    for (const deck of (Object.keys(exits) as Deck[]).filter((d) => exits[d] === from.id).slice(0, count)) {
      if (to) exits[deck] = to.id;
      else {
        delete exits[deck];
        decks[deck].push(CARDS[deck].findIndex((c) => c.effect.k === "voucher" && c.effect.v === "exit"));
      }
    }
  }

  apply(p: MPlayer, fx: CardEffect, why: string): void {
    const mine = ownedBy(this.s, p.id);
    const others = this.alive.filter((q) => q !== p);
    /** Le montant s'éloigne de zéro, jamais en deçà du minimum. */
    const atLeast = (n: number, min: number) => (min < 0 ? Math.min(n, min) : Math.max(n, min));
    switch (fx.k) {
      case "camp":
        return this.toCamp(p);
      case "voucher":
        p.vouchers[fx.v]++;
        return this.emit({ e: "voucher", p: p.id, v: fx.v, used: false });
      case "cash":
        return this.bank(p, fx.amount, why);
      case "goto":
        return this.walk(p, (fx.to - p.pos + SIZE) % SIZE);
      case "back":
        return this.walk(p, -1);
      case "tribe": {
        let n = 0;
        do n += fx.dir;
        while (TILES[(p.pos + n + SIZE) % SIZE]!.kind !== "tribe");
        this.walk(p, n, false);
        // La coutume est faite ; une tribu libre peut tout de même être achetée.
        if (!this.s.tiles[p.pos]!.owner) this.s.stage = { k: "buy", tile: p.pos };
        return;
      }
      case "taxi":
        return this.bank(p, fx.perTile * ((SIZE - p.pos) % SIZE), why);
      case "dice":
        return this.bank(p, fx.mult * this.dice(p, 2, "card").reduce((a, b) => a + b, 0), why);
      case "perRegion":
        return this.bank(p, atLeast(fx.amount * mine.filter((i) => fx.regions.includes(TILES[i]!.region ?? -1)).length, fx.min), why);
      case "perTile":
        return this.bank(p, atLeast(fx.amount * mine.length, fx.min), why);
      case "perBuilding":
        return this.bank(p, atLeast(fx.amount * mine.filter((i) => this.s.tiles[i]!.level > 0).length, fx.min), why);
      case "unlessRegion":
        if (!mine.some((i) => TILES[i]!.region === fx.region)) this.bank(p, fx.amount, why);
        return;
      case "shareNext":
        this.transfer(null, p, fx.amount, why);
        return this.transfer(null, this.next(p), fx.amount, why);
      case "toNext":
        return this.owe(p, [{ to: this.next(p).id, amount: fx.amount }], why);
      case "toPoorest":
        return this.owe(p, [{ to: this.extreme(p, false).id, amount: fx.amount }], why);
      case "fromRichest": {
        const q = this.extreme(p, true);
        return this.transfer(q, p, Math.min(q.cash, fx.amount), why);
      }
      case "toTribes":
        return this.owe(p, others.map((q) => ({ to: q.id, amount: fx.amount * countTribes(this.s, q.id) })), why);
      case "all": {
        // Celui qui a tiré la carte est servi d'abord : la caisse peut ne pas suffire à tous.
        const from = this.alive.indexOf(p);
        for (const q of [...this.alive.slice(from), ...this.alive.slice(0, from)]) this.transfer(null, q, fx.amount, why);
        return;
      }
      case "pity":
        return this.bank(p, others.every((q) => q.cash >= p.cash) ? fx.poorest : fx.other, why);
      case "familyHouse": {
        // Un chantier offert suit les mêmes règles qu'un chantier payé.
        const lands = mine.filter((i) => !siteRefusal(this.s, p.id, i));
        if (!lands.length) return this.bank(p, fx.amount, why);
        const i = lands.reduce((a, b) => (TILES[b]!.price! < TILES[a]!.price! ? b : a));
        this.s.tiles[i]!.level++;
        return this.emit({ e: "build", p: p.id, tile: i, level: this.s.tiles[i]!.level });
      }
    }
  }

  // --- Tour ------------------------------------------------------------------------

  roll(): void {
    const { s } = this;
    const p = this.cur;
    s.stage = { k: "done" };
    const d = this.dice(p, 2, p.held ? "escape" : "move");
    s.dice = d;
    const sum = d[0]! + d[1]!;
    const double = d[0] === d[1];
    if (p.held) {
      // Un double libère, sans faire relancer. Au dernier essai raté, on paie et on avance quand même.
      if (double) this.release(p, "double");
      else if (++p.nights >= NIGHTS) return this.owe(p, [{ to: null, amount: FINE }], "amende du Camp Est", { fine: true, walk: sum });
      else return;
    } else if (double) {
      if (++s.doubles >= DOUBLES) return this.toCamp(p, true);
      s.again = true;
    }
    this.walk(p, sum);
  }

  nextTurn(): void {
    const s = this.s;
    const n = s.players.length;
    let i = s.turn;
    do {
      i = (i + 1) % n;
      if (i === 0) s.round++;
    } while (s.players[i]!.bankrupt);
    s.turn = i;
    s.dice = null;
    s.doubles = 0;
    s.again = false;
    for (const o of s.tiles) delete o.paid;
    // Une vente en cours continue, et le nouveau tour commence après elle.
    if (s.stage.k === "auction") s.stage.back = { k: "roll" };
    else s.stage = { k: "roll" };
    if (s.settings.maxRounds > 0 && s.round > s.settings.maxRounds) {
      s.round = s.settings.maxRounds;
      return this.endGame("rounds");
    }
    this.emit({ e: "turn", p: s.players[i]!.id, round: s.round });
  }

  endGame(reason: EndReason): void {
    const s = this.s;
    const alive = [...this.alive].sort((a, b) => netWorth(s, b) - netWorth(s, a));
    const winner = alive[0]?.id ?? null;
    s.ended = { winner, ranking: [...alive.map((p) => p.id), ...[...s.bankruptOrder].reverse()], reason };
    s.stage = { k: "ended" };
    s.trades = [];
    s.estate = [];
    this.emit({ e: "end", winner, reason });
  }

  /**
   * Faillite. Les bâtiments retournent à la banque à moitié prix. Un créancier prend tout : argent, biens, cartes de
   * sortie. Envers la banque (ou plusieurs joueurs à la fois), les biens sont vendus un par un aux enchères, sans gage.
   */
  bankrupt(p: MPlayer, debts: Debt[] = []): void {
    const s = this.s;
    const creditors = debts.map((d) => ({ q: player(s, d.to), amount: d.amount })).filter((c): c is { q: MPlayer; amount: number } => !!c.q && !c.q.bankrupt);
    const heir = creditors.length === 1 && debts.length === 1 ? creditors[0]!.q : null;
    const mine = ownedBy(s, p.id);
    const built = mine.reduce((a, i) => a + builtValue(TILES[i]!, s.tiles[i]!.level) / 2, 0);
    if (built) p.cash += this.draft(p, built, "vente de bâtiment");
    if (heir) this.transfer(p, heir, p.cash, "faillite");
    else {
      // Plusieurs créanciers se partagent l'argent, chacun selon ce qui lui est dû.
      const total = creditors.reduce((a, c) => a + c.amount, 0);
      const purse = Math.min(p.cash, total);
      for (const { q, amount } of creditors) this.transfer(p, q, Math.floor((purse * amount) / total), "faillite");
    }
    this.passExits(p, heir, p.vouchers.exit);
    let interest = 0;
    for (const i of mine) {
      const o = s.tiles[i]!;
      if (heir && o.pledged) interest += interestOf(i);
      Object.assign(o, { owner: heir?.id ?? null, level: 0, pledged: !!heir && o.pledged });
    }
    Object.assign(p, { cash: 0, vouchers: { exit: 0 }, bankrupt: true, held: false });
    s.bankruptOrder.push(p.id);
    // Une dette envers quelqu'un qui n'est plus là revient à la banque.
    for (let st: Stage | undefined = s.stage; st; st = "back" in st ? st.back : undefined) if (st.k === "debt") for (const d of st.debts) if (d.to === p.id) d.to = null;
    this.emit({ e: "bankrupt", p: p.id, to: heir?.id ?? null, tiles: heir ? mine : [], freed: heir ? [] : mine });
    if (this.alive.length <= 1) return this.endGame("last");
    if (this.cur === p) this.nextTurn();
    else if (s.stage.k === "debt" && s.stage.p === p.id) s.stage = s.stage.back;
    if (s.ended) return;
    if (!heir) {
      if (!s.settings.auctions) return;
      s.estate.push(...mine);
      s.sitOut = [];
      return this.nextLot();
    }
    // Le nouveau propriétaire paie 10 % tout de suite ; ce tour-ci, lever un gage ne lui coûte plus que le prêt.
    for (const i of mine) if (s.tiles[i]!.pledged) s.tiles[i]!.paid = true;
    if (interest) this.owe(heir, [{ to: null, amount: interest }], "10 % sur les biens reçus en gage", { back: s.stage });
  }

  // --- Enchères ----------------------------------------------------------------------

  startAuction(tile: number, lot: Lot = "land"): void {
    const quick = lot !== "land";
    const active = this.alive.filter((p) => p.cash >= BID_STEP && !(lot === "estate" && this.s.sitOut.includes(p.id))).map((p) => p.id);
    this.s.stage = { k: "auction", tile, lot, bid: 0, bidder: null, active, deadline: this.ctx.now + (quick ? QUICK_AUCTION_MS : AUCTION_MS), back: quick ? this.s.stage : { k: "done" } };
    this.emit({ e: "auction", tile, lot });
    this.checkAuction();
  }

  /** Le bien suivant d'un joueur ruiné, dès que la table est libre. */
  nextLot(): void {
    const { s } = this;
    if (!s.ended && s.estate.length && s.stage.k !== "auction") this.startAuction(s.estate.shift()!, "estate");
  }

  checkAuction(): void {
    const st = this.s.stage;
    if (st.k !== "auction") return;
    const over = st.active.length === 0 || (st.active.length === 1 && st.bidder === st.active[0]) || this.ctx.now >= st.deadline;
    if (!over) return;
    const winner = player(this.s, st.bidder);
    this.s.stage = st.back;
    if (!winner || winner.bankrupt || winner.cash < st.bid) this.emit({ e: "sold", tile: st.tile, lot: st.lot, p: null, amount: 0 });
    else if (st.lot === "build") {
      this.emit({ e: "sold", tile: st.tile, lot: st.lot, p: winner.id, amount: st.bid });
      this.raise(winner, st.tile, st.bid);
    } else {
      this.transfer(winner, null, st.bid, "enchère");
      this.s.tiles[st.tile]!.owner = winner.id;
      this.emit({ e: "sold", tile: st.tile, lot: st.lot, p: winner.id, amount: st.bid });
    }
    this.nextLot();
  }

  bid(p: MPlayer, amount: number, tile?: number): string | null {
    const st = this.s.stage;
    if (st.k !== "auction") return "Pas d'enchère en cours.";
    if (!st.active.includes(p.id)) return "Tu t'es retiré de cette enchère.";
    if (amount < nextBid(st)) return `Mise minimale : ${nextBid(st)} ${CURRENCY}.`;
    if (amount > p.cash) return "Tu n'as pas cette somme.";
    if (st.lot === "build") {
      const site = tile ?? st.sites![p.id]!;
      const no = siteRefusal(this.s, p.id, site);
      if (no) return no;
      if ((this.s.tiles[site]!.level + 1 === MAX_LEVEL) !== (this.s.tiles[st.tile]!.level + 1 === MAX_LEVEL)) return "Ce n'est pas ce qui est en vente.";
      st.sites![p.id] = st.tile = site;
    }
    Object.assign(st, { bid: amount, bidder: p.id, deadline: Math.max(st.deadline, this.ctx.now + (st.lot === "land" ? AUCTION_EXTEND_MS : QUICK_EXTEND_MS)) });
    this.emit({ e: "bid", p: p.id, amount });
    this.checkAuction();
    return null;
  }

  pass(p: MPlayer, all = false): string | null {
    const st = this.s.stage;
    if (st.k !== "auction") return "Pas d'enchère en cours.";
    if (!st.active.includes(p.id)) return "Tu t'es déjà retiré.";
    if (st.bidder === p.id) return "Tu as la meilleure offre : impossible de te retirer.";
    st.active = st.active.filter((x) => x !== p.id);
    if (all && st.lot === "estate") this.s.sitOut.push(p.id);
    this.emit({ e: "pass", p: p.id });
    this.checkAuction();
    return null;
  }

  // --- Gestion des biens ---------------------------------------------------------------

  buy(p: MPlayer, i: number): string | null {
    const price = TILES[i]!.price!;
    if (p.cash < price) return `Il te manque ${price - p.cash} ${CURRENCY} : mets un bien en gage, ou laisse passer.`;
    this.s.stage = { k: "done" };
    this.transfer(p, null, price, "achat");
    this.s.tiles[i]!.owner = p.id;
    this.emit({ e: "buy", p: p.id, tile: i, price });
    return null;
  }

  build(p: MPlayer, i: number): string | null {
    const { s } = this;
    const refusal = buildRefusal(s, p.id, i);
    if (refusal) return refusal;
    const level = s.tiles[i]!.level + 1;
    const hotel = level === MAX_LEVEL;
    const left = stock(s);
    const cost = levelCost(TILES[i]!, level);
    const others = s.settings.auctions ? rivals(s, p.id, hotel, cost) : [];
    // Pénurie : on en demande plus que la banque n'en a.
    const short = [p.id, ...others].reduce((a, q) => a + wanted(s, q, hotel), 0) > (hotel ? left.hotels : left.houses);
    if (!others.length || !short) {
      this.raise(p, i, cost);
      return null;
    }
    // Un bâtiment à la fois, au plus offrant, en partant du prix du titre.
    const sites = Object.fromEntries([[p.id, i], ...others.map((q) => [q, sitesFor(s, q, hotel)[0]!])]);
    s.stage = { k: "auction", tile: i, lot: "build", bid: cost, bidder: p.id, active: [p.id, ...others], deadline: this.ctx.now + QUICK_AUCTION_MS, sites, back: s.stage };
    this.emit({ e: "auction", tile: i, lot: "build", p: p.id });
    return null;
  }

  /** Pose une maison ou un hôtel. */
  raise(p: MPlayer, i: number, price: number): void {
    const o = this.s.tiles[i]!;
    this.transfer(p, null, price, "construction");
    o.level++;
    this.emit({ e: "build", p: p.id, tile: i, level: o.level });
  }

  sell(p: MPlayer, i: number): string | null {
    const o = this.s.tiles[i]!;
    if (o.owner !== p.id) return "Ce terrain n'est pas à toi.";
    const refusal = sellRefusal(this.s, i);
    if (refusal) return refusal;
    this.transfer(null, p, resaleOf(TILES[i]!, o.level), "vente de bâtiment");
    o.level--;
    this.emit({ e: "sell", p: p.id, tile: i, level: o.level });
    return null;
  }

  /** Tous les bâtiments de la région d'un coup : le seul moyen de vendre un hôtel quand les maisons manquent. */
  raze(p: MPlayer, i: number): string | null {
    if (this.s.tiles[i]!.owner !== p.id) return "Ce terrain n'est pas à toi.";
    const gain = razeGain(this.s, i);
    if (!gain) return "Rien à vendre dans cette région.";
    this.transfer(null, p, gain, "vente de toute la région");
    for (const r of siblings(this.s, i)) {
      if (!this.s.tiles[r]!.level) continue;
      this.s.tiles[r]!.level = 0;
      this.emit({ e: "sell", p: p.id, tile: r, level: 0 });
    }
    return null;
  }

  pledge(p: MPlayer, i: number): string | null {
    const o = this.s.tiles[i]!;
    if (!isBuyable(i) || o.owner !== p.id) return "Ce bien n'est pas à toi.";
    if (o.pledged) return "Ce bien est déjà en gage.";
    if (regionBuilt(this.s, i)) return "Vends d'abord les bâtiments de la région.";
    if (this.s.bank === 0) return "La banque est à sec : elle n'a rien à te prêter.";
    o.pledged = true;
    this.transfer(null, p, pledgeOf(i), "mise en gage");
    this.emit({ e: "pledge", p: p.id, tile: i, on: true });
    return null;
  }

  pay(p: MPlayer): string | null {
    const st = this.s.stage;
    if (st.k !== "debt" || st.p !== p.id) return "Aucune dette à régler.";
    const total = st.debts.reduce((a, d) => a + d.amount, 0);
    if (p.cash < total) return `Il te manque ${total - p.cash} ${CURRENCY} : vends ou mets en gage.`;
    this.acquit(p, st);
    return null;
  }

  /** Réunit la somme due au moindre coût, puis paie. */
  cover(p: MPlayer): string | null {
    const plan = coverPlan(this.s);
    if (!plan) return "Aucune dette à régler.";
    if (plan.missing) return `Même en vendant et en gageant tout, il te manque ${plan.missing} ${CURRENCY}.`;
    for (const { tile, how } of plan.steps) this[how](p, tile);
    return this.pay(p);
  }

  /** Faillite face à la dette en cours. */
  giveUp(p: MPlayer): void {
    const st = this.s.stage;
    this.bankrupt(p, st.k === "debt" ? st.debts : []);
  }

  /** L'heure est passée : on règle ce qui est en cours, puis on compte. */
  timeUp(): void {
    this.s.estate = [];
    const st = this.s.stage;
    if (st.k === "auction") {
      st.deadline = this.ctx.now;
      this.checkAuction();
    }
    const due = this.s.stage;
    if (due.k === "debt") {
      const p = player(this.s, due.p)!;
      if (this.cover(p)) this.giveUp(p);
    }
    if (!this.s.ended) this.endGame("time");
  }

  redeem(p: MPlayer, i: number): string | null {
    const o = this.s.tiles[i]!;
    if (!isBuyable(i) || o.owner !== p.id) return "Ce bien n'est pas à toi.";
    if (!o.pledged) return "Ce bien n'est pas en gage.";
    const cost = liftCost(this.s, i);
    if (p.cash < cost) return `Il te manque ${cost - p.cash} ${CURRENCY}.`;
    o.pledged = false;
    delete o.paid;
    this.transfer(p, null, cost, "gage levé");
    this.emit({ e: "pledge", p: p.id, tile: i, on: false });
    return null;
  }

  // --- Échanges ----------------------------------------------------------------------------

  checkOffer(owner: MPlayer, offer: Offer): string | null {
    if (owner.cash < offer.cash) return `${owner.name} n'a pas assez d'argent.`;
    if (owner.vouchers.exit < offer.exits) return `${owner.name} n'a pas ces bons de sortie.`;
    for (const i of offer.tiles) {
      const o = this.s.tiles[i]!;
      if (!isBuyable(i) || o.owner !== owner.id) return `${TILES[i]!.name} n'appartient pas à ${owner.name}.`;
      if (regionBuilt(this.s, i)) return `Il faut d'abord vendre les bâtiments de la région de ${TILES[i]!.name}.`;
    }
    return null;
  }

  propose(p: MPlayer, to: string, give: Offer, get: Offer): string | null {
    const target = player(this.s, to);
    if (!target || target.bankrupt || target === p) return "Joueur invalide.";
    const no = offerRefusal(give, get);
    if (no) return no;
    if (this.s.trades.filter((t) => t.from === p.id).length >= 3) return "Trop d'offres en cours.";
    const err = this.checkOffer(p, give) ?? this.checkOffer(target, get);
    if (err) return err;
    const pledged = [...give.tiles, ...get.tiles].filter((i) => this.s.tiles[i]!.pledged);
    const trade: Trade = { id: this.s.nextTradeId++, from: p.id, to, give, get, pledged };
    this.s.trades.push(trade);
    this.emit({ e: "offer", trade });
    return null;
  }

  accept(p: MPlayer, id: number): string | null {
    const t = this.s.trades.find((x) => x.id === id);
    if (!t || t.to !== p.id) return "Cette offre n'existe plus.";
    const from = player(this.s, t.from)!;
    const err = tradeRefusal(this.s, t);
    if (err) return err;
    this.transfer(from, p, t.give.cash, "échange");
    this.transfer(p, from, t.get.cash, "échange");
    const fees = [[p, t.give.tiles], [from, t.get.tiles]] as const;
    for (const [q, tiles] of fees) {
      const fee = tradeFee(this.s, tiles);
      for (const i of tiles) Object.assign(this.s.tiles[i]!, { owner: q.id }, this.s.tiles[i]!.pledged ? { paid: true } : {});
      this.transfer(q, null, fee, "10 % sur les biens reçus en gage");
    }
    // Chacun rend d'abord ce qu'il donne : deux cartes qui se croisent ne se mélangent pas.
    const [mine, theirs] = [t.get.exits, t.give.exits];
    this.passExits(from, p, theirs);
    this.passExits(p, from, mine);
    this.closeTrade(t, "accepted");
    return null;
  }

  drop(p: MPlayer, id: number, how: "refused" | "cancelled"): string | null {
    const t = this.s.trades.find((x) => x.id === id);
    if (!t || (how === "refused" ? t.to : t.from) !== p.id) return "Cette offre n'existe plus.";
    this.closeTrade(t, how);
    return null;
  }

  closeTrade(trade: Trade, how: Extract<MEvent, { e: "trade" }>["how"]): void {
    this.s.trades = this.s.trades.filter((x) => x !== trade);
    this.emit({ e: "trade", trade, how });
  }

  /** Après chaque coup : une offre qui ne peut plus se conclure telle quelle est retirée, et on dit pourquoi. */
  dropLapsed(): void {
    for (const trade of this.s.trades) {
      const why = lapseReason(this.s, trade);
      if (!why) continue;
      this.s.trades = this.s.trades.filter((x) => x !== trade);
      this.emit({ e: "lapse", trade, why });
    }
  }

  finish(): { state: MState; events: MEvent[] } {
    // La case du double est jouée : on relance.
    if (this.s.again && this.s.stage.k === "done") Object.assign(this.s, { again: false, stage: { k: "roll" } });
    this.dropLapsed();
    this.s.log = [...this.s.log, ...this.ev].slice(-LOG_SIZE);
    return { state: this.s, events: this.ev };
  }
}

/** Applique un coup. Retourne un nouvel état (l'ancien n'est jamais modifié) ou une erreur lisible. */
export function applyMove(state: MState, pid: string, move: MonoFlopMove, ctx: Ctx): MoveResult {
  if (state.ended) return { ok: false, error: "La partie est terminée." };
  const s = structuredClone(state);
  const g = new Engine(s, ctx);
  const p = player(s, pid);
  if (!p || p.bankrupt) return { ok: false, error: "Tu ne joues pas (ou plus) dans cette partie." };
  // Une enchère expirée se clôt avant tout autre coup.
  g.checkAuction();
  const error = play(g, p, move);
  return error ? { ok: false, error } : { ok: true, ...g.finish() };
}

/** Coups réservés au joueur dont c'est le tour. */
const TURN_MOVES = new Set<MonoFlopMove["k"]>(["roll", "bail", "exit", "buy", "decline", "end"]);

function play(g: Engine, p: MPlayer, move: MonoFlopMove): string | null {
  const { s } = g;
  const st = s.stage;
  if (TURN_MOVES.has(move.k) && g.cur !== p) return `C'est au tour de ${g.cur.name}.`;
  switch (move.k) {
    case "roll":
      if (st.k !== "roll") return "Tu ne peux pas lancer les dés maintenant.";
      g.roll();
      return null;
    case "bail": {
      if (st.k !== "roll" || !p.held) return "Tu n'es pas retenu au Camp Est.";
      if (p.cash < FINE) return `Il te manque ${FINE - p.cash} ${CURRENCY}.`;
      g.payFine(p, FINE, "amende du Camp Est");
      g.release(p, "bail");
      return null;
    }
    case "exit":
      if (st.k !== "roll" || !p.held) return "Tu n'es pas retenu au Camp Est.";
      if (p.vouchers.exit <= 0) return "Tu n'as pas de bon de sortie.";
      g.passExits(p, null, 1);
      g.emit({ e: "voucher", p: p.id, v: "exit", used: true });
      g.release(p, "exit");
      return null;
    case "buy":
      return st.k === "buy" ? g.buy(p, st.tile) : "Rien à acheter.";
    case "decline":
      if (st.k !== "buy") return "Rien à refuser.";
      if (s.settings.auctions) g.startAuction(st.tile);
      else s.stage = { k: "done" };
      return null;
    case "end":
      if (st.k !== "done") return st.k === "roll" ? "Lance d'abord les dés." : "Termine d'abord l'action en cours.";
      g.nextTurn();
      return null;
    case "pay":
      return g.pay(p);
    case "cover":
      return g.cover(p);
    case "bankrupt":
      if (st.k !== "debt" || st.p !== p.id) return "Tu ne peux déclarer faillite que face à une dette.";
      if (!coverPlan(s)!.missing) return "Tu as de quoi payer : vends ou mets en gage. La faillite, c'est quand il n'y a plus rien.";
      g.giveUp(p);
      return null;
    case "bid":
      return g.bid(p, move.amount, move.tile);
    case "pass":
      return g.pass(p, move.all);
    case "propose":
      return g.propose(p, move.to, move.give, move.get);
    case "reject":
      return g.drop(p, move.trade, "refused");
    case "cancel":
      return g.drop(p, move.trade, "cancelled");
  }
  // Gestion des biens : à tout moment, même pendant le tour d'un autre, sauf quand l'argent est en jeu. Le serveur
  // traite les coups dans l'ordre où ils arrivent : c'est lui qui tranche.
  if (st.k === "auction") return "Attends la fin de l'enchère.";
  const busy = manageRefusal(s, p.id);
  switch (move.k) {
    case "build":
      return busy ?? g.build(p, move.tile);
    case "redeem":
      return busy ?? g.redeem(p, move.tile);
    case "sell":
      return g.sell(p, move.tile);
    case "raze":
      return g.raze(p, move.tile);
    case "pledge":
      return g.pledge(p, move.tile);
    case "accept":
      return g.accept(p, move.trade);
  }
}

/** Échéances (fin d'enchère, limite de temps). Retourne null si rien n'a changé. */
export function tick(state: MState, ctx: Ctx): { state: MState; events: MEvent[] } | null {
  const due = nextDeadline(state);
  if (due === null || ctx.now < due) return null;
  const g = new Engine(structuredClone(state), ctx);
  const limit = state.settings.timeLimitMin;
  if (limit > 0 && ctx.now >= state.startedAt + limit * 60_000) g.timeUp();
  else g.checkAuction();
  return g.finish();
}

export function nextDeadline(s: MState): number | null {
  if (s.ended) return null;
  const list: number[] = [];
  if (s.stage.k === "auction") list.push(s.stage.deadline);
  if (s.settings.timeLimitMin > 0) list.push(s.startedAt + s.settings.timeLimitMin * 60_000);
  return list.length ? Math.min(...list) : null;
}

/** Décale les échéances après une pause. */
export function shiftTime(state: MState, ms: number): MState {
  const s = structuredClone(state);
  s.startedAt += ms;
  if (s.stage.k === "auction") s.stage.deadline += ms;
  return s;
}

/** Abandon (joueur qui quitte la partie) : faillite envers la banque, quel que soit le moment ; ses biens sont vendus. */
export function forfeit(state: MState, pid: string, ctx: Ctx): { state: MState; events: MEvent[] } | null {
  const before = player(state, pid);
  if (state.ended || !before || before.bankrupt) return null;
  const g = new Engine(structuredClone(state), ctx);
  const st = g.s.stage;
  if (st.k === "auction") {
    st.active = st.active.filter((x) => x !== pid);
    // Il voulait la dernière maison : la vente n'a plus lieu d'être. Un bien, lui, reste à vendre.
    if (st.bidder === pid && st.lot === "build") g.s.stage = st.back;
    else if (st.bidder === pid) Object.assign(st, { bidder: null, bid: 0 });
  }
  g.bankrupt(player(g.s, pid)!);
  g.checkAuction();
  return g.finish();
}

/**
 * Joueurs dont on attend une décision. Pendant une enchère, tous ceux qui peuvent encore surenchérir : un absent se retire
 * alors de lui-même, et ne fait pas attendre la table jusqu'au bout du chronomètre.
 */
export function waitingFor(s: MState): string[] {
  const st = s.stage;
  if (s.ended) return [];
  if (st.k === "auction") return st.active.filter((id) => id !== st.bidder);
  return [st.k === "debt" ? st.p : current(s).id];
}

/**
 * Tour automatique prudent d'un joueur absent : lancer, ne rien acheter, se retirer des enchères, payer ce
 * qui est dû (en mettant en gage puis en vendant si besoin), sinon faillite, puis finir le tour.
 */
export function autoPlay(s: MState, pid: string, ctx: Ctx): { state: MState; events: MEvent[] } | null {
  const p = player(s, pid);
  if (!p || p.bankrupt || !waitingFor(s).includes(pid)) return null;
  const candidates: Record<Stage["k"], MonoFlopMove[]> = {
    roll: [{ k: "roll" }],
    buy: [{ k: "decline" }],
    done: [{ k: "end" }],
    debt: [{ k: "cover" }, { k: "bankrupt" }],
    auction: [{ k: "pass", all: true }],
    ended: [],
  };
  for (const m of candidates[s.stage.k]) {
    const r = applyMove(s, pid, m, ctx);
    // Se retirer d'une vente n'est pas jouer son tour : pas d'annonce.
    if (r.ok && m.k === "pass") return r;
    if (r.ok) return announceAuto(s, r, pid, LOG_SIZE) as { state: MState; events: MEvent[] };
  }
  return null;
}
