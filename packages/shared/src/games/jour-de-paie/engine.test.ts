import { describe, expect, it } from "vitest";
import { defaultSettings } from "../../games.js";
import { seeded } from "../test-utils.js";
import { DAYS } from "./board.js";
import { BONUS, DEALS, MAIL, MALUS, MINI_GAMES, SPECIALS, luckRule, mailRule } from "./cards.js";
import { applyMove, autoMove, autoPlay, dealAction, createGame, forfeit, keptValue, nextSaleDay, score, toView, upgradeState, waitingFor, type Ctx, type JState } from "./engine.js";
import type { JourDePaieMove } from "./moves.js";

const PLAYERS = ["a", "b", "c"].map((id, k) => ({ id, name: id.toUpperCase(), color: k }));

function game(settings: Partial<ReturnType<typeof defaultSettings<"jour-de-paie">>> = {}, n = 3): JState {
  const s = createGame(PLAYERS.slice(0, n), { ...defaultSettings("jour-de-paie"), startingCash: 3000, payday: 3500, ...settings }, { rng: seeded(1), now: 0 });
  s.players.sort((x, y) => x.id.localeCompare(y.id));
  // Courrier neutre par défaut (les tests qui en ont besoin le remplacent).
  s.decks.courrier = [MAIL.findIndex((c) => c.titre === "Chèque d'anniversaire")];
  return s;
}

/** Valeurs imposées pour ctx.rng : dés (1-6) ou index. */
function ctx(...values: number[]): Ctx {
  const q = [...values];
  return { rng: (n) => (n === 6 ? (q.shift() ?? 1) - 1 : Math.min(n - 1, q.shift() ?? 0)), now: 0 };
}

