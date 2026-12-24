import { deflateSync } from "node:zlib";
import { getGame, type MState } from "@tripot/shared";
import { BoardCarrier, readTable, splitCopy, toText, type BoardNews, type Copy, type Table } from "@tripot/shared/carry";
import { monoflopCarry } from "@tripot/shared/carry/monoflop";
import { describe, expect, it } from "vitest";
import { open, table, type Bench } from "./carry-kit.js";
import type { Session } from "./lobby.js";

/* Un plateau porté par un joueur, vu du serveur : ce qui part, ce qui revient, et ce qu'un redémarrage garde. */

const engine = getGame("monoflop").engine!;

/** Le navigateur de celui qui porte un plateau. */
function browser(t: Bench, s: Session) {
  const { term, copy } = t.trust(s)!;
  const { seats } = t.view()!;
  const got = readTable(open(copy).state, seats, 1e13)!;
  const game = monoflopCarry.restore(got.game, seats, t.room.settings, { rng: () => 0, now: 1e13 });
  expect(game).not.toBeNull();
  const heard: { to: string; news: BoardNews }[] = [];
  let last: Copy | null = null;
  const b = new BoardCarrier(monoflopCarry, seats, t.room.settings as object, { ...got, game }, { send: (to, kind, text) => void (kind === 1 && heard.push({ to, news: JSON.parse(text) as BoardNews })), copy: (_, make) => ((last = JSON.parse(JSON.stringify(make())) as Copy), false) }, term, () => 1_000_000, () => 0);
  for (const p of seats) b.join(p.id);
  b.presence(seats.map((p) => p.id));
  const send = (what: unknown, note = {}) => {
    for (const part of splitCopy(deflateSync(toText(what)), { term, final: false, over: false, ...note })) t.carry.binary(s, t.room, part);
  };
  return {
    b, term, heard, got, send,
    state: () => (b as unknown as { t: Table }).t,
    play(id: string, n: number, move: object) {
      b.receive(id, JSON.stringify({ id: n, move }));
      send(last);
    },
    turn: () => engine.waitingFor!((b as unknown as { t: Table }).t.game as MState)[0]!,
  };
}
async function hosted() {
  const t = await table(3, { game: "monoflop" });
  t.act(t.people[0]!, { t: "room.carrier", who: t.people[1]!.id });
  await t.agree();
  await t.start();
  return { t, b: browser(t, t.people[1]!), by: t.people[1]! };
}

