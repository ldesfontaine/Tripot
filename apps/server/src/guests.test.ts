import type { Action, ActionInput } from "@tripot/shared";
import type { MState } from "@tripot/shared";
import { describe, expect, it, vi } from "vitest";
import { Lobby, type Room, type Session } from "./lobby.js";

/* Invités, hôte et places : la logique, sans réseau. Le parcours complet est dans accounts/guests.test.ts. */

const ADMINS = ["Ana", "Bea"];

function setup() {
  const clock = { t: 1_000_000 };
  const out = vi.fn();
  const audit = vi.fn();
  const opts = { maxRooms: 3, now: () => clock.t, graceMs: 120_000, rng: () => 0, isAdmin: (s: Session) => ADMINS.includes(s.name), reserved: (n: string) => ["ana", "zoe"].includes(n.toLowerCase()) };
  const hooks = { roomChanged() {}, leftRoom() {}, gameChanged() {}, guestOut: out, audit };
  const lobby = new Lobby(hooks, opts);
  const ids = new Map<string, number>();
  const act = (s: Session, a: ActionInput, l = lobby) => {
    const n = (ids.get(s.id) ?? 0) + 1;
    ids.set(s.id, n);
    return l.apply(s, { ...a, id: n } as Action)?.code ?? null;
  };
  const account = (name: string) => lobby.sessionOf(`c-${name}`, name);
  const host = account("Ana");
  act(host, { t: "room.create", game: "monoflop" });
  const room = lobby.rooms.get(host.roomCode!)!;
  /** Un navigateur (`hash`) entre par le lien. */
  const guest = (name: string, hash = `h-${name}`, r = room): Session => {
    lobby.welcome(r, hash, name, "1.2.3.4");
    const s = lobby.resume(hash, "1.2.3.4") as Session;
    lobby.setConnected(s, true);
    return s;
  };
  const start = (...ready: Session[]) => {
    for (const s of ready) act(s, { t: "room.ready", ready: true });
    expect(act(host, { t: "room.start" })).toBeNull();
  };
  const later = (ms: number) => {
    clock.t += ms;
    lobby.sweep();
  };
  const reborn = () => {
    const next = new Lobby(hooks, opts);
    next.restore(JSON.parse(JSON.stringify(lobby.snapshot())));
    return next;
  };
  return { lobby, act, account, host, room, guest, start, later, out, audit, reborn, clock };
}
const hostName = (l: Lobby, r: Room) => l.sessions.get(r.hostId)?.name ?? "";

