import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { report, type Sample } from "./verdict.js";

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
    const crash = report(steady, { ...run, end: { at, error: new TypeError("reading 'k'") } });
    expect(crash.ok).toBe(false);
    expect(crash.text).toMatch(/^Planté le 2026-12-22 04:02 UTC, .*après 15 parties[^]*TypeError: reading 'k'/);
    // Même quand la panne n'a pas laissé de cause.
    expect(first(steady, { at, error: undefined }).head).toMatch(/^Planté/);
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
