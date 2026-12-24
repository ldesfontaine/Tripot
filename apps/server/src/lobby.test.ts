import type { Action, ActionInput } from "@tripot/shared";
import type { HeistHost } from "@tripot/shared/theheist";
import { describe, expect, it, vi } from "vitest";
import { getGame, sameMatch, type MState } from "@tripot/shared";
import { Lobby, type Session } from "./lobby.js";

function setup(now = () => 0) {
  const changed = vi.fn();
  const left = vi.fn();
  const games = vi.fn();
  const lobby = new Lobby({ roomChanged: changed, leftRoom: left, gameChanged: games }, { maxRooms: 3, now, graceMs: 1000, rng: () => 0, isAdmin: () => true });
  const mk = (name: string) => lobby.sessionOf(`compte-${name}`, name);
  const ids = new Map<string, number>();
  const act = (s: ReturnType<typeof mk>, a: ActionInput) => {
    const n = (ids.get(s.id) ?? 0) + 1;
    ids.set(s.id, n);
    return lobby.apply(s, { ...a, id: n } as Action)?.code ?? null;
  };
  return { lobby, mk, act, changed, left, games };
}

describe("Lobby", () => {
  it("crée un salon dont le créateur est hôte", () => {
    const { lobby, mk, act } = setup();
    const a = mk("Ana");
    expect(act(a, { t: "room.create", game: "monoflop" })).toBeNull();
    const room = lobby.rooms.get(a.roomCode!)!;
    expect(room.hostId).toBe(a.id);
    expect(lobby.view(room).players[0]).toMatchObject({ name: "Ana", host: true });
  });

  it("rejoint par code (insensible à la casse) et refuse un code inconnu", () => {
    const { mk, act } = setup();
    const a = mk("Ana");
    const b = mk("Bob");
    act(a, { t: "room.create", game: "monoflop" });
    expect(act(b, { t: "room.join", code: "ZZZZZ" })).toBe("room_not_found");
    expect(act(b, { t: "room.join", code: a.roomCode!.toLowerCase() })).toBeNull();
    expect(b.roomCode).toBe(a.roomCode);
  });

  it("réserve paramètres, choix du jeu et lancement à l'hôte", () => {
    const { mk, act } = setup();
    const a = mk("Ana");
    const b = mk("Bob");
    act(a, { t: "room.create", game: "monoflop" });
    act(b, { t: "room.join", code: a.roomCode! });
    expect(act(b, { t: "room.settings", settings: { startingCash: 2000 } })).toBe("not_host");
    expect(act(b, { t: "room.game", game: "thestick" })).toBe("not_host");
    expect(act(b, { t: "room.start" })).toBe("not_host");
  });

  it("valide les paramètres côté serveur", () => {
    const { lobby, mk, act } = setup();
    const a = mk("Ana");
    act(a, { t: "room.create", game: "monoflop" });
    expect(act(a, { t: "room.settings", settings: { startingCash: 99_999_999 } })).toBe("settings_invalid");
    expect(act(a, { t: "room.settings", settings: { hack: true } })).toBe("settings_invalid");
    expect(act(a, { t: "room.settings", settings: { startingCash: 2500 } })).toBeNull();
    expect(lobby.rooms.get(a.roomCode!)!.settings).toMatchObject({ startingCash: 2500 });
  });

  it("ne lance que si tout le monde est prêt et assez nombreux", () => {
    const { lobby, mk, act } = setup();
    const a = mk("Ana");
    const b = mk("Bob");
    act(a, { t: "room.create", game: "monoflop" });
    expect(act(a, { t: "room.start" })).toBe("not_ready");
    act(b, { t: "room.join", code: a.roomCode! });
    expect(act(a, { t: "room.start" })).toBe("not_ready");
    act(b, { t: "room.ready", ready: true });
    expect(act(a, { t: "room.start" })).toBeNull();
    expect(lobby.rooms.get(a.roomCode!)!.phase).toBe("playing");
    const c = mk("Cy");
    expect(act(c, { t: "room.join", code: a.roomCode! })).toBeNull();
    const room = lobby.rooms.get(a.roomCode!)!;
    expect(lobby.view(room).waiting.map((w) => w.name)).toEqual(["Cy"]);
    expect(act(c, { t: "game.move", move: { k: "roll" } })).toBe("move_invalid");
    expect(act(a, { t: "room.end" })).toBeNull();
    expect(room.players).toEqual([a.id, b.id, c.id]);
  });

  it("change les paramètres = tout le monde redevient « pas prêt »", () => {
    const { lobby, mk, act } = setup();
    const a = mk("Ana");
    const b = mk("Bob");
    act(a, { t: "room.create", game: "monoflop" });
    act(b, { t: "room.join", code: a.roomCode! });
    act(b, { t: "room.ready", ready: true });
    act(a, { t: "room.settings", settings: { auctions: false } });
    expect(lobby.rooms.get(a.roomCode!)!.ready.size).toBe(0);
  });

  it("refuse un salon plein", () => {
    const { mk, act } = setup();
    const a = mk("Ana");
    act(a, { t: "room.create", game: "monoflop" });
    act(a, { t: "room.settings", settings: { maxPlayers: 2 } });
    expect(act(mk("Bob"), { t: "room.join", code: a.roomCode! })).toBeNull();
    expect(act(mk("Cy"), { t: "room.join", code: a.roomCode! })).toBe("room_full");
  });

  it("transmet l'hôte au départ et supprime le salon vide", () => {
    const { lobby, mk, act, left } = setup();
    const a = mk("Ana");
    const b = mk("Bob");
    act(a, { t: "room.create", game: "monoflop" });
    const code = a.roomCode!;
    act(b, { t: "room.join", code });
    act(a, { t: "room.leave" });
    expect(left).toHaveBeenCalledWith(a.id);
    expect(lobby.rooms.get(code)!.hostId).toBe(b.id);
    act(b, { t: "room.leave" });
    expect(lobby.rooms.has(code)).toBe(false);
  });

  it("est idempotent : une action renvoyée n'est pas rejouée et garde son résultat", () => {
    const { lobby, mk } = setup();
    const a = mk("Ana");
    expect(lobby.apply(a, { t: "room.create", id: 1, game: "monoflop" })?.code ?? null).toBeNull();
    const code = a.roomCode;
    // Renvoi après reconnexion : même id → même résultat, aucun second salon.
    expect(lobby.apply(a, { t: "room.create", id: 1, game: "monoflop" })?.code ?? null).toBeNull();
    expect(lobby.rooms.size).toBe(1);
    expect(a.roomCode).toBe(code);
    expect(lobby.apply(a, { t: "room.start", id: 2 })?.code ?? null).toBe("not_ready");
    expect(lobby.apply(a, { t: "room.start", id: 2 })?.code ?? null).toBe("not_ready");
    expect(lobby.apply(a, { t: "room.create", id: 3, game: "monoflop" })?.code ?? null).toBe("already_in_room");
  });

  it("limite le nombre de salons", () => {
    const { mk, act } = setup();
    for (let i = 0; i < 3; i++) expect(act(mk(`P${i}`), { t: "room.create", game: "monoflop" })).toBeNull();
    expect(act(mk("Trop"), { t: "room.create", game: "monoflop" })).toBe("server_full");
  });

  it("donne une seule place par compte, la même à chaque retour", () => {
    const { lobby, act } = setup();
    const a = lobby.sessionOf("compte-Ana", "Ana");
    act(a, { t: "room.create", game: "monoflop" });
    expect(lobby.sessionOf("compte-Ana", "Ana")).toBe(a);
    expect(lobby.sessionOf("compte-Bob", "Bob")).not.toBe(a);
    expect(lobby.find("compte-Ana")!.roomCode).toBe(a.roomCode);
  });

  it("rend une place d'avant les comptes à qui la réclame, une seule fois", () => {
    const { lobby } = setup();
    const seat = lobby.sessionOf("x", "Ana");
    const saved = JSON.parse(JSON.stringify(lobby.snapshot()));
    saved.sessions[0].account = null;
    const next = setup().lobby;
    next.restore(saved);
    expect(next.claim(seat.id, "compte-Ana", "Anaïs")).toBe(true);
    expect(next.sessionOf("compte-Ana", "Anaïs").id).toBe(seat.id);
    expect(next.claim(seat.id, "compte-Eve", "Eve")).toBe(false);
  });

  it("donne la couleur préférée si elle est libre, et la change dans la salle d'attente", () => {
    const { lobby, act, mk } = setup();
    const a = lobby.sessionOf("a", "Ana", 0xa58cfb);
    const b = lobby.sessionOf("b", "Bob", 0xa58cfb);
    act(a, { t: "room.create", game: "monoflop" });
    act(b, { t: "room.join", code: a.roomCode! });
    const colors = lobby.rooms.get(a.roomCode!)!.colors;
    expect(colors.get(a.id)).toBe(0xa58cfb);
    expect(colors.get(b.id)).toBe(0xef9614);
    lobby.recolor("b", 0x4e71d9);
    expect(colors.get(b.id)).toBe(0x4e71d9);
    lobby.recolor("b", 0xa58cfb);
    expect(colors.get(b.id)).toBe(0x4e71d9);
    expect(mk("Cy").color).toBeNull();
  });

  it("garde la place d'un déconnecté pendant la grâce, puis la libère", () => {
    let t = 0;
    const { lobby, mk, act } = setup(() => t);
    const a = mk("Ana");
    const b = mk("Bob");
    act(a, { t: "room.create", game: "monoflop" });
    const code = a.roomCode!;
    act(b, { t: "room.join", code });
    lobby.setConnected(a, false);
    t = 500;
    lobby.sweep();
    expect(lobby.rooms.get(code)!.players).toContain(a.id);
    expect(lobby.view(lobby.rooms.get(code)!).players.find((p) => p.id === a.id)?.connected).toBe(false);
    t = 1500;
    lobby.sweep();
    expect(lobby.rooms.get(code)!.players).toEqual([b.id]);
    expect(lobby.rooms.get(code)!.hostId).toBe(b.id);
    expect(lobby.sessions.has(a.id)).toBe(false);
  });

  it("incrémente la révision à chaque changement diffusé", () => {
    const { lobby, mk, act, changed } = setup();
    const a = mk("Ana");
    act(a, { t: "room.create", game: "monoflop" });
    const room = lobby.rooms.get(a.roomCode!)!;
    const rev = room.rev;
    act(a, { t: "room.settings", settings: { auctions: false } });
    expect(room.rev).toBe(rev + 1);
    expect(changed).toHaveBeenCalled();
  });

  it("n'attribue jamais deux fois la même couleur dans un salon", () => {
    const { lobby, mk, act } = setup();
    const a = mk("Ana");
    act(a, { t: "room.create", game: "monoflop" });
    for (let i = 0; i < 5; i++) act(mk(`P${i}`), { t: "room.join", code: a.roomCode! });
    const colors = lobby.view(lobby.rooms.get(a.roomCode!)!).players.map((p) => p.color);
    expect(new Set(colors).size).toBe(colors.length);
  });
});

