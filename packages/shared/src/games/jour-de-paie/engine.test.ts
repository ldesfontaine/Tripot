import { describe, expect, it } from "vitest";
import { defaultSettings } from "../../games.js";
import { seeded } from "../test-utils.js";
import { DAYS, HOUSE_DAYS } from "./board.js";
import { BONUS, DEALS, MAIL, MALUS, MINI_GAMES, luckRule, mailRule } from "./cards.js";
import { LOAN, applyMove, autoMove, autoPlay, createGame, debt, forfeit, loanRefusal, nextSaleDay, saveRefusal, score, shiftTime, tick, toView, upgradeState, waitingFor, type Ctx, type JState } from "./engine.js";
import { describeEvent } from "./journal.js";
import type { JourDePaieMove } from "./moves.js";

/* Les vraies règles ont leur propre fichier (regles-officielles.test.ts). Ici : les règles maison, les cartes et la robustesse. */

const PLAYERS = ["a", "b", "c"].map((id, k) => ({ id, name: id.toUpperCase(), color: k }));

function game(settings: Partial<ReturnType<typeof defaultSettings<"jour-de-paie">>> = {}, n = 3): JState {
  const s = createGame(PLAYERS.slice(0, n), { ...defaultSettings("jour-de-paie"), startingCash: 3000, payday: 3500, ...settings }, { rng: seeded(1), now: 0 });
  s.players.sort((x, y) => x.id.localeCompare(y.id));
  // Courrier sans effet par défaut.
  s.decks.courrier = MAIL.flatMap((c, i) => (c.type === "postale" ? [i] : []));
  return s;
}
const house = (settings: Parameters<typeof game>[0] = {}, n = 3) => game({ houseRules: true, ...settings }, n);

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
const turnOf = (s: JState) => s.players[s.turn]!.id;
/** `id` lance `d` depuis la veille de `day` : il tombe dessus. */
const landOn = (s: JState, id: string, day: number, ...dice: number[]) => {
  P(s, id).pos = day - 1;
  return play(s, id, { k: "roll" }, ctx(1, ...dice));
};

describe("cartes et calendriers", () => {
  it("contient toutes les cartes, et chaque carte dit ce qu'elle fait", () => {
    expect([MAIL.length, DEALS.length, MALUS.length, BONUS.length, MINI_GAMES.length]).toEqual([80, 16, 25, 15, 6]);
    for (const c of MAIL) {
      const quiet = c.type === "postale" || c.type === "publicite";
      expect(mailRule(c) === "", c.titre).toBe(quiet);
      expect(c.montant === undefined, c.titre).toBe(quiet || c.type === "besoin");
      // Aucun blanc de nom oublié.
      expect(`${c.titre}${c.texte}${mailRule(c)}`).not.toMatch(/[{}]|undefined/);
    }
    for (const c of [...MALUS, ...BONUS]) expect(luckRule(c.effet), c.titre).not.toBe("Aucun effet.");
  });

  it("une lettre sans effet reste courte", () => {
    for (const c of MAIL.filter((x) => x.type === "postale" || x.type === "publicite")) expect(c.texte.length, c.titre).toBeLessThan(100);
  });

  it("le plateau maison garde les jours de la notice", () => {
    expect(HOUSE_DAYS).toHaveLength(32);
    for (const d of [0, 7, 8, 10, 14, 21, 25, 26, 28, 30, 31]) expect(HOUSE_DAYS[d]!.kind).toBe(DAYS[d]!.kind);
    for (const kind of ["malus", "bonus", "mini", "soldes", "fisc", "cafe", "empoisonne", "banque"]) {
      expect(HOUSE_DAYS.some((d) => d.kind === kind), kind).toBe(true);
      expect(DAYS.some((d) => d.kind === kind), kind).toBe(false);
    }
    for (const d of [...DAYS, ...HOUSE_DAYS]) expect(d.name && d.rule, String(d.d)).toBeTruthy();
    expect([0, 13, 27].map((d) => nextSaleDay(d))).toEqual([4, 17, null]);
  });
});

