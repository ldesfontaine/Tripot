/*
 * Un attaquant à table : un vrai serveur sur un port libre, deux robots honnêtes, et un troisième joueur dont la connexion envoie
 * des paquets fabriqués, déformés ou au hasard. La partie des deux autres ne doit ni s'arrêter ni sursauter.
 *   pnpm antilag:assaut [stick|heist] [secondes] [graine]
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WebSocket } from "ws";
import { loadConfig } from "../apps/server/src/config.ts";
import { InviteStore, inviteLink } from "../apps/server/src/invites.ts";
import { createTripotServer } from "../apps/server/src/server.ts";
import { signup } from "./lib/account.ts";
import { BotClient } from "./lib/bot-client.ts";

const [game = "stick", sec = "25", seed = "1"] = process.argv.slice(2);
const full = game === "heist" ? "theheist" : "thestick";
let dice = Number(seed) * 7919;
const I = (n: number): number => Math.floor(((dice = (dice * 48271) % 2147483647) / 2147483647) * n);
const pick = <T>(l: readonly T[]): T => l[I(l.length)]!;
/** Entier à longueur variable, sans aucune borne : le vrai écrivain refuserait. */
const long = (v: number): number[] => (v < 128 ? [v] : [(v % 128) | 128, ...long(Math.floor(v / 128))]);
const HUGE = [2 ** 31, 2 ** 32 - 1, 2 ** 32, 2 ** 34, 2 ** 35 - 1];
/** Des touches que le jeu accepte : un paquet refusé à la lecture n'éprouve rien. */
const keys = (): number[] => (full === "thestick" ? [I(256)] : [I(256), I(3), I(256), I(256), I(16), I(256), I(16)]);
/** Au format du module : manche pour TheStick, puis code, page, accusé, nombre, numéro, écran, touches. */
const modern = (seq: number): number[] => [...(full === "thestick" ? [0] : []), 1, 1, ...long(pick([0, 0, 1, ...HUGE])), 1, ...long(seq), ...long(pick([0, 0, ...HUGE])), ...keys()];
/** Au format d'avant : code, manche ou page, accusé sur deux octets, écran, numéro sur deux octets. */
const older = (seq: number): number[] => (full === "thestick" ? [1, 0, I(256), I(256), ...long(pick([0, ...HUGE])), 1, seq & 255, (seq >> 8) & 255, ...keys()] : [1, 1, I(256), I(256), ...long(pick([0, ...HUGE])), seq & 255, (seq >> 8) & 255, ...keys()]);

const dir = mkdtempSync(join(tmpdir(), "assaut-"));
const invites = new InviteStore(dir);
const troubles: string[] = [];
const log = console.log;
console.log = (...a: unknown[]) => void (/pause|erreur|échou/i.test(a.join(" ")) && troubles.push(a.join(" ").slice(0, 300)));
console.error = console.warn = console.log;
const server = createTripotServer(loadConfig({ TRIPOT_PORT: "0", TRIPOT_DATA_DIR: dir, TRIPOT_STATIC_DIR: "none" }, dir), invites);
const base = `http://127.0.0.1:${(await server.listen()).port}`;
const link = (name: string, admin = false): string => inviteLink(base, invites.create(name, admin ? "admin" : "player").token);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ana = await BotClient.join(link("Ana", true), "Ana", Infinity);
await ana.act({ t: "room.create", game: full });
await ana.act({ t: "room.settings", settings: (full === "thestick" ? { arena: "roue", events: "aucun", lives: 9, rounds: 9 } : { map: "rue" }) as never });
const table = `${base}/#salon=${ana.room!.salon}`;
const bob = await BotClient.join(link("Bob"), "Bob", Infinity, table);
const evil = await signup(link("Mallo"), "Mallo");
let mallo = await BotClient.join(evil, "Mallo", Infinity, table);
await ana.until(() => ana.room!.players.length === 3 && ana.room!.players.every((p) => p.host || p.ready), 8000);
await ana.act({ t: "room.start" });
await sleep(1500);

const wire = (b: BotClient): WebSocket => (b as unknown as { ws: WebSocket }).ws;
/** Ce que reçoit un joueur honnête : le plus long silence, et les fermetures. */
const spy = (b: BotClient) => {
  const o = { got: 0, gap: 0, closed: 0, last: performance.now() };
  wire(b).on("message", (_d, bin) => {
    if (!bin) return;
    const t = performance.now();
    (o.gap = Math.max(o.gap, t - o.last)), (o.last = t), o.got++;
  });
  wire(b).on("close", () => o.closed++);
  return o;
};
const honest = [spy(ana), spy(bob)];
let [sent, thrown, paused] = [0, 0, false];
const until = Date.now() + Number(sec) * 1000;
let seq = 1000;
while (Date.now() < until && !paused) {
  // Expulsé, il revient aussitôt par la même porte.
  if (wire(mallo).readyState !== 1) {
    thrown++;
    await sleep(300);
    mallo = await Promise.race([BotClient.join(evil, "Mallo", Infinity), sleep(4000).then(() => mallo)]);
    if (wire(mallo).readyState !== 1) break;
  }
  const kind = I(10);
  const n = kind < 3 ? pick(HUGE) : ++seq;
  let b = pick([modern, older])(n);
  if (kind === 8) for (let k = I(3); k >= 0; k--) b[I(b.length)] = pick([0, 127, 128, 255, I(256)]);
  if (kind === 9) b = Array.from({ length: I(60) }, () => I(256));
  wire(mallo).send(Uint8Array.from(b));
  sent++;
  await sleep(9);
  paused = ana.room!.paused;
}
await sleep(500);
paused = ana.room!.paused || bob.room!.paused;
const bad = paused || honest.some((h) => h.closed || h.gap > 1000 || h.got < 100);
log(`${full} : ${sent} paquets, attaquant expulsé ${thrown} fois ; partie ${paused ? "ARRÊTÉE" : "vivante"} ; honnêtes : ${honest.map((h) => `${h.got} messages, silence ${h.gap.toFixed(0)} ms, ${h.closed} fermeture`).join(" / ")}${troubles.length ? `\n${[...new Set(troubles)].join("\n")}` : ""}`);
for (const b of [ana, bob, mallo]) b.close();
await server.close();
rmSync(dir, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