describe("ce qu'un invité peut faire", () => {
  /** Toutes les actions du protocole qui demandent d'être administrateur, avec un contenu valable. */
  const forbidden = (code: string, other: string): ActionInput[] => [
    { t: "room.create", game: "monoflop" },
    { t: "room.join", code },
    { t: "room.watch", code },
    { t: "room.game", game: "thestick" },
    { t: "room.settings", settings: { startingCash: 2500 } },
    { t: "room.start" },
    { t: "room.end" },
    { t: "room.pause", paused: true },
    { t: "room.relink" },
    { t: "room.rename", name: "À moi" },
    { t: "room.door", closed: true },
    { t: "room.kick", player: other },
    { t: "room.admit", claim: "x", ok: true },
    { t: "room.close" },
    { t: "admin.list" },
    { t: "admin.pause", code, paused: true },
    { t: "admin.end", code },
    { t: "admin.delete", code },
    { t: "admin.kick", code, player: other },
    { t: "admin.relink", code },
    { t: "admin.invite", label: "x", admin: true },
    { t: "admin.revoke", invite: "x" },
    { t: "admin.disable", account: "c-Ana", disabled: true },
    { t: "admin.reset", account: "c-Ana" },
    { t: "admin.logout", account: "c-Ana" },
  ];

  it("chaque action d'administrateur lui est refusée, en salle d'attente comme en partie ; à un compte ordinaire aussi", () => {
    const { lobby, act, room, host, guest, account, start } = setup();
    const gus = guest("Gus");
    const plain = account("Paul");
    expect(lobby.join(plain, room.code)).toBeNull();
    const before = () => JSON.stringify({ ...lobby.view(room), rev: 0 });
    for (const playing of [false, true]) {
      if (playing) start(gus, plain);
      const was = before();
      for (const s of [gus, plain])
        for (const a of forbidden(room.code, host.id)) {
          expect(["not_admin", "not_host"], `${s.name} ${a.t}`).toContain(act(s, a));
        }
      expect(before()).toBe(was);
    }
    expect(lobby.rooms.size).toBe(1);
  });

  it("il choisit sa couleur, se dit prêt, discute, joue et part", () => {
    const { lobby, act, room, host, guest, start } = setup();
    const gus = guest("Gus");
    expect(act(gus, { t: "room.color", color: 0xa58cfb })).toBeNull();
    expect(room.colors.get(gus.id)).toBe(0xa58cfb);
    expect(act(gus, { t: "room.color", color: room.colors.get(host.id)! })).toBe("move_invalid");
    expect(act(gus, { t: "room.color", color: 0x00ff00 })).toBe("bad_message");
    expect(act(gus, { t: "room.chat", text: "salut" })).toBeNull();
    start(gus);
    const st = room.state as MState;
    const turn = lobby.sessions.get(st.players[st.turn]!.id)!;
    expect(act(turn, { t: "game.move", move: { k: "roll" } })).toBeNull();
    expect(act(gus, { t: "room.leave" })).toBeNull();
    expect(lobby.sessions.has(gus.id)).toBe(false);
    expect(lobby.guestOf("h-Gus")).toBeNull();
  });

  it("ne reçoit ni le jeton du lien, ni les demandes de reprise", () => {
    const { lobby, room, host, guest } = setup();
    const gus = guest("Gus");
    const bob = guest("Bob");
    lobby.setConnected(bob, false);
    expect(lobby.claimSeat(room, "h-autre", bob.id, "n")).toBeNull();
    expect(lobby.view(room, gus)).toMatchObject({ salon: "", claims: [] });
    expect(lobby.view(room, host)).toMatchObject({ salon: room.salon, claims: [{ name: "Bob" }] });
    expect(lobby.view(room, gus).players.map((p) => p.guest)).toEqual([false, true, true]);
  });
});

describe("pseudos", () => {
  it("refuse celui d'un compte, d'un présent ou un sosie, et en propose un libre", () => {
    const { lobby, room, guest } = setup();
    guest("Gus");
    for (const n of ["Zoe", "Ana", "gus", "G.us"]) expect(lobby.nameFree(room, n), n).toBe(false);
    expect(lobby.freeName(room, "Gus")).toBe("Gus 2");
    expect(lobby.freeName(room, "Bob")).toBe("Bob");
    guest("Abcdefghijklmnop");
    expect([...lobby.freeName(room, "Abcdefghijklmnop")].length).toBeLessThanOrEqual(16);
  });
});

describe("absence et retour", () => {
  it("garde la place toute la partie, et la rend au même navigateur, même après un redémarrage", () => {
    const { lobby, room, guest, start, later, reborn } = setup();
    const gus = guest("Gus");
    start(gus);
    lobby.setConnected(gus, false);
    later(5 * 3600_000);
    expect(room.players).toContain(gus.id);
    expect(lobby.resume("h-Gus", "n")).toBe(gus);
    const next = reborn();
    expect((next.resume("h-Gus", "n") as Session).id).toBe(gus.id);
    expect(next.rooms.get(room.code)!.paused).toBe(true);
  });

  it("en salle d'attente, la place se libère après la grâce, mais son navigateur en retrouve une", () => {
    const { lobby, room, guest, later } = setup();
    const gus = guest("Gus");
    lobby.setConnected(gus, false);
    later(121_000);
    expect(room.players).not.toContain(gus.id);
    guest("Gus", "h-autre-Gus");
    const back = lobby.resume("h-Gus", "n") as Session;
    expect(back.name).toBe("Gus 2");
    expect(room.players).toContain(back.id);
  });

  it("une salle que tout le monde a quittée des yeux garde son lien et ses places, douze heures", () => {
    const { lobby, room, host, guest, later } = setup();
    const gus = guest("Gus");
    for (const s of [host, gus]) lobby.setConnected(s, false);
    later(11 * 3600_000);
    expect(lobby.roomBySalon(room.salon)).toBe(room);
    expect(room.players).toEqual([host.id, gus.id]);
    later(3600_000 + 1);
    expect(lobby.roomBySalon(room.salon)).toBeUndefined();
    expect(lobby.sessions.has(gus.id)).toBe(false);
    expect(lobby.guestOf("h-Gus")).toBeNull();
  });

  it("arrivé en pleine partie, il attend dans la salle, puis il est assis", () => {
    const { lobby, act, room, host, guest, start, reborn } = setup();
    const gus = guest("Gus");
    start(gus);
    const late = guest("Tardif");
    expect(room.players).not.toContain(late.id);
    expect(lobby.view(room, late).waiting.map((w) => w.name)).toEqual(["Tardif"]);
    expect(act(late, { t: "game.move", move: { k: "roll" } })).toBe("move_invalid");
    expect(act(late, { t: "room.ready", ready: true })).toBe("room_started");
    expect([...reborn().rooms.get(room.code)!.waiting]).toEqual([late.id]);
    act(host, { t: "room.end" });
    expect(room.players).toEqual([host.id, gus.id, late.id]);
    expect(room.waiting.size).toBe(0);
  });

  it("une table pleine refuse, présents et attendus confondus", () => {
    const { lobby, act, room, host, guest } = setup();
    act(host, { t: "room.settings", settings: { maxPlayers: 2 } });
    guest("Gus");
    expect(lobby.table(room, null)).toMatchObject({ full: true, seat: null });
    expect(lobby.join(lobby.sessionOf("c-Paul", "Paul"), room.code)?.code).toBe("room_full");
  });
});

