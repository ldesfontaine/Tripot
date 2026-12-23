import { PROTOCOL_VERSION, getGame } from "@tripot/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Peer, bench, member, online, openRoom, type Bench } from "./test-kit.js";

/* Une exception en traitant ce qu'une page envoie : cette page est coupée, le reste continue. */

let b: Bench;
beforeEach(async () => {
  b = await bench();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await b.close();
});

const boom = (): never => {
  throw new TypeError("secret d'Ana : mot de passe reçu");
};
const errors = () => b.logs.filter((l) => l.startsWith("ERREUR"));

/** Le serveur répond toujours, à la salle d'à côté comme à un nouveau venu. */
async function stillServes(host: Peer): Promise<void> {
  host.send({ t: "ping", n: 7 });
  expect(await host.next("pong", (m) => m.n === 7)).toBeTruthy();
  const late = await online(member(b, "Cléo"));
  expect(late.ws.readyState).toBe(late.ws.OPEN);
}

describe("panne pendant une réception", () => {
  it("à la présentation : seule la page fautive tombe, une ligne sans le message de l'erreur", async () => {
    const { host } = await openRoom(b, "Bob");
    const spy = vi.spyOn(b.server.lobby, "mayMove").mockImplementation(boom);
    for (let k = 0; k < 4; k++) {
      const p = new Peer(member(b, "Ana"));
      await p.open();
      p.send({ t: "hello", v: PROTOCOL_VERSION, client: "onglet-de-test-0001" });
      await p.closed;
    }
    spy.mockRestore();
    await stillServes(host);
    expect(errors()).toHaveLength(1);
    expect(errors()[0]).toMatch(/^ERREUR réception d'un message : TypeError\n\s+at /);
    expect(b.logs.join("\n")).not.toContain("secret");
  });

  it("à la présentation, puis encore en fermant : le serveur reste debout", async () => {
    const { host } = await openRoom(b, "Bob");
    const real = b.server.lobby.setConnected.bind(b.server.lobby);
    const spy = vi.spyOn(b.server.lobby, "setConnected").mockImplementation((s, on) => (s.name === "Ana" ? boom() : real(s, on)));
    const p = new Peer(member(b, "Ana"));
    await p.open();
    p.send({ t: "hello", v: PROTOCOL_VERSION, client: "onglet-de-test-0001" });
    await p.closed;
    await vi.waitFor(() => expect(errors().some((l) => l.startsWith("ERREUR départ d'une page"))).toBe(true));
    spy.mockRestore();
    await stillServes(host);
  });

  it("sur un paquet binaire : la page fautive tombe, la partie des autres continue", async () => {
    const { host, room } = await openRoom(b, "Bob", "thestick");
    const ana = new Peer(member(b, "Ana"));
    await ana.hello({ salon: room.salon });
    await ana.next("room", (m) => m.room !== null);
    ana.send({ t: "room.ready", id: 1, ready: true });
    await ana.next("ack");
    host.send({ t: "room.start", id: 2 });
    expect(await host.next("ack", (m) => m.id === 2)).toMatchObject({ ok: true });
    const input = vi.spyOn(getGame("thestick").realtime!, "input").mockImplementationOnce(boom);
    ana.ws.send(Buffer.from([1, 2, 3]));
    await ana.closed;
    expect(input).toHaveBeenCalledOnce();
    await stillServes(host);
    expect(b.server.lobby.rooms.get(room.code)!.phase).toBe("playing");
    expect(errors()).toHaveLength(1);
    expect(errors()[0]).toMatch(/^ERREUR réception binaire : TypeError\n/);
    expect(b.logs.join("\n")).not.toContain("secret");
  });
});
