import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { report, serverVerdict, type Sample, type ServerSample } from "./verdict.js";

const GAMES = ["MonoFlop", "Jour de paie", "TheStick"];
const sample = (k: number, o: Partial<Sample> = {}): Sample => ({ game: GAMES[k % 3]!, round: k + 1, realMin: k * 2, virtualH: k / 30, heapMo: 10, nodes: 340, listeners: 70, timers: 2, rafs: 0, contexts: 1, geometries: 80, textures: 40, calls: 200, triangles: 1e5, cpuMs: 1, serverMo: 100, stateKo: 10, ...o });
const run = { began: new Date("2026-12-22T01:00:00Z"), hours: 3, real: true };
const at = new Date("2026-12-22T04:02:00Z");
const first = (s: Sample[], end?: { at: Date; error?: unknown }) => {
  const r = report(s, { ...run, ...(end ? { end } : {}) });
  return { ok: r.ok, head: r.text.split("\n")[0]! };
};

describe("relevé d'endurance", () => {
  const steady = Array.from({ length: 15 }, (_, k) => sample(k));

  it("distingue en cours, terminé et planté", () => {
    expect(first([]).head).toMatch(/^En cours, .*fin prévue vers 2026-12-22 04:00 UTC/);
    expect(first(steady, { at })).toMatchObject({ ok: true, head: expect.stringMatching(/^Terminé le 2026-12-22 04:02 UTC.*stable\.$/) });
    expect(first(steady.map((s, k) => ({ ...s, heapMo: 10 + k })), { at })).toMatchObject({ ok: false, head: expect.stringMatching(/^Terminé .*une valeur monte/) });
    expect(first(steady.slice(0, 3), { at })).toMatchObject({ ok: false, head: expect.stringMatching(/^Terminé .*trop court/) });
    // Quatre jeux : douze parties ne mettent plus chaque jeu dans chaque quart.
    const four = Array.from({ length: 12 }, (_, k) => sample(k, k % 4 === 3 ? { game: "Shell Heist" } : {}));
    expect(first(four, { at }).head).toMatch(/trop court.*16 parties/);
    const crash = report(steady, { ...run, end: { at, error: new TypeError("reading 'k'") } });
    expect(crash.ok).toBe(false);
    expect(crash.text).toMatch(/^Planté le 2026-12-22 04:02 UTC, .*après 15 parties[^]*TypeError: reading 'k'/);
    // Même quand la panne n'a pas laissé de cause.
    expect(first(steady, { at, error: undefined }).head).toMatch(/^Planté/);
  });

  it("dit si la mémoire du serveur plafonne, et sépare le tas du total", () => {
    const line = (min: number, rss: number, afterGc: number | null): ServerSample => ({ min, rss, own: rss - 50, mapped: 50, heap: 20, heapTotal: 40, external: 3, afterGc, majors: Math.floor(min / 10) });
    const run6h = (rss: (h: number) => number, heap: (h: number) => number | null) => serverVerdict(Array.from({ length: 360 }, (_, k) => line(k + 1, rss((k + 1) / 60), heap((k + 1) / 60))));
    // Mise en route qui s'éteint : + 30 Mo la première heure, puis presque plus rien.
    const settled = run6h((h) => 80 + 35 * (1 - Math.exp(-h)), (h) => 12 + 2 * (1 - Math.exp(-h)));
    expect(settled).toMatch(/Mémoire totale : plafonne[^]*propre au serveur : plafonne[^]*Tas après nettoyage : plafonne/);
    expect(settled).toMatch(/\| 0 à 30 min \|[^]*\| 330 à 360 min \|/);
    // Fuite lente mais constante, dans le tas ou seulement en dehors.
    expect(run6h((h) => 100 + 2 * h, (h) => 12 + 2 * h)).toMatch(/totale : MONTE ENCORE \(\+2,00[^]*nettoyage : MONTE ENCORE/);
    expect(run6h((h) => 100 + 2 * h, () => 12)).toMatch(/totale : MONTE ENCORE[^]*nettoyage : plafonne/);
    expect(run6h(() => 100, () => null)).toMatch(/pas assez de nettoyages/);
    expect(serverVerdict([line(1, 80, null), line(30, 90, 12)])).toMatch(/trop tôt/);
    expect(serverVerdict([])).toBe("");
  });

  it("un processus tué net ne laisse pas un relevé « En cours »", () => {
    const dir = mkdtempSync(join(tmpdir(), "tripot-releve-"));
    const file = join(dir, "r.md");
    const close = (text: string) => {
      writeFileSync(file, text);
      execFileSync("scripts/soak/closing.sh", [file], { env: { ...process.env, SERVICE_RESULT: "oom-kill", EXIT_STATUS: "KILL" } });
      return readFileSync(file, "utf8");
    };
    expect(close(report(steady, run).text)).toMatch(/^Planté le .*\(oom-kill, KILL\)[^]*15 parties/);
    const done = report(steady, { ...run, end: { at } }).text;
    expect(close(done)).toBe(done);
    rmSync(dir, { recursive: true });
  });
});