describe("reprendre sa place d'un autre navigateur", () => {
  const cut = () => {
    const x = setup();
    const gus = x.guest("Gus");
    const bob = x.guest("Bob");
    x.start(gus, bob);
    x.lobby.setConnected(gus, false);
    return { ...x, gus, bob };
  };
  const claimId = (r: Room) => [...r.claims.keys()][0]!;

  it("rien ne change sans l'accord de l'hôte ; avec, l'ancien cookie ne vaut plus rien", () => {
    const { lobby, act, room, host, gus, bob, audit } = cut();
    expect(lobby.claimSeat(room, "h-neuf", gus.id, "n")).toBeNull();
    expect(lobby.resume("h-neuf", "n")).toBe("unauthorized");
    expect(act(bob, { t: "room.admit", claim: claimId(room), ok: true })).toBe("not_host");
    expect(lobby.resume("h-neuf", "n")).toBe("unauthorized");
    expect(act(host, { t: "room.admit", claim: claimId(room), ok: true })).toBeNull();
    expect(lobby.resume("h-neuf", "n")).toBe(gus);
    expect(lobby.resume("h-Gus", "n")).toBe("unauthorized");
    expect(audit).toHaveBeenCalledWith(host, "room.admit", expect.stringContaining("Gus"), true);
  });

  it("refusée, la demande le dit et n'ouvre rien ; elle ne peut plus être acceptée", () => {
    const { lobby, act, room, host, gus } = cut();
    lobby.claimSeat(room, "h-neuf", gus.id, "n");
    const id = claimId(room);
    act(host, { t: "room.admit", claim: id, ok: false });
    expect(lobby.table(room, "h-neuf")).toMatchObject({ seat: null, claim: { name: "Gus", refused: true } });
    expect(act(host, { t: "room.admit", claim: id, ok: true })).toBe("move_invalid");
    expect(lobby.resume("h-neuf", "n")).toBe("unauthorized");
  });

  it("on ne demande ni la place d'un présent, ni celle d'un compte, et le retour du joueur annule la demande", () => {
    const { lobby, act, room, host, gus, bob } = cut();
    expect(lobby.claimSeat(room, "h-neuf", bob.id, "n")).toBe("seat_back");
    lobby.setConnected(host, false);
    expect(lobby.claimSeat(room, "h-neuf", host.id, "n")).toBe("seat_back");
    lobby.setConnected(host, true);
    lobby.claimSeat(room, "h-neuf", gus.id, "n");
    const id = claimId(room);
    lobby.setConnected(gus, true);
    expect(act(host, { t: "room.admit", claim: id, ok: true })).toBe("move_invalid");
    expect(lobby.resume("h-Gus", "n")).toBe(gus);
  });

  it("un invité connu revient malgré une porte fermée et un nouveau lien, sous les yeux de l'hôte qui peut l'expulser", () => {
    const { lobby, act, room, host, guest, later } = setup();
    const gus = guest("Gus");
    lobby.setConnected(gus, false);
    later(121_000);
    act(host, { t: "room.door", closed: true });
    act(host, { t: "room.relink" });
    const back = lobby.resume("h-Gus", "n") as Session;
    expect(lobby.view(room, host).players.map((p) => p.name)).toContain("Gus");
    act(host, { t: "room.kick", player: back.id });
    expect(lobby.resume("h-Gus", "n", room.salon)).toBe("kicked");
  });

  it("un nouveau lien, une page fermée ou trop de demandes les font disparaître ou les refusent", () => {
    const { lobby, act, room, host, gus, later } = cut();
    for (let k = 0; k < 5; k++) expect(lobby.claimSeat(room, `h-${k}`, gus.id, "n")).toBeNull();
    expect(lobby.claimSeat(room, "h-5", gus.id, "n")).toBe("slow_down");
    expect(lobby.claimSeat(room, "h-5", gus.id, "ailleurs")).toBeNull();
    later(31_000);
    expect(room.claims.size).toBe(0);
    lobby.claimSeat(room, "h-1", gus.id, "n");
    act(host, { t: "room.relink" });
    expect(room.claims.size).toBe(0);
    expect(lobby.resume("h-Gus", "n")).toBe(gus);
  });
});