describe("un plateau porté par un joueur", () => {
  it("un compte supprimé : ni la salle, ni la copie qui revient ensuite ne disent plus son nom", async () => {
    const { t, b } = await hosted();
    const cleo = t.people[2]!;
    b.send({ term: b.term, at: 0, state: b.state() });
    t.lobby.erase(cleo.account!, cleo.name);
    await t.settle();
    // Celui qui porte ne le sait pas encore : sa copie parle toujours de lui.
    b.send({ term: b.term, at: 0, state: b.state() });
    await t.settle();
    expect((t.room.state as MState).players.map((p) => p.name).sort()).toEqual(["Ana", "Bob", "Compte supprimé"]);
    expect(JSON.stringify([t.lobby.view(t.room), t.lobby.snapshot()])).not.toContain("Cléo");
  });

  it("part avec le numéro du dernier coup de chacun ; un coup arrivé trop tard au serveur repart, il n'est pas refusé pour de bon", async () => {
    const { t, b } = await hosted();
    // Personne n'a encore joué : ni le lancement, ni les « prêt » ne sont des coups.
    expect(b.got.done).toEqual({});
    const who = t.people.find((p) => p.id === b.turn())!;
    expect(t.act(who, { t: "game.move", move: { k: "roll" } })?.code).toBe("elsewhere");
    expect((t.room.state as MState).stage.k).toBe("roll");
    // Le temps ne passe plus ici : c'est le porteur qui joue pour les absents.
    for (let k = 0; k < 250; k++) b.send({ term: b.term, at: 0, state: b.state() }), await t.wait(1000);
    expect(t.view()!.by).not.toBe("");
    expect((t.room.state as MState).log).toHaveLength(1);
    expect(t.lobby.view(t.room).afk).toEqual({});
  });

  it("revient avec tous les coups joués là-bas, et dit à chacun jusqu'où", async () => {
    const { t, b, by } = await hosted();
    const who = b.turn();
    const n = t.lobby.sessions.get(who)!.lastActionId + 5;
    b.play(who, n, { k: "roll" });
    const there = b.state();
    t.drop(by);
    for (const p of t.people) t.act(p, { t: "room.link", link: true, carry: false });
    t.report(t.people.filter((p) => p.connected), 2);
    expect(t.view()!.by).toBe("");
    expect((t.room.state as MState).log).toEqual((there.game as MState).log);
    expect(t.room.seq).toBeGreaterThan(there.seq);
    expect(t.carry.doneOf(t.room, who)).toBe(n);
    // Les autres actions gardent leur propre compte : une copie ne peut pas rendre quelqu'un muet.
    expect(t.lobby.sessions.get(who)!.lastActionId).toBeLessThan(n);
  });

  it("d'un joueur à l'autre, rien ne se perd ni ne se joue deux fois", async () => {
    const { t, b, by } = await hosted();
    const who = b.turn();
    b.play(who, 50, { k: "roll" });
    t.drop(by);
    t.report(t.people.filter((p) => p.connected), 2);
    const second = t.people.find((p) => p.id === t.view()!.by)!;
    const c = browser(t, second);
    expect(c.state().game).toEqual(b.state().game);
    const { seq } = c.state();
    c.b.receive(who, JSON.stringify({ id: 50, move: { k: "roll" } }));
    expect(c.state().seq).toBe(seq);
  });

  /** Le serveur s'éteint et repart sur ce qu'il a enregistré ; les joueurs reviennent un à un. */
  async function reboot(t: Bench) {
    const snap = JSON.parse(JSON.stringify(t.lobby.snapshot())) as ReturnType<typeof t.lobby.snapshot>;
    const next = await table(1, { game: "monoflop" });
    next.lobby.restore(snap);
    const room = next.lobby.rooms.get(snap.rooms[0]!.code)!;
    const back = (id: string) => (next.lobby.setConnected(next.lobby.sessions.get(id)!, true), next.carry.greet(next.lobby.sessions.get(id)!));
    const view = () => next.lobby.view(room).carry!;
    return { snap, room, back, view, lobby: next.lobby, carry: next.carry, wait: next.wait, mail: next.mail, settle: next.settle };
  }

  it("le serveur redémarre : la partie continue chez celui qui la porte, et ce qui s'y est joué pendant ce temps n'est pas perdu", async () => {
    const { t, b, by } = await hosted();
    const who = b.turn();
    b.play(who, 60, { k: "roll" });
    const r = await reboot(t);
    expect((r.snap.rooms[0]!.state as MState).log).toEqual((b.state().game as MState).log);
    expect(r.room).toMatchObject({ phase: "playing", paused: false });
    expect(r.view()).toMatchObject({ by: by.id, term: b.term });
    expect(r.carry.away(r.room)).toBe(true);
    // Pendant la coupure, on a joué. Sa page revient et redonne sa copie.
    const before = (b.state().game as MState).log.length;
    for (let n = 61; (b.state().game as MState).log.length === before; n++) for (const k of ["buy", "decline", "end", "roll"]) b.b.receive(b.turn(), JSON.stringify({ id: n * 10 + k.length, move: { k } }));
    for (const p of t.people) r.back(p.id);
    for (const part of splitCopy(deflateSync(toText({ term: b.term, at: 9, state: b.state() })), { term: b.term, final: false, over: false })) r.carry.binary(r.lobby.sessions.get(by.id)!, r.room, part);
    r.lobby.apply(r.lobby.sessions.get(t.people[0]!.id)!, { t: "room.carrier", id: 900, who: "" });
    await r.wait(2000);
    expect((r.room.state as MState).log).toEqual((b.state().game as MState).log);
    expect(r.room.paused).toBe(false);
  });

  it("le porteur, lui, ne revient pas : le serveur reprend la partie, en pause, et chacun apprend quels coups renvoyer", async () => {
    const { t, b, by } = await hosted();
    const who = b.turn();
    b.play(who, 60, { k: "roll" });
    for (const p of t.people) t.act(p, { t: "room.link", link: true, carry: p === by });
    const r = await reboot(t);
    const [ana, , cleo] = t.people as [Session, Session, Session];
    r.back(ana.id);
    r.back(cleo.id);
    for (const p of [ana, cleo]) r.carry.hear(r.lobby.sessions.get(p.id)!, { t: "links", term: b.term, quiet: 2, to: [[p === ana ? cleo.id : ana.id, 20]] });
    await r.wait(500);
    expect(r.view().by).toBe("");
    expect(r.room.paused).toBe(true);
    expect(r.carry.doneOf(r.room, who)).toBe(60);
    expect((r.room.state as MState).log).toEqual((b.state().game as MState).log);
  });

  it("une copie piégée ne gêne que sa partie : les autres salles s'enregistrent, et personne n'est rendu muet", async () => {
    const { t, b } = await hosted();
    const other = t.lobby.sessionOf("c-Zoé", "Zoé");
    t.act(other, { t: "room.create", game: "monoflop" });
    const good = JSON.parse(JSON.stringify(b.state())) as Table;
    const [ana] = t.people as [Session];
    for (const lie of [{ ...good, pausedAt: { valueOf: 0, toString: 0 } }, { ...good, since: { [ana.id]: { valueOf: 0 } } }, { ...good, done: { [ana.id]: 1e9 } }, { ...good, asleep: [{ toString: 0 }] }]) {
      b.send({ term: b.term, at: 5, state: lie });
      expect(t.lobby.snapshot().rooms).toHaveLength(2);
    }
    b.send({ term: b.term, at: 6, state: { ...good, done: { [ana.id]: 1e9 } } });
    t.act(ana, { t: "room.carrier", who: "" });
    await t.wait(2000);
    expect(t.carry.doneOf(t.room, ana.id)).toBeLessThan(100);
    expect(t.act(ana, { t: "room.chat", text: "je parle encore" })).toBeNull();
    expect(t.room.chat.at(-1)!.text).toBe("je parle encore");
    expect(t.act(ana, { t: "room.end" })).toBeNull();
    expect(t.room.phase).toBe("lobby");
  });

  it("une partie que personne ne saurait relire n'est pas confiée : elle reste entière au serveur", async () => {
    const t = await table(2, { game: "monoflop" });
    await t.start();
    const state = t.room.state as MState;
    t.room.state = { ...state, decks: { ...state.decks, event: [] } };
    t.act(t.people[0]!, { t: "room.carrier", who: t.people[1]!.id });
    await t.agree();
    expect(t.view()).toMatchObject({ by: "", term: 0 });
    expect(t.view()!.note).toMatch(/ne peut pas changer de main/);
    expect(t.room.phase).toBe("playing");
    // Une partie d'avant la caisse limitée, elle, voyage.
    const old = await table(2, { game: "monoflop" });
    await old.start();
    delete (old.room.state as MState).bank;
    old.act(old.people[0]!, { t: "room.carrier", who: old.people[1]!.id });
    await old.agree();
    expect(old.view()!.by).toBe(old.people[1]!.id);
    expect((browser(old, old.people[1]!).state().game as MState).bank).toBeUndefined();
  });

  it("le porteur vient d'être coupé et l'hôte reprend la main aussitôt : la copie du remplaçant, plus fraîche d'un coup, est demandée", async () => {
    const { t, b, by } = await hosted();
    b.send({ term: b.term, at: 0, state: b.state() });
    const who = b.turn();
    b.b.receive(who, JSON.stringify({ id: 70, move: { k: "roll" } }));
    const heir = t.people.find((p) => p.id === t.view()!.next)!;
    t.drop(by);
    t.act(t.people[0]!, { t: "room.carrier", who: "" });
    await t.settle();
    expect(t.mail.at(-1)).toMatchObject({ to: heir.id, msg: { t: "spare" } });
    for (const part of splitCopy(deflateSync(toText({ term: b.term, at: 1, state: b.state() })), { term: b.term, final: true, over: false })) t.carry.binary(heir, t.room, part);
    expect((t.room.state as MState).log).toEqual((b.state().game as MState).log);
  });

  it("une vieille copie du remplaçant ne remplace pas la nôtre", async () => {
    const { t, b, by } = await hosted();
    const old = JSON.parse(JSON.stringify({ term: b.term, at: 1, state: b.state() }));
    b.play(b.turn(), 70, { k: "roll" });
    const seen = (b.state().game as MState).log.length;
    b.send({ term: b.term, at: 5, state: b.state() });
    t.drop(by);
    t.act(t.people[0]!, { t: "room.carrier", who: "" });
    await t.settle();
    const heir = t.lobby.sessions.get(t.mail.filter((m) => m.msg.t === "spare").at(-1)!.to)!;
    for (const part of splitCopy(deflateSync(toText(old)), { term: b.term, final: true, over: false })) t.carry.binary(heir, t.room, part);
    expect(t.carry.away(t.room)).toBe(false);
    expect((t.room.state as MState).log).toHaveLength(seen);
  });

  it("après un redémarrage non plus : on sait où en était la copie enregistrée", async () => {
    const { t, b, by } = await hosted();
    const old = JSON.parse(JSON.stringify({ term: b.term, at: 5, state: b.state() }));
    const who = b.turn();
    b.play(who, 40, { k: "roll" });
    b.send({ term: b.term, at: 30, state: b.state() });
    const r = await reboot(t);
    const [ana, heir] = [t.people[0]!, t.people.find((p) => p !== by && p !== t.people[0])!];
    for (const p of [ana, heir]) r.back(p.id);
    for (const p of [ana, heir]) r.carry.hear(r.lobby.sessions.get(p.id)!, { t: "links", term: b.term, quiet: 0, to: [[p === ana ? heir.id : ana.id, 20]] });
    r.lobby.apply(r.lobby.sessions.get(ana.id)!, { t: "room.carrier", id: 900, who: "" });
    await r.settle();
    const asked = r.lobby.sessions.get(r.mail.filter((m) => m.msg.t === "spare").at(-1)!.to)!;
    for (const part of splitCopy(deflateSync(toText(old)), { term: b.term, final: true, over: false })) r.carry.binary(asked, r.room, part);
    expect(r.carry.away(r.room)).toBe(false);
    expect((r.room.state as MState).log).toEqual((b.state().game as MState).log);
    expect(r.carry.doneOf(r.room, who)).toBe(40);
  });

  it("en pause, au même pas, notre copie reste : elle sait depuis quand", async () => {
    const { t, b, by } = await hosted();
    const before = JSON.parse(JSON.stringify({ term: b.term, at: 1, state: b.state() }));
    t.act(t.people[0]!, { t: "room.pause", paused: true });
    const since = t.room.pausedAt;
    b.send({ term: b.term, at: 1, state: { ...b.state(), pausedAt: since } });
    await t.wait(20_000);
    t.drop(by);
    t.act(t.people[0]!, { t: "room.carrier", who: "" });
    await t.settle();
    const heir = t.lobby.sessions.get(t.mail.filter((m) => m.msg.t === "spare").at(-1)!.to)!;
    for (const part of splitCopy(deflateSync(toText(before)), { term: b.term, final: true, over: false })) t.carry.binary(heir, t.room, part);
    expect(t.carry.away(t.room)).toBe(false);
    expect(t.room.pausedAt).toBe(since);
  });

  it("qui prend la main reçoit les numéros que connaît le serveur, pas ceux du porteur d'avant", async () => {
    const { t, b, by } = await hosted();
    const who = b.turn();
    b.send({ term: b.term, at: 5, state: { ...b.state(), done: { [who]: 1e9 } } });
    const to = t.people.find((p) => p !== by)!;
    t.act(t.people[0]!, { t: "room.carrier", who: to.id });
    t.report();
    await t.settle();
    const { known } = t.mail.filter((m) => m.to === to.id && m.msg.t === "carry").at(-1)!.msg as { known: Record<string, number> };
    expect(known[who]).toBeLessThan(100);
  });

  it("redémarrage sans le porteur : même confiée à un remplaçant, la partie attend en pause", async () => {
    const { t, b, by } = await hosted();
    b.play(b.turn(), 60, { k: "roll" });
    const r = await reboot(t);
    const ana = t.people.find((p) => p !== by)!;
    await r.wait(3000);
    r.back(ana.id);
    r.carry.hear(r.lobby.sessions.get(ana.id)!, { t: "links", term: b.term, quiet: 2, to: [] });
    await r.wait(500);
    expect(r.view().by).toBe(ana.id);
    expect(r.room.paused).toBe(true);
  });

  it("retour au moment où elle a été confiée : qui est parti entre-temps ne la bloque pas, et qui joue garde son délai", async () => {
    const t = await table(4, { game: "monoflop" });
    t.act(t.people[0]!, { t: "room.settings", settings: { leaveMode: "bankrupt", idleSec: 60 } as never });
    t.act(t.people[0]!, { t: "room.carrier", who: t.people[1]!.id });
    await t.agree();
    await t.start();
    const b = browser(t, t.people[1]!);
    for (let k = 1; k < 100; k++) b.send({ term: b.term, at: k, state: b.state() }), await t.wait(1000);
    const gone = t.people[3]!;
    t.lobby.leave(gone);
    b.send({ un: 1 });
    b.send({ deux: 2 }, { over: true });
    expect(t.carry.away(t.room)).toBe(false);
    expect((t.room.state as MState).players.find((p) => p.id === gone.id)!.bankrupt).toBe(true);
    await t.wait(2000);
    expect((t.room.state as MState).log.map((e) => e.e)).not.toContain("auto");
  });

  it("une fin déjà annoncée ne l'est pas de nouveau après un redémarrage", async () => {
    const t = await table(3, { game: "monoflop" });
    t.act(t.people[0]!, { t: "room.settings", settings: { leaveMode: "bankrupt" } as never });
    t.act(t.people[0]!, { t: "room.carrier", who: t.people[1]!.id });
    await t.agree();
    await t.start();
    const b = browser(t, t.people[1]!);
    for (const p of [t.people[0]!, t.people[2]!]) b.b.forfeit(p.id);
    b.send(b.b.stop(), { final: true, over: true });
    await t.wait(500);
    const said = (room: typeof t.room) => room.chat.filter((c) => c.name === "Tripot").length;
    expect(said(t.room)).toBe(1);
    const r = await reboot(t);
    await r.wait(500);
    expect(said(r.room)).toBe(1);
  });

  it("en pause pendant le voyage : les échéances attendent la reprise, où qu'elle ait lieu", async () => {
    const { t, b, by } = await hosted();
    t.act(t.people[0]!, { t: "room.pause", paused: true });
    b.b.pause(true);
    b.send(b.b.stop(), { final: true });
    t.drop(by);
    await t.wait(1000);
    t.act(t.people[0]!, { t: "room.carrier", who: "" });
    await t.wait(2000);
    expect(t.carry.away(t.room)).toBe(false);
    expect(t.room.paused).toBe(true);
    expect(t.act(t.people[0]!, { t: "room.pause", paused: false })).toBeNull();
    expect(t.lobby.view(t.room).afk[b.turn()]).toBeGreaterThan(0);
  });

  it("qui quitte pendant que la partie est ailleurs : tour automatique, ou faillite, selon la salle", async () => {
    for (const leaveMode of ["auto", "bankrupt"] as const) {
      const t = await table(3, { game: "monoflop" });
      t.act(t.people[0]!, { t: "room.settings", settings: { leaveMode } });
      t.act(t.people[0]!, { t: "room.carrier", who: t.people[1]!.id });
      await t.agree();
      await t.start();
      const b = browser(t, t.people[1]!);
      b.send(b.b.stop());
      const gone = t.people[2]!;
      t.act(gone, { t: "room.leave" });
      expect(t.lobby.view(t.room).departed).toEqual(leaveMode === "auto" ? [gone.id] : []);
      t.act(t.people[0]!, { t: "room.carrier", who: "" });
      await t.wait(2000);
      expect((t.room.state as MState).players.find((p) => p.id === gone.id)!.bankrupt).toBe(leaveMode === "bankrupt");
    }
  });
});
