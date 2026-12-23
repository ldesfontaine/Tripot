import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* scripts/docker-run.sh avec un faux `docker` qui note ses appels : quels signaux du terminal arrêtent le serveur ? */

const script = fileURLToPath(new URL("docker-run.sh", import.meta.url));
const FAKE = `#!/bin/sh
echo "$*" >> "$APPELS"
case "$1 $2" in
  "container inspect") exit 1 ;;
  "logs -f") while [ ! -e "$APPELS.fin" ]; do sleep 0.05; done ;;
  "stop "*) touch "$APPELS.fin" ;;
esac
`;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tripot-docker-"));
  writeFileSync(join(dir, "docker"), FAKE, { mode: 0o755 });
});
afterEach(() => {
  writeFileSync(join(dir, "appels.fin"), "");
  rmSync(dir, { recursive: true, force: true });
});

const calls = () => readFileSync(join(dir, "appels"), "utf8").trim().split("\n");

/** Lance le script, lui envoie `signal` comme le ferait le terminal (à tout le groupe), rend ses appels. */
async function run(signal: NodeJS.Signals): Promise<string[]> {
  const p = spawn(script, { detached: true, stdio: "ignore", env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, APPELS: join(dir, "appels") } });
  const ended = new Promise((r) => p.on("close", r));
  await vi.waitFor(() => expect(calls().some((c) => c.startsWith("logs"))).toBe(true), { timeout: 5_000 });
  process.kill(-p.pid!, signal);
  await ended;
  return calls();
}

describe("docker-run.sh", () => {
  it("lance le conteneur détaché : aucun signal du terminal ne lui parvient", async () => {
    const seen = await run("SIGHUP");
    expect(seen.find((c) => c.startsWith("run"))).toMatch(/^run -d --restart unless-stopped /);
    expect(seen.some((c) => c.startsWith("stop"))).toBe(false);
  });

  it.each(["SIGINT", "SIGTERM"] as const)("%s arrête le serveur proprement", async (signal) => {
    expect((await run(signal)).filter((c) => c.startsWith("stop"))).toEqual(["stop tripot-8790"]);
  });
});