describe("Lobby : parties de MonoFlop", () => {
  const started = () => {
    const ctx = setup();
    const a = ctx.mk("Ana");
    const b = ctx.mk("Bob");
    ctx.act(a, { t: "room.create", game: "monoflop" });
    ctx.act(b, { t: "room.join", code: a.roomCode! });
    ctx.act(b, { t: "room.ready", ready: true });
    expect(ctx.act(a, { t: "room.start" })).toBeNull();
    const room = ctx.lobby.rooms.get(a.roomCode!)!;
    return { ...ctx, a, b, room };
  };

  it("crée l'état de jeu au lancement et le diffuse", () => {
    const { room, games } = started();
    expect((room.state as MState | null)?.players.map((p) => p.name).sort()).toEqual(["Ana", "Bob"]);
    expect(games).toHaveBeenCalled();
  });

  it("valide la forme puis la légalité des coups côté serveur", () => {
    const { lobby, room, a, b, act } = started();
    const cur = (room.state as MState).players[(room.state as MState).turn]!.id === a.id ? a : b;
    const other = cur === a ? b : a;
    expect(act(other, { t: "game.move", move: { k: "roll" } })).toBe("move_invalid");
    expect(act(cur, { t: "game.move", move: { k: "teleport", to: 39 } })).toBe("bad_message");
    expect(act(cur, { t: "game.move", move: { k: "roll" } })).toBeNull();
    expect((room.state as MState).dice).not.toBeNull();
    const r = lobby.apply(other, { t: "game.move", id: 99, move: { k: "end" } });
    expect(r?.msg).toMatch(/au tour de/);
  });

  it("transforme un départ en cours de partie en abandon (option faillite)", () => {
    const { lobby, room, b } = started();
    room.settings = { ...room.settings, leaveMode: "bankrupt" } as typeof room.settings;
    lobby.leave(b);
    expect((room.state as MState).ended?.winner).toBe(room.players[0]);
  });

  it("garde la place d'un joueur déconnecté pendant une partie", () => {
    let t = 0;
    const ctx = setup(() => t);
    const a = ctx.mk("Ana");
    const b = ctx.mk("Bob");
    ctx.act(a, { t: "room.create", game: "monoflop" });
    ctx.act(b, { t: "room.join", code: a.roomCode! });
    ctx.act(b, { t: "room.ready", ready: true });
    ctx.act(a, { t: "room.start" });
    ctx.lobby.setConnected(b, false);
    t = 10_000;
    ctx.lobby.sweep();
    expect(ctx.lobby.rooms.get(a.roomCode!)!.players).toContain(b.id);
  });

  it("supprime une salle désertée : douze heures sans partie à reprendre, une semaine sinon, pause comprise", () => {
    const HOUR = 3600_000;
    const table = (finish: boolean, hours: number, pause = false) => {
      let t = 0;
      const ctx = setup(() => t);
      const a = ctx.mk("Ana");
      const b = ctx.mk("Bob");
      ctx.act(a, { t: "room.create", game: "monoflop" });
      ctx.act(b, { t: "room.join", code: a.roomCode! });
      ctx.act(b, { t: "room.ready", ready: true });
      ctx.act(a, { t: "room.start" });
      const room = ctx.lobby.rooms.get(a.roomCode!)!;
      if (finish) (room.state as MState).ended = { winner: a.id, ranking: [a.id, b.id], reason: "rounds" };
      if (pause) ctx.act(a, { t: "room.pause", paused: true });
      for (const s of [a, b]) ctx.lobby.setConnected(s, false);
      t = hours * HOUR + 1;
      ctx.lobby.sweep();
      return ctx.lobby.rooms.size;
    };
    expect(table(true, 11)).toBe(1);
    expect(table(true, 12)).toBe(0);
    for (const pause of [false, true]) {
      expect(table(false, 7 * 24 - 1, pause)).toBe(1);
      expect(table(false, 7 * 24, pause)).toBe(0);
    }
  });

  it("restaure salons, sessions et partie depuis un instantané", () => {
    const { lobby, room } = started();
    const json = JSON.parse(JSON.stringify(lobby.snapshot()));
    const fresh = new Lobby({ roomChanged() {}, leftRoom() {}, gameChanged() {} }, { maxRooms: 3, rng: () => 0, isAdmin: () => true });
    fresh.restore(json);
    const r2 = fresh.rooms.get(room.code)!;
    expect(r2.state).toEqual(room.state);
    expect(fresh.roomBySalon(room.salon)).toBe(r2);
    expect([...fresh.sessions.values()].every((s) => !s.connected)).toBe(true);
  });

  it("met en pause (hôte), refuse les coups pendant la pause, puis décale les échéances", () => {
    let t = 1000;
    const ctx = setup(() => t);
    const a = ctx.mk("Ana");
    const b = ctx.mk("Bob");
    ctx.act(a, { t: "room.create", game: "monoflop" });
    ctx.act(b, { t: "room.join", code: a.roomCode! });
    ctx.act(b, { t: "room.ready", ready: true });
    ctx.act(a, { t: "room.start" });
    const room = ctx.lobby.rooms.get(a.roomCode!)!;
    const before = (room.state as MState).startedAt;
    expect(ctx.act(b, { t: "room.pause", paused: true })).toBe("not_host");
    expect(ctx.act(a, { t: "room.pause", paused: true })).toBeNull();
    const cur = (room.state as MState).players[(room.state as MState).turn]!.id === a.id ? a : b;
    expect(ctx.act(cur, { t: "game.move", move: { k: "roll" } })).toBe("move_invalid");
    t = 61_000;
    expect(ctx.act(a, { t: "room.pause", paused: false })).toBeNull();
    expect((room.state as MState).startedAt).toBe(before + 60_000);
    expect(ctx.act(cur, { t: "game.move", move: { k: "roll" } })).toBeNull();
  });

  it("reprend une partie restaurée en pause", () => {
    const { lobby, room } = started();
    const fresh = new Lobby({ roomChanged() {}, leftRoom() {}, gameChanged() {} }, { maxRooms: 3, rng: () => 0, isAdmin: () => true });
    fresh.restore(JSON.parse(JSON.stringify(lobby.snapshot())));
    expect(fresh.rooms.get(room.code)!.paused).toBe(true);
  });

  it("une partie commencée avec les anciennes couleurs reprend avec les nouvelles, les mêmes que dans la salle", () => {
    const { lobby, room } = started();
    const saved = JSON.parse(JSON.stringify(lobby.snapshot()));
    const old = [0xd96542, 0xb999c7];
    saved.rooms[0].state.players.forEach((p: { color: number }, k: number) => (p.color = old[k]!));
    const fresh = new Lobby({ roomChanged() {}, leftRoom() {}, gameChanged() {} }, { maxRooms: 3, rng: () => 0, isAdmin: () => true });
    fresh.restore(saved);
    expect((fresh.rooms.get(room.code)!.state as MState).players.map((p) => p.color)).toEqual([0xef9614, 0xd4ade9]);
  });
});

