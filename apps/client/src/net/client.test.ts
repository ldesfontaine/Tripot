import type { ServerMessage } from "@tripot/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GameClient } from "./client.js";

/* La file d'actions quand une partie de plateau passe du serveur à un joueur, puis en revient : aucun coup perdu, aucun joué deux fois. */

class Socket {
  static readonly OPEN = 1;
  static last: Socket;
  readyState = 1;
  sent: { t: string; id?: number; move?: unknown }[] = [];
  onopen = () => {};
  onmessage = (_: { data: string }) => {};
  onclose = (_: { code: number }) => {};
  constructor() {
    Socket.last = this;
  }
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Socket["sent"][0]);
  }
  close(): void {}
}
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("sessionStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  vi.useFakeTimers();
});
afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals()));

function online(lastAck = 0) {
  const c = new GameClient("ws://x", { get: () => null, drop: () => {} });
  const errors: string[] = [];
  c.onError((code) => errors.push(code));
  c.connect();
  const hear = (m: Partial<ServerMessage>) => Socket.last.onmessage({ data: JSON.stringify(m) });
  const welcome = (over = {}) => (Socket.last.onopen(), hear({ t: "welcome", playerId: "ana", name: "Ana", resumed: false, lastAck, serverTime: 0, admin: false, guest: true, ...over }));
  welcome();
  const moves = () => Socket.last.sent.filter((m) => m.t === "game.move");
  const pending = () => c.state.pending.map((p) => p.id);
  /** Un joueur porte la partie. */
  const friend = () => {
    const got: number[] = [];
    c.reroute({ send: () => {}, health: () => "bon", move: (id) => void got.push(id) });
    return got;
  };
  return { c, errors, hear, welcome, moves, pending, friend };
}
const roll = { t: "game.move", move: { k: "roll" } } as const;

describe("coups d'un plateau porté par un joueur", () => {
  it("ils vont à celui qui porte ; le reste, chat compris, va toujours au serveur", () => {
    const { c, moves, pending, friend } = online(4);
    const got = friend();
    c.act(roll);
    c.act({ t: "room.chat", text: "salut" });
    expect(got).toEqual([5]);
    expect(moves()).toEqual([]);
    expect(Socket.last.sent.at(-1)).toEqual({ t: "room.chat", id: 6, text: "salut" });
    c.settled(5, true);
    expect(pending()).toEqual([6]);
  });

  it("en route vers le serveur quand la partie part : le coup est refusé sans bruit et repart chez le porteur", () => {
    const { c, hear, moves, errors, pending, friend } = online();
    c.act(roll);
    expect(moves()).toHaveLength(1);
    hear({ t: "ack", id: 1, ok: false, code: "elsewhere" });
    expect([pending(), errors]).toEqual([[1], []]);
    const got = friend();
    c.caughtUp(0);
    expect(got).toEqual([1]);
    c.settled(1, false, "Coup impossible.");
    expect([pending(), errors]).toEqual([[], ["move_invalid"]]);
  });

  it("le porteur est coupé : le suivant dit où en est la partie, seuls les coups qu'elle n'a pas repartent", () => {
    const { c, friend, pending } = online();
    friend();
    c.act(roll);
    c.act(roll);
    c.act(roll);
    c.reroute(null);
    const got = friend();
    c.caughtUp(2);
    expect(got).toEqual([3]);
    expect(pending()).toEqual([3]);
  });

  it("la partie revient au serveur : les coups qu'elle n'a pas repartent avec un numéro neuf, dans l'ordre", () => {
    const { c, hear, moves, friend, pending } = online();
    friend();
    c.act(roll);
    c.act(roll);
    c.act({ t: "room.chat", text: "a" });
    c.act(roll);
    // Le serveur a traité le chat, numéro 3 : il prendrait le coup 2 pour déjà vu.
    hear({ t: "ack", id: 3, ok: true });
    c.reroute(null);
    hear({ t: "game", seq: 9, state: {}, events: [], done: 1 });
    expect(moves().map((m) => m.id)).toEqual([5, 6]);
    expect(pending()).toEqual([5, 6]);
    // La même vue, redite, ne renvoie rien.
    hear({ t: "game", seq: 9, state: {}, events: [], done: 1 });
    expect(moves()).toHaveLength(2);
  });

  it("la connexion au serveur retombe entre-temps : le coup n'est pas oublié parce qu'un numéro plus grand est passé", () => {
    const { c, hear, welcome, moves, friend, pending } = online();
    friend();
    c.act(roll);
    c.act({ t: "room.chat", text: "a" });
    hear({ t: "ack", id: 2, ok: true });
    Socket.last.onclose({ code: 1006 });
    c.reroute(null);
    vi.advanceTimersByTime(1000);
    welcome({ resumed: true, lastAck: 2 });
    expect(pending()).toEqual([1]);
    expect(moves()).toEqual([]);
    hear({ t: "game", seq: 9, state: {}, events: [], done: 0 });
    expect(moves().map((m) => m.id)).toEqual([3]);
  });

  it("la partie est arrêtée pendant qu'un coup est en route : la suivante n'en hérite pas", () => {
    const { c, hear, moves, friend, pending } = online();
    const room = (over: object) => ({ t: "room", room: { code: "ABCD", rev: 1, phase: "playing", match: 1, players: [], paused: false, game: "monoflop", ...over } }) as never;
    hear(room({}));
    friend();
    c.act(roll);
    c.reroute(null);
    hear(room({ rev: 2 }));
    expect(pending()).toEqual([1]);
    hear(room({ rev: 3, phase: "lobby" }));
    hear(room({ rev: 4, match: 2 }));
    hear({ t: "game", seq: 1, state: {}, events: [], done: 0 });
    expect(pending()).toEqual([]);
    expect(moves()).toEqual([]);
  });

  it("serveur injoignable : on joue quand même, chez celui qui porte", () => {
    const { c, friend } = online();
    const got = friend();
    Socket.last.onclose({ code: 1006 });
    c.act(roll);
    expect(got).toEqual([1]);
  });

  it("page rechargée : elle numérote ses coups après ceux que la partie connaît déjà", () => {
    const { c, friend } = online(4);
    const got = friend();
    c.caughtUp(30);
    c.act(roll);
    expect(got).toEqual([31]);
  });
});
