/*
 * Banc anti-lag : les deux jeux temps réel sous les mêmes pics. Calcul pur, à graine.
 *   pnpm antilag [stick|heist|palets] [pics|couvert|triche|guet] [secondes par partie] [parties] [aller-retour ms] [part, ex. 0/2] [joueurs, palets] [dont en difficulté] [début du nom du scénario]
 * TRIPOT_STICK=<dossier d'un dépôt Tripot> : mesure le TheStick de ce dossier au lieu de celui d'ici.
 */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { bareStreet, behind } from "../packages/shared/src/games/theheist/bench.ts";
import * as net from "../packages/shared/src/games/thestick/net.ts";
import * as robot from "../packages/shared/src/games/thestick/robot.ts";
import { blank, merge, report, runDuel, type Duel, type Plan, type Raw } from "../packages/shared/src/net/bench/duel.ts";
import { heistDuel } from "../packages/shared/src/net/bench/heist.ts";
import { paletsDuel } from "../packages/shared/src/net/bench/palets-duel.ts";
import { SCENARIOS as ALL } from "../packages/shared/src/net/bench/spikes.ts";
import { stickDuel, type StickKit } from "../packages/shared/src/net/bench/stick.ts";

const [game = "stick", what = "pics", sec = "60", n = "6", rttArg = "200", share = "0/1", crowd = "2", hurt = "1", only = ""] = process.argv.slice(2);
const SCENARIOS = ALL.filter((s) => s.name.startsWith(only));
const [part, parts] = share.split("/").map(Number) as [number, number];
const mine = (i: number): boolean => i % parts === part;
const seconds = Number(sec);
const games = Number(n);
const rtt = Number(rttArg);
const line = { rtt, jitter: 10, loss: 0 };
const ARENAS = ["toits", "usine", "cirque"];

let kit: StickKit = { net, robot };
const root = process.env.TRIPOT_STICK;
if (root) {
  const load = (f: string) => import(pathToFileURL(resolve(root, "packages/shared/src/games/thestick", f)).href);
  kit = { net: (await load("net.ts")) as StickKit["net"], robot: (await load("robot.ts")) as StickKit["robot"] };
}
if (game === "heist") bareStreet();
const players = Number(crowd);
const make = (seed: number): Duel => (game === "palets" ? paletsDuel(players, seed, rtt) : game === "heist" ? heistDuel(seed, rtt, what === "couvert" || what === "guet" ? "couvert" : "chasse") : stickDuel(kit, ARENAS[seed % ARENAS.length]!, seed, rtt));

/** Une série de parties ; le pic frappe un joueur sur deux à tour de rôle, sauf si `hit` est donné. */
function series(o: Omit<Plan, "line" | "seconds" | "seed" | "hit">, hit?: number): { raw: Raw; pace: number } {
  const raw = blank();
  // Répartis autour du cercle, en changeant de place d'une partie à l'autre.
  const several = (k: number) => Array.from({ length: Number(hurt) }, (_, i) => (k + Math.floor((i * players) / Number(hurt))) % players);
  let pace = 1;
  for (let k = 0; k < games; k++) {
    const d = make(k + 1);
    pace = d.pace;
    merge(raw, runDuel(d, { ...o, line, seconds, seed: k + 1, hit: hit ?? (game === "palets" ? several(k) : k % 2) }));
  }
  return { raw, pace };
}
const f = (v: number, d = 0, w = 8) => v.toFixed(d).replace(".", ",").padStart(w);
const pc = (v: number) => `${(v * 100).toFixed(0)} %`.padStart(8);