describe("relecture indépendante", () => {
  it("1. une demande tombe dès que son auteur a une place, ou s'il est expulsé : jamais deux places, jamais d'expulsion effacée", () => {
    const { lobby, act, room, host, guest, later } = setup();
    const alba = guest("Alba");
    const bruno = guest("Bruno");
    lobby.setConnected(alba, false);
    later(121_000);
    lobby.setConnected(bruno, false);
    expect(lobby.claimSeat(room, "h-Alba", bruno.id, "n")).toBeNull();
    const id = [...room.claims.keys()][0]!;
    const back = lobby.resume("h-Alba", "n") as Session;
    lobby.setConnected(back, true);
    expect(room.claims.size).toBe(0);
    expect(act(host, { t: "room.admit", claim: id, ok: true })).toBe("move_invalid");
    // Même si une demande traînait encore.
    room.claims.set("z", { id: "z", hash: "h-Alba", seat: bruno.id, net: "n", refused: false, seenAt: 0 });
    expect(act(host, { t: "room.admit", claim: "z", ok: true })).toBe("move_invalid");
    act(host, { t: "room.kick", player: back.id });
    room.claims.set("z", { id: "z", hash: "h-Alba", seat: bruno.id, net: "n", refused: false, seenAt: 0 });
    expect(act(host, { t: "room.admit", claim: "z", ok: true })).toBe("move_invalid");
    expect(lobby.table(room, "h-Alba")).toBe("kicked");
  });

  it("une salle sauvegardée avec l'ancienne règle d'objets et les robots de TheHeist rouvre avec son lieu et ses manches ; trois minutes n'existent plus, elle prend la durée d'aujourd'hui", () => {
    const { lobby, room } = setup();
    const saved = JSON.parse(JSON.stringify(lobby.snapshot()));
    Object.assign(saved.rooms[0], { game: "theheist", settings: { maxPlayers: 4, map: "metro", rounds: 2, roundSec: 180, robots: "peu", objets: "vrai" } });
    const next = new Lobby({ roomChanged() {}, leftRoom() {}, gameChanged() {} }, { maxRooms: 3, rng: () => 0, isAdmin: () => true });
    next.restore(saved);
    expect(next.rooms.get(room.code)!.settings).toEqual({ maxPlayers: 4, map: "metro", rounds: 2, roundSec: 600 });
  });

  it("1 bis. une sauvegarde où il manque un joueur ne laisse pas de fantôme à table", () => {
    const { lobby, room, host, guest } = setup();
    const gus = guest("Gus");
    const saved = JSON.parse(JSON.stringify(lobby.snapshot()));
    saved.sessions = saved.sessions.filter((s: { id: string }) => s.id !== gus.id);
    const next = new Lobby({ roomChanged() {}, leftRoom() {}, gameChanged() {} }, { maxRooms: 3, rng: () => 0, isAdmin: () => true });
    next.restore(saved);
    expect(next.rooms.get(room.code)!.players).toEqual([host.id]);
    // Même chose si c'est sa fiche qui manque.
    const orphan = JSON.parse(JSON.stringify(lobby.snapshot()));
    orphan.rooms[0].guests = [];
    const other = new Lobby({ roomChanged() {}, leftRoom() {}, gameChanged() {} }, { maxRooms: 3, rng: () => 0, isAdmin: () => true });
    other.restore(orphan);
    expect(other.rooms.get(room.code)!.players).toEqual([host.id]);
    expect(other.sessions.has(gus.id)).toBe(false);
    // Ou si le joueur ne se sait plus dans cette salle.
    const astray = JSON.parse(JSON.stringify(lobby.snapshot()));
    astray.sessions.find((s: { id: string }) => s.id === gus.id).roomCode = null;
    const third = new Lobby({ roomChanged() {}, leftRoom() {}, gameChanged() {} }, { maxRooms: 3, rng: () => 0, isAdmin: () => true });
    third.restore(astray);
    expect(third.rooms.get(room.code)!.players).toEqual([host.id]);
  });

  it("3. une place prise sans jamais ouvrir la page est rendue en vingt secondes", () => {
    const { lobby, room, host, later } = setup();
    for (let k = 0; k < 5; k++) lobby.welcome(room, `h-${k}`, `Robot ${k}x`, "n");
    expect(lobby.table(room, null)).toMatchObject({ full: true });
    later(21_000);
    expect(room.players).toEqual([host.id]);
    expect(room.guests.size).toBe(0);
  });

  it("3 ter. une place jamais occupée reste sans délai après un redémarrage", () => {
    const { lobby, room, reborn } = setup();
    lobby.welcome(room, "h-a", "Robot", "n");
    const seat = room.players[1]!;
    expect(reborn().sessions.get(seat)!.expected).toBe(true);
  });

  it("3 bis. une place accordée laisse au nouveau navigateur le temps d'arriver", () => {
    const { lobby, act, room, host, later } = setup();
    lobby.welcome(room, "h-a", "Gus", "n");
    later(19_000);
    const seat = room.players[1]!;
    lobby.claimSeat(room, "h-b", seat, "n");
    act(host, { t: "room.admit", claim: [...room.claims.keys()][0]!, ok: true });
    later(5_000);
    expect((lobby.resume("h-b", "n") as Session).id).toBe(seat);
  });

  it("5. un compte ordinaire n'entre pas avec le code court", () => {
    const { act, account, room } = setup();
    expect(act(account("Paul"), { t: "room.join", code: room.code })).toBe("not_admin");
  });

  it("7. une file de demandes pleine cède une place à une nouvelle adresse", () => {
    const { lobby, room, guest } = setup();
    const gus = guest("Gus");
    lobby.setConnected(gus, false);
    for (let k = 0; k < 12; k++) expect(lobby.claimSeat(room, `h-${k}`, gus.id, `n${k % 3}`)).toBeNull();
    expect(lobby.claimSeat(room, "h-vrai", gus.id, "ailleurs")).toBeNull();
    expect(room.claims.size).toBe(12);
  });

  it("8. un compte créé sous le pseudo d'un invité le garde, l'invité reçoit un numéro", () => {
    const { lobby, guest } = setup();
    const z = guest("Zelda");
    lobby.yieldName("zelda");
    expect(z.name).toBe("Zelda 2");
  });
});