describe("Lobby : absents et lien de salon", () => {
  const twoPlayers = (now: () => number, idleSec = 0) => {
    const ctx = setup(now);
    const a = ctx.mk("Ana");
    const b = ctx.mk("Bob");
    ctx.act(a, { t: "room.create", game: "monoflop" });
    ctx.act(a, { t: "room.settings", settings: { afkSec: 30, idleSec } });
    ctx.act(b, { t: "room.join", code: a.roomCode! });
    ctx.act(b, { t: "room.ready", ready: true });
    ctx.act(a, { t: "room.start" });
    const room = ctx.lobby.rooms.get(a.roomCode!)!;
    const st = () => room.state as MState;
    const cur = st().players[st().turn]!.id === a.id ? a : b;
    return { ...ctx, a, b, room, st, cur };
  };

  it("joue prudemment le tour d'un absent après le délai, et s'arrête à son retour", () => {
    let t = 1000;
    const { lobby, room, st, cur } = twoPlayers(() => t);
    lobby.setConnected(cur, false);
    expect(lobby.view(room).afk[cur.id]).toBe(1000 + 30_000);
    t = 20_000;
    lobby.tickGames();
    expect(st().dice).toBeNull();
    t = 31_001;
    lobby.tickGames();
    expect(st().dice).not.toBeNull();
    // Tant qu'il est absent, la partie continue pour lui, sans rien acheter.
    // Trois doubles de suite et autant d'enchères : le plus long des tours tient en deux minutes.
    for (let k = 0; k < 120 && st().players[st().turn]!.id === cur.id; k++) {
      t += 1000;
      lobby.tickGames();
    }
    expect(st().players[st().turn]!.id).not.toBe(cur.id);
    expect(st().tiles.some((o) => o.owner === cur.id)).toBe(false);
    // De retour : plus d'automatisme.
    lobby.setConnected(cur, true);
    expect(lobby.view(room).afk).toEqual({});
  });

  it("joue le tour d'un joueur connecté mais inactif, et repart de zéro dès qu'il agit", () => {
    let t = 1000;
    const { lobby, room, st, cur, act } = twoPlayers(() => t, 60);
    expect(lobby.view(room).afk[cur.id]).toBe(61_000);
    t = 50_000;
    expect(act(cur, { t: "game.move", move: { k: "roll" } })).toBeNull();
    t = 100_000;
    lobby.tickGames();
    if (st().players[st().turn]!.id === cur.id && st().stage.k !== "auction") expect(lobby.view(room).afk[cur.id]).toBe(110_000);
    for (let k = 0; k < 120 && (st().players[st().turn]!.id === cur.id || st().stage.k === "auction"); k++) {
      t += 1000;
      lobby.tickGames();
    }
    expect(st().players[st().turn]!.id).not.toBe(cur.id);
    // Le suivant, connecté lui aussi, a son délai entier.
    const next = st().players[st().turn]!.id;
    expect(lobby.view(room).afk[next]).toBeGreaterThanOrEqual(t + 55_000);
  });

  it("ne joue jamais à la place d'un absent si le délai est à 0", () => {
    let t = 1000;
    const { lobby, act, a, st, cur } = twoPlayers(() => t);
    act(a, { t: "room.end" });
    act(a, { t: "room.settings", settings: { afkSec: 0 } });
    act(cur === a ? lobby.sessions.get([...lobby.sessions.keys()].find((k) => k !== a.id)!)! : cur, { t: "room.ready", ready: true });
    act(a, { t: "room.start" });
    const who = st().players[st().turn]!.id;
    lobby.setConnected(lobby.sessions.get(who)!, false);
    t = 10_000_000;
    lobby.tickGames();
    expect(st().dice).toBeNull();
  });

  it("régénère le lien du salon (hôte seulement) et révoque l'ancien", () => {
    const { lobby, act, mk } = setup();
    const a = mk("Ana");
    act(a, { t: "room.create", game: "monoflop" });
    const room = lobby.rooms.get(a.roomCode!)!;
    const old = room.salon;
    const g = mk("Gus");
    act(g, { t: "room.join", code: room.code });
    expect(act(g, { t: "room.relink" })).toBe("not_host");
    expect(act(a, { t: "room.relink" })).toBeNull();
    expect(room.salon).not.toBe(old);
    expect(lobby.roomBySalon(old)).toBeUndefined();
    expect(lobby.roomBySalon(room.salon)).toBe(room);
    expect(room.players).toContain(g.id);
  });
});

