import { describe, expect, it } from "vitest";
import { defaultSettings } from "../../games.js";
import { seeded } from "../test-utils.js";
import { DAYS } from "./board.js";
import { DEALS, MAIL, NEWS, mailRule, newsRule } from "./cards.js";
import { LOAN, applyMove, autoMove, autoPlay, createGame, debt, forfeit, nextSaleDay, saveRefusal, savingsInterest, score, shiftTime, tick, upgradeState, waitingFor, type Ctx, type JState } from "./engine.js";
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
    expect([MAIL.length, DEALS.length, NEWS.length]).toEqual([50, 23, 23]);
    for (const c of MAIL) {
      const quiet = c.type === "postale" || c.type === "publicite";
      expect(mailRule(c) === "", c.titre).toBe(quiet);
      expect(c.montant === undefined, c.titre).toBe(quiet || c.type === "besoin");
      // Aucun blanc de nom oublié.
      expect(`${c.titre}${c.texte}${mailRule(c)}`).not.toMatch(/[{}]|undefined/);
    }
    for (const c of NEWS) expect(newsRule(c), c.titre).toMatch(/\d+ €/);
  });

  it("une lettre sans effet reste courte", () => {
    for (const c of MAIL.filter((x) => x.type === "postale" || x.type === "publicite")) expect(c.texte.length, c.titre).toBeLessThan(100);
  });

  it("chaque case a son nom et sa règle, et l'on sait où vendre", () => {
    for (const d of DAYS) expect(d.name && d.rule, String(d.d)).toBeTruthy();
    expect([0, 13, 29].map((d) => nextSaleDay(d))).toEqual([9, 20, null]);
  });
});

describe("ce que l'écran affiche", () => {
  it("le bilan en cours compte le livret, les prêts et les factures", () => {
    const s = game();
    Object.assign(P(s, "a"), { savings: 1000, loans: [1], mail: [topOf(MAIL, "Loyer du mois")], deals: [0] });
    expect(debt(P(s, "a"))).toBe(LOAN + 450);
    expect(score(P(s, "a"))).toBe(3000 + 1000 - LOAN - 450);
  });

  it("le livret dit pourquoi il refuse, et suit son barème", () => {
    const s = game();
    const a = P(s, "a");
    expect(saveRefusal(s, a)).toBeNull();
    expect([50, 200, 1000].map(savingsInterest)).toEqual([0, 50, 150]);
    a.pos = 24;
    expect(saveRefusal(s, a)).toMatch(/23/);
  });

  it("chaque évènement a sa phrase dans le journal", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const c: Ctx = { rng: seeded(seed), now: 0 };
      let s = createGame(PLAYERS, { ...defaultSettings("jour-de-paie"), startingCash: 500 }, c);
      for (let k = 0; k < 600 && !s.ended; k++) {
        const who = waitingFor(s)[0]!;
        const buy = s.stage.k === "choice" && s.stage.ctx.c === "buy" && P(s, who).cash >= s.stage.ctx.price;
        const m: JourDePaieMove | null = buy ? { k: "choose", option: "acheter" } : s.stage.k === "lottery" ? { k: "pick", n: 1 + Object.keys(s.stage.picks).length } : null;
        const r = m ? { state: play(s, who, m, c), events: [] as JState["log"] } : autoPlay(s, who, c)!;
        if (m) r.events = r.state.log;
        for (const e of r.events) {
          seen.add(e.e);
          const text = describeEvent(e, r.state);
          expect(text, e.e).toBeTruthy();
          expect(text).not.toMatch(/undefined|NaN|\?$|[{}]/);
        }
        s = { ...r.state, log: [] };
      }
    }
    for (const e of ["commission", "jackpot", "clock", "loan", "bill", "lottery", "payday", "done", "end"]) expect(seen, e).toContain(e);
  });
});

