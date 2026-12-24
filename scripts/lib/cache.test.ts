import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { sweep } from "./cache.ts";

const dir = mkdtempSync(join(tmpdir(), "tripot-cache-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
/** Un outil qui prend son cache, y écrit, puis attend ou plante. */
const tool = (end: string): string => `import { mkdirSync } from "node:fs"; import { viteCache } from ${JSON.stringify(resolve("scripts/lib/cache.ts"))}; const d = viteCache("essai"); mkdirSync(d, { recursive: true }); console.log(d); ${end}`;

describe("le cache des outils", () => {
  it("s'efface à la fin, et après une erreur", () => {
    for (const end of ["", "throw new Error('raté')"]) {
      const out = spawnSync(process.execPath, ["--import", "tsx", "-e", tool(end)], { encoding: "utf8" });
      const at = out.stdout.trim().split("\n")[0]!;
      expect(at).toContain("e2e-out");
      expect(existsSync(at)).toBe(false);
    }
  }, 30_000);

  it("s'efface après une interruption", async () => {
    const p = spawn(process.execPath, ["--import", "tsx", "-e", tool("setInterval(() => {}, 1000)")]);
    const at = await new Promise<string>((ok) => p.stdout.once("data", (d: Buffer) => ok(String(d).trim())));
    expect(existsSync(at)).toBe(true);
    p.kill("SIGTERM");
    await new Promise((ok) => p.once("exit", ok));
    expect(existsSync(at)).toBe(false);
  }, 30_000);

  it("le lancement suivant efface ce qu'un arrêt brutal a laissé, jamais le cache d'un outil qui tourne", () => {
    const dead = spawnSync(process.execPath, ["-e", ""]).pid;
    for (const pid of [dead, process.pid]) mkdirSync(join(dir, `x-${pid}`));
    mkdirSync(join(dir, "sans-numero"));
    sweep(dir);
    expect([dead, process.pid].map((pid) => existsSync(join(dir, `x-${pid}`)))).toEqual([false, true]);
    expect(existsSync(join(dir, "sans-numero"))).toBe(true);
  });
});