describe("expulser et fermer", () => {
  it("un expulsé ne revient pas avec le même cookie, redémarrage compris, et ne peut rien demander", () => {
    const { lobby, act, room, host, guest, out, reborn } = setup();
    const gus = guest("Gus");
    expect(act(host, { t: "room.kick", player: gus.id })).toBeNull();
    expect(out).toHaveBeenCalledWith(gus.id, "kicked");
    expect(lobby.table(room, "h-Gus")).toBe("kicked");
    expect(lobby.resume("h-Gus", "n", room.salon)).toBe("kicked");
    expect(lobby.resume("h-Gus", "n")).toBe("unauthorized");
    expect(reborn().table(room, "h-Gus")).toBe("kicked");
    expect(act(host, { t: "room.kick", player: host.id })).toBe("move_invalid");
  });

  it("fermer la salle fait sortir tout le monde et tue lien et cookies", () => {
    const { lobby, act, room, host, guest, start, out } = setup();
    const gus = guest("Gus");
    start(gus);
    expect(act(host, { t: "room.close" })).toBeNull();
    expect(out).toHaveBeenCalledWith(gus.id, "room_closed");
    expect(lobby.roomBySalon(room.salon)).toBeUndefined();
    expect(lobby.knowsGuest("h-Gus")).toBe(false);
    expect(lobby.sessions.has(gus.id)).toBe(false);
    expect(host.roomCode).toBeNull();
  });
});