describe("Lobby : quitter une partie", () => {
  const started = (leaveMode: "auto" | "bankrupt") => {
    let t = 1000;
    const ctx = setup(() => t);
    const a = ctx.mk("Ana");
    const b = ctx.mk("Bob");
    const c = ctx.mk("Cy");
    ctx.act(a, { t: "room.create", game: "monoflop" });
    ctx.act(a, { t: "room.settings", settings: { leaveMode } });
    for (const p of [b, c]) {
      ctx.act(p, { t: "room.join", code: a.roomCode! });
      ctx.act(p, { t: "room.ready", ready: true });
    }
    ctx.act(a, { t: "room.start" });
    const room = ctx.lobby.rooms.get(a.roomCode!)!;
    return { ...ctx, a, b, c, room, st: () => room.state as MState, tick: (ms: number) => ((t += ms), ctx.lobby.tickGames()) };
  };

  it("en mode tour auto, le joueur parti est joué automatiquement et la partie continue", () => {
    const { lobby, room, st, tick } = started("auto");
    const cur = lobby.sessions.get(st().players[st().turn]!.id)!;
    lobby.leave(cur);
    expect(room.departed.has(cur.id)).toBe(true);
    expect(lobby.view(room).departed).toContain(cur.id);
    expect(st().players.find((p) => p.id === cur.id)!.bankrupt).toBe(false);
    for (let k = 0; k < 120 && st().players[st().turn]!.id === cur.id; k++) tick(1000);
    expect(st().players[st().turn]!.id).not.toBe(cur.id);
  });

  it("en mode faillite, ses biens retournent à la banque", () => {
    const { lobby, st, b } = started("bankrupt");
    lobby.leave(b);
    expect(st().players.find((p) => p.id === b.id)!.bankrupt).toBe(true);
  });
});

