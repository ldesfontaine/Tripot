import { EventEmitter } from "node:events";
import type { Socket } from "node:net";
import { describe, expect, it } from "vitest";
import { createJournal, quote } from "./journal.js";
import { SocketGuard } from "./sockets.js";

let port = 1;
class Fake extends EventEmitter {
  destroyed = false;
  remotePort = port++;
  constructor(readonly remoteAddress: string) {
    super();
  }
  destroy() {
    this.destroyed = true;
    this.emit("close");
  }
}
const plug = (ip: string) => new Fake(ip) as unknown as Socket & Fake;

describe("prises réseau", () => {
  const guard = (now = () => 0) => new SocketGuard({ total: 10, perSource: 6 }, (ip) => ip === "10.0.0.9", now);
  const fill = (g: SocketGuard, ip: string, n: number, state?: "busy" | "idle" | "ws") =>
    Array.from({ length: n }, () => {
      const s = plug(ip);
      g.add(s);
      if (state) g.mark(s, state);
      return s;
    });
  const alive = (l: Fake[]) => l.map((s) => !s.destroyed);

  it("au-delà de la part d'une adresse, ses prises muettes les plus anciennes s'en vont, sans toucher aux autres", () => {
    const g = guard();
    const friend = fill(g, "10.0.0.1", 3);
    expect(alive(fill(g, "10.0.0.2", 8))).toEqual([false, false, true, true, true, true, true, true]);
    expect(alive(friend)).toEqual([true, true, true]);
    expect(g.size).toBe(9);
  });

  it("quand tout est plein, l'adresse la plus gourmande perd une prise au repos, jamais un WebSocket", () => {
    const g = guard();
    const ws = fill(g, "10.0.0.2", 4, "ws");
    const idle = fill(g, "10.0.0.2", 2, "idle");
    fill(g, "10.0.0.1", 4, "busy");
    const late = plug("10.0.0.3");
    g.add(late);
    expect(late.destroyed).toBe(false);
    expect(alive(idle)).toEqual([false, true]);
    expect(alive(ws)).toEqual([true, true, true, true]);
    expect(g.size).toBe(10);
  });

  it("une adresse qui n'a que des WebSocket est refusée au-delà de sa part, un proxy déclaré non", () => {
    const g = guard();
    fill(g, "10.0.0.2", 6, "ws");
    expect(alive(fill(g, "10.0.0.2", 1))).toEqual([false]);
    const p = new SocketGuard({ total: 100, perSource: 6 }, (ip) => ip === "10.0.0.9");
    expect(alive(fill(p, "10.0.0.9", 50)).every(Boolean)).toBe(true);
  });

  it("ferme une prise muette au bout de dix secondes, et oublie celles qui partent", () => {
    let t = 0;
    const g = guard(() => t);
    const [mute] = fill(g, "10.0.0.1", 1);
    const [used] = fill(g, "10.0.0.1", 1, "idle");
    t = 10_001;
    g.sweep();
    expect([mute!.destroyed, used!.destroyed]).toEqual([true, false]);
    used!.destroy();
    expect(g.size).toBe(0);
  });
});

describe("journal", () => {
  it("borne les lignes, par source et au total, et résume ce qui a été tu", () => {
    let t = 0;
    const out: string[] = [];
    const j = createJournal((l) => out.push(l), () => t);
    for (let k = 0; k < 1000; k++) j.noisy("10.0.0.2", `refus ${k}`);
    expect(out).toHaveLength(10);
    for (let k = 0; k < 1000; k++) j.noisy(`10.0.1.${k}`, "refus");
    expect(out).toHaveLength(60);
    j.sweep();
    expect(out.at(-1)).toMatch(/^1940 ligne/);
    j.say("x".repeat(9000));
    expect(out.at(-1)!.length).toBe(501);
    for (let k = 0; k < 100; k++) j.trouble("disque", new Error("plein"));
    expect(out.filter((l) => l.startsWith("ERREUR disque"))).toHaveLength(1);
    t = 61_000;
    j.trouble("disque", new Error("plein"));
    expect(out.filter((l) => l.startsWith("ERREUR disque"))).toHaveLength(2);
  });

  it("cite un en-tête sans le recopier en entier ni ses caractères de contrôle", () => {
    expect(quote("a".repeat(500))).toHaveLength(101);
    expect(quote("a\u001b[31m\nb\u202e")).toBe("a·[31m·b·");
    expect(quote(undefined)).toBe("undefined");
  });
});
