#!/usr/bin/env tsx
/*
 * Endurance du serveur seul, dans l'image de production et sous limite mémoire : cinq salles de
 * trois robots enchaînent les parties sans temps mort, le conteneur est mesuré toutes les 10 s.
 *   pnpm soak:server --minutes=10 [--memory=160m] [--image=tripot:local]
 *   pnpm soak:server --hours=4            plusieurs heures
 *   --sans-construire  l'image existe déjà          --reseau-hote  sans interface réseau Docker (ne coupe pas les navigateurs
 *   --port=8797        port d'écoute                    d'une machine partagée), à la place du port publié
 * Le relevé (e2e-out/soak-serveur.md) est réécrit à chaque mesure ; les lignes d'erreur du serveur vont à côté, dans soak-serveur-erreurs.log.
 * La limite reste à 160 Mo, plus serrée que les 384 Mo de docker-run.sh : le banc cherche une mémoire qui
 * grossit en jouant. La marge de production sert aux rafales de connexions, qu'il ne simule pas.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import type { GameId } from "../../packages/shared/src/index.ts";
import { BotClient } from "../lib/bot-client.ts";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const minutes = arg("hours", "") ? Number(arg("hours", "")) * 60 : Number(arg("minutes", "10"));
const memory = arg("memory", "160m");
const IMAGE = arg("image", "tripot:local");
const PORT = Number(arg("port", "8797"));
const NAME = "tripot-endurance";
/** Un coup toutes les 80 ms : juste sous la limite de débit du serveur, bien plus vite que des humains. */
const THINK = 80;
const docker = (...a: string[]) => execFileSync("docker", a, { encoding: "utf8" }).trim();

if (!flag("sans-construire")) docker("build", "--pull", "-q", "-t", IMAGE, ".");
const net = flag("reseau-hote") ? ["--network", "host", "-e", "TRIPOT_HOST=127.0.0.1", "-e", `TRIPOT_PORT=${PORT}`] : ["-p", `127.0.0.1:${PORT}:8787`];
// Pas de --rm : un conteneur tué (mémoire) garde son journal et son état pour le relevé.
docker("run", "-d", "--name", NAME, "--init", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--memory", memory, "--memory-swap", memory, "--pids-limit", "64", "--tmpfs", "/data:uid=65532,gid=65532", ...net, "-e", `TRIPOT_PUBLIC_URL=http://127.0.0.1:${PORT}`, IMAGE);

mkdirSync("e2e-out", { recursive: true });
const OUT = "e2e-out/soak-serveur.md";
const ERRORS = "e2e-out/soak-serveur-erreurs.log";
rmSync(ERRORS, { force: true });
let errors = 0;
let seen = 0;
/** Les lignes d'erreur nouvelles du journal du serveur (journal.ts les écrit « ERREUR … » ; Node, avec la pile). */
const collectErrors = (): void => {
  const lines = execFileSync("sh", ["-c", `docker logs ${NAME} 2>&1`], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n");
  const bad = lines.slice(seen).filter((l) => /ERREUR|\bError\b|TypeError|RangeError|Unhandled|unhandled|FATAL|heap out of memory/.test(l));
  seen = Math.max(0, lines.length - 1);
  if (!bad.length) return;
  errors += bad.length;
  appendFileSync(ERRORS, `${bad.join("\n")}\n`);
};

const rows: { min: number; mo: number; cpu: string }[] = [];
const report = (head: string): void => {
  const last = rows.at(-1);
  writeFileSync(OUT, `${head}\n\nImage ${IMAGE}, limite ${memory}, prévu ${minutes} min, écoulé ${last ? last.min.toFixed(1) : 0} min.\n${totals.games} parties (${Object.entries(totals.byGame).map(([g, n]) => `${g} ${n}`).join(", ")}), erreurs dans le journal du serveur : ${errors}.\n\n| minute | mémoire (Mo) | processeur |\n|---|---|---|\n${rows.map((r) => `| ${r.min.toFixed(1)} | ${r.mo} | ${r.cpu} |`).join("\n")}\n`);
};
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
      if (game === "theheist") await host.act({ t: "room.settings", settings: { rounds: 1, roundSec: 240 } });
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
    collectErrors();
    if (docker("inspect", "-f", "{{.State.Running}} {{.State.OOMKilled}}", NAME) !== "true false") throw new Error(`le serveur s'est arrêté (${docker("inspect", "-f", "code {{.State.ExitCode}}, mémoire dépassée : {{.State.OOMKilled}}", NAME)})`);
    console.log(`${rows.at(-1)!.min.toFixed(1)} min, ${mem}, CPU ${cpu}, ${totals.games} parties, ${errors} erreur(s)`);
    report("En cours");
  }
  stop = true;
  await failure;
  const part = (a: number, b: number) => {
    const s = rows.slice(Math.floor(rows.length * a), Math.ceil(rows.length * b)).map((r) => r.mo).sort((x, y) => x - y);
    return s[Math.floor(s.length / 2)]!;
  };
  const [mid, end] = [part(0.25, 0.5), part(0.75, 1)];
  collectErrors();
  const stable = end - mid <= Math.max(8, mid * 0.1);
  const ok = stable && errors === 0;
  const text = `Conteneur limité à ${memory}, ${minutes} min réelles : ${totals.games} parties (${Object.entries(totals.byGame).map(([g, n]) => `${g} ${n}`).join(", ")}), ${totals.moves} coups. Mémoire ${rows[0]!.mo} Mo au début, ${mid} Mo à mi-parcours, ${end} Mo à la fin : ${stable ? "stable" : "MONTE"}. Erreurs du serveur : ${errors}.`;
  console.log(text);
  report(`Terminé : ${ok ? "bon" : "À REGARDER"}. ${text}`);
  process.exitCode = ok ? 0 : 1;
} catch (e) {
  collectErrors();
  report(`Planté : ${(e as Error).message}`);
  throw e;
} finally {
  docker("stop", "-t", "3", NAME);
  docker("rm", NAME);
}
