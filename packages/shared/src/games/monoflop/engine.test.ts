import { describe, expect, it } from "vitest";
import { defaultSettings, parseSettings } from "../../games.js";
import { seeded } from "../test-utils.js";
import { BAIL, CAMP, MAX_LEVEL, REGIONS, SIZE, TILES, builtValue, levelCost, minBid, pledgeOf, redeemOf, regionTiles, resaleOf } from "./board.js";
import { CARDS, type Deck } from "./cards.js";
import { applyMove, autoPlay, buildRefusal, coverPlan, createGame, forfeit, netWorth, nextDeadline, ownedBy, rentFor, shiftTime, tick, toView, tradeRefusal, upgradeState, waitingFor, type Ctx, type MState } from "./engine.js";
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

  it("un double est une bonne pêche : 50 par point, sans rejouer", () => {
    const s = play(game(), "a", { k: "roll" }, dice(3, 3));
    expect(P(s, "a").cash).toBe(CASH + 300);
    expect(P(s, "a").pos).toBe(6);
  });

  it("verse la prime à chaque retour à Tontouta", () => {
    let s = game();
    P(s, "a").pos = SIZE - 2;
    s = play(s, "a", { k: "roll" }, dice(1, 2));
    expect(P(s, "a")).toMatchObject({ pos: 1, cash: CASH + 1500 });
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

  it("un bien en gage ne rapporte rien, et le bon « loyer offert » sert tout seul", () => {
    const i = T("Goro");
    const s = game();
    own(s, "b", i);
    s.tiles[i]!.pledged = true;
    expect(cash(landOn(s, i))).toEqual([0, 0, 0]);
    s.tiles[i]!.pledged = false;
    P(s, "a").vouchers.rent = 1;
    const after = landOn(s, i);
    expect(cash(after)).toEqual([0, 0, 0]);
    expect(P(after, "a").vouchers.rent).toBe(0);
  });
});

