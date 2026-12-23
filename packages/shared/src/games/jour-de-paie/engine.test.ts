import { describe, expect, it } from "vitest";
import { defaultSettings } from "../../games.js";
import { seeded } from "../test-utils.js";
import { DAYS } from "./board.js";
import { DEALS, MAIL, mailRule } from "./cards.js";
import { LOAN, applyMove, autoMove, autoPlay, createGame, debt, forfeit, loanRefusal, nextSaleDay, saveRefusal, score, shiftTime, tick, upgradeState, waitingFor, type Ctx, type JState } from "./engine.js";
import { describeEvent } from "./journal.js";
import type { JourDePaieMove } from "./moves.js";

/* Les vraies règles ont leur propre fichier (regles-officielles.test.ts). Ici : les cartes, l'écran, les absents et les départs. */

const PLAYERS = ["a", "b", "c"].map((id, k) => ({ id, name: id.toUpperCase(), color: k }));

function game(settings: Partial<ReturnType<typeof defaultSettings<"jour-de-paie">>> = {}, n = 3): JState {
  const s = createGame(PLAYERS.slice(0, n), { ...defaultSettings("jour-de-paie"), startingCash: 3000, payday: 3500, ...settings }, { rng: seeded(1), now: 0 });
  s.players.sort((x, y) => x.id.localeCompare(y.id));
  // Courrier sans effet par défaut.
  s.decks.courrier = MAIL.flatMap((c, i) => (c.type === "postale" ? [i] : []));
  return s;
}

/** Résultats imposés du dé. */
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
const landOn = (s: JState, id: string, day: number) => {
  P(s, id).pos = day - 1;
  return play(s, id, { k: "roll" }, ctx(1));
};

describe("cartes et calendrier", () => {
  it("contient toutes les cartes, et chaque carte dit ce qu'elle fait", () => {
    expect([MAIL.length, DEALS.length]).toEqual([80, 16]);
    for (const c of MAIL) {
      const quiet = c.type === "postale" || c.type === "publicite";
      expect(mailRule(c) === "", c.titre).toBe(quiet);
      expect(c.montant === undefined, c.titre).toBe(quiet || c.type === "besoin");
      // Aucun blanc de nom oublié.
      expect(`${c.titre}${c.texte}${mailRule(c)}`).not.toMatch(/[{}]|undefined/);
    }
  });

  it("une lettre sans effet reste courte", () => {
    for (const c of MAIL.filter((x) => x.type === "postale" || x.type === "publicite")) expect(c.texte.length, c.titre).toBeLessThan(100);
  });

  it("chaque case a son nom et sa règle, et l'on sait où vendre", () => {
    for (const d of DAYS) expect(d.name && d.rule, String(d.d)).toBeTruthy();
    expect([0, 13, 27].map((d) => nextSaleDay(d))).toEqual([4, 17, null]);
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
      let s = createGame(PLAYERS, { ...defaultSettings("jour-de-paie"), startingCash: 500 }, c);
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
    expect(autoMove(r.state, "a")).toEqual({ k: "choose", option: "refuser" });
    expect(autoPlay(r.state, "a", ctx())!.events.some((e) => e.e === "auto")).toBe(false);
    const s = game();
    P(s, "a").deals = [topOf(DEALS, "Lampe lava des années 70"), topOf(DEALS, "Cheval de course")];
    expect(autoMove(landOn(s, "a", 4), "a")).toEqual({ k: "choose", option: "1" });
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

  it("la transaction proposée à celui qui s'en va retourne sous le paquet", () => {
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