describe("absents, abandon et enchères", () => {
  /** a doit deux prêts et n'a que sa paye : il met sa guitare aux enchères. */
  const guitar = topOf(DEALS, "Guitare de collection");
  const indebted = (n = 3) => {
    const s = game({ payday: 1500, months: 6 }, n);
    Object.assign(P(s, "a"), { cash: 0, month: 3, loans: [3, 3], deals: [guitar] });
    return play(landOn(s, "a", 31), "a", { k: "auction", item: "deal", index: 0 });
  };

  it("le tour auto s'annonce une fois, refuse les achats et vend ce qu'il peut", () => {
    const r = autoPlay(game(), "a", ctx(4))!;
    expect(r.events[0]).toEqual({ e: "auto", p: "a" });
    expect(autoMove(r.state, "a")).toEqual({ k: "choose", option: "refuser" });
    expect(autoPlay(r.state, "a", ctx())!.events.some((e) => e.e === "auto")).toBe(false);
    const s = game();
    P(s, "a").deals = [topOf(DEALS, "Lampe lava des années 70"), topOf(DEALS, "Cheval de course")];
    expect(autoMove(landOn(s, "a", 9), "a")).toEqual({ k: "choose", option: "1" });
  });

  it("l'enchère se conclut à l'échéance, une offre tardive la prolonge, une pause la décale", () => {
    let s = indebted();
    expect(waitingFor(s).sort()).toEqual(["b", "c"]);
    expect(tick(s, { ...ctx(), now: 19_999 })).toBeNull();
    s = play(s, "b", { k: "bid", amount: 1500 }, { ...ctx(), now: 19_000 });
    expect(s.stage.k === "auction" && s.stage.deadline).toBe(27_000);
    s = shiftTime(s, 5000);
    expect(tick(s, { ...ctx(), now: 31_000 })).toBeNull();
    s = tick(s, { ...ctx(), now: 32_000 })!.state;
    expect(P(s, "b")).toMatchObject({ cash: 1500, deals: [guitar] });
    expect(s.stage).toEqual({ k: "payday", who: "a" });
  });

  it("dès que plus personne ne peut monter, l'enchère est finie", () => {
    expect(play(indebted(2), "b", { k: "bid", amount: 1300 }).stage).toEqual({ k: "payday", who: "a" });
    const s = play(indebted(), "b", { k: "bid", amount: 1300 });
    expect(s.stage.k).toBe("auction");
    expect(fail(s, "b", { k: "pass" })).toMatch(/meilleure offre/);
    expect(play(s, "c", { k: "pass" }).stage).toEqual({ k: "payday", who: "a" });
  });

  it("vendeur ou meilleur offrant qui part : la table continue", () => {
    const gone = forfeit(indebted(), "a", ctx())!.state;
    expect(gone.stage.k).toBe("roll");
    expect(turnOf(gone)).toBe("b");
    expect(gone.used.affaires).toContain(guitar);
    const s = play(indebted(), "b", { k: "bid", amount: 1300 });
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

  it("l'acquisition proposée à celui qui s'en va part au talon", () => {
    const buying = landOn(game(), "a", 4);
    expect(buying.decks.affaires).toHaveLength(22);
    const after = forfeit(buying, "a", ctx())!.state;
    expect(after.used.affaires).toHaveLength(1);
    expect(waitingFor(after)).toEqual(["b"]);
  });

  it("loterie : un absent ne mise pas, le temps presse, et qui part reprend son pari", () => {
    let s = landOn(game(), "a", 30);
    expect(waitingFor(s)).toEqual(["a", "b", "c"]);
    expect(autoMove(s, "b")).toEqual({ k: "pick", n: 0 });
    s = play(play(s, "a", { k: "pick", n: 2 }), "b", { k: "pick", n: 5 });
    expect(fail(s, "c", { k: "pick", n: 5 })).toMatch(/déjà pris/);
    expect(tick(s, { ...ctx(2), now: 19_999 })).toBeNull();
    // c n'a rien dit : à l'échéance, on lance sans lui.
    const done = tick(s, { ...ctx(2), now: 20_000 })!;
    expect(done.state.players.map((p) => p.cash)).toEqual([3000 - 100 + 1200, 2900, 3000]);
    const left = forfeit(s, "a", ctx())!.state;
    expect(left.stage).toMatchObject({ k: "lottery", picks: { b: 5 }, waiting: ["c"] });
  });

  it("changement d'heure : si quelqu'un part pendant qu'on l'attend, les cases des autres se jouent", () => {
    const s = game();
    P(s, "b").pos = 10; // recule sur une vente, avec une carte à vendre
    P(s, "b").deals = [guitar];
    P(s, "c").pos = 9; // recule sur la caisse électorale
    let t = play(landOn(s, "a", 26), "a", { k: "choose", option: "refuser" });
    expect(waitingFor(t)).toEqual(["b"]);
    t = forfeit(t, "b", ctx())!.state;
    expect(t.pot).toBe(300);
    expect(turnOf(t)).toBe("c");
  });

  it("une partie de l'ancien moteur ne se reprend pas : retour au salon", () => {
    expect(upgradeState({ ...game(), v: 2 } as unknown as JState)).toBeNull();
    const s = game();
    expect(upgradeState(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});
