import { describe, expect, it } from "vitest";
import { defaultSettings } from "../../games.js";
import { BOARD, HOTEL_SUPPLY, HOUSE_SUPPLY, JAIL_FINE, groupTiles, maxLevel, mortgageValue, unmortgageCost } from "./board.js";
import { CARDS } from "./cards.js";
import { theme } from "./themes.js";
import { applyMove, createGame, nextDeadline, rentFor, tick, tilesOf, type CState, type Ctx } from "./engine.js";
import type { MonoFlopMove } from "./moves.js";

/** PRNG déterministe (mulberry32) pour les tests. */
export function seeded(seed: number): (n: number) => number {
  let a = seed >>> 0;
  return (n: number) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

const PLAYERS = [
  { id: "a", name: "Ana", color: 1 },
  { id: "b", name: "Bob", color: 2 },
  { id: "c", name: "Cy", color: 3 },
];

/** Préréglage « classique » (plateau à usines, règles du jeu de société traditionnel). */
const CLASSIC = {
  board: "bizarres",
  groupBuilding: true,
  groupDoubleRent: true,
  evenBuilding: true,
  buyWithHouses: false,
  buildOnLanding: false,
} as const;

function game(settings: Partial<ReturnType<typeof defaultSettings<"monoflop">>> = {}, n = 3): CState {
  const s = createGame(PLAYERS.slice(0, n), { ...defaultSettings("monoflop"), ...CLASSIC, ...settings }, { rng: seeded(1), now: 0 });
  // Ordre fixe a, b, c pour la lisibilité des tests.
  s.players.sort((x, y) => x.id.localeCompare(y.id));
  s.log = [];
  return s;
}

/** Contexte dont les dés sont imposés : dice(3, 4) → 3 puis 4. */
function dice(...values: number[]): Ctx {
  const q = [...values];
  return { rng: () => (q.shift() ?? 1) - 1, now: 1000 };
}

function play(s: CState, pid: string, move: MonoFlopMove, ctx: Ctx = dice()): CState {
  const r = applyMove(s, pid, move, ctx);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function fail(s: CState, pid: string, move: MonoFlopMove, ctx: Ctx = dice()): string {
  const r = applyMove(s, pid, move, ctx);
  if (r.ok) throw new Error("le coup aurait dû être refusé");
  return r.error;
}

const P = (s: CState, id: string) => s.players.find((p) => p.id === id)!;
const own = (s: CState, pid: string, ...tiles: number[]) => tiles.forEach((i) => (s.tiles[i]!.owner = pid));

describe("plateau", () => {
  it("a 40 cases, 22 rues en 8 quartiers, 4 téléphériques et 2 usines", () => {
    expect(BOARD).toHaveLength(40);
    expect(BOARD.filter((t) => t.kind === "street")).toHaveLength(22);
    expect(new Set(BOARD.filter((t) => t.kind === "street").map((t) => t.group)).size).toBe(8);
    expect(BOARD.filter((t) => t.kind === "cable")).toHaveLength(4);
    expect(BOARD.filter((t) => t.kind === "utility")).toHaveLength(2);
    BOARD.forEach((t, i) => expect(t.i).toBe(i));
  });

  it("a des loyers croissants avec les constructions", () => {
    for (const t of BOARD.filter((x) => x.kind === "street")) {
      for (let k = 1; k < 6; k++) expect(t.rents![k]!).toBeGreaterThan(t.rents![k - 1]!);
    }
  });

  it("a un bon de sortie par paquet", () => {
    expect(CARDS.rumeur.filter((c) => c.effect.k === "jailCard")).toHaveLength(1);
    expect(CARDS.arrete.filter((c) => c.effect.k === "jailCard")).toHaveLength(1);
  });
});

describe("tour de jeu", () => {
  it("lance, avance, propose l'achat, puis passe au suivant", () => {
    let s = game();
    expect(fail(s, "b", { k: "roll" })).toMatch(/pas ton tour/);
    s = play(s, "a", { k: "roll" }, dice(1, 2));
    expect(P(s, "a").pos).toBe(3);
    expect(s.stage).toEqual({ k: "buy", tile: 3 });
    expect(fail(s, "a", { k: "end" })).toMatch(/action en cours/);
    s = play(s, "a", { k: "buy" });
    expect(s.tiles[3]!.owner).toBe("a");
    expect(P(s, "a").cash).toBe(1500 - BOARD[3]!.price!);
    expect(s.stage.k).toBe("done");
    s = play(s, "a", { k: "end" });
    expect(s.players[s.turn]!.id).toBe("b");
    expect(s.stage.k).toBe("roll");
  });

  it("verse la prime en passant l'Hôtel de Ville", () => {
    let s = game();
    P(s, "a").pos = 38;
    s = play(s, "a", { k: "roll" }, dice(1, 2)); // 38 → 1
    expect(P(s, "a").pos).toBe(1);
    expect(P(s, "a").cash).toBe(1700);
  });

  it("règle maison : prime doublée en s'arrêtant pile sur l'Hôtel de Ville", () => {
    let s = game({ exactStartBonus: true });
    P(s, "a").pos = 37;
    s = play(s, "a", { k: "roll" }, dice(1, 2));
    expect(P(s, "a").cash).toBe(1900);
    s = game();
    P(s, "a").pos = 37;
    s = play(s, "a", { k: "roll" }, dice(1, 2));
    expect(P(s, "a").cash).toBe(1700);
  });

  it("fait rejouer après un double, et envoie à la Fourrière au troisième", () => {
    let s = game();
    s = play(s, "a", { k: "roll" }, dice(2, 2)); // case 4 : taxe
    expect(s.stage.k).toBe("roll");
    s = play(s, "a", { k: "roll" }, dice(3, 3)); // case 10 : simple visite
    expect(s.stage.k).toBe("roll");
    s = play(s, "a", { k: "roll" }, dice(1, 1));
    expect(P(s, "a").inJail).toBe(true);
    expect(P(s, "a").pos).toBe(10);
    expect(s.stage.k).toBe("done");
  });

  it("envoie à la Fourrière depuis la Rafle des Pigeons, sans prime", () => {
    let s = game();
    P(s, "a").pos = 25;
    s = play(s, "a", { k: "roll" }, dice(2, 3));
    expect(P(s, "a")).toMatchObject({ pos: 10, inJail: true, cash: 1500 });
  });
});

describe("Fourrière", () => {
  const jailed = () => {
    const s = game();
    Object.assign(P(s, "a"), { pos: 10, inJail: true });
    return s;
  };

  it("libère sur un double, sans relancer", () => {
    let s = play(jailed(), "a", { k: "roll" }, dice(3, 3));
    expect(P(s, "a")).toMatchObject({ inJail: false, pos: 16 });
    s = play(s, "a", { k: "decline" });
    expect(s.stage.k).not.toBe("roll");
  });

  it("force l'amende au troisième échec, puis avance", () => {
    let s = jailed();
    for (let k = 0; k < 2; k++) {
      s = play(s, "a", { k: "roll" }, dice(1, 2));
      expect(P(s, "a").inJail).toBe(true);
      s.turn = 0;
      s.stage = { k: "roll" };
    }
    s = play(s, "a", { k: "roll" }, dice(1, 2));
    expect(P(s, "a")).toMatchObject({ inJail: false, pos: 13, cash: 1500 - JAIL_FINE });
  });

  it("permet de payer l'amende ou d'utiliser un bon avant de lancer", () => {
    let s = play(jailed(), "a", { k: "jailPay" });
    expect(P(s, "a")).toMatchObject({ inJail: false, cash: 1500 - JAIL_FINE });
    s = jailed();
    expect(fail(s, "a", { k: "jailCard" })).toMatch(/bon/);
    P(s, "a").jailCards = ["rumeur"];
    const before = s.decks.rumeur.length;
    s = play(s, "a", { k: "jailCard" });
    expect(P(s, "a").inJail).toBe(false);
    expect(s.decks.rumeur).toHaveLength(before + 1);
  });

  it("règle maison : pas de loyer depuis la Fourrière", () => {
    let s = game({ jailRent: false });
    own(s, "b", 3);
    Object.assign(P(s, "b"), { pos: 10, inJail: true });
    s = play(s, "a", { k: "roll" }, dice(1, 2));
    expect(P(s, "b").cash).toBe(1500);
  });

  it("continue d'encaisser les loyers depuis la Fourrière", () => {
    let s = game();
    own(s, "b", 3);
    Object.assign(P(s, "b"), { pos: 10, inJail: true });
    s = play(s, "a", { k: "roll" }, dice(1, 2));
    expect(P(s, "b").cash).toBe(1500 + BOARD[3]!.rents![0]!);
  });
});

describe("loyers", () => {
  it("double le loyer d'une rue nue quand le quartier est complet", () => {
    const s = game();
    own(s, "b", 1);
    expect(rentFor(s, 1, 7)).toBe(BOARD[1]!.rents![0]);
    own(s, "b", 3);
    expect(rentFor(s, 1, 7)).toBe(BOARD[1]!.rents![0]! * 2);
    s.tiles[1]!.houses = 2;
    expect(rentFor(s, 1, 7)).toBe(BOARD[1]!.rents![2]);
    s.tiles[1]!.mortgaged = true;
    expect(rentFor(s, 1, 7)).toBe(0);
  });

  it("calcule téléphériques et usines selon le nombre possédé", () => {
    const s = game();
    own(s, "b", 5);
    expect(rentFor(s, 5, 7)).toBe(20);
    own(s, "b", 15, 25);
    expect(rentFor(s, 5, 7)).toBe(90);
    own(s, "b", 12);
    expect(rentFor(s, 12, 7)).toBe(35);
    own(s, "b", 28);
    expect(rentFor(s, 12, 7)).toBe(84);
  });

  it("fait payer le loyer au propriétaire", () => {
    let s = game();
    own(s, "b", 6, 8, 9);
    s.tiles[6]!.houses = 3;
    s = play(s, "a", { k: "roll" }, dice(2, 4));
    const rent = BOARD[6]!.rents![3]!;
    expect(P(s, "a").cash).toBe(1500 - rent);
    expect(P(s, "b").cash).toBe(1500 + rent);
  });
});

describe("constructions", () => {
  const withGroup = () => {
    const s = game();
    own(s, "a", ...groupTiles(1));
    return s;
  };

  it("exige le quartier complet et sans hypothèque", () => {
    let s = game();
    own(s, "a", 6, 8);
    expect(fail(s, "a", { k: "build", tile: 6 })).toMatch(/tout le quartier/);
    s = withGroup();
    s.tiles[8]!.mortgaged = true;
    expect(fail(s, "a", { k: "build", tile: 6 })).toMatch(/hypothéquée/);
  });

  it("impose la construction équilibrée (réglable)", () => {
    let s = play(withGroup(), "a", { k: "build", tile: 6 });
    expect(s.tiles[6]!.houses).toBe(1);
    expect(P(s, "a").cash).toBe(1500 - BOARD[6]!.houseCost!);
    expect(fail(s, "a", { k: "build", tile: 6 })).toMatch(/équilibrée/);
    s = play(s, "a", { k: "build", tile: 8 });
    expect(fail(s, "a", { k: "sell", tile: 9 })).toMatch(/Rien/);
    const free = withGroup();
    free.settings.evenBuilding = false;
    s = play(play(free, "a", { k: "build", tile: 6 }), "a", { k: "build", tile: 6 });
    expect(s.tiles[6]!.houses).toBe(2);
  });

  it("transforme 4 cabanes en tour et gère la réserve", () => {
    let s = withGroup();
    for (const i of groupTiles(1)) s.tiles[i]!.houses = 4;
    s.houses = HOUSE_SUPPLY - 12;
    s = play(s, "a", { k: "build", tile: 6 });
    expect(s.tiles[6]!.houses).toBe(5);
    expect(s.hotels).toBe(HOTEL_SUPPLY - 1);
    expect(s.houses).toBe(HOUSE_SUPPLY - 8);
    s = play(s, "a", { k: "sell", tile: 6 });
    expect(s.tiles[6]!.houses).toBe(4);
    expect(s.houses).toBe(HOUSE_SUPPLY - 12);
  });

  it("refuse de construire quand la réserve est vide", () => {
    const s = withGroup();
    s.houses = 0;
    expect(fail(s, "a", { k: "build", tile: 6 })).toMatch(/réserve/);
  });

  it("rembourse la moitié du prix à la revente", () => {
    let s = play(withGroup(), "a", { k: "build", tile: 6 });
    s = play(s, "a", { k: "sell", tile: 6 });
    expect(P(s, "a").cash).toBe(1500 - BOARD[6]!.houseCost! / 2);
  });
});

describe("hypothèques", () => {
  it("verse la moitié du prix et coûte 10 % de plus à lever", () => {
    let s = game();
    own(s, "a", 39);
    s = play(s, "a", { k: "mortgage", tile: 39 });
    expect(P(s, "a").cash).toBe(1500 + mortgageValue(39));
    expect(fail(s, "a", { k: "mortgage", tile: 39 })).toMatch(/Déjà/);
    s = play(s, "a", { k: "unmortgage", tile: 39 });
    expect(P(s, "a").cash).toBe(1500 + mortgageValue(39) - unmortgageCost(39));
    expect(unmortgageCost(39)).toBe(Math.ceil(mortgageValue(39) * 1.1));
  });

  it("refuse d'hypothéquer un quartier construit ou le bien d'un autre", () => {
    const s = game();
    own(s, "a", ...groupTiles(0));
    s.tiles[1]!.houses = 1;
    expect(fail(s, "a", { k: "mortgage", tile: 3 })).toMatch(/bâtiments/);
    expect(fail(s, "b", { k: "mortgage", tile: 3 })).toMatch(/pas à toi/);
  });
});

describe("enchères", () => {
  const atAuction = () => {
    let s = game();
    s = play(s, "a", { k: "roll" }, dice(1, 2));
    return play(s, "a", { k: "decline" }, { rng: () => 0, now: 1000 });
  };

  it("met aux enchères un bien refusé, au plus offrant", () => {
    let s = atAuction();
    expect(s.stage.k).toBe("auction");
    s = play(s, "b", { k: "bid", amount: 30 });
    expect(fail(s, "c", { k: "bid", amount: 30 })).toMatch(/dépasser/);
    expect(fail(s, "c", { k: "bid", amount: 99_999 })).toMatch(/somme/);
    s = play(s, "c", { k: "bid", amount: 45 });
    expect(fail(s, "c", { k: "pass" })).toMatch(/meilleure offre/);
    s = play(s, "a", { k: "pass" });
    s = play(s, "b", { k: "pass" });
    expect(s.tiles[3]!.owner).toBe("c");
    expect(P(s, "c").cash).toBe(1455);
    expect(s.stage.k).toBe("done");
  });

  it("clôt l'enchère à l'échéance", () => {
    let s = atAuction();
    s = play(s, "b", { k: "bid", amount: 20 });
    const due = nextDeadline(s)!;
    expect(tick(s, { rng: () => 0, now: due - 1 })).toBeNull();
    const t = tick(s, { rng: () => 0, now: due })!;
    expect(t.state.tiles[3]!.owner).toBe("b");
    expect(t.events.some((e) => e.e === "sold")).toBe(true);
  });

  it("laisse le bien à la banque si personne n'enchérit", () => {
    let s = atAuction();
    for (const id of ["a", "b", "c"]) s = play(s, id, { k: "pass" });
    expect(s.tiles[3]!.owner).toBeNull();
  });

  it("saute l'enchère si elle est désactivée", () => {
    let s = game({ auctions: false });
    s = play(s, "a", { k: "roll" }, dice(1, 2));
    s = play(s, "a", { k: "decline" });
    expect(s.stage.k).toBe("done");
  });
});

describe("taxes, cagnotte et cartes", () => {
  it("met taxes et amendes dans la cagnotte du Square si activée", () => {
    let s = game({ squareJackpot: true });
    s = play(s, "a", { k: "roll" }, dice(1, 3)); // taxe 150
    expect(s.pot).toBe(150);
    s = play(s, "a", { k: "end" });
    P(s, "b").pos = 15;
    s = play(s, "b", { k: "roll" }, dice(2, 3));
    expect(P(s, "b").cash).toBe(1650);
    expect(s.pot).toBe(0);
  });

  it("sans cagnotte, la taxe va à la banque", () => {
    const s = play(game(), "a", { k: "roll" }, dice(1, 3));
    expect(s.pot).toBe(0);
    expect(P(s, "a").cash).toBe(1350);
  });

  const withCard = (deck: "rumeur" | "arrete", pred: (t: string) => boolean) => {
    const s = game();
    const idx = CARDS[deck].findIndex((c) => pred(c.text));
    s.decks[deck] = [idx, ...s.decks[deck].filter((i) => i !== idx)];
    return s;
  };

  it("applique une carte de déplacement avec prime", () => {
    let s = withCard("rumeur", (t) => t.includes("Téléphérique du Nord"));
    P(s, "a").pos = 33;
    s = play(s, "a", { k: "roll" }, dice(1, 2)); // 36 : Rumeur → case 5 en passant le départ
    expect(P(s, "a").pos).toBe(5);
    expect(P(s, "a").cash).toBe(1700);
    expect(s.stage).toEqual({ k: "buy", tile: 5 });
  });

  it("fait payer le double au téléphérique le plus proche", () => {
    let s = withCard("rumeur", (t) => t.includes("en fuite vous aspire"));
    own(s, "b", 15);
    P(s, "a").pos = 4;
    s = play(s, "a", { k: "roll" }, dice(1, 2)); // 7 : Rumeur → 15
    expect(P(s, "a").pos).toBe(15);
    expect(P(s, "b").cash).toBe(1540);
  });

  it("garde le bon de sortie hors du paquet", () => {
    let s = withCard("arrete", (t) => t.includes("tamponné"));
    const n = s.decks.arrete.length;
    s = play(s, "a", { k: "roll" }, dice(1, 1));
    expect(P(s, "a").jailCards).toEqual(["arrete"]);
    expect(s.decks.arrete).toHaveLength(n - 1);
  });

  it("fait payer les travaux selon les bâtiments", () => {
    let s = withCard("rumeur", (t) => t.includes("Ravalement"));
    own(s, "a", ...groupTiles(0));
    s.tiles[1]!.houses = 2;
    s.tiles[3]!.houses = 5;
    s = play(s, "a", { k: "roll" }, dice(3, 4));
    expect(P(s, "a").cash).toBe(1500 - (2 * 25 + 100));
  });

  it("fait payer chaque joueur pour la tournée du maire", () => {
    let s = withCard("rumeur", (t) => t.includes("banquet"));
    s = play(s, "a", { k: "roll" }, dice(3, 4));
    expect(s.players.map((p) => p.cash)).toEqual([1420, 1540, 1540]);
  });
});

describe("dettes et faillite", () => {
  const broke = () => {
    const s = game();
    own(s, "b", ...groupTiles(1));
    s.tiles[6]!.houses = 5;
    own(s, "a", 39);
    P(s, "a").cash = 100;
    return s;
  };

  it("bloque le tour tant que la dette n'est pas réglée", () => {
    let s = play(broke(), "a", { k: "roll" }, dice(2, 4));
    expect(s.stage.k).toBe("debt");
    expect(fail(s, "a", { k: "end" })).toMatch(/action en cours/);
    expect(fail(s, "a", { k: "pay" })).toMatch(/manque/);
    expect(fail(s, "a", { k: "build", tile: 39 })).toMatch(/Attends/);
  });

  it("permet d'hypothéquer pour payer", () => {
    let s = broke();
    s.tiles[6]!.houses = 1;
    P(s, "a").cash = 10;
    s = play(s, "a", { k: "roll" }, dice(2, 4));
    expect(s.stage.k).toBe("debt");
    s = play(s, "a", { k: "mortgage", tile: 39 });
    s = play(s, "a", { k: "pay" });
    expect(s.stage.k).toBe("done");
    expect(P(s, "a").cash).toBe(10 + mortgageValue(39) - BOARD[6]!.rents![1]!);
  });

  it("cède tout au créancier en cas de faillite", () => {
    let s = play(broke(), "a", { k: "roll" }, dice(2, 4));
    P(s, "a").jailCards = ["rumeur"];
    s = play(s, "a", { k: "bankrupt" });
    expect(P(s, "a").bankrupt).toBe(true);
    expect(s.tiles[39]!.owner).toBe("b");
    expect(P(s, "b").cash).toBe(1600);
    expect(P(s, "b").jailCards).toEqual(["rumeur"]);
    expect(s.players[s.turn]!.id).toBe("b");
    expect(s.ended).toBeNull();
  });

  it("rend les biens à la banque face à une dette envers la banque", () => {
    let s = game();
    own(s, "a", 39);
    s.tiles[39]!.mortgaged = true;
    P(s, "a").cash = 10;
    s = play(s, "a", { k: "roll" }, dice(1, 3));
    s = play(s, "a", { k: "bankrupt" });
    expect(s.tiles[39]).toEqual({ owner: null, houses: 0, mortgaged: false });
  });

  it("termine la partie quand il ne reste qu'un joueur", () => {
    let s = game({}, 2);
    own(s, "b", ...groupTiles(1));
    s.tiles[6]!.houses = 5;
    P(s, "a").cash = 10;
    s = play(s, "a", { k: "roll" }, dice(2, 4));
    s = play(s, "a", { k: "bankrupt" });
    expect(s.ended).toMatchObject({ winner: "b", ranking: ["b", "a"], reason: "last" });
    expect(fail(s, "b", { k: "roll" })).toMatch(/terminée/);
  });
});

describe("échanges", () => {
  it("échange biens, argent et bons de sortie", () => {
    let s = game();
    own(s, "a", 1);
    own(s, "b", 3);
    P(s, "b").jailCards = ["arrete"];
    s = play(s, "a", {
      k: "propose",
      to: "b",
      give: { cash: 50, tiles: [1], jailCards: 0 },
      get: { cash: 0, tiles: [3], jailCards: 1 },
    });
    const id = s.trades[0]!.id;
    expect(fail(s, "a", { k: "accept", trade: id })).toMatch(/introuvable/);
    s = play(s, "b", { k: "accept", trade: id });
    expect(s.tiles[1]!.owner).toBe("b");
    expect(s.tiles[3]!.owner).toBe("a");
    expect(P(s, "a")).toMatchObject({ cash: 1450, jailCards: ["arrete"] });
    expect(P(s, "b").cash).toBe(1550);
    expect(s.trades).toHaveLength(0);
  });

  it("fait payer 10 % d'intérêts sur un bien hypothéqué reçu", () => {
    let s = game();
    own(s, "a", 39);
    s.tiles[39]!.mortgaged = true;
    s = play(s, "a", { k: "propose", to: "b", give: { cash: 0, tiles: [39], jailCards: 0 }, get: { cash: 10, tiles: [], jailCards: 0 } });
    s = play(s, "b", { k: "accept", trade: s.trades[0]!.id });
    expect(P(s, "b").cash).toBe(1500 - 10 - Math.ceil(mortgageValue(39) * 0.1));
    expect(s.tiles[39]).toMatchObject({ owner: "b", mortgaged: true });
  });

  it("refuse un échange invalide au moment de l'acceptation", () => {
    let s = game();
    own(s, "a", 1, 3);
    s = play(s, "a", { k: "propose", to: "b", give: { cash: 0, tiles: [1], jailCards: 0 }, get: { cash: 100, tiles: [], jailCards: 0 } });
    s.tiles[3]!.houses = 1;
    expect(fail(s, "b", { k: "accept", trade: s.trades[0]!.id })).toMatch(/bâtiments/);
    expect(fail(s, "a", { k: "propose", to: "a", give: { cash: 1, tiles: [], jailCards: 0 }, get: { cash: 0, tiles: [], jailCards: 0 } })).toMatch(/invalide/);
  });

  it("permet de refuser ou d'annuler une offre", () => {
    let s = game();
    s = play(s, "a", { k: "propose", to: "b", give: { cash: 10, tiles: [], jailCards: 0 }, get: { cash: 0, tiles: [], jailCards: 0 } });
    expect(fail(s, "c", { k: "reject", trade: s.trades[0]!.id })).toMatch(/introuvable/);
    s = play(s, "b", { k: "reject", trade: s.trades[0]!.id });
    expect(s.trades).toHaveLength(0);
  });
});

describe("fin de partie par limite", () => {
  it("s'arrête après le nombre de tours et classe à la fortune", () => {
    let s = game({ maxRounds: 1 }, 2);
    own(s, "b", 39);
    s = play(play(s, "a", { k: "roll" }, dice(1, 2)), "a", { k: "decline" });
    for (const id of ["a", "b", "c"]) if (s.stage.k === "auction") s = play(s, id, { k: "pass" });
    s = play(s, "a", { k: "end" });
    s = play(s, "b", { k: "roll" }, dice(1, 3));
    if (s.stage.k === "buy") s = play(s, "b", { k: "decline" });
    for (const id of ["a", "b"]) if (s.stage.k === "auction") s = play(s, id, { k: "pass" });
    s = play(s, "b", { k: "end" });
    expect(s.ended).toMatchObject({ winner: "b", reason: "rounds" });
  });

  it("s'arrête à la limite de temps", () => {
    const s = game({ timeLimitMin: 30 });
    expect(nextDeadline(s)).toBe(30 * 60_000);
    expect(tick(s, { rng: () => 0, now: 30 * 60_000 })!.state.ended?.reason).toBe("time");
  });
});

describe("parties aléatoires complètes (invariants)", () => {
  it("se terminent sans incohérence", () => {
    let ended = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seeded(seed);
      const ctx = (now: number): Ctx => ({ rng, now });
      const preset = seed % 2 ? {} : CLASSIC;
      let s = createGame(PLAYERS, { ...defaultSettings("monoflop"), ...preset, startingCash: 800, laneSalary: 50 }, ctx(0));
      let now = 0;
      for (let step = 0; step < 4000 && !s.ended; step++) {
        now += 100;
        const cur = s.players[s.turn]!;
        const moves: [string, MonoFlopMove][] = [];
        const st = s.stage;
        if (st.k === "roll") moves.push([cur.id, { k: "roll" }]);
        if (st.k === "buy") moves.push([cur.id, rng(3) ? { k: "buy" } : { k: "decline" }]);
        if (st.k === "auction") {
          const pid = st.active[rng(st.active.length)]!;
          moves.push([pid, rng(2) ? { k: "bid", amount: st.bid + 10 } : { k: "pass" }]);
        }
        if (st.k === "debt") {
          const mine = s.tiles.findIndex((o) => o.owner === cur.id && !o.mortgaged && o.houses === 0);
          moves.push([cur.id, mine >= 0 ? { k: "mortgage", tile: mine } : { k: "bankrupt" }]);
          moves.push([cur.id, { k: "pay" }]);
          moves.push([cur.id, { k: "bankrupt" }]);
        }
        if (st.k === "done") {
          const t = rng(40);
          moves.push([cur.id, { k: "build", tile: t }]);
          moves.push([cur.id, { k: "end" }]);
        }
        for (const [pid, m] of moves) {
          const r = applyMove(s, pid, m, ctx(now));
          if (r.ok) {
            s = r.state;
            break;
          }
        }
        const tk = tick(s, ctx(now + 20_000));
        if (tk && s.stage.k === "auction" && rng(4) === 0) s = tk.state;

        // Invariants.
        for (const p of s.players) {
          expect(p.cash, `seed ${seed}`).toBeGreaterThanOrEqual(0);
          if (p.bankrupt) expect(s.tiles.some((o) => o.owner === p.id)).toBe(false);
        }
        const top = (i: number) => maxLevel(tilesOf(s)[i]!);
        const built = s.tiles.reduce((a, o, i) => a + (o.houses > 0 && o.houses < top(i) ? o.houses : 0), 0);
        const towers = s.tiles.filter((o, i) => o.houses > 0 && o.houses === top(i)).length;
        expect(built + s.houses).toBe(HOUSE_SUPPLY);
        expect(towers + s.hotels).toBe(HOTEL_SUPPLY);
        s.tiles.forEach((o) => {
          if (o.houses > 0) expect(o.mortgaged).toBe(false);
        });
        const held = s.players.reduce((a, p) => a + p.jailCards.length, 0);
        const cards = theme(s.settings.board).cards;
        expect(s.decks.rumeur.length + s.decks.arrete.length + held).toBe(cards.rumeur.length + cards.arrete.length);
      }
      if (s.ended) ended++;
    }
    expect(ended).toBeGreaterThanOrEqual(30);
  }, 30_000);
});

describe("abandon", () => {
  it("rend les biens à la banque et passe la main", async () => {
    const { forfeit } = await import("./engine.js");
    const s = game();
    own(s, "a", 1, 3);
    s.tiles[1]!.houses = 1;
    s.houses--;
    const r = forfeit(s, "a", { rng: () => 0, now: 0 })!;
    expect(r.state.tiles[1]).toEqual({ owner: null, houses: 0, mortgaged: false });
    expect(r.state.players[r.state.turn]!.id).toBe("b");
    expect(r.state.houses).toBe(HOUSE_SUPPLY);
  });
});

describe("tour automatique d'un absent", () => {
  it("lance, refuse l'achat, puis finit le tour", async () => {
    const { autoPlay, waitingFor } = await import("./engine.js");
    let s = game();
    expect(waitingFor(s)).toEqual(["a"]);
    const ctx = dice(1, 2);
    s = autoPlay(s, "a", ctx)!.state;
    expect(s.stage).toEqual({ k: "buy", tile: 3 });
    s = autoPlay(s, "a", ctx)!.state;
    expect(s.stage.k).toBe("auction");
    expect(waitingFor(s)).toEqual([]);
    expect(s.tiles[3]!.owner).toBeNull();
    s = autoPlay(s, "a", ctx)!.state; // se retire de l'enchère
    expect(s.stage.k === "auction" && s.stage.active.includes("a")).toBe(false);
    for (const id of ["b", "c"]) s = play(s, id, { k: "pass" });
    s = autoPlay(s, "a", ctx)!.state;
    expect(s.players[s.turn]!.id).toBe("b");
    expect(autoPlay(s, "a", ctx)).toBeNull();
  });

  it("paie ses dettes en hypothéquant, et ne fait faillite qu'en dernier recours", async () => {
    const { autoPlay } = await import("./engine.js");
    let s = game();
    own(s, "b", ...groupTiles(1));
    s.tiles[6]!.houses = 1;
    s.houses--;
    own(s, "a", 39);
    P(s, "a").cash = 10;
    s = play(s, "a", { k: "roll" }, dice(2, 4));
    expect(s.stage.k).toBe("debt");
    while (s.stage.k === "debt") s = autoPlay(s, "a", dice())!.state;
    expect(P(s, "a").bankrupt).toBe(false);
    expect(s.tiles[39]!.mortgaged).toBe(true);
    let t = game();
    own(t, "b", ...groupTiles(1));
    t.tiles[6]!.houses = 5;
    t.hotels--;
    P(t, "a").cash = 10;
    t = play(t, "a", { k: "roll" }, dice(2, 4));
    t = autoPlay(t, "a", dice())!.state;
    expect(P(t, "a").bankrupt).toBe(true);
  });
});

describe("règles du projet d'origine", () => {
  it("achète un terrain avec 2 maisons d'un coup si l'option est active", () => {
    let s = game({ buyWithHouses: true });
    s = play(s, "a", { k: "roll" }, dice(1, 2));
    s = play(s, "a", { k: "buy", houses: 2 });
    expect(s.tiles[3]).toMatchObject({ owner: "a", houses: 2 });
    expect(P(s, "a").cash).toBe(1500 - BOARD[3]!.price! - 2 * BOARD[3]!.houseCost!);
    expect(s.houses).toBe(HOUSE_SUPPLY - 2);
    let t = game();
    t = play(t, "a", { k: "roll" }, dice(1, 2));
    expect(fail(t, "a", { k: "buy", houses: 1 })).toMatch(/non autorisé/);
  });

  it("construit en s'arrêtant sur sa rue, sans le quartier complet", () => {
    let s = game({ buildOnLanding: true });
    own(s, "a", 3);
    expect(fail(s, "a", { k: "build", tile: 3 })).toMatch(/s'arrêter/);
    s = play(s, "a", { k: "roll" }, dice(1, 2));
    s = play(s, "a", { k: "build", tile: 3 });
    s = play(s, "a", { k: "build", tile: 3 });
    expect(s.tiles[3]!.houses).toBe(2);
    s = play(s, "a", { k: "end" });
    expect(fail(s, "a", { k: "build", tile: 3 })).toMatch(/s'arrêter/);
  });

  it("joue sur le plateau du Caillou avec ses noms et ses cartes", async () => {
    const { theme } = await import("./themes.js");
    const s = createGame(PLAYERS, { ...defaultSettings("monoflop"), board: "caillou" }, { rng: seeded(3), now: 0 });
    expect(theme("caillou").tiles[39]!.name).toBe("Baie des Citrons");
    expect(theme("caillou").tiles.filter((t) => t.kind === "utility")).toHaveLength(0);
    expect(s.decks.rumeur).toHaveLength(theme("caillou").cards.rumeur.length);
    for (const d of ["rumeur", "arrete"] as const) expect(theme("caillou").cards[d].filter((c) => c.effect.k === "jailCard")).toHaveLength(1);
  });
});

describe("MonoFlop par défaut = le jeu du projet d'origine", () => {
  const repo = () => {
    const s = createGame(PLAYERS, defaultSettings("monoflop"), { rng: seeded(5), now: 0 });
    s.players.sort((x, y) => x.id.localeCompare(y.id));
    return s;
  };

  it("utilise le plateau du Caillou et ses valeurs (Poya Nord à 60, loyers 2/10/30/90/160)", () => {
    const s = repo();
    expect(s.settings.board).toBe("caillou");
    const t = tilesOf(s)[1]!;
    expect(t.name).toBe("Poya Nord");
    expect(t.price).toBe(60);
    expect(t.rents).toEqual([2, 10, 30, 90, 160]);
    expect(maxLevel(t)).toBe(4);
    expect(tilesOf(s)[5]!.name).toBe("Tribu de St-Laurent");
    expect(tilesOf(s)[12]).toMatchObject({ kind: "tax", tax: 150 });
  });

  it("achète avec maisons au prix cumulé des niveaux", () => {
    let s = repo();
    s = play(s, "a", { k: "roll" }, dice(1, 2)); // Poya Sud
    s = play(s, "a", { k: "buy", houses: 2 });
    expect(P(s, "a").cash).toBe(1500 - (60 + 110 + 160));
    expect(s.tiles[3]!.houses).toBe(2);
  });

  it("n'exige ni quartier complet ni équilibre, et ne double pas le loyer nu", () => {
    let s = repo();
    own(s, "b", 1, 3);
    expect(rentFor(s, 3, 7)).toBe(4);
    s = play(s, "a", { k: "roll" }, dice(1, 2));
    expect(P(s, "a").cash).toBe(1496);
  });

  it("monte jusqu'à l'hôtel au niveau 4 en s'arrêtant sur son terrain", () => {
    let s = repo();
    own(s, "a", 3);
    s = play(s, "a", { k: "roll" }, dice(1, 2));
    for (let k = 0; k < 4; k++) s = play(s, "a", { k: "build", tile: 3 });
    expect(s.tiles[3]!.houses).toBe(4);
    expect(s.hotels).toBe(HOTEL_SUPPLY - 1);
    expect(s.houses).toBe(HOUSE_SUPPLY);
    expect(P(s, "a").cash).toBe(1500 - (110 + 160 + 210 + 260));
    expect(fail(s, "a", { k: "build", tile: 3 })).toMatch(/Déjà/);
  });
});
