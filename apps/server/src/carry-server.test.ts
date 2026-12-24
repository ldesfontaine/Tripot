import { deflateSync } from "node:zlib";
import { splitCopy } from "@tripot/shared/carry";
import { afterEach, describe, expect, it } from "vitest";
import { Peer, bench, member, online, openRoom, type Bench } from "./test-kit.js";

/* Les mêmes règles que carry.test.ts, à travers un vrai serveur et de vrais WebSocket. */

let b: Bench;
afterEach(() => b.close());

const seatOf = async (p: Peer, name: string) => (await p.next("room", (m) => !!m.room?.players.some((x) => x.name === name))).room!;

describe("partie portée par un joueur, à travers le serveur", () => {
  it("éteinte par défaut : la salle n'en dit rien, et l'administration l'allume, ce qui s'inscrit au journal", async () => {
    b = await bench();
    const { host, room } = await openRoom(b, "Ana", "thestick");
    expect(room.carry).toBeNull();
    host.send({ t: "admin.list", id: 2 });
    expect((await host.next("admin")).data.site).toEqual({ carry: false, relay: false });
    host.send({ t: "admin.site", id: 3, carry: true });
    expect((await host.next("room", (m) => !!m.room?.carry)).room!.carry).toMatchObject({ by: "", asked: false });
    const { data } = await host.next("admin", (m) => m.data.site.carry);
    expect(data.audit[0]).toMatchObject({ action: "admin.site", target: "hébergement par un joueur : permis", ok: true });
  });

  it("un compte ordinaire n'allume rien et ne choisit rien", async () => {
    b = await bench();
    const { room } = await openRoom(b, "Ana", "thestick");
    const v = member(b, "Bob");
    const bob = await online(v);
    bob.send({ t: "admin.site", id: 1, carry: true });
    expect(await bob.next("ack")).toMatchObject({ ok: false, code: "not_admin" });
    bob.ws.close();
    const again = new Peer(v);
    await again.hello({ salon: room.salon });
    await seatOf(again, "Bob");
    again.send({ t: "room.carrier", id: 2, who: "" });
    expect(await again.next("ack")).toMatchObject({ ok: false, code: "not_host" });
  });

  it("accord, liaison, départ : la copie part au seul porteur, et ses images ne passent plus par le serveur", async () => {
    b = await bench({ TRIPOT_STUN: "stun:exemple.invalid" });
    const { host, room } = await openRoom(b, "Ana", "thestick");
    const bob = new Peer(member(b, "Bob"));
    await bob.hello({ salon: room.salon, client: "onglet-de-test-0002" });
    const { players } = await seatOf(host, "Bob");
    const [ana, him] = players.map((p) => p.id) as [string, string];
    let [h, g] = [1, 0];
    host.send({ t: "admin.site", id: ++h, carry: true });
    host.send({ t: "room.carrier", id: ++h, who: him });
    await bob.next("room", (m) => !!m.room?.carry?.asked);
    host.send({ t: "room.link", id: ++h, link: true, carry: false });
    bob.send({ t: "room.link", id: ++g, link: true, carry: true });
    expect((await bob.next("ice")).servers).toEqual([{ urls: ["stun:exemple.invalid"] }]);
    host.send({ t: "signal", to: him, gen: 5, offer: "v=0" });
    expect(await bob.next("signal")).toEqual({ t: "signal", from: ana, gen: 5, offer: "v=0" });
    host.send({ t: "links", term: 0, quiet: 0, to: [[him, 12]] });
    bob.send({ t: "links", term: 0, quiet: 0, to: [[ana, 12]] });
    await host.next("room", (m) => m.room?.carry?.chosen === him);
    bob.send({ t: "room.ready", id: ++g, ready: true });
    await host.next("room", (m) => !!m.room?.players[1]?.ready);
    let images = 0;
    host.ws.on("message", (_, bin) => bin && images++);
    host.send({ t: "room.start", id: ++h });
    const { carry } = (await host.next("room", (m) => m.room?.carry?.by === him)).room!;
    expect(carry).toMatchObject({ term: 1, hands: ["Bob"], seats: [{ id: ana, name: "Ana" }, { id: him, name: "Bob" }] });
    expect(await bob.next("carry")).toMatchObject({ term: 1, from: "" });
    expect(host.inbox.some((m) => m.t === "carry")).toBe(false);
    const was = images;
    await new Promise((r) => setTimeout(r, 300));
    expect(images - was).toBeLessThan(2);
    // Le porteur n'a pas un droit de plus, et une copie illisible n'arrête que la partie.
    bob.send({ t: "room.end", id: ++g });
    expect(await bob.next("ack", (m) => m.id === g)).toMatchObject({ ok: false, code: "not_host" });
    for (const over of [false, true]) for (const part of splitCopy(deflateSync(`{"fin":${over}}`), { term: 1, final: false, over })) bob.ws.send(part);
    const end = (await host.next("room", (m) => m.room?.carry?.by === "" && m.room.chat.length > 0)).room!;
    expect(end.phase).toBe("playing");
    expect(end.players).toHaveLength(2);
    expect(end.chat[0]).toMatchObject({ from: "", name: "Tripot" });
    // En retard, ses copies ne sont pas des fautes : il reste à table.
    for (let k = 0; k < 20; k++) for (const part of splitCopy(deflateSync("{}"), { term: 1, final: false, over: false })) bob.ws.send(part);
    bob.send({ t: "ping", n: 77 });
    expect(await bob.next("pong")).toMatchObject({ n: 77 });
    expect(bob.inbox.some((m) => m.t === "error" && m.code !== "not_host")).toBe(false);
  });
});