function play(s: JState, pid: string, m: JourDePaieMove, c: Ctx = ctx()): JState {
  const r = applyMove(s, pid, m, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function fail(s: JState, pid: string, m: JourDePaieMove, c: Ctx = ctx()): string {
  const r = applyMove(s, pid, m, c);
  if (r.ok) throw new Error("aurait dû être refusé");
  return r.error;
}
const P = (s: JState, id: string) => s.players.find((p) => p.id === id)!;
const topOf = <T extends { titre: string }>(cards: T[], titre: string) => cards.findIndex((c) => c.titre === titre);
const give = (s: JState, id: string, titre: string, extra = {}) => P(s, id).deals.push({ card: topOf(DEALS, titre), boughtTurn: 0, ...extra });
const at = (s: JState, id: string, pos: number) => (P(s, id).pos = pos);

describe("pack de cartes et calendrier", () => {
  it("contient tout le pack", () => {
    expect(MAIL).toHaveLength(39);
    expect(DEALS).toHaveLength(20);
    expect(MALUS).toHaveLength(25);
    expect(BONUS).toHaveLength(15);
    expect(SPECIALS).toHaveLength(11);
    expect(MINI_GAMES).toHaveLength(6);
  });

  it("a un calendrier de 31 jours, cases spéciales sur leur jour, salaire le dernier jour", () => {
    expect(DAYS).toHaveLength(32);
    expect(DAYS[4]!.name).toBe("Loterie de quartier");
    expect(DAYS[7]!.kind).toBe("dimanche");
    expect(DAYS[31]!.kind).toBe("paie");
    expect(DAYS.filter((d) => d.kind === "paie")).toHaveLength(1);
  });
});

describe("tour et déplacement", () => {
  it("lance un dé, avance, résout la case, puis passe au suivant", () => {
    let s = game();
    s.decks.courrier = [topOf(MAIL, "Chèque d'anniversaire"), topOf(MAIL, "Bon d'achat oublié")];
    expect(fail(s, "b", { k: "roll" })).toMatch(/pas ton tour/);
    s = play(s, "a", { k: "roll" }, ctx(3)); // jour 3 : deux lettres
    expect(P(s, "a").pos).toBe(3);
    expect(P(s, "a").cash).toBe(3000 + 50 + 40);
    s = play(s, "a", { k: "end" });
    expect(s.players[s.turn]!.id).toBe("b");
  });

  it("ne dépasse jamais le 31 : le jour de paie verse le salaire, règle les factures et les intérêts", () => {
    let s = game();
    at(s, "a", 28);
    P(s, "a").bills = [topOf(MAIL, "Loyer du mois")];
    P(s, "a").loan = 1000;
    P(s, "a").coupons = 1;
    s = play(s, "a", { k: "roll" }, ctx(6));
    const a = P(s, "a");
    expect(a.pos).toBe(0);
    expect(a.month).toBe(2);
    expect(a.cash).toBe(3000 + 3500 - (300 - 40) - 100);
    expect(a.bills).toEqual([]);
  });

  it("termine quand chacun a fini ses mois, classement à l'argent net (prêts déduits)", () => {
    let s = game({ months: 1 }, 2);
    at(s, "a", 30);
    at(s, "b", 30);
    P(s, "b").loan = 2000;
    s = play(s, "a", { k: "roll" }, ctx(2));
    expect(P(s, "a").finished).toBe(true);
    s = play(s, "a", { k: "end" });
    s = play(s, "b", { k: "roll" }, ctx(1));
    s = play(s, "b", { k: "end" });
    expect(s.ended?.winner).toBe("a");
    expect(s.ended?.scores.b).toBe(score(P(s, "b")));
  });

  it("prête automatiquement quand on ne peut pas payer (pas de faillite)", () => {
    let s = game();
    P(s, "a").cash = 30;
    s.decks.malus = [topOf(MALUS, "Chaudière à plat")];
    s = play(s, "a", { k: "roll" }, ctx(5));
    expect(P(s, "a")).toMatchObject({ loan: 300, cash: 30 });
  });

  it("dimanche : on passe son prochain tour mais on reprend 30", () => {
    let s = game();
    at(s, "a", 5);
    s = play(s, "a", { k: "roll" }, ctx(2));
    expect(P(s, "a")).toMatchObject({ pos: 7, skip: 1, cash: 3030 });
    s = play(s, "a", { k: "end" });
    s = play(play(s, "b", { k: "roll" }, ctx(1)), "b", { k: "end" });
    s = play(play(s, "c", { k: "roll" }, ctx(1)), "c", { k: "end" });
    expect(s.players[s.turn]!.id).toBe("b"); // A a passé son tour
    expect(s.log.some((e) => e.e === "skip" && e.p === "a")).toBe(true);
  });
});

describe("fin de partie", () => {
  it("quand un joueur a fini, les autres ont trois tours, puis leur fin de mois tombe", () => {
    let s = game({ months: 1, lastTurns: 3 }, 2);
    at(s, "a", 30);
    s = play(s, "a", { k: "roll" }, ctx(1));
    expect(P(s, "b").lastTurns).toBe(3);
    s = play(s, "a", { k: "end" });
    for (let k = 0; k < 3; k++) {
      expect(s.ended).toBeNull();
      at(s, "b", 0);
      s = play(play(s, "b", { k: "roll" }, ctx(1)), "b", { k: "end" });
    }
    expect(s.ended).not.toBeNull();
    // Le salaire du mois est bien versé au retardataire.
    expect(P(s, "b")).toMatchObject({ finished: true, cash: 3000 + 3 * 50 + 3500 });
  });

  it("un retardataire de plusieurs mois touche chacune de ses paies", () => {
    let s = game({ months: 3, lastTurns: 1 }, 2);
    Object.assign(P(s, "a"), { pos: 30, month: 3 });
    s = play(play(s, "a", { k: "roll" }, ctx(1)), "a", { k: "end" });
    s = play(play(s, "b", { k: "roll" }, ctx(1)), "b", { k: "end" });
    expect(P(s, "b").cash).toBe(3000 + 50 + 3 * 3500);
  });

  it("sans limite (0), chacun finit à son rythme", () => {
    let s = game({ months: 1, lastTurns: 0 }, 2);
    at(s, "a", 30);
    s = play(s, "a", { k: "roll" }, ctx(1));
    expect(P(s, "b").lastTurns).toBeNull();
  });

  it("le score affiché en cours de partie compte affaires, prêts et factures en attente", () => {
    const s = game();
    Object.assign(P(s, "a"), { loan: 200, bills: [topOf(MAIL, "Loyer du mois")], deals: [{ card: topOf(DEALS, "Collection de timbres"), boughtTurn: 0 }] });
    expect(score(P(s, "a"))).toBe(3000 - 200 - 300 + 10);
    expect([0, 6, 15, 24].map(nextSaleDay)).toEqual([6, 13, 24, null]);
  });
});

describe("corrections de la 0.6.1", () => {
  it("un joueur qui vient de finir ne tire plus rien, même s'il lui restait une lettre", () => {
    let s = game({ months: 1 }, 2);
    at(s, "a", 26);
    s.decks.courrier = [topOf(MAIL, "Covoiturage réussi"), topOf(MAIL, "Facture de plombier")];
    s = play(s, "a", { k: "roll" }, ctx(3)); // le 29 : deux lettres, la première mène à la paie
    expect(P(s, "a")).toMatchObject({ finished: true, bills: [], cash: 3000 - 10 + 3500 });
    expect(s.queue).toEqual([]);
    expect(s.stage.k).toBe("done");
  });

  it("le prêt à taux zéro se rembourse, après le prêt à intérêts", () => {
    let s = game();
    Object.assign(P(s, "a"), { loan: 500, freeLoan: 1000, cash: 2000 });
    const before = score(P(s, "a"));
    s = play(s, "a", { k: "repay", amount: 700 });
    expect(P(s, "a")).toMatchObject({ loan: 0, freeLoan: 800, cash: 1300 });
    s = play(s, "a", { k: "repay", amount: 5000 });
    expect(P(s, "a")).toMatchObject({ loan: 0, freeLoan: 0, cash: 500 });
    expect(score(P(s, "a"))).toBe(before);
    expect(fail(s, "a", { k: "repay", amount: 100 })).toMatch(/Aucun prêt/);
  });

  it("emprunt volontaire : 1000 en tout, pendant son tour comme à la banque", () => {
    let s = play(game(), "a", { k: "borrow", amount: 500 });
    expect(fail(s, "a", { k: "borrow", amount: 1000 })).toMatch(/plus que 500/);
    at(s, "a", 25);
    s = play(s, "a", { k: "roll" }, ctx(3));
    expect(s.stage.k === "choice" && s.stage.options.map((o) => o.id)).toEqual(["rien", "e500", "rembourser"]);
    s = play(s, "a", { k: "choose", option: "e500" });
    expect(fail(s, "a", { k: "borrow", amount: 100 })).toMatch(/maximum/);
  });

  it("on vend une affaire en passant devant une case de vente, puis la case d'arrivée se joue", () => {
    let s = game();
    give(s, "a", "Machine à pain");
    give(s, "a", "Lampe lava des années 70");
    at(s, "a", 14);
    s = play(s, "a", { k: "roll" }, ctx(2)); // passe le 15, arrive au 16 (courrier)
    expect(s.stage.k === "choice" && s.stage.title).toBe("En passant : Vide-grenier");
    s = play(s, "a", { k: "choose", option: "0" });
    // Au prix du 15 (90, pas 45), une seule vente, puis les deux lettres du 16.
    expect(P(s, "a")).toMatchObject({ pos: 16, cash: 3000 + 90 + 50 + 50 });
    expect(P(s, "a").deals).toHaveLength(1);
    expect(s.stage.k).toBe("done");
  });

  it("sans rien à vendre, on passe sans être arrêté", () => {
    let s = game();
    at(s, "a", 14);
    s = play(s, "a", { k: "roll" }, ctx(2));
    expect(s.stage.k).toBe("done");
  });

  it("le tour automatique s'annonce une fois, dans les événements et le journal", () => {
    const r = autoPlay(game(), "a", ctx(3))!;
    expect(r.events[0]).toEqual({ e: "auto", p: "a" });
    expect(r.state.log.filter((e) => e.e === "auto")).toHaveLength(1);
    expect(autoPlay(r.state, "a", ctx())!.events.some((e) => e.e === "auto")).toBe(false);
  });

  it("aux petites annonces, la remise dit son nom et le prix d'origine", () => {
    let s = game();
    s.decks.affaires = [topOf(DEALS, "Guitare de collection")];
    at(s, "a", 2);
    s = play(s, "a", { k: "roll" }, ctx(4));
    expect(s.stage).toMatchObject({ title: "Petites annonces : Guitare de collection", text: expect.stringContaining("225 au lieu de 250") });
  });
});

describe("affaires", () => {
  it("achète une affaire puis la revend par petite annonce", () => {
    let s = game();
    s.decks.affaires = [topOf(DEALS, "Vélo électrique d'occasion")];
    at(s, "a", 0);
    s = play(s, "a", { k: "roll" }, ctx(2));
    expect(s.stage.k).toBe("choice");
    expect(fail(s, "a", { k: "end" })).toMatch(/décision/);
    s = play(s, "a", { k: "choose", option: "acheter" });
    expect(P(s, "a")).toMatchObject({ cash: 2600 });
    expect(P(s, "a").deals).toHaveLength(1);
    s = play(s, "a", { k: "end" });
    for (const id of ["b", "c"]) s = play(play(s, id, { k: "roll" }, ctx(1)), id, { k: "end" });
    s = play(s, "a", { k: "roll" }, ctx(4)); // jour 6 : petites annonces
    s = play(s, "a", { k: "choose", option: "0" });
    expect(P(s, "a").cash).toBe(2600 + 460);
    expect(P(s, "a").deals).toHaveLength(0);
  });

  it("joue aux dés les reventes qui demandaient une action en vrai", () => {
    const sell = (titre: string, die: number) => {
      let s = game();
      P(s, "a").deals = [{ card: topOf(DEALS, titre), boughtTurn: 0 }];
      at(s, "a", 2);
      s = play(s, "a", { k: "roll" }, ctx(4)); // jour 6
      return P(play(s, "a", { k: "choose", option: "0" }, ctx(die)), "a").cash - 3000;
    };
    expect(sell("Collection de timbres", 6)).toBe(300);
    expect(sell("Collection de timbres", 3)).toBe(20);
    expect(sell("Vieux vinyles de disco", 5)).toBe(200);
    expect(sell("Montre « de marque »", 4)).toBe(200);
    expect(sell("Aquarium avec poissons", 4)).toBe(160);
    expect(sell("Aquarium avec poissons", 3)).toBe(60);
    expect(sell("Montre « de marque »", 2)).toBe(10);
    expect(sell("Costume de mascotte", 6)).toBe(210);
  });

  it("petites annonces sans rien à vendre : une affaire à 10 % de moins", () => {
    let s = game();
    s.decks.affaires = [topOf(DEALS, "Guitare de collection")];
    at(s, "a", 2);
    s = play(s, "a", { k: "roll" }, ctx(4));
    s = play(s, "a", { k: "choose", option: "acheter" });
    expect(P(s, "a").cash).toBe(3000 - 225);
  });

  it("aucune affaire gardée ne vaut plus que son prix d'achat au score", () => {
    for (let k = 0; k < DEALS.length; k++) expect(keptValue(k)).toBeLessThanOrEqual(DEALS[k]!.prix_achat / 2);
  });

  it("soldes : 20 % de remise, ou 10 de regrets si l'on refuse", () => {
    let s = game();
    s.decks.affaires = [topOf(DEALS, "Guitare de collection")];
    at(s, "a", 10);
    s = play(s, "a", { k: "roll" }, ctx(2));
    expect(s.stage.k === "choice" && s.stage.options[0]!.label).toMatch(/200/);
    s = play(s, "a", { k: "choose", option: "refuser" });
    expect(P(s, "a").cash).toBe(2990);
  });

  it("la poule pondeuse rapporte 5 à chaque tour", () => {
    let s = game();
    P(s, "b").deals = [{ card: topOf(DEALS, "Poule pondeuse"), boughtTurn: 0 }];
    s = play(play(s, "a", { k: "roll" }, ctx(1)), "a", { k: "end" });
    expect(P(s, "b").cash).toBe(3005);
  });
});

describe("chaque carte a un vrai effet", () => {
  const mail = (titre: string, c?: Ctx) => {
    const s = game();
    s.decks.courrier = [topOf(MAIL, titre)];
    return play(s, "a", { k: "roll" }, c ?? ctx(1));
  };
  const cash = (s: JState) => s.players.map((p) => p.cash);
  const pass = (s: JState, ...ids: string[]) => ids.reduce((x, id) => play(play(x, id, { k: "roll" }, ctx(1)), id, { k: "end" }), s);

  it("toute lettre, tout malus et tout bonus change la partie et annonce sa règle", () => {
    for (const c of MAIL) {
      expect(mailRule(c), c.titre).not.toBe("");
      if (c.titre === "Catalogue de jardinage") continue; // la seule carte pour rire : elle le dit
      const before = game();
      before.decks.courrier = [MAIL.indexOf(c)];
      const s = play(before, "a", { k: "roll" }, ctx(1));
      const same = JSON.stringify(s.players.map((p) => ({ ...p, pos: 0 }))) === JSON.stringify(before.players.map((p) => ({ ...p, pos: 0 })));
      expect(same && s.stage.k === "done" && P(s, "a").pos === 1, c.titre).toBe(false);
    }
    for (const c of [...MALUS, ...BONUS]) expect(luckRule(c.effet), c.titre).not.toBe("Aucun effet.");
    for (const c of DEALS) expect(c.notes, c.titre).toBeTruthy();
  });

  it("tapage nocturne : l'amende est partagée entre les voisins", () => {
    expect(cash(mail("Tapage nocturne"))).toEqual([2930, 3035, 3035]);
  });

  it("pizzeria : l'élu rembourse 15", () => {
    const s = mail("Pizzeria en promo");
    expect(cash(play(s, "a", { k: "choose", option: "c" }))).toEqual([2985, 3000, 2985]);
  });

  it("la poêle dorée se garde puis se revend 20", () => {
    let s = mail("Vous avez gagné (peut-être) !");
    expect(P(s, "a")).toMatchObject({ cash: 2920, pans: 1 });
    s = pass(play(s, "a", { k: "end" }), "b", "c");
    s = play(s, "a", { k: "roll" }, ctx(5)); // jour 6 : petites annonces
    s = play(s, "a", { k: "choose", option: "poele" });
    expect(P(s, "a")).toMatchObject({ cash: 2940, pans: 0 });
  });

  it("beau-frère : 240 rendus au jour de paie, sauf trou de mémoire (dé 1 ou 2)", () => {
    const lend = (die: number) => {
      let s = play(mail("Beau-frère en difficulté"), "a", { k: "choose", option: "b" });
      expect(cash(s)).toEqual([2800, 3200, 3000]);
      at(s, "b", 30);
      s = play(play(s, "a", { k: "end" }), "b", { k: "roll" }, ctx(1, die));
      expect(P(s, "b").ious).toEqual([]);
      return P(s, "a").cash;
    };
    expect(lend(3)).toBe(3040);
    expect(lend(2)).toBe(2800);
  });

  it("ping-pong : chaque autre joueur paie 5 au début du tour du propriétaire", () => {
    let s = game();
    give(s, "b", "Table de ping-pong");
    s = pass(s, "a");
    expect(P(s, "b").cash).toBe(3010);
    expect(P(s, "c").cash).toBe(2995);
  });

  it("mugs : trois autres joueurs au plus en prennent un à 10", () => {
    let s = game();
    s.decks.affaires = [topOf(DEALS, "Lot de 200 mugs de congrès")];
    s = play(play(s, "a", { k: "roll" }, ctx(2)), "a", { k: "choose", option: "acheter" });
    expect(cash(s)).toEqual([2900, 2990, 2990]);
  });

  it("vélo : se revend pendant son tour, pas le tour de l'achat", () => {
    let s = game();
    s.decks.affaires = [topOf(DEALS, "Vélo électrique d'occasion")];
    s = play(play(s, "a", { k: "roll" }, ctx(2)), "a", { k: "choose", option: "acheter" });
    expect(fail(s, "a", { k: "use", deal: 0 })).toMatch(/Rien à faire/);
    s = pass(play(s, "a", { k: "end" }), "b", "c");
    expect(fail(s, "b", { k: "use", deal: 0 })).toMatch(/ton tour/);
    s = play(s, "a", { k: "use", deal: 0 });
    expect(P(s, "a")).toMatchObject({ cash: 3060, deals: [] });
  });

  it("trottinette : 2 cases de plus, une fois par mois, avant le dé", () => {
    let s = game();
    give(s, "a", "Trottinette d'enfant (adulte)");
    s = play(s, "a", { k: "use", deal: 0 });
    expect(dealAction(s, P(s, "a"), 0)).toBeNull();
    s = play(s, "a", { k: "roll" }, ctx(1));
    expect(P(s, "a")).toMatchObject({ pos: 3, boost: 0 });
    s = pass(play(s, "a", { k: "end" }), "b", "c");
    expect(dealAction(s, P(s, "a"), 0)).toBeNull();
    P(s, "a").month = 2;
    expect(dealAction(s, P(s, "a"), 0)).toMatch(/trottinette/);
  });

  it("meuble : monté (un tour passé) il vaut 130, sinon 40", () => {
    let s = game();
    give(s, "a", "Meuble à monter soi-même");
    at(s, "a", 5);
    const raw = play(play(s, "a", { k: "roll" }, ctx(1)), "a", { k: "choose", option: "0" });
    expect(P(raw, "a").cash).toBe(3040);
    s = play(s, "a", { k: "use", deal: 0 });
    expect(P(s, "a").skip).toBe(1);
    s = play(play(s, "a", { k: "roll" }, ctx(1)), "a", { k: "choose", option: "0" });
    expect(P(s, "a").cash).toBe(3130);
  });

  it("machine à pain : 45 après le vide-grenier ; raclette : 120 le dernier mois", () => {
    const sell = (titre: string, from: number, die: number, month = 1) => {
      let s = game();
      give(s, "a", titre);
      at(s, "a", from);
      P(s, "a").month = month;
      s = play(s, "a", { k: "roll" }, ctx(die));
      return P(play(s, "a", { k: "choose", option: "0" }), "a").cash - 3000;
    };
    expect(sell("Machine à pain", 5, 1)).toBe(90);
    expect(sell("Machine à pain", 22, 2)).toBe(45);
    expect(sell("Appareil à raclette 12 personnes", 5, 1)).toBe(85);
    expect(sell("Appareil à raclette 12 personnes", 5, 1, 3)).toBe(120);
  });

  it("dimanche : le canapé évite de passer son tour, le casque d'un autre se loue 20", () => {
    let s = game();
    give(s, "a", "Canapé en cuir");
    give(s, "b", "Casque de réalité virtuelle");
    at(s, "a", 6);
    s = play(s, "a", { k: "roll" }, ctx(1));
    expect(P(s, "a").skip).toBe(0);
    expect(cash(s)).toEqual([3010, 3020, 3000]);
  });

  it("barbecue à l'apéro, pizzas au jour de paie", () => {
    let s = game();
    give(s, "c", "Barbecue géant");
    at(s, "a", 18);
    s = play(s, "a", { k: "roll" }, ctx(2));
    expect(cash(s)).toEqual([2985, 2985, 3015]);
    let t = game();
    give(t, "a", "Four à pizza de jardin");
    at(t, "a", 30);
    t = play(t, "a", { k: "roll" }, ctx(1));
    expect(cash(t)).toEqual([6540, 2980, 2980]);
  });

  it("vide-grenier : on vend autant d'affaires qu'on veut", () => {
    let s = game();
    give(s, "a", "Stock de papier toilette");
    give(s, "a", "Lampe lava des années 70");
    at(s, "a", 13);
    s = play(s, "a", { k: "roll" }, ctx(2));
    s = play(s, "a", { k: "choose", option: "0" });
    expect(s.stage.k).toBe("choice");
    s = play(s, "a", { k: "choose", option: "0" });
    expect(s.stage.k).toBe("done");
    expect(P(s, "a").cash).toBe(3000 + 65 + 55);
  });
});

describe("nouveau mois : le plus endetté joue en premier", () => {
  it("quand le dernier joueur touche sa paie, la main va au plus endetté", () => {
    let s = game();
    for (const id of ["b", "c"]) P(s, id).month = 2;
    P(s, "b").loan = 500;
    P(s, "c").loan = 2000;
    at(s, "a", 30);
    s = play(s, "a", { k: "roll" }, ctx(1));
    const r = applyMove(s, "a", { k: "end" }, ctx());
    if (!r.ok) throw new Error(r.error);
    expect(r.events).toContainEqual({ e: "month", month: 2, first: "c" });
    expect(r.state.players[r.state.turn]!.id).toBe("c");
    // Une seule fois par mois : la suite reprend l'ordre normal.
    s = play(play(r.state, "c", { k: "roll" }, ctx(1)), "c", { k: "end" });
    expect(s.players[s.turn]!.id).toBe("a");
  });

  it("personne d'endetté, ou mois encore ouvert : l'ordre ne change pas", () => {
    let s = game();
    for (const id of ["b", "c"]) P(s, id).month = 2;
    at(s, "a", 30);
    s = play(play(s, "a", { k: "roll" }, ctx(1)), "a", { k: "end" });
    expect(s.month).toBe(2);
    expect(s.players[s.turn]!.id).toBe("b");
    let t = game();
    P(t, "c").loan = 900;
    at(t, "a", 30);
    t = play(play(t, "a", { k: "roll" }, ctx(1)), "a", { k: "end" });
    expect(t.month).toBe(1);
    expect(t.players[t.turn]!.id).toBe("b");
  });
});

describe("cases spéciales", () => {
  it("loterie : mise de 20, un double rapporte 200", () => {
    let s = game();
    at(s, "a", 2);
    s = play(s, "a", { k: "roll" }, ctx(2, 3, 3));
    expect(P(s, "a").cash).toBe(3180);
    let t = game();
    at(t, "a", 2);
    t = play(t, "a", { k: "roll" }, ctx(2, 3, 4));
    expect(P(t, "a").cash).toBe(2980);
  });

  it("pari sportif : on peut passer, ou miser 50, 100 ou 200 ; l'égalité rend la mise", () => {
    const start = () => {
      const s = game();
      at(s, "a", 6);
      return play(s, "a", { k: "roll" }, ctx(3));
    };
    const s = start();
    expect(s.stage.k === "choice" && s.stage.options.map((o) => o.id)).toEqual(["non", "50", "100", "200"]);
    expect(P(play(s, "a", { k: "choose", option: "non" }), "a").cash).toBe(3000);
    expect(autoMove(s, "a", ctx())).toEqual({ k: "choose", option: "non" });
    const bet = play(s, "a", { k: "choose", option: "200" });
    expect(bet.stage.k === "choice" && bet.stage.options.map((o) => o.id)).toEqual(["b", "c"]);
    const end = (mine: number, his: number) => play(bet, "a", { k: "choose", option: "b" }, ctx(mine, his));
    expect([P(end(6, 2), "a").cash, P(end(3, 3), "a").cash, P(end(2, 6), "a").cash]).toEqual([3200, 3000, 2800]);
    expect(end(2, 6).log.find((e) => e.e === "dice" && e.result)).toMatchObject({ result: "A 2, B 6 : perdu" });
    // On ne mise pas ce qu'on n'a pas.
    const poor = game();
    at(poor, "a", 6);
    P(poor, "a").cash = 60;
    const st = play(poor, "a", { k: "roll" }, ctx(3)).stage;
    expect(st.k === "choice" && st.options.map((o) => o.id)).toEqual(["non", "50"]);
  });

  it("contrôle fiscal : 5 % de la cagnotte, arrondi à la dizaine supérieure", () => {
    let s = game();
    at(s, "a", 15);
    P(s, "a").cash = 3333;
    s = play(s, "a", { k: "roll" }, ctx(2));
    expect(P(s, "a").cash).toBe(3333 - 170);
  });

  it("apéro : tout le monde paie 15, vote du plus drôle (pas pour soi) qui rafle la cagnotte", () => {
    let s = game();
    at(s, "a", 18);
    s.pot = 20;
    s = play(s, "a", { k: "roll" }, ctx(2));
    expect(s.stage.k).toBe("vote");
    expect(s.pot).toBe(65);
    expect(waitingFor(s).sort()).toEqual(["a", "b", "c"]);
    expect(fail(s, "a", { k: "vote", for: "a" })).toMatch(/soi/);
    s = play(s, "a", { k: "vote", for: "c" });
    s = play(s, "b", { k: "vote", for: "c" });
    s = play(s, "c", { k: "vote", for: "a" });
    expect(P(s, "c").cash).toBe(3000 - 15 + 65);
    expect(s.pot).toBe(0);
    expect(s.stage.k).toBe("done");
  });

  it("cadeau empoisonné : le joueur suivant choisit pour vous", () => {
    let s = game();
    at(s, "a", 24);
    s = play(s, "a", { k: "roll" }, ctx(2));
    expect(s.stage.k === "choice" && s.stage.who).toBe("b");
    expect(fail(s, "a", { k: "choose", option: "recevoir" })).toMatch(/autre joueur/);
    s = play(s, "b", { k: "choose", option: "recevoir" });
    expect(P(s, "a").cash).toBe(2960);
    expect(P(s, "b").cash).toBe(3040);
  });

  it("journée de la banque : emprunter, puis intérêts au jour de paie", () => {
    let s = game();
    at(s, "a", 25);
    s = play(s, "a", { k: "roll" }, ctx(3));
    s = play(s, "a", { k: "choose", option: "e1000" });
    expect(P(s, "a")).toMatchObject({ loan: 1000, cash: 4000 });
    expect(fail(s, "b", { k: "repay", amount: 100 })).toMatch(/ton tour/);
    s = play(s, "a", { k: "repay", amount: 400 });
    expect(P(s, "a").loan).toBe(600);
  });

  it("pause café : un bonus, et une blague ratée (1-2 au dé) fait reculer de 2", () => {
    let s = game();
    at(s, "a", 21);
    s.decks.bonus = [topOf(BONUS, "Augmentation surprise")];
    s = play(s, "a", { k: "roll" }, ctx(2, 1));
    expect(P(s, "a").pos).toBe(21);
    expect(P(s, "a").cash).toBe(3100);
    // Le bonus se joue avant la blague.
    expect(s.log.findIndex((e) => e.e === "card")).toBeLessThan(s.log.findIndex((e) => e.e === "dice" && e.why.startsWith("blague")));
  });
});

describe("courrier, malus et bonus", () => {
  it("les factures attendent le jour de paie, les amendes se paient tout de suite", () => {
    let s = game();
    s.decks.courrier = [topOf(MAIL, "Facture d'électricité"), topOf(MAIL, "Stationnement gênant")];
    s = play(s, "a", { k: "roll" }, ctx(3));
    expect(P(s, "a").bills).toHaveLength(1);
    expect(P(s, "a").cash).toBe(3000 - 135);
  });

  it("l'offre de matelas protège du prochain malus", () => {
    let s = game();
    s.decks.courrier = [topOf(MAIL, "Offre exceptionnelle de matelas")];
    s = play(s, "a", { k: "roll" }, ctx(1));
    s = play(s, "a", { k: "choose", option: "oui" });
    expect(P(s, "a").shields).toBe(1);
    s.decks.malus = [topOf(MALUS, "Chaudière à plat")];
    at(s, "a", 2);
    s.stage = { k: "roll" };
    s = play(s, "a", { k: "roll" }, ctx(3));
    expect(P(s, "a").cash).toBe(2900);
    expect(P(s, "a").shields).toBe(0);
  });

  it("bonus : facture annulée, prêt à taux zéro, rejouer", () => {
    let s = game();
    P(s, "a").bills = [topOf(MAIL, "Loyer du mois"), topOf(MAIL, "Forfait téléphone")];
    s.decks.bonus = [topOf(BONUS, "Facture annulée")];
    at(s, "a", 9);
    s = play(s, "a", { k: "roll" }, ctx(2));
    expect(P(s, "a").bills.map((i) => MAIL[i]!.titre)).toEqual(["Forfait téléphone"]);
    let t = game();
    t.decks.bonus = [topOf(BONUS, "Prêt de la banque à taux zéro")];
    at(t, "a", 9);
    t = play(t, "a", { k: "roll" }, ctx(2));
    expect(P(t, "a")).toMatchObject({ freeLoan: 1000, cash: 4000 });
    let u = game();
    u.decks.bonus = [topOf(BONUS, "Joker du dimanche")];
    at(u, "a", 9);
    u = play(play(u, "a", { k: "roll" }, ctx(2)), "a", { k: "end" });
    expect(u.players[u.turn]!.id).toBe("a");
  });

  it("le malus qui fait donner à chacun", () => {
    let s = game();
    s.decks.malus = [topOf(MALUS, "Cambriolage de crêpes")];
    s = play(s, "a", { k: "roll" }, ctx(5));
    expect(s.players.map((p) => p.cash)).toEqual([2960, 3020, 3020]);
  });
});

describe("mini-jeux", () => {
  it("pierre-feuille-ciseaux : choix secrets, égalité rejouée, le perdant paie 25", () => {
    let s = game();
    at(s, "a", 12);
    s = play(s, "a", { k: "roll" }, ctx(2, 3)); // jour 14, mini-jeu n°2 (rng(6) → 3 - 1)
    s = play(s, "a", { k: "choose", option: "c" });
    expect(s.stage.k).toBe("rps");
    s = play(s, "a", { k: "rps", pick: "pierre" });
    const seen = toView(s, "c");
    expect(seen.stage.k === "rps" && seen.stage.picks.a).toBe("cache");
    expect(fail(s, "b", { k: "rps", pick: "feuille" })).toMatch(/concerne/);
    s = play(s, "c", { k: "rps", pick: "pierre" });
    expect(s.stage.k === "rps" && s.stage.round).toBe(2);
    s = play(s, "a", { k: "rps", pick: "feuille" });
    s = play(s, "c", { k: "rps", pick: "ciseaux" });
    expect(P(s, "c").cash).toBe(3025);
    expect(P(s, "a").cash).toBe(2975);
  });

  it("pierre-feuille-ciseaux : après trois égalités, un dé départage", () => {
    let s = game();
    at(s, "a", 12);
    s = play(s, "a", { k: "roll" }, ctx(2, 3));
    s = play(s, "a", { k: "choose", option: "b" });
    for (let r = 0; r < 2; r++) {
      s = play(s, "a", { k: "rps", pick: "pierre" });
      s = play(s, "b", { k: "rps", pick: "pierre" });
    }
    s = play(s, "a", { k: "rps", pick: "pierre" });
    s = play(s, "b", { k: "rps", pick: "pierre" }, ctx(2, 5));
    expect(s.stage.k).toBe("done");
    expect(P(s, "b").cash).toBe(3025);
  });

  it("tribunal des voisins : les jurés votent, le perdant paie 40", () => {
    let s = game();
    at(s, "a", 12);
    s = play(s, "a", { k: "roll" }, ctx(2, 5));
    s = play(s, "a", { k: "choose", option: "b" });
    expect(s.stage.k === "vote" && s.stage.voters).toEqual(["c"]);
    s = play(s, "c", { k: "vote", for: "b" });
    expect(P(s, "b").cash).toBe(3040);
  });

  it("tombola du frigo : chacun met 10, un gagnant tiré au sort", () => {
    let s = game();
    at(s, "a", 12);
    s = play(s, "a", { k: "roll" }, ctx(2, 6, 1));
    expect(s.players.map((p) => p.cash)).toEqual([2990, 3020, 2990]);
  });
});

describe("absents, abandon et parties complètes", () => {
  it("le tour auto refuse les achats et vote pour quelqu'un d'autre", () => {
    let s = game();
    s.decks.affaires = [topOf(DEALS, "Vélo électrique d'occasion")];
    s = play(s, "a", { k: "roll" }, ctx(2));
    expect(autoMove(s, "a", ctx())).toEqual({ k: "choose", option: "refuser" });
  });

  it("un joueur qui abandonne passe la main ; le dernier en jeu gagne", () => {
    const r = forfeit(game(), "a", ctx())!;
    expect(r.state.players[r.state.turn]!.id).toBe("b");
    expect(P(r.state, "a").left).toBe(true);
    const end = forfeit(r.state, "b", ctx())!.state;
    expect(end.ended?.winner).toBe("c");
    expect(end.ended?.ranking[0]).toBe("c");
  });

  it("un abandon ne bloque ni un vote, ni un choix, ni un duel en cours", () => {
    // Vote : la voix de celui qui part et les voix pour lui sont annulées.
    let s = game();
    at(s, "a", 18);
    s = play(s, "a", { k: "roll" }, ctx(2));
    s = play(s, "a", { k: "vote", for: "b" });
    s = play(s, "c", { k: "vote", for: "b" });
    s = forfeit(s, "b", ctx())!.state;
    expect(waitingFor(s).sort()).toEqual(["a", "c"]);
    expect(fail(s, "a", { k: "vote", for: "b" })).toMatch(/inconnu/);
    s = play(play(s, "a", { k: "vote", for: "c" }), "c", { k: "vote", for: "a" });
    expect(s.stage.k).toBe("done");
    // Choix : le partant n'est plus une cible possible.
    let t = game();
    at(t, "a", 6);
    t = play(t, "a", { k: "roll" }, ctx(3));
    t = forfeit(t, "b", ctx())!.state;
    t = play(t, "a", { k: "choose", option: "50" });
    expect(t.stage.k === "choice" && t.stage.options.map((o) => o.id)).toEqual(["c"]);
    // Le joueur courant part en plein choix : la main passe, rien ne reste en file.
    let u = game();
    u.decks.courrier = [topOf(MAIL, "Offre exceptionnelle de matelas")];
    u = play(u, "a", { k: "roll" }, ctx(3));
    u = forfeit(u, "a", ctx())!.state;
    expect(u.queue).toEqual([]);
    expect(u.stage.k).toBe("roll");
    expect(waitingFor(u)).toEqual(["b"]);
  });

  it("une sauvegarde 0.5.0 est mise à niveau et reste jouable", () => {
    const s = game() as unknown as Record<string, unknown> & { players: Record<string, unknown>[] };
    delete s.month;
    for (const p of s.players) for (const k of ["pans", "boost", "ious"]) delete p[k];
    const up = upgradeState(s as unknown as JState);
    expect(P(up, "a")).toMatchObject({ pans: 0, boost: 0, ious: [] });
    expect(P(play(up, "a", { k: "roll" }, ctx(3)), "a").pos).toBe(3);
  });
});