describe("sans les règles maison", () => {
  it("le mois se clôt sans changer l'ordre, et personne n'a de limite de tours", () => {
    let s = game({ months: 2 });
    for (const id of ["b", "c"]) P(s, id).month = 2;
    P(s, "c").loans = [2];
    s = play(landOn(s, "a", 31), "a", { k: "end" });
    expect(s.log).toContainEqual({ e: "month", month: 2, first: null });
    expect(turnOf(s)).toBe("b");
    s = landOn(s, "b", 31);
    expect(P(s, "b").finished).toBe(true);
    expect(P(s, "a").lastTurns).toBeNull();
  });

  it("la caisse électorale ne se vote pas", () => {
    expect(landOn(game(), "a", 8).stage.k).toBe("roll");
  });
});

describe("règles maison : fin de partie et ordre", () => {
  it("quand un joueur a fini, les autres ont trois tours, puis leur fin de mois tombe", () => {
    let s = house({ months: 1 }, 2);
    s = landOn(s, "a", 31);
    expect(P(s, "b").lastTurns).toBe(3);
    for (let k = 0; k < 3; k++) {
      expect(s.ended).toBeNull();
      s = landOn(s, "b", 7);
    }
    expect(s.ended).not.toBeNull();
    expect(P(s, "b")).toMatchObject({ finished: true, cash: 3000 + 3500 });
  });

  it("un retardataire de plusieurs mois touche chacune de ses paies", () => {
    let s = house({ months: 3 }, 2);
    P(s, "a").month = 3;
    s = landOn(s, "a", 31);
    P(s, "b").lastTurns = 1;
    s = landOn(s, "b", 7);
    expect(P(s, "b").cash).toBe(3000 + 3 * 3500);
    expect(s.ended).not.toBeNull();
  });

  it("un retardataire qui ne peut pas payer cherche de l'argent, puis finit", () => {
    let s = house({ months: 3, payday: 500 }, 2);
    P(s, "a").month = 3;
    s = landOn(s, "a", 31);
    Object.assign(P(s, "b"), { lastTurns: 1, cash: 0, savings: 9000, loans: [1], month: 3 });
    s = landOn(s, "b", 7);
    expect(s.stage).toMatchObject({ k: "need", who: "b", due: "loans" });
    s = play(s, "b", { k: "withdraw", amount: 4000 });
    expect(s.ended).not.toBeNull();
    expect(P(s, "b").loans).toEqual([]);
  });

  it("quand le dernier joueur touche sa paie, la main va au plus endetté", () => {
    let s = house();
    for (const id of ["b", "c"]) P(s, id).month = 2;
    P(s, "b").loans = [2];
    P(s, "c").loans = [2, 2];
    s = play(landOn(s, "a", 31), "a", { k: "end" });
    expect(s.log).toContainEqual({ e: "month", month: 2, first: "c" });
    expect(turnOf(s)).toBe("c");
    expect(turnOf(landOn(s, "c", 7))).toBe("a");
  });
});

describe("règles maison : cases", () => {
  it("contrôle fiscal : 5 % de l'argent liquide, arrondi à la dizaine supérieure", () => {
    const s = house();
    P(s, "a").cash = 3333;
    expect(P(landOn(s, "a", 17), "a").cash).toBe(3333 - 170);
  });

  it("caisse électorale : chacun verse 300, puis le plus drôle rafle la cagnotte", () => {
    let s = house();
    s.pot = 20;
    s = landOn(s, "a", 8);
    expect(s.stage.k).toBe("vote");
    expect(s.pot).toBe(920);
    expect(waitingFor(s).sort()).toEqual(["a", "b", "c"]);
    expect(fail(s, "a", { k: "vote", for: "a" })).toMatch(/soi/);
    s = play(s, "a", { k: "vote", for: "c" });
    s = play(s, "b", { k: "vote", for: "c" });
    s = play(s, "c", { k: "vote", for: "a" });
    expect(P(s, "c").cash).toBe(3000 - 300 + 920);
    expect(s.pot).toBe(0);
    expect(turnOf(s)).toBe("b");
  });

  it("cadeau empoisonné : le joueur suivant choisit pour vous", () => {
    let s = landOn(house(), "a", 27);
    expect(s.stage.k === "choice" && s.stage.who).toBe("b");
    expect(fail(s, "a", { k: "choose", option: "recevoir" })).toMatch(/autre joueur/);
    s = play(s, "b", { k: "choose", option: "recevoir" });
    expect(s.players.map((p) => p.cash)).toEqual([2960, 3040, 3000]);
  });

  it("journée de la banque : emprunter, ou rendre un prêt avant le 31", () => {
    let s = house();
    P(s, "a").loans = [1];
    s = landOn(s, "a", 5);
    s = play(s, "a", { k: "borrow" });
    expect(P(s, "a")).toMatchObject({ loans: [1, 1], cash: 6000 });
    s = play(s, "a", { k: "choose", option: "rembourser" });
    expect(P(s, "a")).toMatchObject({ loans: [1], cash: 3000 });
    expect(turnOf(s)).toBe("b");
  });

  it("soldes : 20 % de remise, ou 10 de regrets si l'on refuse", () => {
    let s = house();
    const guitar = topOf(DEALS, "Guitare de collection");
    s.decks.affaires = [guitar];
    s = landOn(s, "a", 12);
    expect(s.stage.k === "choice" && s.stage.options[0]!.label).toMatch(/1360/);
    expect(P(play(s, "a", { k: "choose", option: "acheter" }), "a")).toMatchObject({ cash: 3000 - 1360, deals: [guitar] });
    s = play(s, "a", { k: "choose", option: "refuser" });
    expect(P(s, "a").cash).toBe(2990);
    expect(s.decks.affaires).toEqual([guitar]);
  });

  it("pause café : un bonus, puis une blague ratée (1 ou 2) fait reculer de 2", () => {
    const s = house();
    s.decks.bonus = [topOf(BONUS, "Augmentation surprise")];
    const t = landOn(s, "a", 23, 1);
    expect(P(t, "a")).toMatchObject({ pos: 21, cash: 3100 });
    expect(t.log.findIndex((e) => e.e === "card")).toBeLessThan(t.log.findIndex((e) => e.e === "dice" && e.why.startsWith("blague")));
  });
});