describe("Lobby : administration", () => {
  it("met en pause, arrête, expulse et supprime un salon", () => {
    const ctx = setup();
    const a = ctx.mk("Ana");
    const b = ctx.mk("Bob");
    ctx.act(a, { t: "room.create", game: "monoflop" });
    ctx.act(b, { t: "room.join", code: a.roomCode! });
    ctx.act(b, { t: "room.ready", ready: true });
    ctx.act(a, { t: "room.start" });
    const code = a.roomCode!;
    expect(ctx.lobby.admin("pause", code).ok).toBe(true);
    expect(ctx.lobby.rooms.get(code)!.paused).toBe(true);
    // Deux admins cliquent « pause » en même temps : le second clic ne relance pas la partie.
    expect(ctx.lobby.admin("pause", code).ok).toBe(false);
    expect(ctx.lobby.rooms.get(code)!.paused).toBe(true);
    expect(ctx.lobby.admin("resume", code).ok).toBe(true);
    expect(ctx.lobby.admin("end", code).ok).toBe(true);
    expect(ctx.lobby.rooms.get(code)!.phase).toBe("lobby");
    expect(ctx.lobby.admin("kick", code, b.id).ok).toBe(true);
    expect(b.roomCode).toBeNull();
    expect(ctx.lobby.adminRooms()[0]!.players.map((p) => p.name)).toEqual(["Ana"]);
    expect(ctx.lobby.admin("delete", code).ok).toBe(true);
    expect(ctx.lobby.rooms.size).toBe(0);
    expect(a.roomCode).toBeNull();
    expect(ctx.lobby.admin("pause", "ZZZZZ").ok).toBe(false);
  });

  it("un joueur expulsé ne revient pas dans ce salon, même après un redémarrage", () => {
    const { lobby, mk, act } = setup();
    const a = mk("Ana");
    act(a, { t: "room.create", game: "monoflop" });
    const room = lobby.rooms.get(a.roomCode!)!;
    const g = mk("Gus");
    expect(lobby.join(g, room.code)).toBeNull();
    expect(lobby.admin("kick", room.code, g.id).ok).toBe(true);
    expect(room.players).toEqual([a.id]);
    expect(lobby.join(g, room.code)?.code).toBe("kicked");
    const next = setup().lobby;
    next.restore(JSON.parse(JSON.stringify(lobby.snapshot())));
    expect(next.join(next.find("compte-Gus")!, room.code)?.code).toBe("kicked");
  });

  it("un compte désactivé libère sa place, même hors ligne", () => {
    const { lobby, mk } = setup();
    const a = mk("Ana");
    lobby.setConnected(a, false);
    lobby.dropAccount("compte-Ana");
    expect(lobby.sessions.size).toBe(0);
    expect(lobby.find("compte-Ana")).toBeUndefined();
  });

  it("refuse les actions admin sans gestionnaire (invité)", () => {
    const { mk, act } = setup();
    expect(act(mk("Gus"), { t: "admin.list" })).toBe("not_admin");
  });
});