if (what === "pics") {
  const u = game === "heist" ? 2 : 0;
  console.log(`${game}, aller-retour ${rtt} ms, ${games} parties de ${seconds} s par ligne${game === "palets" ? `, ${players} joueurs dont ${hurt} en difficulté` : ""}`);
  console.log("scénario           |  réaction  corr.99  glisse×  bonds soi | autre: figé   bonds  bond95 écart95 | voisin: figé  bonds  bond95 | coups vus échangés  abrités  retenus  perdus  reçus  injustes | gestes  perdus  attente95  salve");
  for (const s of SCENARIOS.filter((_, i) => mine(i))) {
    const { raw, pace } = series({ scenario: s });
    const r = report(raw, pace);
    console.log(
      `${s.name.padEnd(18)} |${f(r.reaction)} ${f(r.correction, u)} ${f(r.slide, 1)} ${f(r.selfJumps, 2)}   |${f(r.foeFrozen, 0, 10)} ${f(r.foeJumps, 2)} ${f(r.foeWorst, u)} ${f(r.foeGap, u)} |${f(r.nearFrozen, 0, 11)} ${f(r.nearJumps, 2)} ${f(r.nearWorst, u)} |${f(r.seen, 0, 9)} ${f(r.traded, 0, 9)} ${f(r.sheltered, 0, 8)} ${f(r.held, 0, 8)} ${pc(r.missed)} ${f(r.taken, 0, 6)} ${f(r.unfair, 0, 6)}   |${f(r.presses, 0, 6)} ${pc(r.lost)} ${f(r.wait)} ${f(r.flood)}`,
    );
  }
} else if (what === "couvert") {
  console.log(`${game}, un voleur sort d'un pilier une demi-seconde, un vigile le guette ; aller-retour ${rtt} ms, ${games} parties de ${seconds} s par case`);
  console.log("scénario           | pics chez la victime : reçus  injustes | pics chez le tireur : reçus  injustes   vus  abrités  retenus  perdus");
  behind("pilier", () => {
    for (const s of SCENARIOS.filter((_, i) => mine(i))) {
      const own = series({ scenario: s }, 1).raw;
      const other = series({ scenario: s }, 0).raw;
      const r = report(other, 1);
      console.log(`${s.name.padEnd(18)} |${f(own.taken, 0, 28)} ${f(own.unfair, 0, 9)} |${f(other.nearTaken, 0, 27)} ${f(other.nearUnfair, 0, 9)} ${f(r.seen, 0, 5)} ${f(r.sheltered)} ${f(r.held)} ${pc(r.missed)}`);
    }
  });
} else if (what === "guet") {
  console.log(`${game}, un voleur coupe sa montée juste avant de sortir de son pilier ; aller-retour ${rtt} ms, ${games} parties de ${seconds} s par ligne`);
  console.log("coupure   sorties/min   coups reçus/min");
  behind("pilier", () => {
    for (const ms of [0, 300, 500, 800, 1000].filter((_, i) => mine(i))) {
      const { raw } = series({ scenario: ALL[0]!, cheat: { ms, rest: 300 } }, 1);
      const min = raw.seconds / 60;
      console.log(`${f(ms, 0, 5)} ms ${f(raw.cuts / min, 1, 10)} ${f(raw.taken / min, 1, 14)}`);
    }
  });
} else {
  console.log(`${game}, tricheur qui coupe sa montée dès que l'autre est à portée ; aller-retour ${rtt} ms, ${games} parties de ${seconds} s par ligne`);
  console.log("tricheur  coupure   coupures/min   donnés/min   reçus/min   part des coups");
  const runs = [0, 1].flatMap((hit) => [0, 200, 400, 800, 1200].map((ms) => ({ hit, ms })));
  for (const { hit, ms } of runs.filter((_, i) => mine(i))) {
    const { raw } = series({ scenario: ALL[0]!, cheat: { ms, rest: 1500 } }, hit);
    const min = raw.seconds / 60;
    console.log(`${String(hit).padEnd(9)} ${f(ms, 0, 5)} ms ${f(raw.cuts / min, 1, 12)} ${f(raw.landed / min, 1, 12)} ${f(raw.taken / min, 1, 11)} ${pc(raw.landed / Math.max(1, raw.landed + raw.taken))}`);
  }
}

console.log(`calculé en ${(performance.now() / 1000).toFixed(0)} s`);
