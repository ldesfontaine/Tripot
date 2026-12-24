import { describe, expect, it, vi } from "vitest";
import type { GameCtx, GameEngine, GamePlayer } from "../games/types.js";
import { seeded } from "../games/test-utils.js";
import { SIZE } from "../games/monoflop/board.js";
import { monoflopCarry } from "../games/monoflop/carry.js";
import { nextBid, type MState } from "../games/monoflop/engine.js";
import { jourDePaieCarry } from "../games/jour-de-paie/carry.js";
import type { JState } from "../games/jour-de-paie/engine.js";
import { BoardCarrier, readTable, settleTable, type BoardNews, type Table } from "./board.js";
import { Frame } from "./frames.js";
import type { Carriable, Copy } from "./types.js";

/* Les plateaux portés par un ami : tout ce qu'une vraie partie produit se relit, et tout ce qu'on y truque est refusé ou reste sans dégât. */

// Une machine chargée va cinq fois moins vite : ces délais ne jugent rien.
vi.setConfig({ testTimeout: 60_000 });

const seats: GamePlayer[] = ["ana", "bob", "cleo", "dan"].map((id, k) => ({ id, name: `Joueur ${k}`, color: k }));
const plain = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown;
type Play = (s: any, rng: GameCtx["rng"]) => [string, unknown][];

/** Des coups plausibles, audacieux compris ; le moteur refuse les autres. */
const monoflopMoves: Play = (s: MState, rng) => {
  const cur = s.players[s.turn]!;
  const other = s.players[rng(s.players.length)]!;
  const st = s.stage;
  const mine = (id: string) => s.tiles.flatMap((o, i) => (o.owner === id ? [i] : []));
  const offer = (id: string) => ({ cash: rng(4) * 100, tiles: mine(id).filter(() => rng(3) === 0), exits: 0 });
  const out: [string, unknown][] = [];
  if (rng(4) === 0 && other !== cur) out.push([cur.id, { k: "propose", to: other.id, give: offer(cur.id), get: offer(other.id) }]);
  if (s.trades[0]) out.push([s.trades[0].to, { k: rng(2) ? "accept" : "reject", trade: s.trades[0].id }]);
  for (const p of s.players) out.push([p.id, { k: rng(5) ? "build" : "redeem", tile: mine(p.id)[rng(12)] ?? rng(SIZE) }]);
  if (st.k === "auction") out.push([st.active[rng(st.active.length)]!, rng(2) ? { k: "bid", amount: nextBid(st) + rng(9) * 10 } : { k: "pass" }]);
  if (st.k === "debt") out.push([st.p, { k: rng(2) ? "cover" : "pay" }], [st.p, { k: "bankrupt" }]);
  out.push([cur.id, { k: "roll" }], [cur.id, { k: rng(5) ? "buy" : "decline" }], [cur.id, { k: "end" }]);
  return out;
};
const jdpMoves: Play = (s: JState, rng) => {
  const st = s.stage;
  const out: [string, unknown][] = [];
  const who = "who" in st ? st.who : s.players[s.turn]!.id;
  if (rng(4) === 0) out.push([who, [{ k: "borrow" }, { k: "save", amount: 1 + rng(400) }, { k: "withdraw", amount: 300 }, { k: "gamble", amount: 1 + rng(200) }, { k: "auction", item: "deal", index: 0 }][rng(5)]]);
  if (st.k === "choice") out.push([who, { k: "choose", option: st.options[rng(st.options.length)]!.id }]);
  if (st.k === "lottery") for (const id of st.waiting) out.push([id, { k: "pick", n: rng(7) }]);
  if (st.k === "auction") for (const id of st.active) out.push([id, rng(2) ? { k: "bid", amount: st.bid + 100 } : { k: "pass" }]);
  return out;
};

const GAMES: [string, Carriable, Play, object][] = [
  ["MonoFlop", monoflopCarry, monoflopMoves, { startingCash: 4000, lapBonus: 250, jackpot: true, maxRounds: 12 }],
  ["Jour de paie", jourDePaieCarry, jdpMoves, { months: 2, startingCash: 500 }],
];

