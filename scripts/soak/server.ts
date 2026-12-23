#!/usr/bin/env tsx
/*
 * Endurance du serveur seul, dans l'image de production et sous limite mémoire : cinq salles de
 * trois robots enchaînent les parties sans temps mort, le conteneur est mesuré toutes les 10 s.
 *   pnpm soak:server --minutes=10 [--memory=160m] [--image=tripot:local]
 * La limite reste à 160 Mo, plus serrée que les 384 Mo de docker-run.sh : le banc cherche une mémoire qui
 * grossit en jouant. La marge de production sert aux rafales de connexions, qu'il ne simule pas.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import type { GameId } from "../../packages/shared/src/index.ts";
import { BotClient } from "../lib/bot-client.ts";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const minutes = Number(arg("minutes", "10"));
const memory = arg("memory", "160m");
const IMAGE = arg("image", "tripot:local");
const PORT = 8797;
const NAME = "tripot-endurance";
/** Un coup toutes les 80 ms : juste sous la limite de débit du serveur, bien plus vite que des humains. */
const THINK = 80;
const docker = (...a: string[]) => execFileSync("docker", a, { encoding: "utf8" }).trim();

docker("build", "--pull", "-q", "-t", IMAGE, ".");
docker("run", "-d", "--rm", "--name", NAME, "--init", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--memory", memory, "--memory-swap", memory, "--pids-limit", "64", "--tmpfs", "/data:uid=65532,gid=65532", "-p", `127.0.0.1:${PORT}:8787`, "-e", `TRIPOT_PUBLIC_URL=http://127.0.0.1:${PORT}`, IMAGE);

const rows: { min: number; mo: number; cpu: string }[] = [];
const totals = { games: 0, moves: 0, byGame: {} as Record<string, number> };
let stop = false;
try {
  let link = "";
  for (let k = 0; k < 40 && !link; k++) {
    await new Promise((r) => setTimeout(r, 250));
    const logs = docker("logs", NAME);
    if (logs.includes("écoute")) link = /(http:\S+#invite=[\w-]+)/.exec(logs)?.[1] ?? "";
  }
  if (!link) throw new Error("le conteneur n'a pas démarré");

  // L'hôte crée son compte avec le lien affiché, puis invite les autres depuis l'administration.
  const boss = await BotClient.join(link, "Patronne", Infinity);
  const doors: string[] = [];
  for (let k = 0; k < 15; k++) doors.push(await boss.invite(`Robot ${k}`, k % 3 === 0));
  boss.close();

  const table = async (k: number, games: GameId[]) => {
    const [first, ...rest] = doors.slice((k - 1) * 3, k * 3) as [string, string, string];
    const host = await BotClient.join(first, `Hote ${k}`, THINK);
    await host.act({ t: "room.create", game: games[0]! });
    await host.until(() => host.room !== null);
    const salon = `http://127.0.0.1:${PORT}/#salon=${host.room!.salon}`;
    const guests = [await BotClient.join(rest[0]!, `Bob ${k}`, THINK, salon), await BotClient.join(rest[1]!, `Cleo ${k}`, THINK, salon)];
    const all = [host, ...guests];
    for (let g = 0; !stop; g++) {
      const game = games[g % games.length]!;
      await host.act({ t: "room.game", game });
      if (game === "monoflop") await host.act({ t: "room.settings", settings: { maxRounds: 25 } });
      if (game === "theheist") await host.act({ t: "room.settings", settings: { rounds: 2, roundSec: 60 } });
      if (game === "thestick") await host.act({ t: "room.settings", settings: { roundSec: 60 } });
      await host.until(() => host.room!.game === game && host.room!.players.length === 3 && host.room!.players.every((p) => p.host || p.ready));
      const refusal = await host.act({ t: "room.start" });
      if (refusal) throw new Error(`${game} refuse de démarrer : ${refusal}`);
      await host.until(() => host.over || stop, 900_000);
      if (stop) break;
      totals.games++;
      totals.byGame[game] = (totals.byGame[game] ?? 0) + 1;
      await host.act({ t: "room.end" });
      await host.until(() => host.room!.phase === "lobby");
    }
    totals.moves += all.reduce((a, b) => a + b.moves, 0);
    for (const b of all) b.close();
  };
  const started = Date.now();
  const tables = [table(1, ["monoflop", "jour-de-paie"]), table(2, ["jour-de-paie", "monoflop"]), table(3, ["jour-de-paie"]), table(4, ["thestick"]), table(5, ["theheist"])];
  const failure = Promise.all(tables).then(() => null, (e: Error) => e);
  while (Date.now() - started < minutes * 60_000) {
    const early = await Promise.race([failure, new Promise<undefined>((r) => setTimeout(() => r(undefined), 10_000))]);
    if (early !== undefined) throw early ?? new Error("les tables se sont arrêtées");
    const [mem, cpu] = docker("stats", "--no-stream", "--format", "{{.MemUsage}}|{{.CPUPerc}}", NAME).split("|") as [string, string];
    rows.push({ min: (Date.now() - started) / 60_000, mo: parseFloat(mem), cpu });
    console.log(`${rows.at(-1)!.min.toFixed(1)} min, ${mem}, CPU ${cpu}, ${totals.games} parties`);
  }
  stop = true;
  await failure;
  const part = (a: number, b: number) => {
    const s = rows.slice(Math.floor(rows.length * a), Math.ceil(rows.length * b)).map((r) => r.mo).sort((x, y) => x - y);
    return s[Math.floor(s.length / 2)]!;
  };
  const [mid, end] = [part(0.25, 0.5), part(0.75, 1)];
  const ok = end - mid <= Math.max(8, mid * 0.1);
  const text = `Conteneur limité à ${memory}, ${minutes} min réelles : ${totals.games} parties (${Object.entries(totals.byGame).map(([g, n]) => `${g} ${n}`).join(", ")}), ${totals.moves} coups. Mémoire ${rows[0]!.mo} Mo au début, ${mid} Mo à mi-parcours, ${end} Mo à la fin : ${ok ? "stable" : "MONTE"}.`;
  console.log(text);
  mkdirSync("e2e-out", { recursive: true });
  writeFileSync("e2e-out/soak-serveur.md", `${text}\n`);
  process.exitCode = ok ? 0 : 1;
} finally {
  docker("stop", "-t", "3", NAME);
}