describe("règles maison : évènements et mini-jeux", () => {
  const bonus = (titre: string, prep: (s: JState) => void = () => {}) => {
    const s = house();
    prep(s);
    s.decks.bonus = [topOf(BONUS, titre)];
    return landOn(s, "a", 6);
  };

  it("facture annulée, prêt à taux zéro, rejouer", () => {
    const bills = [topOf(MAIL, "Forfait téléphone"), topOf(MAIL, "Loyer du mois")];
    expect(P(bonus("Facture annulée", (s) => (P(s, "a").mail = [...bills])), "a").mail).toEqual([bills[0]]);
    expect(P(bonus("Prêt de la banque à taux zéro"), "a")).toMatchObject({ freeLoan: 1000, cash: 4000 });
    expect(turnOf(bonus("Joker du dimanche"))).toBe("a");
  });

  it("une facture annulée d'avance disparaît au jour de paye", () => {
    let s = bonus("Facture annulée");
    expect(P(s, "a").billCancels).toBe(1);
    P(s, "a").mail = [topOf(MAIL, "Loyer du mois")];
    s.turn = 0;
    s = landOn(s, "a", 31);
    expect(P(s, "a")).toMatchObject({ billCancels: 0, cash: 3000 + 3500 });
  });

  it("le mauvais évènement qui fait donner à chacun", () => {
    const s = house();
    s.decks.malus = [topOf(MALUS, "Cambriolage de crêpes")];
    expect(landOn(s, "a", 3).players.map((p) => p.cash)).toEqual([2960, 3020, 3020]);
  });

  it("pierre-feuille-ciseaux : choix secrets, égalité rejouée, le perdant paie 25", () => {
    let s = landOn(house(), "a", 29, 3); // mini-jeu n° 2 (rng(6) → 3 - 1)
    s = play(s, "a", { k: "choose", option: "c" });
    s = play(s, "a", { k: "rps", pick: "pierre" });
    const seen = toView(s, "c");
    expect(seen.stage.k === "rps" && seen.stage.picks.a).toBe("cache");
    expect(fail(s, "b", { k: "rps", pick: "feuille" })).toMatch(/concerne/);
    s = play(s, "c", { k: "rps", pick: "pierre" });
    expect(s.stage.k === "rps" && s.stage.round).toBe(2);
    s = play(play(s, "a", { k: "rps", pick: "feuille" }), "c", { k: "rps", pick: "ciseaux" });
    expect(s.players.map((p) => p.cash)).toEqual([2975, 3000, 3025]);
  });

  it("pierre-feuille-ciseaux : après trois égalités, un dé départage", () => {
    let s = play(landOn(house(), "a", 29, 3), "a", { k: "choose", option: "b" });
    for (let r = 0; r < 3; r++) s = play(play(s, "a", { k: "rps", pick: "pierre" }), "b", { k: "rps", pick: "pierre" }, ctx(2, 5));
    expect(P(s, "b").cash).toBe(3025);
    expect(turnOf(s)).toBe("b");
  });

  it("marchandage : le gagnant se voit proposer une transaction à moitié prix", () => {
    const s = house();
    s.decks.affaires = [topOf(DEALS, "Guitare de collection")];
    const t = play(landOn(s, "a", 29, 1), "a", { k: "choose", option: "b" }, ctx(2, 5));
    expect(t.stage).toMatchObject({ k: "choice", who: "b", ctx: { c: "buy", price: 850 } });
    expect(P(play(t, "b", { k: "choose", option: "acheter" }), "b").cash).toBe(2150);
  });

  it("tribunal des voisins : les jurés votent, le perdant paie 40", () => {
    let s = play(landOn(house(), "a", 29, 5), "a", { k: "choose", option: "b" });
    expect(s.stage.k === "vote" && s.stage.voters).toEqual(["c"]);
    s = play(s, "c", { k: "vote", for: "b" });
    expect(P(s, "b").cash).toBe(3040);
  });

  it("tombola du frigo : chacun met 10, un gagnant tiré au sort", () => {
    expect(landOn(house(), "a", 29, 6, 1).players.map((p) => p.cash)).toEqual([2990, 3020, 2990]);
  });
});

