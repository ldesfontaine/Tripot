import type { Action, ActionInput } from "@tripot/shared";
import { describe, expect, it, vi } from "vitest";
import { Lobby } from "./lobby.js";

function setup(now = () => 0) {
  const changed = vi.fn();
  const left = vi.fn();
  const lobby = new Lobby({ roomChanged: changed, leftRoom: left }, { maxRooms: 3, now, graceMs: 1000 });
  const mk = (name: string) => lobby.createSession(`inv-${name}`, name);
  const ids = new Map<string, number>();
  const act = (s: ReturnType<typeof mk>, a: ActionInput) => {
    const n = (ids.get(s.id) ?? 0) + 1;
    ids.set(s.id, n);
    return lobby.apply(s, { ...a, id: n } as Action);
  };
  return { lobby, mk, act, changed, left };
}

describe("Lobby", () => {
  it("crée un salon dont le créateur est hôte", () => {
    const { lobby, mk, act } = setup();
    const a = mk("Ana");
    expect(act(a, { t: "room.create", game: "cadastre" })).toBeNull();
    const room = lobby.rooms.get(a.roomCode!)!;
    expect(room.hostId).toBe(a.id);
    expect(lobby.view(room).players[0]).toMatchObject({ name: "Ana", host: true });
  });

  it("rejoint par code (insensible à la casse) et refuse un code inconnu", () => {
    const { mk, act } = setup();
    const a = mk("Ana");
    const b = mk("Bob");
    act(a, { t: "room.create", game: "cadastre" });
    expect(act(b, { t: "room.join", code: "ZZZZZ" })).toBe("room_not_found");
    expect(act(b, { t: "room.join", code: a.roomCode!.toLowerCase() })).toBeNull();
    expect(b.roomCode).toBe(a.roomCode);
  });

  it("réserve paramètres, choix du jeu et lancement à l'hôte", () => {
    const { mk, act } = setup();
    const a = mk("Ana");
    const b = mk("Bob");
    act(a, { t: "room.create", game: "cadastre" });
    act(b, { t: "room.join", code: a.roomCode! });
    expect(act(b, { t: "room.settings", settings: { startingCash: 2000 } })).toBe("not_host");
    expect(act(b, { t: "room.game", game: "batons-rompus" })).toBe("not_host");
    expect(act(b, { t: "room.start" })).toBe("not_host");
  });

  it("valide les paramètres côté serveur", () => {
    const { lobby, mk, act } = setup();
    const a = mk("Ana");
    act(a, { t: "room.create", game: "cadastre" });
    expect(act(a, { t: "room.settings", settings: { startingCash: 99_999_999 } })).toBe("settings_invalid");
    expect(act(a, { t: "room.settings", settings: { hack: true } })).toBe("settings_invalid");
    expect(act(a, { t: "room.settings", settings: { startingCash: 2500 } })).toBeNull();
    expect(lobby.rooms.get(a.roomCode!)!.settings).toMatchObject({ startingCash: 2500 });
  });

  it("ne lance que si tout le monde est prêt et assez nombreux", () => {
    const { lobby, mk, act } = setup();
    const a = mk("Ana");
    const b = mk("Bob");
    act(a, { t: "room.create", game: "cadastre" });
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
    act(a, { t: "room.create", game: "cadastre" });
    act(b, { t: "room.join", code: a.roomCode! });
    act(b, { t: "room.ready", ready: true });
    act(a, { t: "room.settings", settings: { auctions: false } });
    expect(lobby.rooms.get(a.roomCode!)!.ready.size).toBe(0);
  });

  it("refuse un salon plein", () => {
    const { mk, act } = setup();
    const a = mk("Ana");
    act(a, { t: "room.create", game: "cadastre" });
    act(a, { t: "room.settings", settings: { maxPlayers: 2 } });
    expect(act(mk("Bob"), { t: "room.join", code: a.roomCode! })).toBeNull();
    expect(act(mk("Cy"), { t: "room.join", code: a.roomCode! })).toBe("room_full");
  });

  it("transmet l'hôte au départ et supprime le salon vide", () => {
    const { lobby, mk, act, left } = setup();
    const a = mk("Ana");
    const b = mk("Bob");
    act(a, { t: "room.create", game: "cadastre" });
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
    expect(lobby.apply(a, { t: "room.create", id: 1, game: "cadastre" })).toBeNull();
    const code = a.roomCode;
    // Renvoi après reconnexion : même id → même résultat, aucun second salon.
    expect(lobby.apply(a, { t: "room.create", id: 1, game: "cadastre" })).toBeNull();
    expect(lobby.rooms.size).toBe(1);
    expect(a.roomCode).toBe(code);
    expect(lobby.apply(a, { t: "room.start", id: 2 })).toBe("not_ready");
    expect(lobby.apply(a, { t: "room.start", id: 2 })).toBe("not_ready");
    expect(lobby.apply(a, { t: "room.create", id: 3, game: "cadastre" })).toBe("already_in_room");
  });

  it("limite le nombre de salons", () => {
    const { mk, act } = setup();
    for (let i = 0; i < 3; i++) expect(act(mk(`P${i}`), { t: "room.create", game: "cadastre" })).toBeNull();
    expect(act(mk("Trop"), { t: "room.create", game: "cadastre" })).toBe("server_full");
  });

  it("reprend une session uniquement avec la même invitation", () => {
    const { lobby, mk } = setup();
    const a = mk("Ana");
    expect(lobby.resumeSession(a.resume, "inv-Ana")).toBe(a);
    expect(lobby.resumeSession(a.resume, "inv-autre")).toBeNull();
    expect(lobby.resumeSession("inconnu", "inv-Ana")).toBeNull();
  });

  it("garde la place d'un déconnecté pendant la grâce, puis la libère", () => {
    let t = 0;
    const { lobby, mk, act } = setup(() => t);
    const a = mk("Ana");
    const b = mk("Bob");
    act(a, { t: "room.create", game: "cadastre" });
    const code = a.roomCode!;
    act(b, { t: "room.join", code });
    lobby.setConnected(a, false);
    t = 500;
    lobby.sweep();
    expect(lobby.rooms.get(code)!.players).toContain(a.id);
    expect(lobby.view(lobby.rooms.get(code)!).players.find((p) => p.id === a.id)?.connected).toBe(false);
    t = 1500;
    expect(lobby.sweep()).toEqual([a]);
    expect(lobby.rooms.get(code)!.players).toEqual([b.id]);
    expect(lobby.rooms.get(code)!.hostId).toBe(b.id);
    expect(lobby.sessions.has(a.id)).toBe(false);
  });

  it("incrémente la révision à chaque changement diffusé", () => {
    const { lobby, mk, act, changed } = setup();
    const a = mk("Ana");
    act(a, { t: "room.create", game: "cadastre" });
    const room = lobby.rooms.get(a.roomCode!)!;
    const rev = room.rev;
    act(a, { t: "room.settings", settings: { auctions: false } });
    expect(room.rev).toBe(rev + 1);
    expect(changed).toHaveBeenCalled();
  });

  it("n'attribue jamais deux fois la même couleur dans un salon", () => {
    const { lobby, mk, act } = setup();
    const a = mk("Ana");
    act(a, { t: "room.create", game: "cadastre" });
    for (let i = 0; i < 5; i++) act(mk(`P${i}`), { t: "room.join", code: a.roomCode! });
    const colors = lobby.view(lobby.rooms.get(a.roomCode!)!).players.map((p) => p.color);
    expect(new Set(colors).size).toBe(colors.length);
  });
});