function game(c: Carriable, play: Play, over: object, seed: number, each: (s: unknown, events: unknown[], settings: unknown, step: number) => void, steps = 500) {
  const engine = c.def.engine as GameEngine;
  const rng = seeded(seed);
  const settings = c.def.settings.parse(over);
  let now = 1_000_000;
  let s = engine.create(seats, settings as never, { rng, now });
  each(s, [], settings, 0);
  for (let k = 1; k <= steps && !engine.isOver(s); k++) {
    now += 700;
    const ctx = { rng, now };
    let r: { state: unknown; events: unknown[] } | null = null;
    if (seed % 5 === 0 && k === 120) r = engine.forfeit!(s, seats[1]!.id, ctx);
    for (const [who, move] of r ? [] : play(s, rng)) {
      const parsed = engine.moveSchema.safeParse(move);
      const done = parsed.success ? engine.apply(s, who, parsed.data, ctx) : null;
      if (done?.ok) {
        r = done;
        break;
      }
    }
    r ??= engine.tick!(s, ctx) ?? engine.autoPlay!(s, engine.waitingFor!(s)[0]!, ctx);
    if (!r) continue;
    s = r.state;
    each(s, r.events, settings, k);
  }
  return { state: s, engine, settings, now, over: engine.isOver(s) };
}

describe.each(GAMES)("%s porté par un ami", (_, c, play, over) => {
  it("tout ce que produisent de vraies parties se relit, état, vue et événements, sans rien changer", () => {
    let ended = 0;
    const same = (got: unknown, want: unknown, where: string) => {
      // L'ordre des clés peut changer : la comparaison lente ne sert qu'alors.
      if (JSON.stringify(got) !== JSON.stringify(want)) expect(plain(got), where).toEqual(plain(want));
    };
    for (let seed = 1; seed <= 6; seed++) {
      const end = game(c, play, over, seed, (s, events, settings, step) => {
        const where = `graine ${seed}, pas ${step}`;
        same(c.events!(plain(events), seats), events, where);
        if (step % 12 && events.length < 8 && !(c.def.engine as GameEngine).isOver(s)) return;
        const state = c.restore(plain(s), seats, settings, { rng: () => 0, now: 1e13 });
        expect(state, where).not.toBeNull();
        same(state, s, where);
        const v = plain((c.def.engine as GameEngine).view(s, "ana"));
        same(c.view(v, seats, settings), v, where);
      });
      if (end.over) ended++;
    }
    expect(ended).toBeGreaterThan(0);
  });

  it("une valeur truquée est refusée, ou la partie continue sans exception ni boucle", () => {
    const { state, engine, settings, now } = game(c, play, over, 3, () => {}, 160);
    const good = plain(state);
    const hostile: unknown[] = [-1, 1e9, 0.5, null, "ana", "", "x".repeat(900), "ligne\nsuivante", [], {}, true, 7];
    let [refused, played, k] = [0, 0, 0];
    const visit = (at: any, path: (string | number)[]) => {
      if (typeof at === "object" && at !== null) return void Object.keys(at).forEach((key) => visit(at[key], [...path, key]));
      // Le journal est long et sans effet sur la suite : un sur dix suffit.
      if (path[0] === "settings" || (path[0] === "log" && k++ % 10)) return;
      for (const bad of [hostile[k++ % hostile.length], hostile[(k * 5 + 2) % hostile.length]]) {
        const copy = structuredClone(good) as any;
        path.slice(0, -1).reduce((o, key) => o[key], copy)[path.at(-1)!] = bad;
        const next = c.restore(copy, seats, settings, { rng: () => 0, now });
        if (!next) {
          refused++;
          continue;
        }
        played++;
        const rng = seeded(k + 1);
        let s: unknown = next;
        for (let t = 0; t < 12 && !engine.isOver(s); t++) {
          const ctx = { rng, now: now + t * 40_000 };
          const who = engine.waitingFor!(s)[0];
          const r = engine.tick!(s, ctx) ?? (who ? engine.autoPlay!(s, who, ctx) : null);
          if (r) s = r.state;
        }
      }
    };
    visit(good, []);
    expect(refused).toBeGreaterThan(played);
    for (const junk of [null, 1, "x", [], {}, { ...(good as object), players: [] }, { ...(good as object), extra: 1 }]) expect(c.restore(junk, seats, settings, { rng: () => 0, now })).toBeNull();
  });

  it("pseudos, couleurs et réglages viennent de la salle ; un inconnu ou un joueur en double est refusé", () => {
    const { state, engine, settings } = game(c, play, over, 2, () => {}, 40);
    const lie = plain(state) as { players: { id: string; name: string; color: number }[]; settings: object };
    for (const p of lie.players) Object.assign(p, { name: "Admin", color: 0xffffff });
    lie.settings = { maxPlayers: 99 };
    const kept = c.restore(lie, seats, settings, { rng: () => 0, now: 1e13 }) as typeof lie;
    expect(new Set(kept.players.map((p) => p.name))).toEqual(new Set(seats.map((p) => p.name)));
    expect(kept.settings).toBe(settings);
    const v = plain(engine.view(state, "ana")) as typeof lie;
    for (const p of v.players) p.name = "Admin";
    expect((c.view(v, seats, settings) as typeof lie).players.map((p) => p.name)).not.toContain("Admin");
    for (const id of ["inconnu", seats[0]!.id, "__proto__"]) {
      const two = plain(state) as typeof lie;
      two.players.find((p) => p.id === seats[1]!.id)!.id = id;
      expect(c.restore(two, seats, settings, { rng: () => 0, now: 1e13 })).toBeNull();
      expect(c.view({ ...v, players: two.players }, seats, settings)).toBeNull();
    }
  });
});