describe("ce que l'écran affiche", () => {
  it("le bilan en cours compte le livret, les prêts et les factures", () => {
    const s = game();
    Object.assign(P(s, "a"), { savings: 1000, loans: [1], mail: [topOf(MAIL, "Loyer du mois")], deals: [0] });
    expect(debt(P(s, "a"))).toBe(LOAN + 600);
    expect(score(P(s, "a"))).toBe(3000 + 1000 - LOAN - 600);
  });

  it("la banque et le livret disent pourquoi ils refusent", () => {
    const s = game();
    const a = P(s, "a");
    expect(loanRefusal(s, a)).toBeNull();
    a.savings = 500;
    expect(loanRefusal(s, a)).toMatch(/livret suffit/);
    a.pos = 24;
    expect(saveRefusal(s, a)).toMatch(/23/);
  });

  it("chaque évènement a sa phrase dans le journal", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const c: Ctx = { rng: seeded(seed), now: 0 };
      let s = createGame(PLAYERS, { ...defaultSettings("jour-de-paie"), startingCash: 500, houseRules: seed % 2 === 0 }, c);
      for (let k = 0; k < 600 && !s.ended; k++) {
        const r = autoPlay(s, waitingFor(s)[0]!, c)!;
        for (const e of r.events) {
          seen.add(e.e);
          const text = describeEvent(e, r.state);
          expect(text, e.e).toBeTruthy();
          expect(text).not.toMatch(/undefined|NaN|\?$|[{}]/);
        }
        s = { ...r.state, log: [] };
      }
    }
    for (const e of ["table", "jackpot", "clock", "loan", "bill", "tickets", "payday", "done", "end"]) expect(seen, e).toContain(e);
  });
});

