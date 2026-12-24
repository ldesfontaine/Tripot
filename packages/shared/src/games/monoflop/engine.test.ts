/* Ce qui est propre à MonoFlop, et les bords du moteur. Les règles du vrai jeu sont dans officiel/regles.test.ts. */
import { describe, expect, it } from "vitest";
import { defaultSettings, parseSettings } from "../../games.js";
import { seeded } from "../test-utils.js";
import { CAMP, FINE, MAX_LEVEL, REGIONS, SIZE, TILES, builtValue, interestOf, levelCost, pledgeOf, redeemOf, regionTiles, resaleOf } from "./board.js";
import { CARDS, type Deck } from "./cards.js";
import { applyMove, autoPlay, buildRefusal, coverPlan, createGame, forfeit, netWorth, nextDeadline, offerRefusal, rentFor, shiftTime, stock, tick, toView, tradeRefusal, upgradeState, waitingFor, type Ctx, type MState } from "./engine.js";
import { coverText, describeEvent, offerText } from "./journal.js";
import { MonoFlopMoveSchema, type MonoFlopMove, type Offer } from "./moves.js";

const PLAYERS = ["Ana", "Bob", "Cy"].map((name, k) => ({ id: name[0]!.toLowerCase(), name, color: k }));
const CASH = 15_000;
const T = (name: string) => TILES.findIndex((t) => t.name === name);

