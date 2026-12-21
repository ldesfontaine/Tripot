import { describe, expect, it } from "vitest";
import { defaultSettings } from "../../games.js";
import { DAYS } from "./board.js";
import { BONUS, DEALS, MAIL, MALUS, MINI_GAMES, SPECIALS } from "./cards.js";
import { applyMove, autoMove, createGame, forfeit, score, toView, waitingFor, type Ctx, type JState } from "./engine.js";
import type { JourDePaieMove } from "./moves.js";

function seeded(seed: number): (n: number) => number {
  let a = seed >>> 0;
  return (n: number) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

const PLAYERS = ["a", "b", "c"].map((id, k) => ({ id, name: id.toUpperCase(), color: k }));

function game(settings: Partial<ReturnType<typeof defaultSettings<"jour-de-paie">>> = {}, n = 3): JState {
  const s = createGame(PLAYERS.slice(0, n), { ...defaultSettings("jour-de-paie"), ...settings }, { rng: seeded(1), now: 0 });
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
const at = (s: JState, id: string, pos: number) => (P(s, id).pos = pos);

describe("pack de cartes et calendrier", () => {
  it("intègre tout le pack tel quel", () => {
    expect(MAIL).toHaveLength(39);
    expect(DEALS).toHaveLength(20);
    expect(MALUS).toHaveLength(25);
    expect(BONUS).toHaveLength(15);
    expect(SPECIALS).toHaveLength(12);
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
    expect(a.cash).toBe(3000 + 3500 - (900 - 10) - 100);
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
    expect(s.ended?.scores.b).toBe(score(s, P(s, "b")));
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

describe("affaires", () => {
  it("achète une affaire puis la revend chez un acheteur", () => {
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
    s = play(s, "a", { k: "roll" }, ctx(4)); // jour 6 : acheteur
    s = play(s, "a", { k: "choose", option: "0" });
    expect(P(s, "a").cash).toBe(2600 + 550);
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
    expect(sell("Vieux vinyles de disco", 5)).toBe(290);
    expect(sell("Montre « de marque »", 2)).toBe(10);
    expect(sell("Costume de mascotte", 6)).toBe(280);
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

  it("pari sportif : on choisit son équipe, on gagne 100 si on la bat aux dés", () => {
    let s = game();
    at(s, "a", 6);
    s = play(s, "a", { k: "roll" }, ctx(3));
    expect(s.stage.k === "choice" && s.stage.options.map((o) => o.id)).toEqual(["b", "c"]);
    s = play(s, "a", { k: "choose", option: "b" }, ctx(6, 2));
    expect(P(s, "a").cash).toBe(3050);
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
    expect(fail(s, "a", { k: "choose", option: "donner" })).toMatch(/autre joueur/);
    s = play(s, "b", { k: "choose", option: "donner" });
    expect(P(s, "a").cash).toBe(3100);
    expect(P(s, "b").cash).toBe(2900);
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

  it("un joueur qui abandonne passe la main et est classé dernier", () => {
    const s = game({ months: 1 }, 2);
    const r = forfeit(s, "a", ctx())!;
    expect(r.state.players[r.state.turn]!.id).toBe("b");
    expect(P(r.state, "a").left).toBe(true);
  });

  it("40 parties aléatoires jouées par le tour auto vont jusqu'au bout sans incohérence", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seeded(seed);
      const c: Ctx = { rng, now: 0 };
      let s = createGame(PLAYERS, { ...defaultSettings("jour-de-paie"), months: 2 }, c);
      for (let step = 0; step < 5000 && !s.ended; step++) {
        const who = waitingFor(s)[0]!;
        const m = autoMove(s, who, c);
        // Un peu d'audace : on achète parfois, on vend parfois.
        if (m?.k === "choose" && s.stage.k === "choice" && rng(2)) {
          const alt = s.stage.options[rng(s.stage.options.length)]!;
          const r = applyMove(s, who, { k: "choose", option: alt.id }, c);
          if (r.ok) {
            s = r.state;
            continue;
          }
        }
        const r = applyMove(s, who, m!, c);
        expect(r.ok, `seed ${seed}: ${!r.ok && r.error}`).toBe(true);
        if (r.ok) s = r.state;
        for (const p of s.players) {
          expect(Number.isFinite(p.cash)).toBe(true);
          expect(p.cash).toBeGreaterThanOrEqual(0);
          expect(p.pos).toBeGreaterThanOrEqual(0);
          expect(p.pos).toBeLessThanOrEqual(31);
        }
      }
      expect(s.ended, `seed ${seed}`).not.toBeNull();
      expect(s.players.every((p) => p.finished)).toBe(true);
    }
  }, 30_000);
});
