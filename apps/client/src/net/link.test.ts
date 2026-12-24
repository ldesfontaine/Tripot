import { describe, expect, it } from "vitest";
import { LOST_MS, Link, PROBE_FAST_MS, SIGN_MS, type Health } from "./link.js";

/** Un lien d'aller-retour `rtt`, coupé de `from` à `to`, dans un sens ou les deux. Rend l'heure de chaque changement de santé. */
function run(o: { rtt: number; from: number; to: number; way: "up" | "down" | "both"; busy: boolean; every: number; jitter?: number; stream?: boolean }) {
  const link = new Link(0, () => o.busy);
  const inbox: { at: number; key: string | null }[] = [];
  const cross = (at: number, way: "up" | "down") => (o.way !== "both" && o.way !== way ? at : at >= o.from && at < o.to ? o.to : at);
  const turns: { at: number; health: Health }[] = [];
  let last = 0;
  let waves = 0;
  const post = (at: number, key: string | null) => {
    last = Math.max(last, at);
    inbox.push({ at: last, key });
  };
  for (let now = 0; now < 12_000; now += 10) {
    const shake = (o.jitter ?? 0) * Math.sin(now * 7.3);
    if (now % o.every === 0 && !link.clogged) {
      link.sent(`p${now}`, now);
      post(cross(cross(now + o.rtt / 2, "up") + o.rtt / 2 + shake, "down"), `p${now}`);
      waves++;
    }
    if (o.stream && now % 50 === 0) post(cross(now + o.rtt / 2 + shake, "down"), null);
    inbox.sort((a, b) => a.at - b.at);
    while (inbox[0] && inbox[0].at <= now) {
      const m = inbox.shift()!;
      link.heard(now);
      if (m.key) link.answered(m.key, now);
    }
    const health = link.health(now);
    if (turns.at(-1)?.health !== health) turns.push({ at: now, health });
  }
  return { turns, waves };
}

describe("santé du lien", () => {
  for (const rtt of [40, 150, 300])
    it.each(["both", "down", "up"] as const)(`à ${rtt} ms, partie temps réel, sens coupé : %s : signe vers 0,4 s, message vers 1 s`, (way) => {
      const { turns } = run({ rtt, from: 5000, to: 8000, way, busy: true, stream: true, every: PROBE_FAST_MS });
      expect(turns.map((t) => t.health)).toEqual(["bon", "retard", "coupé", "bon"]);
      // Une montée coupée ne se devine qu'à la première sonde sans réponse.
      const slack = PROBE_FAST_MS + 60;
      expect(turns[1]!.at - 5000).toBeGreaterThanOrEqual(SIGN_MS - rtt / 2 - 60);
      expect(turns[1]!.at - 5000).toBeLessThan(SIGN_MS + slack + rtt / 2);
      expect(turns[2]!.at - turns[1]!.at).toBeGreaterThanOrEqual(LOST_MS - SIGN_MS - 60);
      expect(turns[2]!.at - 5000).toBeLessThan(LOST_MS + slack + rtt / 2);
      expect(turns[3]!.at).toBeLessThan(8000 + rtt + 60);
    });

  it.each([true, false])("aucune fausse alerte avec 60 ms de gigue (temps réel : %s)", (busy) => {
    expect(run({ rtt: 300, from: 0, to: 0, way: "both", busy, stream: busy, every: busy ? PROBE_FAST_MS : 2000, jitter: 60 }).turns).toEqual([{ at: 0, health: "bon" }]);
  });

  it("la partie finie, le flux s'arrête : les sondes suffisent à rassurer", () => {
    expect(run({ rtt: 300, from: 0, to: 0, way: "both", busy: true, stream: false, every: PROBE_FAST_MS }).turns.slice(1)).toEqual([]);
  });

  it("au calme, une action sans réponse prévient aussi", () => {
    const link = new Link(0, () => false);
    link.sent("p1", 0);
    link.answered("p1", 200);
    expect(link.health(60_000)).toBe("bon");
    link.sent("a7", 60_000);
    expect(link.health(60_500)).toBe("bon");
    expect(link.health(60_700)).toBe("retard");
    expect(link.health(61_300)).toBe("coupé");
    link.answered("a7", 61_400);
    expect(link.health(61_400)).toBe("bon");
  });

  it("n'empile pas les sondes pendant une longue panne", () => {
    expect(run({ rtt: 200, from: 1000, to: 11_000, way: "both", busy: true, every: PROBE_FAST_MS }).waves).toBeLessThan(20);
  });
});
