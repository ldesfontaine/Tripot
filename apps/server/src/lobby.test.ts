import type { Action, ActionInput } from "@tripot/shared";
import { describe, expect, it, vi } from "vitest";
import { sameMatch, type MState } from "@tripot/shared";
import { Lobby, salonInviteId, type Session } from "./lobby.js";

function setup(now = () => 0) {
  const changed = vi.fn();
  const left = vi.fn();
  const games = vi.fn();
  const lobby = new Lobby({ roomChanged: changed, leftRoom: left, gameChanged: games }, { maxRooms: 3, now, graceMs: 1000, rng: () => 0 });
  const mk = (name: string) => lobby.createSession(`inv-${name}`, name).session;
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
    expect(act(c, { t: "room.join", code: a.roomCode! })).toBe("room_started");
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

  it("reprend une session uniquement avec la même invitation", () => {
    const { lobby } = setup();
    const { session: a, resume } = lobby.createSession("inv-Ana", "Ana");
    expect(lobby.resumeSession(resume, "inv-Ana")).toBe(a);
    expect(lobby.resumeSession(resume, "inv-autre")).toBeNull();
    expect(a.resumeHash).not.toContain(resume);
    expect(lobby.resumeSession("inconnu", "inv-Ana")).toBeNull();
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

  it("supprime une partie finie et désertée au bout d'une demi-heure, garde une partie en cours", () => {
    const table = (finish: boolean) => {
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
      for (const s of [a, b]) ctx.lobby.setConnected(s, false);
      t = 31 * 60_000;
      ctx.lobby.sweep();
      return ctx.lobby.rooms.size;
    };
    expect(table(true)).toBe(0);
    expect(table(false)).toBe(1);
  });

  it("restaure salons, sessions et partie depuis un instantané", () => {
    const { lobby, room } = started();
    const json = JSON.parse(JSON.stringify(lobby.snapshot()));
    const fresh = new Lobby({ roomChanged() {}, leftRoom() {}, gameChanged() {} }, { maxRooms: 3, rng: () => 0 });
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
    const fresh = new Lobby({ roomChanged() {}, leftRoom() {}, gameChanged() {} }, { maxRooms: 3, rng: () => 0 });
    fresh.restore(JSON.parse(JSON.stringify(lobby.snapshot())));
    expect(fresh.rooms.get(room.code)!.paused).toBe(true);
  });

  it("limite un invité de salon à son salon", () => {
    const { lobby, act, mk } = setup();
    const a = mk("Ana");
    act(a, { t: "room.create", game: "monoflop" });
    const guest = lobby.createSession(salonInviteId(a.roomCode!), "Gus").session;
    expect(act(guest, { t: "room.create", game: "monoflop" })).toBe("salon_only");
    expect(act(guest, { t: "room.join", code: a.roomCode! })).toBeNull();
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
    for (let k = 0; k < 40 && st().players[st().turn]!.id === cur.id; k++) {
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
    for (let k = 0; k < 60 && (st().players[st().turn]!.id === cur.id || st().stage.k === "auction"); k++) {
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
    const g = lobby.createSession(salonInviteId(room.code), "Gus");
    act(g.session, { t: "room.join", code: room.code });
    expect(act(g.session, { t: "room.relink" })).toBe("not_host");
    expect(act(a, { t: "room.relink" })).toBeNull();
    expect(room.salon).not.toBe(old);
    expect(lobby.roomBySalon(old)).toBeUndefined();
    expect(lobby.roomBySalon(room.salon)).toBe(room);
    // L'invité déjà admis peut revenir avec son seul jeton de reprise.
    expect(lobby.salonInviteByResume(g.resume)).toBe(salonInviteId(room.code));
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
    for (let k = 0; k < 30 && st().players[st().turn]!.id === cur.id; k++) tick(1000);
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

  it("un invité de salon expulsé ne peut pas revenir", () => {
    const { lobby, mk, act } = setup();
    const a = mk("Ana");
    act(a, { t: "room.create", game: "monoflop" });
    const room = lobby.rooms.get(a.roomCode!)!;
    const oldLink = room.salon;
    const g = lobby.createSession(salonInviteId(room.code), "Gus");
    expect(lobby.join(g.session, room.code)).toBeNull();
    expect(lobby.admin("kick", room.code, g.session.id).ok).toBe(true);
    expect(room.players).toEqual([a.id]);
    expect(lobby.roomBySalon(oldLink)).toBeUndefined();
    expect(lobby.salonInviteByResume(g.resume)).toBeNull();
    expect(lobby.sessions.has(g.session.id)).toBe(false);
  });

  it("la révocation d'une invitation supprime aussi ses sessions hors ligne", () => {
    const { lobby, mk } = setup();
    const a = mk("Ana");
    lobby.setConnected(a, false);
    lobby.dropInvite("inv-Ana");
    expect(lobby.sessions.size).toBe(0);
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
    const lobby = new Lobby({ roomChanged: changed, leftRoom() {}, gameChanged() {} }, { maxRooms: 3, rng: () => 0, canWatch: (s) => s.name === "MJ" });
    const a = lobby.createSession("i1", "Ana").session;
    const b = lobby.createSession("i2", "Bob").session;
    const mj = lobby.createSession("i3", "MJ").session;
    const intrus = lobby.createSession("i4", "Gus").session;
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
    const opts = { maxRooms: 3, rng: () => 0, canWatch: (s: { name: string }) => s.name === "MJ" };
    const hooks = () => ({ roomChanged() {}, leftRoom() {}, gameChanged: vi.fn() });
    const lobby = new Lobby(hooks(), opts);
    const [a, b, mj] = ["Ana", "Bob", "MJ"].map((n) => lobby.createSession(`i-${n}`, n).session) as [Session, Session, Session];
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
});

describe("Lobby : confinement des pannes", () => {
  it("une exception du moteur est signalée, refuse le coup et ne touche pas aux autres salons", () => {
    const failed = vi.fn();
    const lobby = new Lobby({ roomChanged() {}, leftRoom() {}, gameChanged() {}, failed }, { maxRooms: 3, rng: () => 0 });
    const start = (n: string) => {
      const a = lobby.createSession(`i${n}`, `A${n}`).session;
      const b = lobby.createSession(`j${n}`, `B${n}`).session;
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

  it("restaure les salons sains même si l'un d'eux est illisible", () => {
    const { lobby, mk, act } = setup();
    const a = mk("Ana");
    const b = mk("Bob");
    act(a, { t: "room.create", game: "monoflop" });
    act(b, { t: "room.create", game: "thestick" });
    const snap = JSON.parse(JSON.stringify(lobby.snapshot()));
    snap.rooms[0].game = "jeu-disparu";
    const failed = vi.fn();
    const next = new Lobby({ roomChanged() {}, leftRoom() {}, gameChanged() {}, failed }, { maxRooms: 3, rng: () => 0 });
    next.restore(snap);
    expect([...next.rooms.keys()]).toEqual([b.roomCode]);
    expect(next.sessions.get(a.id)!.roomCode).toBeNull();
    expect(failed).toHaveBeenCalledOnce();
  });
});