describe("absents, abandon et enchères", () => {
  /** a doit 3 300 et n'a que sa paye : il lui faut vendre. */
  const broke = (n = 3) => {
    const s = game({ payday: 2000, months: 6 }, n);
    Object.assign(P(s, "a"), { cash: 0, month: 3, loans: [1], deals: [topOf(DEALS, "Guitare de collection")] });
    return play(landOn(s, "a", 31), "a", { k: "auction", item: "deal", index: 0 });
  };

  it("le tour auto s'annonce une fois, refuse les achats et vend ce qu'il peut", () => {
    const r = autoPlay(game(), "a", ctx(2))!;
    expect(r.events[0]).toEqual({ e: "auto", p: "a" });
    expect(autoMove(r.state, "a", ctx())).toEqual({ k: "choose", option: "refuser" });
    expect(autoPlay(r.state, "a", ctx())!.events.some((e) => e.e === "auto")).toBe(false);
    const s = game();
    P(s, "a").deals = [topOf(DEALS, "Lampe lava des années 70"), topOf(DEALS, "Cheval de course")];
    expect(autoMove(landOn(s, "a", 4), "a", ctx())).toEqual({ k: "choose", option: "1" });
  });

  it("l'enchère se conclut à l'échéance, une offre tardive la prolonge, une pause la décale", () => {
    let s = broke();
    expect(waitingFor(s).sort()).toEqual(["b", "c"]);
    expect(tick(s, { ...ctx(), now: 19_999 })).toBeNull();
    s = play(s, "b", { k: "bid", amount: 1500 }, { ...ctx(), now: 19_000 });
    expect(s.stage.k === "auction" && s.stage.deadline).toBe(27_000);
    s = shiftTime(s, 5000);
    expect(tick(s, { ...ctx(), now: 31_000 })).toBeNull();
    s = tick(s, { ...ctx(), now: 32_000 })!.state;
    expect(P(s, "b")).toMatchObject({ cash: 1500, deals: [topOf(DEALS, "Guitare de collection")] });
    expect(s.stage).toEqual({ k: "payday", who: "a" });
  });

  it("dès que plus personne ne peut monter, l'enchère est finie", () => {
    expect(play(broke(2), "b", { k: "bid", amount: 1300 }).stage).toEqual({ k: "payday", who: "a" });
    const s = play(broke(), "b", { k: "bid", amount: 1300 });
    expect(s.stage.k).toBe("auction");
    expect(fail(s, "b", { k: "pass" })).toMatch(/meilleure offre/);
    expect(play(s, "c", { k: "pass" }).stage).toEqual({ k: "payday", who: "a" });
  });

  it("vendeur ou meilleur offrant qui part : la table continue", () => {
    const gone = forfeit(broke(), "a", ctx())!.state;
    expect(gone.stage.k).toBe("roll");
    expect(turnOf(gone)).toBe("b");
    expect(gone.decks.affaires).toContain(topOf(DEALS, "Guitare de collection"));
    const s = play(broke(), "b", { k: "bid", amount: 1300 });
    const left = forfeit(s, "b", ctx())!.state;
    expect(left.stage).toMatchObject({ k: "auction", bidder: null, bid: 0, active: ["c"] });
  });

  it("un joueur qui abandonne passe la main ; le dernier en jeu gagne", () => {
    const r = forfeit(game(), "a", ctx())!;
    expect(turnOf(r.state)).toBe("b");
    expect(P(r.state, "a").left).toBe(true);
    const end = forfeit(r.state, "b", ctx())!.state;
    expect(end.ended?.ranking).toEqual(["c", "b", "a"]);
  });

  it("un abandon ne bloque ni un vote, ni un choix, ni un duel en cours", () => {
    let s = landOn(house(), "a", 8);
    s = play(play(s, "a", { k: "vote", for: "b" }), "c", { k: "vote", for: "b" });
    s = forfeit(s, "b", ctx())!.state;
    expect(waitingFor(s).sort()).toEqual(["a", "c"]);
    s = play(play(s, "a", { k: "vote", for: "c" }), "c", { k: "vote", for: "a" });
    expect(turnOf(s)).toBe("c");
    // Cadeau empoisonné : celui qui choisit s'en va, ou celui qui l'offre.
    for (const id of ["a", "b"]) expect(forfeit(landOn(house(), "a", 27), id, ctx())!.state.stage.k).toBe("roll");
    // Achat en cours : la carte retourne sous le paquet.
    const buying = landOn(game(), "a", 2);
    expect(buying.decks.affaires).toHaveLength(15);
    const after = forfeit(buying, "a", ctx())!.state;
    expect(after.decks.affaires).toHaveLength(16);
    expect(waitingFor(after)).toEqual(["b"]);
  });

  it("changement d'heure : si quelqu'un part pendant qu'on l'attend, les cases des autres se jouent", () => {
    const s = game();
    P(s, "b").pos = 5; // recule sur une vente, avec une carte à vendre
    P(s, "b").deals = [topOf(DEALS, "Guitare de collection")];
    P(s, "c").pos = 9; // recule sur la caisse électorale
    let t = play(landOn(s, "a", 26), "a", { k: "choose", option: "refuser" });
    expect(waitingFor(t)).toEqual(["b"]);
    t = forfeit(t, "b", ctx())!.state;
    expect(t.pot).toBe(600);
    expect(turnOf(t)).toBe("c");
  });

  it("une partie de l'ancien moteur ne se reprend pas : retour au salon", () => {
    expect(upgradeState({ ...game(), v: 1 } as unknown as JState)).toBeNull();
    const s = game();
    expect(upgradeState(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});