function game(settings: Partial<ReturnType<typeof defaultSettings<"monoflop">>> = {}, n = 3): MState {
  const s = createGame(PLAYERS.slice(0, n), { ...defaultSettings("monoflop"), ...settings }, { rng: seeded(1), now: 0 });
  // Ordre fixe a, b, c pour la lisibilité des tests.
  s.players.sort((x, y) => x.id.localeCompare(y.id));
  return s;
}
/** Contexte dont les dés sont imposés : dice(3, 4) → 3 puis 4. */
function dice(...values: number[]): Ctx {
  const q = [...values];
  return { rng: () => (q.shift() ?? 1) - 1, now: 1000 };
}
function play(s: MState, pid: string, move: MonoFlopMove, ctx: Ctx = dice()): MState {
  const r = applyMove(s, pid, move, ctx);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function fail(s: MState, pid: string, move: MonoFlopMove, ctx: Ctx = dice()): string {
  const r = applyMove(s, pid, move, ctx);
  if (r.ok) throw new Error("le coup aurait dû être refusé");
  return r.error;
}
const P = (s: MState, id: string) => s.players.find((p) => p.id === id)!;
const own = (s: MState, pid: string, ...tiles: number[]) => tiles.forEach((i) => (s.tiles[i]!.owner = pid));
/** Place le joueur a pour qu'un lancer 1 + 2 l'amène sur cette case. */
function landOn(s: MState, tile: number, ...more: number[]): MState {
  P(s, "a").pos = (tile - 3 + SIZE) % SIZE;
  return play(s, "a", { k: "roll" }, dice(1, 2, ...more));
}
const cash = (s: MState) => s.players.map((p) => p.cash - CASH);
const debt = (p: string, to: string | null, amount: number, fine = false): MState["stage"] => ({ k: "debt", p, debts: [{ to, amount }], reason: "test", fine, back: { k: "done" } });
const offer = (o: Partial<Offer> = {}): Offer => ({ cash: 0, tiles: [], exits: 0, ...o });

describe("plateau", () => {
  it("fait 38 cases originales : 22 terrains en 7 régions, 4 tribus, un seul départ", () => {
    expect(SIZE).toBe(38);
    expect(TILES.filter((t) => t.kind === "land")).toHaveLength(22);
    expect(TILES.filter((t) => t.kind === "tribe")).toHaveLength(4);
    expect(REGIONS.map((_, r) => regionTiles(r).length)).toEqual([4, 3, 3, 3, 3, 4, 2]);
    expect(TILES[0]!.name).toBe("Aéroport Tontouta");
    TILES.forEach((t, i) => expect(t.i).toBe(i));
  });

  it("a des loyers croissants, et des hôtels rentables", () => {
    for (const t of TILES.filter((x) => x.kind === "land")) {
      expect(t.rents).toHaveLength(MAX_LEVEL + 1);
      for (let k = 1; k <= MAX_LEVEL; k++) expect(t.rents![k]!).toBeGreaterThan(t.rents![k - 1]!);
      expect(resaleOf(t, 1)).toBeLessThan(levelCost(t, 1));
    }
  });

  it("racheter un gage coûte plus que la somme avancée", () => {
    for (const t of TILES.filter((x) => x.price)) expect(redeemOf(t.i)).toBeGreaterThan(pledgeOf(t.i));
  });
});

describe("tour de jeu", () => {
  it("lance, avance, propose l'achat, puis passe au suivant", () => {
    let s = game();
    expect(fail(s, "b", { k: "roll" })).toBe("C'est au tour de Ana.");
    s = play(s, "a", { k: "roll" }, dice(2, 3));
    expect(P(s, "a").pos).toBe(T("Poya Sud"));
    expect(s.stage).toEqual({ k: "buy", tile: T("Poya Sud") });
    expect(fail(s, "a", { k: "end" })).toMatch(/action en cours/);
    s = play(s, "a", { k: "buy" });
    expect(s.tiles[5]!.owner).toBe("a");
    expect(P(s, "a").cash).toBe(CASH - 1150);
    s = play(s, "a", { k: "end" });
    expect(s.players[s.turn]!.id).toBe("b");
    expect(s.stage.k).toBe("roll");
  });

  it("un double se rejoue sans clic de plus : la case jouée, les dés reviennent", () => {
    const s = play(landOn(game(), T("Camp Est")), "a", { k: "end" });
    expect(s.players[s.turn]!.id).toBe("b");
    let d = game();
    P(d, "a").pos = CAMP - 4;
    d = play(d, "a", { k: "roll" }, dice(2, 2));
    expect(d).toMatchObject({ doubles: 1, again: false, stage: { k: "roll" } });
    expect(P(d, "a").cash).toBe(CASH);
  });

  it("verse la prime à chaque retour à Tontouta", () => {
    let s = game();
    P(s, "a").pos = SIZE - 2;
    s = play(s, "a", { k: "roll" }, dice(1, 2));
    expect(P(s, "a")).toMatchObject({ pos: 1, cash: CASH + 2000 });
  });

  it("on achète un terrain nu, au prix affiché", () => {
    const s = play(landOn(game(), T("Koné")), "a", { k: "buy" });
    expect(s.tiles[T("Koné")]).toMatchObject({ owner: "a", level: 0 });
    expect(P(s, "a").cash).toBe(CASH - TILES[T("Koné")]!.price!);
  });

  it("dit combien il manque quand on ne peut pas acheter", () => {
    const s = game();
    P(s, "a").cash = 100;
    expect(fail(landOn(s, T("Koné")), "a", { k: "buy" })).toMatch(/Il te manque 1600 F/);
  });
});

describe("loyers et coutume", () => {
  it("fait payer le loyer du niveau ; région complète : doublé sur un terrain nu, pas sur un terrain bâti", () => {
    const i = T("Goro");
    let s = game();
    own(s, "b", i);
    s = landOn(s, i);
    expect(cash(s)).toEqual([-TILES[i]!.rents![0]!, TILES[i]!.rents![0]!, 0]);
    const full = game();
    own(full, "b", ...regionTiles(3));
    expect(rentFor(full, i, 0)).toBe(TILES[i]!.rents![0]! * 2);
    // Un gage ailleurs dans la région n'y change rien ; le bien gagé, lui, ne rapporte plus.
    full.tiles[T("Prony")]!.pledged = true;
    expect(rentFor(full, i, 0)).toBe(TILES[i]!.rents![0]! * 2);
    expect(rentFor(full, T("Prony"), 0)).toBe(0);
    full.tiles[i]!.level = 2;
    expect(rentFor(full, i, 0)).toBe(TILES[i]!.rents![2]!);
  });

  it("une première maison rapporte toujours plus que le loyer doublé", () => {
    for (const t of TILES.filter((x) => x.kind === "land")) expect(t.rents![1]!, t.name).toBeGreaterThan(t.rents![0]! * 2);
  });

  it("la coutume se donne selon ses moyens : 4 % par tribu du propriétaire", () => {
    const i = T("Tribu de St-Louis");
    let s = game();
    own(s, "b", i, T("Tribu de St-Paul"));
    s = landOn(s, i);
    expect(cash(s)).toEqual([-1200, 1200, 0]);
    expect(rentFor(s, i, 50)).toBe(100);
  });

  it("un bien en gage ne rapporte rien, et un bien libéré rapporte de nouveau", () => {
    const i = T("Goro");
    const s = game();
    own(s, "b", i);
    s.tiles[i]!.pledged = true;
    expect(cash(landOn(s, i))).toEqual([0, 0, 0]);
    s.tiles[i]!.pledged = false;
    expect(cash(landOn(s, i))[0]).toBeLessThan(0);
  });
});

describe("cagnotte de la Place des Cocotiers", () => {
  const pot = (o = {}) => game({ jackpot: true, ...o });
  it("ne reçoit que les taxes et les amendes, jamais un achat, un chantier ou une enchère", () => {
    let s = play(landOn(pot(), T("Koné")), "a", { k: "buy" });
    expect(s.pot).toBe(0);
    // Construction, puis revente.
    own(s, "a", ...regionTiles(1));
    s = play(s, "a", { k: "build", tile: T("Koné") });
    s = play(s, "a", { k: "sell", tile: T("Koné") });
    expect(s.pot).toBe(0);
    // Gage puis rachat.
    s = play(play(s, "a", { k: "pledge", tile: T("Koné") }), "a", { k: "redeem", tile: T("Koné") });
    expect(s.pot).toBe(0);
    // Enchère.
    let a = play(landOn(pot(), T("Koné")), "a", { k: "decline" });
    a = play(a, "b", { k: "bid", amount: 500 });
    for (const id of ["a", "c"]) a = play(a, id, { k: "pass" });
    expect(a.tiles[T("Koné")]!.owner).toBe("b");
    expect(a.pot).toBe(0);
    // Loyer et cartes entre joueurs.
    const r = pot();
    own(r, "b", T("Goro"));
    expect(landOn(r, T("Goro")).pot).toBe(0);
    // Taxe, amende : oui.
    expect(landOn(pot(), T("Taxe sur le sucre")).pot).toBe(650);
    const c = pot();
    Object.assign(P(c, "a"), { pos: CAMP, held: true });
    expect(play(c, "a", { k: "bail" }).pot).toBe(FINE);
  });

  it("se rafle en s'arrêtant sur la place, et n'existe pas par défaut", () => {
    const s = pot();
    s.pot = 1250;
    const after = landOn(s, T("Place des Cocotiers"));
    expect(P(after, "a").cash).toBe(CASH + 1250);
    expect(after.pot).toBe(0);
    expect(landOn(game(), T("Taxe sur le sucre")).pot).toBe(0);
  });

  it("reçoit aussi une taxe payée après avoir cherché l'argent", () => {
    let s = pot();
    own(s, "a", T("Tomo"));
    P(s, "a").cash = 200;
    s = landOn(s, T("Taxe sur le sucre"));
    expect(s.stage).toMatchObject({ k: "debt", fine: true });
    s = play(play(s, "a", { k: "pledge", tile: T("Tomo") }), "a", { k: "pay" });
    expect(s.pot).toBe(650);
  });
});

describe("cases spéciales", () => {
  it("Cafat, TGC et sucre : chaque taxe a son calcul", () => {
    const s = game({ jackpot: false });
    own(s, "a", T("Tomo"), T("Koné"), T("Goro"));
    expect(cash(landOn(structuredClone(s), T("Cotisation Cafat")))[0]).toBe(-450);
    expect(cash(landOn(structuredClone(s), T("TGC 22 %")))[0]).toBe(-540);
    expect(cash(landOn(game(), T("TGC 22 %")))[0]).toBe(0);
    expect(cash(landOn(game(), T("Cotisation Cafat")))[0]).toBe(-300);
  });

  it("une TGC à 0 F se dit, au journal et au joueur : sinon on arrive et il ne se passe rien", () => {
    const s = game();
    P(s, "a").pos = (T("TGC 22 %") - 3 + SIZE) % SIZE;
    const r = applyMove(s, "a", { k: "roll" }, dice(1, 2));
    if (!r.ok) throw new Error(r.error);
    const exempt = r.events.find((e) => e.e === "exempt");
    expect(exempt).toEqual({ e: "exempt", p: "a", why: "TGC 22 %" });
    expect(describeEvent(exempt!, toView(r.state))).toBe("Ana n'a rien à payer (TGC 22 %) : pas de terrain");
    // Avec un terrain, on paie comme avant, sans ce message.
    const rich = game();
    own(rich, "a", T("Goro"));
    P(rich, "a").pos = (T("TGC 22 %") - 3 + SIZE) % SIZE;
    const paid = applyMove(rich, "a", { k: "roll" }, dice(1, 2));
    if (!paid.ok) throw new Error(paid.error);
    expect(paid.events.some((e) => e.e === "exempt")).toBe(false);
  });

  it("Ruamm : chacun cotise pour le plus pauvre", () => {
    const s = game();
    P(s, "c").cash = 100;
    P(s, "b").cash = 200;
    const after = landOn(s, T("Ruamm"));
    expect(after.players.map((p) => p.cash)).toEqual([CASH - 250, 0, 550]);
  });

  it("Place des Cocotiers : rien ne se passe, même avec des biens", () => {
    const s = game();
    own(s, "a", T("Goro"));
    const after = landOn(s, T("Place des Cocotiers"));
    expect(after.stage.k).toBe("done");
    expect(cash(after)).toEqual([0, 0, 0]);
  });
});

describe("Camp Est", () => {
  const held = (nights = 0) => {
    const s = game();
    Object.assign(P(s, "a"), { pos: CAMP, held: true, nights });
    return s;
  };
  it("un bon de sortie se rend au paquet d'où il vient ; sans bon, pas de sortie", () => {
    const s = held();
    expect(fail(s, "a", { k: "exit" })).toMatch(/pas de bon/);
    const exit = CARDS.custom.findIndex((c) => c.title === "L'ami riche");
    s.decks.custom = s.decks.custom.filter((c) => c !== exit);
    s.exits = { custom: "a" };
    P(s, "a").vouchers.exit = 1;
    const out = play(s, "a", { k: "exit" });
    expect(P(out, "a")).toMatchObject({ held: false, cash: CASH, vouchers: { exit: 0 } });
    expect(out).toMatchObject({ exits: {}, stage: { k: "roll" } });
    expect(out.decks.custom.at(-1)).toBe(exit);
  });

  it("le troisième essai raté se paie avant d'avancer ; ruiné, on n'avance pas", () => {
    const s = held(2);
    P(s, "a").cash = 100;
    const due = play(s, "a", { k: "roll" }, dice(1, 4));
    expect(due.stage).toMatchObject({ k: "debt", p: "a", walk: 5 });
    const out = play(due, "a", { k: "bankrupt" });
    expect(P(out, "a")).toMatchObject({ bankrupt: true, pos: CAMP });
    expect(out.players[out.turn]!.id).toBe("b");
  });
});

describe("cartes", () => {
  /** Fait tirer à « a » la carte de ce titre. */
  const drawCard = (deck: Deck, title: string, setup: (s: MState) => void = () => {}, ...d: number[]) => {
    const s = game();
    s.decks[deck] = [CARDS[deck].findIndex((c) => c.title === title)];
    if (s.decks[deck][0] === -1) throw new Error(`carte inconnue : ${title}`);
    setup(s);
    return landOn(s, TILES.findIndex((t) => t.kind === deck), ...d);
  };

  it("chaque carte change la partie, sauf quand sa règle prévoit d'y échapper", () => {
    for (const deck of ["event", "custom"] as const) {
      for (const c of CARDS[deck]) {
        const s = drawCard(deck, c.title, (x) => own(x, "b", T("Tribu de St-Louis")), 3, 4);
        const before = game();
        const pos = TILES.findIndex((t) => t.kind === deck);
        const same = JSON.stringify(s.players.map((p) => [p.cash, p.vouchers, p.held])) === JSON.stringify(before.players.map((p) => [p.cash, p.vouchers, p.held]));
        expect(same && P(s, "a").pos === pos, c.title).toBe(false);
        expect(c.rule, c.title).toMatch(/\.$/);
      }
    }
  });

  it("déplacements : lieu, tribu suivante ou précédente, une case en arrière", () => {
    expect(P(drawCard("event", "Balade dans le Sud"), "a").pos).toBe(T("Yaté"));
    const back = drawCard("event", "Clés perdues", (s) => own(s, "b", T("Tribu de St-Paul")));
    expect(P(back, "a")).toMatchObject({ pos: T("Tribu de St-Paul"), cash: CASH });
    const next = drawCard("event", "Pause en tribu");
    expect(next.stage).toEqual({ k: "buy", tile: T("Tribu de St-Joseph") });
    expect(P(drawCard("event", "Arrêt photo"), "a").pos).toBe(T("Koné"));
  });

  it("argent : par case, par bien, par point de dés, entre joueurs", () => {
    expect(cash(drawCard("event", "Taxi familial"))[0]).toBe(50 * (SIZE - 10));
    expect(cash(drawCard("event", "Élevage de cerfs", (s) => own(s, "a", T("Tomo"), T("Koné"), T("Goro"))))[0]).toBe(700);
    expect(cash(drawCard("event", "Marché de Bourail", undefined, 3, 4))[0]).toBe(560);
    expect(cash(drawCard("event", "Récolte de taros"))).toEqual([600, 600, 0]);
    expect(cash(drawCard("custom", "Pack de six"))).toEqual([-250, 250, 0]);
    expect(cash(drawCard("custom", "Coutume de tabac", (s) => (P(s, "c").cash -= 1)))).toEqual([-300, 0, 299]);
    expect(cash(drawCard("custom", "Bon anniversaire", (s) => (P(s, "c").cash += 1)))).toEqual([600, 0, -599]);
    expect(cash(drawCard("custom", "Tournée générale"))).toEqual([300, 300, 300]);
    expect(cash(drawCard("custom", "Coup de pouce", (s) => (P(s, "a").cash -= 1000)))[0]).toBe(200);
    expect(cash(drawCard("event", "Moteur en panne", (s) => own(s, "a", T("Îlot Maître"))))[0]).toBe(0);
  });

  it("maison de famille : un étage offert, aux règles d'un chantier payé", () => {
    // Maison de famille : le moins cher des terrains constructibles, sinon l'argent.
    const f = drawCard("custom", "La maison de famille", (x) => own(x, "a", T("Tomo"), ...regionTiles(1)));
    expect(f.tiles[T("Tomo")]!.level).toBe(0);
    expect(f.tiles[T("Pouembout")]!.level).toBe(1);
    expect(cash(f)[0]).toBe(0);
    expect(cash(drawCard("custom", "La maison de famille", (x) => own(x, "a", T("Tomo"))))[0]).toBe(600);
  });
});

describe("construction et gages", () => {
  const [goro, prony, yate] = [T("Goro"), T("Prony"), T("Yaté")];

  it("dit en une phrase ce qui manque, dans l'ordre où on peut agir", () => {
    const s = game();
    own(s, "a", goro);
    expect(buildRefusal(s, "a", goro)).toBe("Il te manque Yaté et Prony.");
    expect(fail(landOn(s, goro), "a", { k: "build", tile: goro })).toBe("Il te manque Yaté et Prony.");
    expect(buildRefusal(s, "b", goro)).toMatch(/pas à toi/);
    expect(buildRefusal(s, "a", 0)).toMatch(/que sur les terrains/);
    own(s, "a", yate);
    expect(buildRefusal(s, "a", goro)).toBe("Il te manque Prony.");
    own(s, "a", prony);
    s.tiles[yate]!.pledged = true;
    expect(buildRefusal(s, "a", goro)).toMatch(/Récupère d'abord Yaté/);
    s.tiles[yate]!.pledged = false;
    expect(buildRefusal(s, "a", goro)).toBeNull();
    P(s, "a").cash = 0;
    expect(buildRefusal(s, "a", goro)).toBe(`Il te manque ${levelCost(TILES[goro]!, 1)} F.`);
  });

  it("construit à tout moment, sauf pendant un achat, une dette ou une enchère", () => {
    let s = game();
    own(s, "a", ...regionTiles(3));
    own(s, "b", ...regionTiles(6));
    s = play(s, "a", { k: "build", tile: goro });
    s = play(s, "b", { k: "build", tile: T("Anse Vata") });
    expect(s.stage.k).toBe("roll");
    s = landOn(s, T("Tomo"));
    expect(fail(s, "a", { k: "build", tile: prony })).toMatch(/Décide d'abord/);
    expect(fail(s, "b", { k: "build", tile: T("Baie des Citrons") })).toBe("Ana décide d'un achat : un instant.");
    const owing = { ...structuredClone(s), stage: debt("a", "b", 99_000) };
    expect(fail(owing, "b", { k: "build", tile: T("Baie des Citrons") })).toBe("Ana cherche de quoi payer : un instant.");
    expect(fail(play(s, "a", { k: "decline" }), "b", { k: "build", tile: T("Baie des Citrons") })).toMatch(/fin de l'enchère/);
    s = play(s, "a", { k: "buy" });
    expect(play(s, "a", { k: "build", tile: prony }).tiles[prony]!.level).toBe(1);
  });

  it("monte la région ensemble jusqu'aux hôtels, et la redescend dans l'ordre inverse", () => {
    let s = game();
    own(s, "a", ...regionTiles(3));
    P(s, "a").cash = 90_000;
    for (let level = 1; level <= MAX_LEVEL; level++) {
      s = play(s, "a", { k: "build", tile: goro });
      if (level < MAX_LEVEL) expect(fail(s, "a", { k: "build", tile: goro })).toBe("Monte d'abord Yaté et Prony : la région se construit ensemble.");
      s = play(play(s, "a", { k: "build", tile: yate }), "a", { k: "build", tile: prony });
    }
    expect(regionTiles(3).map((i) => s.tiles[i]!.level)).toEqual([MAX_LEVEL, MAX_LEVEL, MAX_LEVEL]);
    expect(P(s, "a").cash).toBe(90_000 - regionTiles(3).reduce((a, i) => a + builtValue(TILES[i]!, MAX_LEVEL), 0));
    expect(fail(s, "a", { k: "build", tile: goro })).toMatch(/déjà un hôtel/);
    s = play(s, "a", { k: "sell", tile: goro });
    expect(fail(s, "a", { k: "sell", tile: goro })).toBe("Vends d'abord à Yaté et Prony : la région redescend ensemble.");
    s = play(play(s, "a", { k: "sell", tile: yate }), "a", { k: "sell", tile: prony });
    expect(play(s, "a", { k: "sell", tile: goro }).tiles[goro]!.level).toBe(MAX_LEVEL - 2);
    expect(stock(s)).toEqual({ houses: 32 - 12, hotels: 12 });
  });

  it("une région bâtie ne se gage pas, même sur un terrain nu", () => {
    let s = game();
    own(s, "a", ...regionTiles(3));
    s.tiles[goro]!.level = 1;
    for (const tile of [goro, yate]) expect(fail(s, "a", { k: "pledge", tile })).toMatch(/Vends d'abord les bâtiments/);
    s = play(s, "a", { k: "sell", tile: goro });
    expect(P(s, "a").cash).toBe(CASH + resaleOf(TILES[goro]!, 1));
    s = play(s, "a", { k: "pledge", tile: yate });
    expect(fail(s, "a", { k: "pledge", tile: yate })).toMatch(/déjà en gage/);
    s = play(s, "a", { k: "redeem", tile: yate });
    expect(P(s, "a").cash).toBe(CASH + resaleOf(TILES[goro]!, 1) + pledgeOf(yate) - redeemOf(yate));
  });

  it("une partie d'avant les vraies règles reprend au même tour, avec ses biens et ses réglages", () => {
    const old = { ...game({ jackpot: true, lapBonus: 1500 }), v: 2 as never } as MState & { landedOwn?: number };
    Object.assign(old.settings, { buyBuilt: true, buildOnLanding: true, regionBonus: true, maxRounds: 45 });
    old.landedOwn = goro;
    old.stage = { k: "bus", options: [goro] } as never;
    old.trades = [{ id: 1, from: "a", to: "b", give: offer({ cash: 10 }), get: offer() }];
    for (const k of ["doubles", "again", "exits", "estate", "sitOut"] as const) delete (old as Partial<MState>)[k];
    own(old, "a", goro);
    Object.assign(old.tiles[goro]!, { level: 3, builtAt: 4 });
    own(old, "b", ...regionTiles(6));
    for (const i of regionTiles(6)) old.tiles[i]!.level = 4;
    let s = upgradeState(JSON.parse(JSON.stringify(old)) as MState)!;
    expect(s).toMatchObject({ v: 4, stage: { k: "done" }, trades: [], doubles: 0, estate: [] });
    // Un hôtel reste un hôtel, une villa devient trois maisons.
    expect(regionTiles(6).map((i) => s.tiles[i]!.level)).toEqual([MAX_LEVEL, MAX_LEVEL]);
    expect(upgradeState(s)).toBe(s);
    const owing = upgradeState({ ...structuredClone(old), stage: { k: "debt", debts: [{ to: "b", amount: 90_000 }], reason: "loyer", fine: false } as never })!;
    expect(P(play(owing, "a", { k: "bankrupt" }), "a").bankrupt).toBe(true);
    const bidding = upgradeState({ ...structuredClone(old), stage: { k: "auction", tile: T("Koné"), bid: 500, bidder: "b", active: ["b", "c"], deadline: 9000 } as never })!;
    expect(play(bidding, "c", { k: "pass" }).tiles[T("Koné")]!.owner).toBe("b");
    expect(s).not.toHaveProperty("landedOwn");
    expect(s.settings).toEqual({ ...defaultSettings("monoflop"), jackpot: true, lapBonus: 1500, maxRounds: 45 });
    expect(s.tiles[goro]).toEqual({ owner: "a", level: 3, pledged: false });
    expect(rentFor(s, goro, 0)).toBe(TILES[goro]!.rents![3]!);
    expect(buildRefusal(s, "a", goro)).toBe("Il te manque Yaté et Prony.");
    own(s, "a", yate, prony);
    expect(buildRefusal(s, "a", goro)).toMatch(/Monte d'abord/);
    s = play(play(s, "a", { k: "build", tile: yate }), "a", { k: "sell", tile: goro });
    expect(regionTiles(3).map((i) => s.tiles[i]!.level)).toEqual([1, 2, 0]);
    expect(upgradeState({ ...s, v: 1 as never })).toBeNull();
    // La salle garde ses autres réglages.
    const kept = parseSettings("monoflop", { ...defaultSettings("monoflop"), maxRounds: 45, buyBuilt: true, buildOnLanding: false, regionBonus: true });
    expect(kept).toMatchObject({ ok: true, value: { maxRounds: 45 } });
  });
});

describe("enchères", () => {
  const auction = () => play(landOn(game(), T("Anse Vata")), "a", { k: "decline" });
  it("mise libre, par pas de 10 F, en 20 s, plus 8 s par offre", () => {
    let s = auction();
    expect(nextDeadline(s)).toBe(21_000);
    expect(fail(s, "b", { k: "bid", amount: 9 })).toBe("Mise minimale : 10 F.");
    s = play(s, "b", { k: "bid", amount: 430 }, { rng: () => 0, now: 18_000 });
    expect(nextDeadline(s)).toBe(26_000);
    expect(fail(s, "c", { k: "bid", amount: 435 })).toMatch(/Mise minimale : 440/);
    expect(fail(s, "b", { k: "pass" })).toMatch(/meilleure offre/);
    const over = tick(s, { rng: () => 0, now: 26_000 })!;
    expect(over.state.tiles[T("Anse Vata")]!.owner).toBe("b");
    expect(P(over.state, "b").cash).toBe(CASH - 430);
  });

  it("les biens d'un joueur ruiné se vendent vite, et on peut n'en vouloir aucun", () => {
    let s = game();
    own(s, "a", T("Koné"), T("Tomo"), T("Goro"));
    P(s, "a").cash = 0;
    s.stage = debt("a", null, 90_000);
    s = play(s, "a", { k: "bankrupt" });
    expect(s).toMatchObject({ stage: { k: "auction", lot: "estate", deadline: 13_000, back: { k: "roll" } }, estate: { length: 2 } });
    s = play(s, "c", { k: "pass", all: true });
    s = play(s, "b", { k: "bid", amount: 10 });
    // c n'est plus consulté : la vente suivante n'attend que b.
    expect(s.stage).toMatchObject({ k: "auction", active: ["b"] });
    s = play(play(s, "b", { k: "bid", amount: 10 }), "b", { k: "pass" });
    expect(s).toMatchObject({ stage: { k: "roll" }, estate: [] });
    expect(s.players[s.turn]!.id).toBe("b");
  });

  it("sans enchères, les biens d'un joueur ruiné redeviennent libres et la dernière maison est au premier", () => {
    const s = game({ auctions: false });
    own(s, "a", T("Koné"));
    P(s, "a").cash = 0;
    s.stage = debt("a", null, 90_000);
    const out = play(s, "a", { k: "bankrupt" });
    expect(out).toMatchObject({ stage: { k: "roll" }, estate: [] });
    expect(out.tiles[T("Koné")]!.owner).toBeNull();
  });


  it("se clôt sans preneur, et sans enchère si l'option est coupée", () => {
    let s = auction();
    for (const id of ["a", "b", "c"]) s = play(s, id, { k: "pass" });
    expect(s.tiles[T("Anse Vata")]!.owner).toBeNull();
    expect(s.stage.k).toBe("done");
    expect(play(landOn(game({ auctions: false }), T("Anse Vata")), "a", { k: "decline" }).stage.k).toBe("done");
  });

  it("une pause décale les échéances", () => {
    expect(nextDeadline(shiftTime(auction(), 5000))).toBe(26_000);
  });
});

describe("échanges", () => {
  it("échange argent, biens et bons, et le journal dit qui a donné quoi", () => {
    let s = game();
    own(s, "a", T("Tomo"));
    own(s, "b", T("Koné"));
    P(s, "a").vouchers.exit = 1;
    s = play(s, "a", { k: "propose", to: "b", give: offer({ cash: 500, tiles: [T("Tomo")], exits: 1 }), get: offer({ tiles: [T("Koné")] }) });
    const r = applyMove(s, "b", { k: "accept", trade: 1 }, dice());
    if (!r.ok) throw new Error(r.error);
    expect(r.state.tiles[T("Tomo")]!.owner).toBe("b");
    expect(r.state.tiles[T("Koné")]!.owner).toBe("a");
    expect(P(r.state, "b")).toMatchObject({ cash: CASH + 500, vouchers: { exit: 1 } });
    expect(r.events).toContainEqual({ e: "trade", how: "accepted", trade: s.trades[0] });
  });

  it("distingue refus et annulation", () => {
    const s0 = game();
    own(s0, "b", T("Koné"));
    const s = play(s0, "a", { k: "propose", to: "b", give: offer({ cash: 10 }), get: offer({ tiles: [T("Koné")] }) });
    const how = (pid: string, k: "reject" | "cancel") => {
      const r = applyMove(s, pid, { k, trade: 1 }, dice());
      return r.ok ? r.events.map((e) => e.e === "trade" && e.how)[0] : r.error;
    };
    expect(how("b", "reject")).toBe("refused");
    expect(how("a", "cancel")).toBe("cancelled");
    expect(how("c", "reject")).toMatch(/n'existe plus/);
    expect(how("a", "reject")).toMatch(/n'existe plus/);
  });

  it("refuse ce qu'on n'a pas, un terrain bâti, un don, et revérifie à l'acceptation", () => {
    let s = game();
    own(s, "a", T("Tomo"));
    own(s, "b", T("Goro"));
    const goro = offer({ tiles: [T("Goro")] });
    expect(fail(s, "a", { k: "propose", to: "b", give: offer(), get: goro })).toMatch(/Donne quelque chose/);
    expect(offerRefusal(offer({ cash: 10 }), offer())).toMatch(/Demande quelque chose/);
    expect(offerRefusal(offer({ cash: 10 }), offer({ cash: 20 }))).toMatch(/ce serait un prêt/);
    expect(fail(s, "a", { k: "propose", to: "b", give: offer({ cash: 99_999 }), get: goro })).toMatch(/pas assez/);
    expect(fail(s, "a", { k: "propose", to: "b", give: offer({ tiles: [T("Koné")] }), get: goro })).toMatch(/n'appartient pas/);
    expect(fail(s, "a", { k: "propose", to: "a", give: offer({ cash: 1 }), get: goro })).toMatch(/invalide/);
    s.tiles[T("Tomo")]!.level = 1;
    expect(fail(s, "a", { k: "propose", to: "b", give: offer({ tiles: [T("Tomo")] }), get: goro })).toMatch(/vendre les bâtiments/);
    s = play(s, "a", { k: "propose", to: "b", give: offer({ cash: 10_000 }), get: goro });
    P(s, "a").cash = 5;
    expect(fail(s, "b", { k: "accept", trade: 1 })).toBe("Ana n'a pas 10000 F en ce moment.");
  });

  it("un bien mis en gage, bâti ou récupéré après l'offre la fait tomber, et le journal dit pourquoi", () => {
    const i = T("Tomo");
    const open = (pledged = false) => {
      const s = game();
      own(s, "a", ...regionTiles(0));
      s.tiles[i]!.pledged = pledged;
      return play(s, "a", { k: "propose", to: "b", give: offer({ tiles: [i] }), get: offer({ cash: 10 }) });
    };
    const lapse = (s: MState, move: MonoFlopMove) => {
      const r = applyMove(s, "a", move, dice());
      if (!r.ok) throw new Error(r.error);
      expect(r.state.trades).toEqual([]);
      expect(fail(r.state, "b", { k: "accept", trade: 1 })).toMatch(/n'existe plus/);
      return describeEvent(r.events.at(-1)!, r.state);
    };
    expect(lapse(open(), { k: "pledge", tile: i })).toBe("L'offre de Ana à Bob tombe : Tomo vient d'être mis en gage");
    expect(lapse(open(), { k: "build", tile: i })).toMatch(/Ana a bâti Tomo/);
    expect(lapse(open(), { k: "build", tile: T("Boulouparis") })).toMatch(/Ana a bâti la région de Tomo/);
    expect(lapse(open(true), { k: "redeem", tile: i })).toMatch(/Tomo n'est plus en gage/);
  });

  it("un bien déjà en gage se propose, clairement signalé", () => {
    let s = game();
    own(s, "a", T("Tomo"));
    s.tiles[T("Tomo")]!.pledged = true;
    s = play(s, "a", { k: "propose", to: "b", give: offer({ tiles: [T("Tomo")] }), get: offer({ cash: 10 }) });
    const t = s.trades[0]!;
    expect(offerText(t.give, t.pledged)).toBe("Tomo (en gage)");
    const done = play(s, "b", { k: "accept", trade: 1 });
    expect(done.tiles[T("Tomo")]).toMatchObject({ owner: "b", pledged: true });
    expect(P(done, "b").cash).toBe(CASH - 10 - interestOf(T("Tomo")));
    // Sans les 10 % dus à la banque, l'échange ne se conclut pas.
    P(s, "b").cash = 20;
    expect(fail(s, "b", { k: "accept", trade: 1 })).toMatch(/dus à la banque/);
  });

  it("un bien parti ailleurs fait tomber les autres offres qui le contiennent", () => {
    let s = game();
    own(s, "a", T("Lifou"));
    for (const to of ["b", "c"]) s = play(s, "a", { k: "propose", to, give: offer({ tiles: [T("Lifou")] }), get: offer({ cash: 10 }) });
    const r = applyMove(s, "b", { k: "accept", trade: 1 }, dice());
    if (!r.ok) throw new Error(r.error);
    expect(r.state.trades).toEqual([]);
    expect(r.events.at(-1)).toMatchObject({ e: "lapse", trade: { id: 2 }, why: "Lifou n'est plus à Ana" });
  });

  it("revérifie à l'acceptation, même si une offre rompue traîne dans une ancienne sauvegarde", () => {
    let s = game();
    own(s, "a", T("Tomo"));
    s = play(s, "a", { k: "propose", to: "b", give: offer({ tiles: [T("Tomo")] }), get: offer({ cash: 10 }) });
    s.tiles[T("Tomo")]!.pledged = true;
    expect(tradeRefusal(s, s.trades[0]!)).toMatch(/mis en gage/);
    expect(fail(s, "b", { k: "accept", trade: 1 })).toMatch(/mis en gage/);
  });

  it("une faillite fait tomber les offres du joueur, l'argent qui manque les suspend seulement", () => {
    let s = game();
    own(s, "b", T("Goro"));
    s = play(s, "b", { k: "propose", to: "a", give: offer({ tiles: [T("Goro")] }), get: offer({ cash: 5000 }) });
    P(s, "a").cash = 5;
    P(s, "a").pos = CAMP - 3;
    expect(play(s, "a", { k: "roll" }, dice(1, 2)).trades).toHaveLength(1);
    const f = forfeit(s, "a", dice())!;
    expect(f.state.trades).toEqual([]);
    expect(f.events.at(-1)).toMatchObject({ e: "lapse", why: "Ana a fait faillite" });
  });
});

describe("dettes, faillite et fin de partie", () => {
  const broke = () => {
    const s = game();
    own(s, "b", T("Anse Vata"));
    s.tiles[T("Anse Vata")]!.level = MAX_LEVEL;
    own(s, "a", T("Koné"));
    s.tiles[T("Koné")]!.level = 1;
    P(s, "a").cash = 100;
    P(s, "a").vouchers.exit = 1;
    return landOn(s, T("Anse Vata"));
  };

  it("laisse chercher l'argent, puis le créancier prend tout, et le journal le dit", () => {
    let s = broke();
    expect(s.stage).toMatchObject({ k: "debt", p: "a" });
    expect(fail(s, "a", { k: "pay" })).toMatch(/Il te manque/);
    expect(fail(s, "b", { k: "pay" })).toMatch(/Aucune dette/);
    s = play(s, "a", { k: "sell", tile: T("Koné") });
    const r = applyMove(s, "a", { k: "bankrupt" }, dice());
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    expect(P(s, "a").bankrupt).toBe(true);
    expect(s.tiles[T("Koné")]!.owner).toBe("b");
    expect(P(s, "b")).toMatchObject({ cash: CASH + 100 + resaleOf(TILES[T("Koné")]!, 1), vouchers: { exit: 1 } });
    expect(s.players[s.turn]!.id).toBe("b");
    expect(describeEvent(r.events.find((e) => e.e === "bankrupt")!, s)).toBe("Ana fait faillite envers Bob, qui reçoit Koné");
  });

  it("le créancier à sec cherche d'abord les 10 % des biens reçus en gage, puis le tour reprend", () => {
    let s = broke();
    own(s, "a", T("Goro"), T("Prony"));
    for (const n of ["Goro", "Prony"]) s.tiles[T(n)]!.pledged = true;
    P(s, "a").cash = 0;
    P(s, "b").cash = 0;
    s.tiles[T("Koné")]!.level = 0;
    s.tiles[T("Koné")]!.pledged = true;
    own(s, "b", T("Voh"));
    s = play(s, "a", { k: "bankrupt" });
    expect(s.stage).toMatchObject({ k: "debt", p: "b", debts: [{ to: null, amount: interestOf(T("Goro")) + interestOf(T("Prony")) + interestOf(T("Koné")) }], back: { k: "roll" } });
    expect(waitingFor(s)).toEqual(["b"]);
    s = play(play(s, "b", { k: "pledge", tile: T("Voh") }), "b", { k: "pay" });
    expect(s.stage.k).toBe("roll");
  });

  it("dû à plusieurs joueurs : l'argent se partage, les biens vont aux enchères", () => {
    let s = game();
    own(s, "a", T("Koné"));
    P(s, "a").cash = 300;
    s.stage = { ...debt("a", "b", 2000), debts: [{ to: "b", amount: 2000 }, { to: "c", amount: 1000 }] } as MState["stage"];
    s = play(s, "a", { k: "bankrupt" });
    expect(cash(s).slice(1)).toEqual([200, 100]);
    expect(s.stage).toMatchObject({ k: "auction", tile: T("Koné"), lot: "estate" });
  });

  it("couvrir sa dette : gage d'abord, garde ses régions, ne prend que le nécessaire, puis paie", () => {
    const s = game();
    own(s, "a", T("Tomo"), T("Koné"), T("Goro"), ...regionTiles(6));
    for (const i of regionTiles(6)) s.tiles[i]!.level = 1;
    P(s, "a").cash = 0;
    s.stage = debt("a", "b", 800);
    expect(coverPlan(s)!.steps).toEqual([{ tile: T("Koné"), how: "pledge", gain: pledgeOf(T("Koné")) }]);
    const paid = play(s, "a", { k: "cover" });
    expect(paid.stage.k).toBe("done");
    expect(P(paid, "b").cash).toBe(CASH + 800);
    // Une grosse dette : tout y passe, dans l'ordre, et le compte est bon.
    s.stage = debt("a", "b", 5400);
    const plan = coverPlan(s)!;
    expect(plan.missing).toBe(0);
    expect(plan.steps.findIndex((x) => x.how === "sell")).toBeGreaterThan(0);
    expect(coverText(plan.steps)).toBe("gager Koné et Tomo, vendre 1 bâtiment à Anse Vata et 1 bâtiment à Baie des Citrons, gager Anse Vata");
    expect(play(s, "a", { k: "cover" }).stage.k).toBe("done");
    s.stage = debt("a", "b", 90_000);
    expect(fail(s, "a", { k: "cover" })).toMatch(/Même en vendant/);
    expect(fail(play(s, "a", { k: "bankrupt" }), "b", { k: "cover" })).toMatch(/Aucune dette/);
  });

  it("couvrir sa dette quand la banque n'a plus de maisons : la région se vend d'un coup", () => {
    const s = game();
    own(s, "a", ...regionTiles(6));
    own(s, "c", ...regionTiles(0), ...regionTiles(5));
    for (const i of [...regionTiles(0), ...regionTiles(5)]) s.tiles[i]!.level = 4;
    for (const i of regionTiles(6)) s.tiles[i]!.level = MAX_LEVEL;
    P(s, "a").cash = 0;
    s.stage = debt("a", "b", 5000);
    expect(coverText(coverPlan(s)!.steps)).toBe("vendre toute la région de Anse Vata");
    const paid = play(s, "a", { k: "cover" });
    expect(P(paid, "a").cash).toBe(5000);
    expect(regionTiles(6).map((i) => paid.tiles[i]!.level)).toEqual([0, 0]);
  });

  it("l'heure passée, une dette se règle et une enchère s'adjuge avant le compte", () => {
    const now = 30 * 60_000;
    const owing = game({ timeLimitMin: 30 });
    own(owing, "a", T("Koné"));
    P(owing, "a").cash = 0;
    owing.stage = debt("a", "b", 800);
    const done = tick(owing, { rng: () => 0, now })!.state;
    expect(done.ended).toMatchObject({ winner: "b", reason: "time" });
    expect(P(done, "b").cash).toBe(CASH + 800);
    owing.stage = debt("a", "b", 90_000);
    expect(tick(owing, { rng: () => 0, now })!.state.ended).toMatchObject({ ranking: ["b", "c", "a"], reason: "time" });
    const bidding = play(play(landOn(game({ timeLimitMin: 30 }), T("Koné")), "a", { k: "decline" }), "b", { k: "bid", amount: 500 });
    const sold = tick(bidding, { rng: () => 0, now })!.state;
    expect(sold.tiles[T("Koné")]!.owner).toBe("b");
    expect(sold.ended?.reason).toBe("time");
  });

  it("se joue à six, jusqu'au dernier tour affiché", () => {
    const six = ["a", "b", "c", "d", "e", "f"].map((id, color) => ({ id, name: id, color }));
    const rng = seeded(4);
    let s = createGame(six, { ...defaultSettings("monoflop"), maxRounds: 8 }, { rng, now: 0 });
    for (let k = 0; k < 2000 && !s.ended; k++) {
      const now = k * 1000;
      s = (s.stage.k === "auction" ? tick(s, { rng, now: now + 60_000 }) : autoPlay(s, waitingFor(s)[0]!, { rng, now }))!.state;
    }
    expect(s.ended).toMatchObject({ reason: "rounds" });
    expect(s.ended!.ranking).toHaveLength(6);
    expect(s.round).toBe(8);
  });

  it("le dernier debout gagne", () => {
    const s = play(broke(), "a", { k: "bankrupt" });
    const end = forfeit(s, "c", dice())!.state;
    expect(end.ended).toEqual({ winner: "b", ranking: ["b", "c", "a"], reason: "last" });
    expect(fail(end, "b", { k: "roll" })).toMatch(/terminée/);
  });

  it("limite de tours ou de temps : le plus gros patrimoine gagne", () => {
    let s = game({ maxRounds: 1 }, 2);
    own(s, "a", T("Baie des Citrons"));
    P(s, "a").cash = 11_000;
    expect(netWorth(s, P(s, "a"))).toBe(15_700);
    s.turn = 1;
    s.stage = { k: "done" };
    s = play(s, "b", { k: "end" });
    expect(s.ended).toMatchObject({ winner: "a", reason: "rounds" });
    const t = game({ timeLimitMin: 30 });
    expect(nextDeadline(t)).toBe(30 * 60_000);
    expect(tick(t, { rng: () => 0, now: 30 * 60_000 })!.state.ended?.reason).toBe("time");
    expect(tick(t, { rng: () => 0, now: 1000 })).toBeNull();
  });

  it("un abandon met les biens en vente, sans couper l'enchère en cours, et passe la main", () => {
    let s = play(landOn(game(), T("Koné")), "a", { k: "decline" });
    own(s, "a", T("Tomo"));
    s = play(s, "a", { k: "bid", amount: 500 });
    s = forfeit(s, "a", dice())!.state;
    expect(s.stage).toMatchObject({ k: "auction", tile: T("Koné"), bidder: null, active: ["b", "c"] });
    for (const id of ["b", "c"]) s = play(s, id, { k: "pass" });
    expect(s.stage).toMatchObject({ k: "auction", tile: T("Tomo"), lot: "estate" });
    for (const id of ["b", "c"]) s = play(s, id, { k: "pass" });
    expect(s.tiles[T("Tomo")]!.owner).toBeNull();
    expect(s.stage.k).toBe("roll");
    expect(s.players[s.turn]!.id).toBe("b");
    // Une dette envers celui qui part revient à la banque, même derrière la vente de ses biens.
    const d = forfeit(broke(), "b", dice())!.state;
    expect(d.stage).toMatchObject({ k: "auction", back: { k: "debt", debts: [{ to: null }] } });
  });
});

describe("tour automatique et secrets", () => {
  it("joue prudemment : lance, refuse l'achat, finit", () => {
    let s = game({ auctions: false });
    P(s, "a").pos = 2;
    expect(waitingFor(s)).toEqual(["a"]);
    expect(autoPlay(s, "b", dice())).toBeNull();
    const first = autoPlay(s, "a", dice(1, 2))!;
    expect(first.events[0]).toEqual({ e: "auto", p: "a" });
    s = first.state;
    expect(autoPlay(s, "a", dice())!.events.some((e) => e.e === "auto")).toBe(false);
    s = autoPlay(s, "a", dice())!.state;
    expect(s.tiles.every((o) => !o.owner)).toBe(true);
    s = autoPlay(s, "a", dice())!.state;
    expect(s.players[s.turn]!.id).toBe("b");
  });

  it("se retire d'une enchère au lieu de faire attendre la table", () => {
    const s = play(play(landOn(game(), T("Koné")), "a", { k: "decline" }), "b", { k: "bid", amount: 500 });
    expect(waitingFor(s)).toEqual(["a", "c"]);
    const out = autoPlay(autoPlay(s, "a", dice())!.state, "c", dice())!;
    expect(out.state.tiles[T("Koné")]!.owner).toBe("b");
    expect(out.events.some((e) => e.e === "auto")).toBe(false);
  });

  it("paie ses dettes en gageant puis en vendant, et ne fait faillite qu'en dernier", () => {
    let s = game();
    own(s, "a", T("Koné"), T("Goro"));
    s.tiles[T("Koné")]!.level = 1;
    P(s, "a").cash = 0;
    s.stage = debt("a", null, 1500, true);
    for (let k = 0; k < 6 && s.stage.k === "debt"; k++) s = autoPlay(s, "a", dice())!.state;
    expect(P(s, "a").bankrupt).toBe(false);
    expect(s.stage.k).toBe("done");
  });

  it("la vue ne montre pas l'ordre des paquets", () => {
    expect("decks" in toView(game())).toBe(false);
  });

  it("le schéma des coups refuse les cases hors plateau et les clés inconnues", () => {
    expect(MonoFlopMoveSchema.safeParse({ k: "build", tile: SIZE }).success).toBe(false);
    expect(MonoFlopMoveSchema.safeParse({ k: "roll", triche: 6 }).success).toBe(false);
    expect(MonoFlopMoveSchema.safeParse({ k: "propose", to: "b", give: offer({ tiles: [1, 1] }), get: offer() }).success).toBe(false);
    expect(MonoFlopMoveSchema.safeParse({ k: "bid", amount: 1.5 }).success).toBe(false);
    for (const k of ["bus", "stay"]) expect(MonoFlopMoveSchema.safeParse({ k, tile: 1 }).success).toBe(false);
  });

  it("partie d'avant le retrait des bons de loyer et de chantier : elle reprend sans eux, paquet compris", () => {
    const old = game() as unknown as { v: number; players: { vouchers: Record<string, number> }[]; decks: { custom: number[] }; log: unknown[] };
    old.v = 3;
    old.players[0]!.vouchers = { exit: 1, rent: 1, build: 2 };
    // Quinze cartes alors : la 9e et la 10e étaient les bons, la 13e « Tonton est passé ».
    old.decks.custom = [9, 13, 0, 10, 14, 1, 2, 3, 4, 5, 6, 7, 8, 11, 12];
    old.log = [{ e: "card", p: "a", deck: "custom", card: 9 }, { e: "voucher", p: "a", v: "rent", used: false }, { e: "card", p: "a", deck: "custom", card: 13 }];
    const s = upgradeState(JSON.parse(JSON.stringify(old)) as MState)!;
    expect(s.v).toBe(4);
    expect(s.players[0]!.vouchers).toEqual({ exit: 1 });
    expect([...s.decks.custom].sort((x, y) => x - y)).toEqual(CARDS.custom.map((_, i) => i));
    expect(CARDS.custom[s.decks.custom[0]!]!.title).toBe("Tonton est passé");
    expect(s.log).toEqual([{ e: "card", p: "a", deck: "custom", card: CARDS.custom.findIndex((c) => c.title === "Tonton est passé") }]);
  });
});