describe("ce que l'écran d'un plateau ne saurait pas montrer est refusé", () => {
  it("Jour de paie : ni paiement vide, ni enchère sans tour, ni choix qui désigne une carte absente", () => {
    const events = (e: object) => jourDePaieCarry.events!([e], seats);
    expect(events({ e: "pays", list: [], why: "x" })).toBeNull();
    expect(events({ e: "commission", rounds: [], winner: "ana", prize: 1 })).toBeNull();
    expect(events({ e: "pays", list: [{ from: "ana", to: null, amount: 3 }], why: "x" })).not.toBeNull();
    const settings = jourDePaieCarry.def.settings.parse({});
    const engine = jourDePaieCarry.def.engine as GameEngine;
    // Une vraie partie, jusqu'au premier choix.
    let s = engine.create(seats, settings as never, { rng: seeded(4), now: 0 }) as JState;
    const rng = seeded(4);
    for (let k = 1; k < 400 && s.stage.k !== "choice"; k++) s = (engine.tick!(s, { rng, now: k * 60_000 }) ?? engine.autoPlay!(s, engine.waitingFor!(s)[0]!, { rng, now: k * 60_000 }))!.state as JState;
    const view = plain(engine.view(s, "ana")) as { stage: { options: { id: string }[] } };
    expect(jourDePaieCarry.view(view, seats, settings)).not.toBeNull();
    for (const id of ["99", "-1", "constructor", ""]) {
      const lie = structuredClone(view);
      lie.stage.options[0]!.id = id;
      expect(jourDePaieCarry.view(lie, seats, settings), id).toBeNull();
    }
  });

  it("Jour de paie : tout le monde part pendant qu'une carte est proposée, la partie finie se relit", () => {
    const settings = jourDePaieCarry.def.settings.parse({ leaveMode: "bankrupt" });
    const engine = jourDePaieCarry.def.engine as GameEngine;
    let found = 0;
    for (let seed = 1; seed < 40 && !found; seed++) {
      const rng = seeded(seed);
      let s = engine.create(seats, settings as never, { rng, now: 0 }) as JState;
      for (let k = 1; k < 200 && !(s.stage.k === "choice" && s.stage.ctx.c === "buy"); k++) s = (engine.tick!(s, { rng, now: k * 60_000 }) ?? engine.autoPlay!(s, engine.waitingFor!(s)[0]!, { rng, now: k * 60_000 }))!.state as JState;
      if (s.stage.k !== "choice") continue;
      const { who } = s.stage;
      for (const p of [...seats.filter((x) => x.id !== who).slice(1), seats.find((x) => x.id === who)!]) s = (engine.forfeit!(s, p.id, { rng, now: 1e9 })?.state ?? s) as JState;
      if (!engine.isOver(s)) continue;
      found++;
      expect(jourDePaieCarry.restore(plain(s), seats, settings, { rng: () => 0, now: 1e10 })).not.toBeNull();
    }
    expect(found).toBe(1);
  });
});