describe("Lobby : chat et observateurs", () => {
  it("diffuse le chat du salon, nettoyé et borné", () => {
    let t = 0;
    const { lobby, mk, act } = setup(() => t);
    const a = mk("Ana");
    act(a, { t: "room.create", game: "monoflop" });
    expect(act(a, { t: "room.chat", text: "  salut\u0007 les   potes " })).toBeNull();
    const room = lobby.rooms.get(a.roomCode!)!;
    expect(lobby.view(room).chat.at(-1)).toMatchObject({ name: "Ana", text: "salut les potes" });
    // Rafale : six messages d'affilée passent, puis il faut souffler.
    const burst = Array.from({ length: 8 }, (_, k) => act(a, { t: "room.chat", text: `m${k}` }));
    expect(burst.filter((c) => c === "rate_limited")).toHaveLength(3);
    for (let k = 0; k < 60; k++) {
      t += 1500;
      expect(act(a, { t: "room.chat", text: `n${k}` })).toBeNull();
    }
    expect(room.chat).toHaveLength(50);
  });

  it("laisse un administrateur observer sans jouer", () => {
    const changed = vi.fn();
    const lobby = new Lobby({ roomChanged: changed, leftRoom() {}, gameChanged() {} }, { maxRooms: 3, rng: () => 0, isAdmin: (s) => s.name === "MJ" || s.name === "Ana" });
    const a = lobby.sessionOf("i1", "Ana");
    const b = lobby.sessionOf("i2", "Bob");
    const mj = lobby.sessionOf("i3", "MJ");
    const intrus = lobby.sessionOf("i4", "Gus");
    lobby.apply(a, { t: "room.create", id: 1, game: "monoflop" });
    const code = a.roomCode!;
    lobby.apply(b, { t: "room.join", id: 1, code });
    lobby.apply(b, { t: "room.ready", id: 2, ready: true });
    lobby.apply(a, { t: "room.start", id: 2 });
    expect(lobby.apply(intrus, { t: "room.watch", id: 1, code })?.code).toBe("not_admin");
    expect(lobby.apply(mj, { t: "room.watch", id: 1, code })).toBeNull();
    const room = lobby.rooms.get(code)!;
    expect(lobby.view(room).spectators).toEqual([{ id: mj.id, name: "MJ" }]);
    expect(room.players).not.toContain(mj.id);
    expect(lobby.apply(mj, { t: "game.move", id: 2, move: { k: "roll" } })?.code).toBe("move_invalid");
    expect(lobby.apply(mj, { t: "room.chat", id: 3, text: "je note" })).toBeNull();
    expect(lobby.leave(mj)).toBeNull();
    expect(room.spectators.size).toBe(0);
    // Salon supprimé pendant qu'il observe : il est libre d'en rejoindre un autre.
    lobby.apply(mj, { t: "room.watch", id: 4, code });
    lobby.admin("delete", code);
    expect(mj.roomCode).toBeNull();
    expect(lobby.apply(mj, { t: "room.create", id: 5, game: "monoflop" })).toBeNull();
  });
});