describe("l'hôte est toujours un administrateur", () => {
  it("absent, il garde le rôle s'il n'y a que des invités ; la partie continue", () => {
    const { lobby, act, room, host, guest, start, later } = setup();
    const [gus, bob] = [guest("Gus"), guest("Bob")];
    start(gus, bob);
    lobby.setConnected(host, false);
    later(3600_000);
    expect(room.hostId).toBe(host.id);
    const seq = room.seq;
    for (let k = 0; k < 400; k++) (later(1000), lobby.tickGames());
    expect(room.seq).toBeGreaterThan(seq);
    expect(room.paused).toBe(false);
    act(gus, { t: "room.leave" });
    expect(hostName(lobby, room)).toBe("Ana");
  });

  it("prêté à un autre administrateur présent, il lui revient à son retour", () => {
    const { lobby, act, account, room, host, guest, later } = setup();
    guest("Gus");
    const bea = account("Bea");
    act(bea, { t: "room.join", code: room.code });
    lobby.setConnected(host, false);
    later(60_000);
    expect(hostName(lobby, room)).toBe("Ana");
    later(61_000);
    expect(hostName(lobby, room)).toBe("Bea");
    act(lobby.sessionOf("c-Ana", "Ana"), { t: "room.join", code: room.code });
    expect(hostName(lobby, room)).toBe("Ana");
  });

  it("parti pour de bon, la salle attend ; le premier administrateur qui arrive la mène, même pleine ou en partie", () => {
    const { lobby, act, account, room, host, guest, start } = setup();
    act(host, { t: "room.settings", settings: { maxPlayers: 3 } });
    const [gus, bob] = [guest("Gus"), guest("Bob")];
    start(gus, bob);
    act(host, { t: "room.pause", paused: true });
    act(host, { t: "room.leave" });
    expect(room.hostId).toBe("");
    expect(room.phase).toBe("playing");
    guest("Cy");
    const paul = account("Paul");
    expect(lobby.join(paul, room.code)?.code).toBe("room_full");
    const bea = account("Bea");
    expect(act(bea, { t: "room.join", code: room.code })).toBeNull();
    expect(hostName(lobby, room)).toBe("Bea");
    expect(act(bea, { t: "room.pause", paused: false })).toBeNull();
    expect(act(bea, { t: "room.end" })).toBeNull();
    expect(room.players).toHaveLength(3);
    expect([...room.waiting]).toEqual([bea.id]);
  });

  it("une salle ouverte par un compte ordinaire avant cette règle reste à lui jusqu'au bout, elle seule", () => {
    const { lobby, room, host, guest, start } = setup();
    start(guest("Gus"));
    const saved = JSON.parse(JSON.stringify(lobby.snapshot()));
    // Comme l'écrivait la version d'avant, l'hôte n'étant pas administrateur.
    saved.sessions = saved.sessions.map(({ guest: _, ...s }: { guest: unknown; id: string; name: string; account: string | null }) => (s.id === host.id ? { ...s, name: "Vieux", account: "c-Vieux" } : { ...s, account: "c-Gus" }));
    for (const r of saved.rooms) for (const k of ["owner", "elder", "waiting", "closed", "guests"]) delete r[k];
    const next = new Lobby({ roomChanged() {}, leftRoom() {}, gameChanged() {} }, { maxRooms: 3, rng: () => 0, isAdmin: () => false });
    next.restore(saved);
    const old = next.sessionOf("c-Vieux", "Vieux");
    next.setConnected(old, true);
    const r = next.rooms.get(room.code)!;
    let id = 100;
    const go = (a: ActionInput) => next.apply(old, { ...a, id: ++id } as Action)?.code ?? null;
    expect(go({ t: "room.pause", paused: false })).toBeNull();
    expect(go({ t: "room.end" })).toBeNull();
    expect(go({ t: "room.game", game: "thestick" })).toBeNull();
    expect(r.hostId).toBe(old.id);
    expect(go({ t: "admin.list" })).toBe("not_admin");
    expect(go({ t: "room.close" })).toBeNull();
    expect(go({ t: "room.create", game: "monoflop" })).toBe("not_admin");
  });
});