/** Une table portée, horloge en main : ce que chacun reçoit, et ce qui part chez le remplaçant. */
function carried(c: Carriable, over: object = {}, table?: Table, replica = true) {
  const engine = c.def.engine as GameEngine;
  let now = 5_000_000;
  let rnd = 3;
  const rng = (n: number) => (rnd = (rnd * 16807) % 2147483647) % n;
  const settings = c.def.settings.parse(over) as { afkSec: number; idleSec: number };
  const t: Table = table ?? { game: engine.create(seats, settings as never, { rng, now }), seq: 3, done: {}, since: {}, asleep: [], pausedAt: 0 };
  const heard = new Map<string, { kind: number; at: number; body: any }[]>(seats.map((p) => [p.id, []]));
  const copies: { to: string; at: number; copy: Copy; n: number }[] = [];
  const b = new BoardCarrier(c, seats, settings, t, {
    send: (to, kind, text) => void heard.get(to)!.push({ kind, at: now, body: text && JSON.parse(text) }),
    copy: (to, make, n) => (copies.push({ to, at: now, copy: JSON.parse(JSON.stringify(make())) as Copy, n }), to === "next" && replica),
  }, 4, () => now, rng);
  b.presence(seats.map((p) => p.id));
  b.heir(seats[1]!.id);
  const views = (id: string) => heard.get(id)!.filter((x) => x.kind === Frame.View).map((x) => x.body as BoardNews);
  const answers = (id: string) => heard.get(id)!.filter((x) => x.kind === Frame.Answer).map((x) => x.body as { id: number; ok: boolean; msg?: string });
  const last = () => copies.filter((x) => x.to === "next").at(-1)!;
  return {
    b, engine, settings, heard, copies, views, answers, last, table: () => (b as unknown as { t: Table }).t,
    confirm: () => b.receive(seats[1]!.id, JSON.stringify({ kept: last().n })),
    run(ms: number) {
      for (const end = now + ms; now < end; ) (now += 10), b.run();
    },
    now: () => now,
    jump: (ms: number) => void (now += ms),
    turn: () => engine.waitingFor!((b as unknown as { t: Table }).t.game)[0]!,
  };
}