describe("Lobby : numéro de partie", () => {
  it("change à chaque lancement, même pour le même jeu, et survit à un redémarrage", () => {
    const { lobby, mk, act } = setup();
    const [a, b] = [mk("Ana"), mk("Bob")];
    act(a, { t: "room.create", game: "monoflop" });
    act(b, { t: "room.join", code: a.roomCode! });
    const view = (l = lobby) => l.view(l.rooms.get(a.roomCode!)!);
    const launch = () => {
      act(b, { t: "room.ready", ready: true });
      expect(act(a, { t: "room.start" })).toBeNull();
      return view();
    };
    const first = launch();
    act(a, { t: "room.pause", paused: true });
    expect(sameMatch(first, view())).toBe(true);
    act(a, { t: "room.end" });
    expect(sameMatch(first, view())).toBe(false);
    // Celui qui n'a pas vu la salle entre les deux doit quand même savoir que tout a changé.
    const second = launch();
    expect(sameMatch(first, second)).toBe(false);

    const saved = JSON.parse(JSON.stringify(lobby.snapshot()));
    const back = setup().lobby;
    back.restore(structuredClone(saved));
    expect(sameMatch(second, view(back))).toBe(true);
    for (const r of saved.rooms) delete r.match;
    const old = setup().lobby;
    old.restore(saved);
    expect(view(old).match).toBe(0);
  });
});

describe("Lobby : observateur et redémarrage", () => {
  it("retrouve sa place d'observateur ; une ancienne sauvegarde le libère au lieu de le figer", () => {
    const opts = { maxRooms: 3, rng: () => 0, isAdmin: (s: { name: string }) => s.name === "MJ" || s.name === "Ana" };
    const hooks = () => ({ roomChanged() {}, leftRoom() {}, gameChanged: vi.fn() });
    const lobby = new Lobby(hooks(), opts);
    const [a, b, mj] = ["Ana", "Bob", "MJ"].map((n) => lobby.sessionOf(`i-${n}`, n)) as [Session, Session, Session];
    lobby.apply(a, { t: "room.create", id: 1, game: "monoflop" });
    const code = a.roomCode!;
    lobby.apply(b, { t: "room.join", id: 1, code });
    lobby.apply(b, { t: "room.ready", id: 2, ready: true });
    lobby.apply(a, { t: "room.start", id: 2 });
    lobby.apply(mj, { t: "room.watch", id: 1, code });
    const saved = JSON.parse(JSON.stringify(lobby.snapshot()));

    const back = new Lobby(hooks(), opts);
    back.restore(structuredClone(saved));
    const room = back.rooms.get(code)!;
    expect(back.view(room).spectators).toEqual([{ id: mj.id, name: "MJ" }]);
    expect(back.sessions.get(mj.id)!.roomCode).toBe(code);
    expect(room.players).not.toContain(mj.id);

    for (const r of saved.rooms) delete r.spectators;
    const old = new Lobby(hooks(), opts);
    old.restore(saved);
    const again = old.sessions.get(mj.id)!;
    expect(again.roomCode).toBeNull();
    expect(old.apply(again, { t: "room.watch", id: 2, code })).toBeNull();
    expect(old.sessions.get(a.id)!.roomCode).toBe(code);
  });

  it.each([1, 2])("une partie de Jour de paie d'une édition d'avant (moteur %i) revient au salon, avec ses joueurs, et se relance", (v) => {
    const opts = { maxRooms: 3, rng: () => 0, isAdmin: () => true };
    const hooks = () => ({ roomChanged() {}, leftRoom() {}, gameChanged: vi.fn(), failed: vi.fn() });
    const lobby = new Lobby(hooks(), opts);
    const [a, b] = ["Ana", "Bob"].map((n) => lobby.sessionOf(`i-${n}`, n)) as [Session, Session];
    lobby.apply(a, { t: "room.create", id: 1, game: "jour-de-paie" });
    const code = a.roomCode!;
    lobby.apply(b, { t: "room.join", id: 1, code });
    lobby.apply(b, { t: "room.ready", id: 2, ready: true });
    lobby.apply(a, { t: "room.start", id: 2 });
    const saved = JSON.parse(JSON.stringify(lobby.snapshot()));
    // 1 : la 0.7, avec des réglages qui n'existent plus. 2 : les règles de 1996, mêmes réglages, autres prix.
    const old = saved.rooms[0];
    old.state = { v, players: old.state.players.map(({ id, name, color }: { id: string; name: string; color: number }) => ({ id, name, color, cash: 1200, loan: 300, deals: [{ card: 19, boughtTurn: 2 }], bills: [38], pos: 12, month: 2 })), turn: 0, stage: { k: "done" }, log: [] };
    if (v === 1) old.settings = { ...old.settings, lottery: true, bets: true, miniGames: true, lastTurns: 3 };

    const h = hooks();
    const back = new Lobby(h, opts);
    back.restore(saved);
    expect(h.failed).not.toHaveBeenCalled();
    const room = back.rooms.get(code)!;
    expect(room).toMatchObject({ phase: "lobby", state: null, paused: false, players: [a.id, b.id] });
    expect(room.settings).toMatchObject({ months: 3, startingCash: 1500 });
    expect(room.chat.at(-1)).toMatchObject({ name: "Tripot", text: expect.stringContaining("Jour de paie : elle ne peut pas continuer") });
    expect(back.apply(back.sessions.get(b.id)!, { t: "room.ready", id: 3, ready: true })).toBeNull();
    expect(back.apply(back.sessions.get(a.id)!, { t: "room.start", id: 3 })).toBeNull();
    expect((back.rooms.get(code)!.state as { v: number }).v).toBe(3);
  });
});