describe("cagnotte de la Place des Cocotiers", () => {
  it("ne reçoit que les taxes et les amendes, jamais un achat, un chantier ou une enchère", () => {
    let s = play(landOn(game(), T("Koné")), "a", { k: "buy" });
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
    let a = play(landOn(game(), T("Koné")), "a", { k: "decline" });
    a = play(a, "b", { k: "bid", amount: 500 });
    for (const id of ["a", "c"]) a = play(a, id, { k: "pass" });
    expect(a.tiles[T("Koné")]!.owner).toBe("b");
    expect(a.pot).toBe(0);
    // Loyer et cartes entre joueurs.
    const r = game();
    own(r, "b", T("Goro"));
    expect(landOn(r, T("Goro")).pot).toBe(0);
    // Taxe, amende, caution : oui.
    expect(landOn(game(), T("Taxe sur le sucre")).pot).toBe(650);
    expect(landOn(game(), T("Gendarmerie Nationale"), 3).pot).toBe(600);
    const c = game();
    Object.assign(P(c, "a"), { pos: CAMP, held: true });
    expect(play(c, "a", { k: "bail" }).pot).toBe(BAIL[0]);
  });

  it("se rafle en s'arrêtant sur la place, et reste vide si la règle est coupée", () => {
    const s = game();
    s.pot = 1250;
    const after = landOn(s, T("Place des Cocotiers"));
    expect(P(after, "a").cash).toBe(CASH + 1250);
    expect(after.pot).toBe(0);
    expect(landOn(game({ jackpot: false }), T("Taxe sur le sucre")).pot).toBe(0);
  });

  it("reçoit aussi une taxe payée après avoir cherché l'argent", () => {
    let s = game();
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

  it("Ruamm : chacun cotise pour le plus pauvre", () => {
    const s = game();
    P(s, "c").cash = 100;
    P(s, "b").cash = 200;
    const after = landOn(s, T("Ruamm"));
    expect(after.players.map((p) => p.cash)).toEqual([CASH - 250, 0, 550]);
  });

  it("gendarmerie : 1-2 le Camp Est, 3-4 l'amende, 5-6 bonne route", () => {
    const at = (d: number) => P(landOn(game(), T("Gendarmerie Nationale"), d), "a");
    expect(at(2)).toMatchObject({ held: true, pos: CAMP, cash: CASH });
    expect(at(4)).toMatchObject({ held: false, cash: CASH - 600 });
    expect(at(5)).toMatchObject({ held: false, cash: CASH });
  });

  it("Place des Cocotiers : le bus mène à un de ses biens", () => {
    const goro = T("Goro");
    let s = game();
    own(s, "a", goro);
    own(s, "b", T("Koné"));
    s = landOn(s, T("Place des Cocotiers"));
    expect(s.stage).toEqual({ k: "bus", options: [goro] });
    expect(fail(s, "a", { k: "bus", tile: T("Koné") })).toMatch(/tes biens/);
    expect(play(s, "a", { k: "stay" }).stage.k).toBe("done");
    s = play(s, "a", { k: "bus", tile: goro });
    expect(P(s, "a")).toMatchObject({ pos: goro, cash: CASH });
  });

  it("sans aucun bien, pas de bus à prendre", () => {
    expect(landOn(game(), T("Place des Cocotiers")).stage.k).toBe("done");
  });
});

describe("Camp Est", () => {
  const held = (nights = 0) => {
    const s = game();
    Object.assign(P(s, "a"), { pos: CAMP, held: true, nights });
    return s;
  };
  it("on sort pour bonne conduite avec 9, puis 7, et la troisième fois quoi qu'il arrive", () => {
    let s = play(held(), "a", { k: "roll" }, dice(4, 4));
    expect(P(s, "a")).toMatchObject({ held: true, nights: 1, pos: CAMP });
    expect(s.stage.k).toBe("done");
    s = play(held(), "a", { k: "roll" }, dice(4, 5));
    expect(P(s, "a")).toMatchObject({ held: false, pos: CAMP + 9 });
    expect(P(play(held(1), "a", { k: "roll" }, dice(3, 4)), "a").held).toBe(false);
    expect(P(play(held(2), "a", { k: "roll" }, dice(1, 1)), "a")).toMatchObject({ held: false, pos: CAMP + 2 });
  });

  it("la caution baisse à chaque nuit ; un bon de sortie la remplace", () => {
    expect(P(play(held(), "a", { k: "bail" }), "a").cash).toBe(CASH - 900);
    expect(P(play(held(2), "a", { k: "bail" }), "a").cash).toBe(CASH - 300);
    const s = held();
    expect(fail(s, "a", { k: "exit" })).toMatch(/pas de bon/);
    P(s, "a").vouchers.exit = 1;
    const out = play(s, "a", { k: "exit" });
    expect(P(out, "a")).toMatchObject({ held: false, cash: CASH });
    expect(P(out, "a").vouchers.exit).toBe(0);
    expect(out.stage.k).toBe("roll");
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

  it("bons : un chantier offert suit les règles d'un chantier payé", () => {
    let s = drawCard("custom", "Diplôme en poche", (x) => own(x, "a", T("Koné")));
    expect(fail(s, "a", { k: "build", tile: T("Koné") })).toBe("Il te manque Pouembout et Voh.");
    own(s, "a", ...regionTiles(1));
    P(s, "a").cash = 0;
    s = play(s, "a", { k: "build", tile: T("Koné") });
    expect(s.tiles[T("Koné")]!.level).toBe(1);
    expect(P(s, "a")).toMatchObject({ cash: 0, vouchers: { build: 0 } });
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

  it("construit à son tour, avant ou après les dés, de n'importe où", () => {
    let s = game();
    own(s, "a", ...regionTiles(3));
    own(s, "b", ...regionTiles(6));
    s = play(s, "a", { k: "build", tile: goro });
    expect(fail(s, "b", { k: "build", tile: T("Anse Vata") })).toBe("Tu construiras à ton tour.");
    s = landOn(s, T("Tomo"));
    expect(fail(s, "a", { k: "build", tile: prony })).toMatch(/Décide d'abord/);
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
  });

  it("vend un bâtiment à 60 % ; une région bâtie ne se gage pas, même sur un terrain nu", () => {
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

  it("une partie de l'ancienne règle reprend : ce qui est bâti reste, se revend, et remonte région réunie", () => {
    const old = game() as MState & { landedOwn?: number };
    Object.assign(old.settings, { buyBuilt: true, buildOnLanding: true, regionBonus: true, maxRounds: 45 });
    old.landedOwn = goro;
    own(old, "a", goro);
    Object.assign(old.tiles[goro]!, { level: 3, builtAt: 4 });
    let s = upgradeState(JSON.parse(JSON.stringify(old)) as MState)!;
    expect(s).not.toHaveProperty("landedOwn");
    expect(s.settings).toEqual({ ...defaultSettings("monoflop"), maxRounds: 45 });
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
  it("impose 10 % du prix, 20 s, plus 8 s par offre", () => {
    let s = auction();
    expect(minBid(T("Anse Vata"))).toBe(430);
    expect(nextDeadline(s)).toBe(21_000);
    expect(fail(s, "b", { k: "bid", amount: 420 })).toBe("Mise minimale : 430 F.");
    s = play(s, "b", { k: "bid", amount: 430 }, { rng: () => 0, now: 18_000 });
    expect(nextDeadline(s)).toBe(26_000);
    expect(fail(s, "c", { k: "bid", amount: 435 })).toMatch(/Mise minimale : 650/);
    expect(fail(s, "b", { k: "pass" })).toMatch(/meilleure offre/);
    const over = tick(s, { rng: () => 0, now: 26_000 })!;
    expect(over.state.tiles[T("Anse Vata")]!.owner).toBe("b");
    expect(P(over.state, "b").cash).toBe(CASH - 430);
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
    const s = play(game(), "a", { k: "propose", to: "b", give: offer({ cash: 10 }), get: offer() });
    const how = (pid: string, k: "reject" | "cancel") => {
      const r = applyMove(s, pid, { k, trade: 1 }, dice());
      return r.ok ? r.events.map((e) => e.e === "trade" && e.how)[0] : r.error;
    };
    expect(how("b", "reject")).toBe("refused");
    expect(how("a", "cancel")).toBe("cancelled");
    expect(how("c", "reject")).toMatch(/n'existe plus/);
    expect(how("a", "reject")).toMatch(/n'existe plus/);
  });

  it("refuse ce qu'on n'a pas, un terrain bâti, une offre vide, et revérifie à l'acceptation", () => {
    let s = game();
    own(s, "a", T("Tomo"));
    expect(fail(s, "a", { k: "propose", to: "b", give: offer(), get: offer() })).toMatch(/vide/);
    expect(fail(s, "a", { k: "propose", to: "b", give: offer({ cash: 99_999 }), get: offer() })).toMatch(/pas assez/);
    expect(fail(s, "a", { k: "propose", to: "b", give: offer({ tiles: [T("Koné")] }), get: offer() })).toMatch(/n'appartient pas/);
    expect(fail(s, "a", { k: "propose", to: "a", give: offer({ cash: 1 }), get: offer() })).toMatch(/invalide/);
    s.tiles[T("Tomo")]!.level = 1;
    expect(fail(s, "a", { k: "propose", to: "b", give: offer({ tiles: [T("Tomo")] }), get: offer() })).toMatch(/vendre les bâtiments/);
    s = play(s, "a", { k: "propose", to: "b", give: offer({ cash: 10_000 }), get: offer() });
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
    expect(play(s, "b", { k: "accept", trade: 1 }).tiles[T("Tomo")]).toMatchObject({ owner: "b", pledged: true });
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
    s = play(s, "b", { k: "propose", to: "a", give: offer({ cash: 10 }), get: offer({ cash: 5000 }) });
    P(s, "a").cash = 5;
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
    s.tiles[T("Anse Vata")]!.level = 4;
    own(s, "a", T("Koné"));
    s.tiles[T("Koné")]!.level = 1;
    P(s, "a").cash = 100;
    P(s, "a").vouchers.exit = 1;
    return landOn(s, T("Anse Vata"));
  };

  it("laisse chercher l'argent, puis déclare faillite au profit du créancier", () => {
    let s = broke();
    expect(s.stage.k).toBe("debt");
    expect(fail(s, "a", { k: "pay" })).toMatch(/Il te manque/);
    s = play(s, "a", { k: "sell", tile: T("Koné") });
    s = play(s, "a", { k: "bankrupt" });
    expect(P(s, "a").bankrupt).toBe(true);
    expect(s.tiles[T("Koné")]!.owner).toBe("b");
    expect(P(s, "b")).toMatchObject({ cash: CASH + 100 + resaleOf(TILES[T("Koné")]!, 1), vouchers: { exit: 1 } });
    expect(s.players[s.turn]!.id).toBe("b");
  });

  it("le créancier est remboursé, sans plus : les biens en trop redeviennent libres", () => {
    let s = broke();
    own(s, "a", T("Koutio"), T("Auteuil"), T("Goro"), T("Prony"), T("Tomo"));
    const due = s.stage.k === "debt" ? s.stage.debts[0]!.amount : 0;
    const r = applyMove(s, "a", { k: "bankrupt" }, dice());
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    const got = ownedBy(s, "b").filter((i) => i !== T("Anse Vata"));
    const value = got.reduce((a, i) => a + TILES[i]!.price!, 0) + P(s, "b").cash - CASH;
    expect(value).toBeGreaterThanOrEqual(due);
    expect(value - due).toBeLessThan(Math.min(...got.map((i) => TILES[i]!.price!)));
    expect(s.tiles[T("Tomo")]).toMatchObject({ owner: null, pledged: false });
    expect(describeEvent(r.events.find((e) => e.e === "bankrupt")!, s)).toMatch(/envers Bob, qui reçoit Auteuil.*De nouveau libres : .*Tomo/);
  });

  it("couvrir sa dette : gage d'abord, garde ses régions, ne prend que le nécessaire, puis paie", () => {
    const s = game();
    own(s, "a", T("Tomo"), T("Koné"), T("Goro"), ...regionTiles(6));
    for (const i of regionTiles(6)) s.tiles[i]!.level = 1;
    P(s, "a").cash = 0;
    s.stage = { k: "debt", debts: [{ to: "b", amount: 900 }], reason: "test", fine: false };
    expect(coverPlan(s)!.steps).toEqual([{ tile: T("Koné"), how: "pledge", gain: pledgeOf(T("Koné")) }]);
    const paid = play(s, "a", { k: "cover" });
    expect(paid.stage.k).toBe("done");
    expect(P(paid, "b").cash).toBe(CASH + 900);
    // Une grosse dette : tout y passe, dans l'ordre, et le compte est bon.
    s.stage.debts[0]!.amount = 6000;
    const plan = coverPlan(s)!;
    expect(plan.missing).toBe(0);
    expect(plan.steps.findIndex((x) => x.how === "sell")).toBeGreaterThan(0);
    expect(coverText(plan.steps)).toBe("gager Koné et Tomo, vendre 1 niveau à Baie des Citrons et 1 niveau à Anse Vata, gager Anse Vata");
    expect(play(s, "a", { k: "cover" }).stage.k).toBe("done");
    s.stage.debts[0]!.amount = 90_000;
    expect(fail(s, "a", { k: "cover" })).toMatch(/Même en vendant/);
    expect(fail(play(s, "a", { k: "bankrupt" }), "b", { k: "cover" })).toMatch(/Aucune dette/);
  });

  it("l'heure passée, une dette se règle et une enchère s'adjuge avant le compte", () => {
    const now = 30 * 60_000;
    const owing = game({ timeLimitMin: 30 });
    own(owing, "a", T("Koné"));
    P(owing, "a").cash = 0;
    owing.stage = { k: "debt", debts: [{ to: "b", amount: 900 }], reason: "test", fine: false };
    const done = tick(owing, { rng: () => 0, now })!.state;
    expect(done.ended).toMatchObject({ winner: "b", reason: "time" });
    expect(P(done, "b").cash).toBe(CASH + 900);
    owing.stage.debts[0]!.amount = 90_000;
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
      s = (s.stage.k === "auction" ? tick(s, { rng, now: now + 60_000 }) : autoPlay(s, s.players[s.turn]!.id, { rng, now }))!.state;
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

  it("un abandon rend les biens, clôt ce qui le concerne et passe la main", () => {
    let s = play(landOn(game(), T("Koné")), "a", { k: "decline" });
    own(s, "a", T("Tomo"));
    s = play(s, "a", { k: "bid", amount: 500 });
    s = forfeit(s, "a", dice())!.state;
    expect(s.tiles[T("Tomo")]!.owner).toBeNull();
    expect(s.players[s.turn]!.id).toBe("b");
    // Une dette envers celui qui part revient à la banque.
    const d = forfeit(broke(), "b", dice())!.state;
    expect(d.stage.k === "debt" && d.stage.debts[0]!.to).toBeNull();
  });
});

describe("tour automatique et secrets", () => {
  it("joue prudemment : lance, refuse l'achat, reste sur la place, finit", () => {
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

  it("paie ses dettes en gageant puis en vendant, et ne fait faillite qu'en dernier", () => {
    let s = game();
    own(s, "a", T("Koné"), T("Goro"));
    s.tiles[T("Koné")]!.level = 1;
    P(s, "a").cash = 0;
    s.stage = { k: "debt", debts: [{ to: null, amount: 1500 }], reason: "test", fine: true };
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
  });
});