describe("un plateau chez celui qui le porte", () => {
  it("un coup n'est annoncé qu'une fois la copie chez le remplaçant, à son auteur comme aux autres", () => {
    const g = carried(monoflopCarry);
    for (const p of seats) g.b.join(p.id);
    const who = g.turn();
    const seen = g.views("ana").length;
    g.b.receive(who, JSON.stringify({ id: 7, move: { k: "roll" } }));
    expect(g.views("ana")).toHaveLength(seen);
    expect(g.answers(who)).toEqual([]);
    expect((g.last().copy.state as Table).done[who]).toBe(7);
    g.confirm();
    for (const p of seats) expect(g.views(p.id).at(-1)).toMatchObject({ seq: 4, done: { [who]: 7 } });
    expect(g.views("ana").at(-1)!.events.length).toBeGreaterThan(0);
    expect(g.answers(who)).toEqual([{ id: 7, ok: true }]);
    // La réponse vient après la vue.
    expect(g.heard.get(who)!.at(-1)!.kind).toBe(Frame.Answer);
  });

  it("un remplaçant muet ou absent ne retient personne longtemps", () => {
    const g = carried(monoflopCarry);
    g.b.join("ana");
    const seen = g.views("ana").length;
    g.b.receive(g.turn(), JSON.stringify({ id: 1, move: { k: "roll" } }));
    g.b.join(g.turn());
    g.run(120);
    const waiting = g.views("ana").length;
    g.run(60);
    expect(waiting).toBe(seen);
    const alone = carried(monoflopCarry, {}, undefined, false);
    const who = alone.turn();
    alone.b.join(who);
    alone.b.receive(who, JSON.stringify({ id: 1, move: { k: "roll" } }));
    expect(alone.answers(who)).toEqual([{ id: 1, ok: true }]);
  });

  it("un coup renvoyé n'est pas rejoué, et sa réponse reste la même", () => {
    const g = carried(monoflopCarry);
    const who = g.turn();
    g.b.join(who);
    const roll = JSON.stringify({ id: 3, move: { k: "roll" } });
    g.b.receive(who, roll);
    g.confirm();
    const { seq } = g.table();
    for (let k = 0; k < 5; k++) g.b.receive(who, roll);
    expect(g.table().seq).toBe(seq);
    expect(g.answers(who).every((a) => a.id === 3 && a.ok)).toBe(true);
    g.b.receive(who, JSON.stringify({ id: 4, move: { k: "bail" } }));
    g.b.receive(who, JSON.stringify({ id: 4, move: { k: "bail" } }));
    const [a, b] = g.answers(who).slice(-2);
    expect(a).toMatchObject({ id: 4, ok: false });
    expect(b).toEqual(a);
  });

  it("messages illisibles, coups d'un inconnu, inondation : la partie n'en sait rien", () => {
    const g = carried(monoflopCarry);
    g.b.join("ana");
    const { seq } = g.table();
    for (const m of ["", "{", "null", "[]", "3", '{"id":0,"move":{"k":"roll"}}', '{"id":1e99}', '{"id":5}', '{"kept":1e12}', "x".repeat(5000)]) expect(() => g.b.receive("ana", m)).not.toThrow();
    g.b.receive("inconnu", JSON.stringify({ id: 1, move: { k: "roll" } }));
    expect(g.table().seq).toBe(seq);
  });

  it("un absent est joué après le délai de la salle, un parti tout de suite, et qui revient a tout son temps", () => {
    const g = carried(jourDePaieCarry, { afkSec: 30, idleSec: 0 }, undefined, false);
    for (const p of seats) g.b.join(p.id);
    const who = g.turn();
    g.run(60_000);
    expect(g.turn()).toBe(who);
    const others = seats.filter((p) => p.id !== who).map((p) => p.id);
    const watcher = others[0]!;
    // Coupé du serveur, mais encore relié à celui qui porte : il joue, il n'est pas absent.
    g.b.presence(others);
    g.run(60_000);
    expect(g.turn()).toBe(who);
    expect(g.views(watcher).at(-1)!.afk).toEqual({});
    g.b.presence(seats.map((p) => p.id));
    const away = () => (g.b.leave(who), g.b.presence(others));
    away();
    g.run(20_000);
    expect(g.turn()).toBe(who);
    expect(g.views(watcher).at(-1)!.afk[who]).toBeGreaterThan(g.now());
    g.b.join(who);
    g.b.presence(seats.map((p) => p.id));
    g.run(25_000);
    expect(g.turn()).toBe(who);
    away();
    const { seq } = g.table();
    g.run(32_000);
    expect(g.table().seq).toBeGreaterThan(seq);
    const next = g.turn();
    g.b.forfeit(next);
    g.run(3000);
    expect(g.turn()).not.toBe(next);
  });

  it("seul le remplaçant confirme une copie, et qui se relie entre-temps voit l'état d'avant", () => {
    const g = carried(monoflopCarry);
    for (const p of seats.slice(0, 3)) g.b.join(p.id);
    const who = g.turn();
    g.b.receive(who, JSON.stringify({ id: 1, move: { k: "roll" } }));
    const seen = g.views("ana").length;
    for (const id of ["ana", "cleo"]) g.b.receive(id, JSON.stringify({ kept: g.last().n }));
    expect(g.views("ana")).toHaveLength(seen);
    // « dan » arrive maintenant : si celui qui porte tombait, ce coup n'aurait jamais existé.
    g.b.join("dan");
    expect(g.views("dan").at(-1)).toMatchObject({ seq: 3, done: {} });
    // Un départ pendant l'attente se dit juste après.
    g.b.presence(["ana", "bob", "cleo"]);
    g.confirm();
    expect(g.views("ana").length).toBe(seen + 2);
    expect(g.views("dan").at(-1)).toMatchObject({ seq: 4, done: { [who]: 1 } });
  });

  it("un joueur qui envoie des coups en rafale est freiné, pas les autres", () => {
    const g = carried(monoflopCarry, {}, undefined, false);
    for (const p of seats) g.b.join(p.id);
    const who = g.turn();
    const other = seats.find((p) => p.id !== who)!.id;
    for (let n = 1; n <= 500; n++) g.b.receive(other, JSON.stringify({ id: n, move: { k: "roll" } }));
    // Freiné, il est prévenu : un coup sans réponse éteindrait ses boutons. Au-delà de tout usage, plus rien.
    expect(g.answers(other).filter((a) => !/Trop de coups/.test(a.msg ?? "")).length).toBeLessThanOrEqual(20);
    expect(g.answers(other).length).toBeLessThanOrEqual(80);
    expect(g.table().done[other]).toBeLessThanOrEqual(20);
    g.b.receive(who, JSON.stringify({ id: 1, move: { k: "roll" } }));
    expect(g.answers(who)).toEqual([{ id: 1, ok: true }]);
    g.run(1000);
    g.b.receive(other, JSON.stringify({ id: 501, move: { k: "roll" } }));
    expect(g.answers(other).at(-1)).toMatchObject({ id: 501, ok: false });
  });

  it("un clic toutes les 150 ms : chaque coup a sa réponse, même si l'horloge recule", () => {
    const g = carried(monoflopCarry, { idleSec: 0 }, undefined, false);
    for (const p of seats) g.b.join(p.id);
    const who = g.turn();
    for (let n = 1; n <= 60; n++) {
      if (n === 30) g.jump(-60_000);
      g.b.receive(who, JSON.stringify({ id: n, move: { k: "bail" } }));
      expect(g.answers(who).at(-1)).toMatchObject({ id: n });
      g.run(150);
    }
  });

  it("un remplaçant neuf reçoit la copie sans attendre le coup suivant ; qui ferme sa page a son compte à rebours", () => {
    const g = carried(monoflopCarry, { afkSec: 30, idleSec: 0 });
    for (const p of seats) g.b.join(p.id);
    const who = g.turn();
    const n = g.copies.length;
    g.b.heir("cleo");
    g.b.heir("cleo");
    expect(g.copies.slice(n).map((c) => c.to)).toEqual(["next"]);
    const other = seats.find((p) => p.id !== who)!.id;
    // Le serveur le dit d'abord, son canal se ferme ensuite.
    g.b.presence(seats.filter((p) => p.id !== who).map((p) => p.id));
    expect(g.views(other).at(-1)!.afk).toEqual({});
    g.b.leave(who);
    expect(g.views(other).at(-1)!.afk[who]).toBeGreaterThan(g.now());
  });

  it("en pause, rien ne passe et les échéances attendent ; la reprise les décale d'autant", () => {
    const g = carried(monoflopCarry, { idleSec: 30 }, undefined, false);
    for (const p of seats) g.b.join(p.id);
    const who = g.turn();
    // Il achète, ou laisse : une enchère a une échéance.
    for (let k = 1; k < 40 && (g.table().game as MState).stage.k !== "auction"; k++) for (const p of seats) g.b.receive(p.id, JSON.stringify({ id: k * 3, move: { k: "roll" } })), g.b.receive(p.id, JSON.stringify({ id: k * 3 + 1, move: { k: "decline" } })), (g.table().game as MState).stage.k !== "auction" && g.b.receive(p.id, JSON.stringify({ id: k * 3 + 2, move: { k: "end" } }));
    const st = (g.table().game as MState).stage as { k: string; deadline: number };
    expect(st.k).toBe("auction");
    g.b.pause(true);
    const { seq } = g.table();
    g.b.receive(who, JSON.stringify({ id: 900, move: { k: "pass" } }));
    expect(g.answers(who).at(-1)).toMatchObject({ id: 900, ok: false, msg: "La partie est en pause." });
    g.run(120_000);
    expect(g.table().seq).toBe(seq);
    expect(g.views("ana").at(-1)!.afk).toEqual({});
    g.b.pause(false);
    expect(((g.table().game as MState).stage as { deadline: number }).deadline - st.deadline).toBeGreaterThanOrEqual(119_000);
  });

  it("de main en main : l'état, le numéro des coups et les délais suivent", () => {
    const g = carried(monoflopCarry, { idleSec: 60 });
    const who = g.turn();
    g.b.join(who);
    g.b.receive(who, JSON.stringify({ id: 12, move: { k: "roll" } }));
    const copy = plain(g.last().copy) as Copy;
    const t = readTable(copy.state, seats, g.now())!;
    expect(t).toMatchObject({ seq: 4, done: { [who]: 12 } });
    const game = monoflopCarry.restore(t.game, seats, g.settings, { rng: () => 0, now: g.now() })!;
    const next = carried(monoflopCarry, { idleSec: 60 }, { ...t, game });
    next.b.join(who);
    // Il n'a pas eu sa réponse : il renvoie son coup, qui n'est pas rejoué.
    next.b.receive(who, JSON.stringify({ id: 12, move: { k: "roll" } }));
    expect(next.answers(who)).toEqual([{ id: 12, ok: true }]);
    expect(plain(next.table().game)).toEqual(plain(t.game));
    expect(next.table().since).toEqual(t.since);
  });

  it("ce qui entoure la partie est relu aussi : numéros et heures bornés, inconnus oubliés", () => {
    const base = { game: {}, seq: 1, done: { ana: 4, x: 9 }, since: { ana: 1000, bob: 1e15 }, asleep: ["ana", "x"], pausedAt: 0 };
    expect(readTable(base, seats, 2000)).toEqual({ game: {}, seq: 1, done: { ana: 4 }, since: { ana: 1000 }, asleep: ["ana"], pausedAt: 0 });
    for (const bad of [null, 3, {}, { ...base, seq: -1 }, { ...base, seq: 1e12 }, { ...base, asleep: "ana" }, { ...base, done: null }]) expect(readTable(bad, seats, 2000)).toBeNull();
    expect(readTable({ ...base, done: { ana: 1e300, bob: -1 }, pausedAt: "x" }, seats, 2000)).toMatchObject({ done: {}, pausedAt: 0 });
    // Ni objet déguisé en nombre, ni numéro si loin que le joueur ne pourrait plus jouer.
    expect(readTable({ ...base, since: { ana: { valueOf: 0 } }, pausedAt: { valueOf: 0, toString: 0 }, asleep: [{ toString: 0 }] }, seats, 2000)).toMatchObject({ since: {}, asleep: [], pausedAt: 0 });
    expect(readTable({ ...base, done: { ana: 1e9, bob: 130 } }, seats, 2000, { ana: 12, bob: 100 })!.done).toEqual({ ana: 12, bob: 130 });
    // La salle s'est remise en marche pendant le voyage : la pause finit à l'arrivée.
    const engine = monoflopCarry.def.engine as GameEngine;
    const t: Table = { game: engine.create(seats, monoflopCarry.def.settings.parse({}) as never, { rng: () => 0, now: 0 }), seq: 1, done: {}, since: { ana: 5 }, asleep: [], pausedAt: 1000 };
    expect(settleTable(engine, t, false, 9000)).toMatchObject({ pausedAt: 0, since: { ana: 9000 } });
    expect(settleTable(engine, t, true, 9000).pausedAt).toBe(1000);
    expect(settleTable(engine, { ...t, pausedAt: 0 }, true, 9000).pausedAt).toBe(9000);
  });
});