describe("Lobby : confinement des pannes", () => {
  it("une exception du moteur est signalée, refuse le coup et ne touche pas aux autres salons", () => {
    const failed = vi.fn();
    const lobby = new Lobby({ roomChanged() {}, leftRoom() {}, gameChanged() {}, failed }, { maxRooms: 3, rng: () => 0, isAdmin: () => true });
    const start = (n: string) => {
      const a = lobby.sessionOf(`i${n}`, `A${n}`);
      const b = lobby.sessionOf(`j${n}`, `B${n}`);
      lobby.apply(a, { t: "room.create", id: 1, game: "monoflop" });
      lobby.apply(b, { t: "room.join", id: 1, code: a.roomCode! });
      lobby.apply(b, { t: "room.ready", id: 2, ready: true });
      lobby.apply(a, { t: "room.start", id: 2 });
      return { a, room: lobby.rooms.get(a.roomCode!)! };
    };
    const broken = start("1");
    const sane = start("2");
    broken.room.state = { corrompu: true };
    expect(lobby.apply(broken.a, { t: "game.move", id: 3, move: { k: "roll" } })?.code).toBe("internal");
    lobby.guard(broken.room, () => {
      throw new Error("moteur cassé");
    });
    expect(broken.room.paused).toBe(true);
    expect(sane.room.paused).toBe(false);
    expect(failed).toHaveBeenCalledTimes(2);
  });

  it("TheHeist à deux : une connexion perdue garde sa place et la manche ; seul un vrai départ arrête la partie", () => {
    let now = 0;
    const { lobby, mk, act } = setup(() => now);
    const [a, b] = [mk("Ana"), mk("Bob")];
    act(a, { t: "room.create", game: "theheist" });
    const room = lobby.rooms.get(a.roomCode!)!;
    expect(act(a, { t: "room.start" })).toBe("not_ready");
    act(b, { t: "room.join", code: room.code });
    for (const s of [a, b]) lobby.setConnected(s, true);
    act(b, { t: "room.ready", ready: true });
    expect(act(a, { t: "room.start" })).toBeNull();
    const rt = getGame("theheist").realtime!;
    room.state ??= rt.create(room.players.map((id) => ({ id, name: id, color: 0 })), room.settings as never, { rng: () => 0, now }) as never;
    const host = room.state as unknown as HeistHost;
    const play = (sec: number): void => {
      for (let t = 0; t < sec * 60; t++) host.step();
      now += sec * 1000;
      lobby.sweep();
    };
    while (host.world.phase === 0) play(1);
    lobby.setConnected(b, false);
    // Bien plus que la seconde de grâce de ce salon, et que les dix secondes après lesquelles le jeu le dit absent.
    play(20);
    const seat = host.world.actors.find((x) => x.id === b.id)!;
    expect(seat).toMatchObject({ away: true, left: false, gone: false });
    expect([host.world.phase, host.world.results.length, rt.isOver(host as never)]).toEqual([1, 0, false]);
    expect(room.players).toEqual([a.id, b.id]);
    lobby.setConnected(b, true);
    play(1);
    expect(host.world.phase).toBe(1);
    // Il part juste après une image : la partie n'est finie qu'une fois sa fin envoyée à celle qui reste.
    while (!host.fresh) host.step();
    act(b, { t: "room.leave" });
    let [told, shown] = [false, false];
    for (let t = 0; t < 6 && !rt.isOver(host as never); t++) {
      told = rt.step(host as never).viewChanged || told;
      shown = !!rt.snapshotFor(host as never, a.id) || shown;
    }
    expect([rt.isOver(host as never), told, shown]).toEqual([true, true, true]);
  });

  it("restaure les salons sains même si l'un d'eux est illisible", () => {
    const { lobby, mk, act } = setup();
    const a = mk("Ana");
    const b = mk("Bob");
    act(a, { t: "room.create", game: "monoflop" });
    act(b, { t: "room.create", game: "thestick" });
    const snap = JSON.parse(JSON.stringify(lobby.snapshot()));
    snap.rooms[0].game = "jeu-disparu";
    const failed = vi.fn();
    const next = new Lobby({ roomChanged() {}, leftRoom() {}, gameChanged() {}, failed }, { maxRooms: 3, rng: () => 0, isAdmin: () => true });
    next.restore(snap);
    expect([...next.rooms.keys()]).toEqual([b.roomCode]);
    expect(next.sessions.get(a.id)!.roomCode).toBeNull();
    expect(failed).toHaveBeenCalledOnce();
  });
});
