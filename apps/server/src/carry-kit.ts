import { deflateSync, inflateSync } from "node:zlib";
import { getGame, type Action, type ActionInput, type BrHost, type GameId, type ServerMessage } from "@tripot/shared";
import { Carrier, readCopy, splitCopy, toText, type Copy, type CopyNote } from "@tripot/shared/carry";
import { stickCarry } from "@tripot/shared/carry/thestick";
import { expect } from "vitest";
import { Carriers } from "./carry.js";
import { Lobby, type Room, type Session } from "./lobby.js";

/* Banc des essais de l'arbitre : une salle, de faux joueurs, aucun réseau. */

export const NAMES = ["Ana", "Bob", "Cléo", "Dan"];

export async function table(n = 4, over: { enabled?: boolean; game?: GameId } = {}) {
  let now = 1_000_000;
  const site = { on: over.enabled ?? true };
  const said: string[] = [];
  const mail: { to: string; msg: ServerMessage }[] = [];
  const shows: string[] = [];
  const carry: Carriers = new Carriers({ lobby: () => lobby, enabled: () => site.on, ice: async () => [{ urls: ["stun:exemple.invalid:3478"] }], send: (to, msg) => void mail.push({ to, msg }), trip: () => 560, rng: () => 0, now: () => now, say: (l) => void said.push(l) });
  const lobby = new Lobby(
    { roomChanged: () => {}, leftRoom: () => {}, gameChanged: (r) => !carry.away(r) && shows.push(r.code) },
    { maxRooms: 5, now: () => now, graceMs: 120_000, rng: () => 0, isAdmin: (s) => s.name === "Ana" || s.name === "Zoé", carry },
  );
  const ids = new Map<string, number>();
  const act = (s: Session, a: ActionInput) => {
    ids.set(s.id, (ids.get(s.id) ?? 0) + 1);
    return lobby.apply(s, { ...a, id: ids.get(s.id)! } as Action);
  };
  const people = NAMES.slice(0, n).map((name) => lobby.sessionOf(`c-${name}`, name));
  const [ana] = people as [Session, ...Session[]];
  act(ana, { t: "room.create", game: over.game ?? "thestick" });
  const room = lobby.rooms.get(ana.roomCode!)!;
  for (const s of people.slice(1)) lobby.join(s, room.code);
  const settle = () => new Promise<void>((r) => setImmediate(r));
  const t = {
    lobby, carry, room, people, act, said, mail, shows, site, settle,
    view: () => lobby.view(room).carry,
    /** Le temps passe, avec les parties du serveur. */
    async wait(ms: number) {
      for (const end = now + ms; now < end; ) {
        now += 50;
        for (const r of lobby.realtimeRooms()) for (let k = 0; k < 3; k++) getGame(r.game).realtime!.step(r.state as never);
        if (now % 250 === 0) lobby.tickGames(), carry.tick();
      }
      await settle();
    },
    /** Tout le monde dit oui et se voit, à ce ping. */
    async agree(who = people, carryToo = true) {
      for (const s of who) act(s, { t: "room.link", link: true, carry: carryToo });
      t.report(who);
      await settle();
    },
    report(who = people, quiet = 0, ms: (a: Session, b: Session) => number = () => 20) {
      for (const s of who) carry.hear(s, { t: "links", term: t.view()?.term ?? 0, quiet, to: people.filter((o) => o !== s && o.connected).map((o) => [o.id, ms(s, o)]) });
    },
    async start(who = people.slice(1)) {
      if (who.length < people.length - 1) for (const s of people) if (s !== ana) room.ready.add(s.id);
      for (const s of who) act(s, { t: "room.ready", ready: true });
      expect(act(ana, { t: "room.start" })).toBeNull();
      await settle();
    },
    drop: (s: Session) => lobby.setConnected(s, false),
    back: (s: Session) => (lobby.setConnected(s, true), carry.greet(s)),
    /** Le dernier « à toi de porter » reçu par ce joueur. */
    trust: (s: Session) => [...mail].reverse().find((m) => m.to === s.id && m.msg.t === "carry")?.msg as Extract<ServerMessage, { t: "carry" }> | undefined,
  };
  return t;
}
export type Bench = Awaited<ReturnType<typeof table>>;

export const open = (b64: string): Copy => readCopy(JSON.parse(inflateSync(Buffer.from(b64, "base64")).toString()))!;
/** Le navigateur de celui qui porte : le vrai jeu, sans page. */
export function browser(t: Bench, s: Session) {
  const { term, copy } = t.trust(s)!;
  const seats = t.view()!.seats;
  const host = stickCarry.restore(open(copy).state, seats, t.room.settings, { rng: () => 0, now: 0 }) as BrHost;
  expect(host).not.toBeNull();
  let clock = 0;
  const c = new Carrier(stickCarry, seats, host, { send: () => {}, copy: () => {} }, term, () => clock);
  const send = (what: Copy | unknown, note: Partial<CopyNote> = {}) => {
    for (const part of splitCopy(deflateSync(toText(what)), { term, final: false, over: false, ...note })) t.carry.binary(s, t.room, part);
  };
  return { host, term, send, run: (ms: number) => { for (const end = clock + ms; clock < end; ) clock += Math.min(end - clock, Math.max(1, c.run())); }, copy: () => ({ term, at: host.world.tick, state: stickCarry.save(host) }), stop: () => c.stop() };
}
export async function hosted(n = 4, who = 1) {
  const t = await table(n);
  t.act(t.people[0]!, { t: "room.carrier", who: t.people[who]!.id });
  await t.agree();
  await t.start();
  const b = browser(t, t.people[who]!);
  b.send(b.copy());
  return { t, b, by: t.people[who]! };
}
export const tick = (room: Room) => (room.state as BrHost).world.tick;
