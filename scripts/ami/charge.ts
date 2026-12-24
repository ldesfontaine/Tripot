/*
 * Ce que porter une partie coûte : temps de processeur et octets montants, avec le vrai moteur, de vrais clients et des robots, à horloge simulée. Seul ce
 * que fait l'ouvrier est compté. Les clients confirment avec 20 ms de trajet, comme des voisins.
 * À lancer assemblé, comme il est livré : `tsx` ralentit le moteur d'un quart.
 *   pnpm ami:charge [secondes de jeu]
 */
/** Temps de processeur, pas temps d'horloge : la machine d'essai est partagée. */
const cpu = (): number => process.cpuUsage().user / 1000;
import { BoardCarrier, Carrier, Frame, pack, squeeze, type Carriable } from "../../packages/shared/src/carry/index.ts";
import type { GamePlayer } from "../../packages/shared/src/games/types.ts";
import { HeistClient, type HeistHost } from "../../packages/shared/src/games/theheist/net.ts";
import { Brain } from "../../packages/shared/src/games/theheist/bots.ts";
import { Rng } from "../../packages/shared/src/games/theheist/rng.ts";
import { heistCarry } from "../../packages/shared/src/games/theheist/carry.ts";
import { monoflopCarry } from "../../packages/shared/src/games/monoflop/carry.ts";
import { jourDePaieCarry } from "../../packages/shared/src/games/jour-de-paie/carry.ts";
import { stickCarry } from "../../packages/shared/src/games/thestick/carry.ts";
import { BrClient, TICK_MS, type BrHost } from "../../packages/shared/src/games/thestick/net.ts";
import { robotKeys } from "../../packages/shared/src/games/thestick/robot.ts";

const SECONDS = Number(process.argv[2] ?? 40);
/** Le temps que le moteur JavaScript soit chaud, hors mesure. */
const WARM = 10;
const seats = (n: number): GamePlayer[] => Array.from({ length: n }, (_, k) => ({ id: `j${k}`, name: `Joueur ${k}`, color: 0xffffff }));
const seeded = (seed: number) => (n: number) => ((seed = (seed * 16807) % 2147483647) % n);

interface Rig {
  carrier: Carrier;
  /** Un tick des joueurs, hors mesure : leurs gestes partent par `send`. */
  players: (now: number, send: (id: string, bytes: Uint8Array) => void) => void;
  hear: (id: string, frame: Uint8Array, now: number) => void;
}

function stick(n: number, out: ConstructorParameters<typeof Carrier>[3], clock: () => number): Rig {
  const settings = stickCarry.def.settings.parse({ lives: 9, rounds: 15, roundSec: 600, events: "beaucoup" });
  const rng = seeded(7);
  const host = stickCarry.def.realtime!.create(seats(n), settings as never, { rng, now: 0 }) as BrHost;
  let nets: BrClient[] = [];
  let round = -1;
  const keys = seats(n).map(() => 0);
  const mind = { random: () => rng(1e6) / 1e6, greed: 0.5, caution: 0.7 };
  return {
    carrier: new Carrier(stickCarry, seats(n), host, out, 1, clock),
    players(now, send) {
      if (round !== host.round) (round = host.round), (nets = seats(n).map((_, k) => new BrClient(k, host.world.arena, round)));
      nets.forEach((net, k) => {
        const w = host.world;
        keys[k] = robotKeys({ arena: w.arena, tick: w.tick, solids: net.env(w.tick).solids, hazard: w.hazard, cracks: w.cracks, fighters: w.fighters, items: w.items, friends: () => false }, k, keys[k]!, mind);
        const bytes = net.tickInput(keys[k]!, now);
        if (bytes.length) send(`j${k}`, bytes);
      });
    },
    hear: (id, frame, now) => frame[0] === Frame.Image && nets[Number(id.slice(1))]?.onSnapshot(frame.subarray(1), now),
  };
}

/** TheHeist : des robots tiennent les touches des joueurs, avec leurs propres yeux. */
function heist(n: number, out: ConstructorParameters<typeof Carrier>[3], clock: () => number): Rig {
  const settings = heistCarry.def.settings.parse({ map: "casino", rounds: 6, roundSec: 300 });
  const rng = seeded(7);
  const host = heistCarry.def.realtime!.create(seats(n), settings as never, { rng, now: 0 }) as HeistHost;
  const nets = seats(n).map((_, k) => new HeistClient(k, k + 1));
  const minds = nets.map((_, k) => new Brain(new Rng(k + 3), "vif", k));
  return {
    carrier: new Carrier(heistCarry, seats(n), host, out, 1, clock),
    players: (now, send) =>
      nets.forEach((net, k) => {
        const w = host.world;
        const bytes = net.tickInput(w.phase === 1 ? minds[k]!.think(w, w.actors[k]!) : { b: 0, dir: 0, yaw: 0, pitch: 0 }, now);
        if (bytes) send(`j${k}`, bytes);
      }),
    hear: (id, frame, now) => frame[0] === Frame.Image && nets[Number(id.slice(1))]?.onSnapshot(frame.subarray(1), now),
  };
}

const RIGS: [string, number[], typeof stick][] = [["TheStick", [2, 4], stick], ["TheHeist", [2, 4, 6], heist]];

const share = (ms: number, seconds = SECONDS) => `${((ms / (seconds * 1000)) * 100).toFixed(2).replace(".", ",")} %`;
const rate = (b: number, seconds = SECONDS) => `${(b / seconds / 1024).toFixed(1).replace(".", ",")}`;

async function measure(name: string, n: number, make: typeof stick): Promise<void> {
  let now = 0;
  let busy = 0;
  const up = { jeu: 0, copies: 0, serveur: 0 };
  const flying: { at: number; id: string; frame: Uint8Array }[] = [];
  const jobs: Promise<void>[] = [];
  let packing = 0;
  const rig = make(n, {
    // Le porteur est l'un des joueurs : ses propres images ne sortent pas de sa machine.
    send: (id, frame) => (id !== "j0" && (up.jeu += frame.length + 30), flying.push({ at: now + (id === "j0" ? 0 : 10), id, frame })),
    copy: (to, makeCopy) => {
      const state = makeCopy();
      jobs.push((async () => {
        const at = cpu();
        const { length } = await pack(state);
        packing += cpu() - at;
        up[to === "next" ? "copies" : "serveur"] += length + 30;
      })());
    },
  }, () => now);
  for (const p of seats(n)) rig.carrier.join(p.id);
  const incoming: { at: number; id: string; bytes: Uint8Array }[] = [];
  for (let next = 0, cold = true; now < (WARM + SECONDS) * 1000; now += TICK_MS / 4) {
    if (cold && now >= WARM * 1000) (cold = false), (busy = packing = 0), Object.assign(up, { jeu: 0, copies: 0, serveur: 0 });
    while (flying[0] && flying[0].at <= now) { const f = flying.shift()!; rig.hear(f.id, f.frame, now); }
    if (now >= next) (next += TICK_MS), rig.players(now, (id, bytes) => incoming.push({ at: now + (id === "j0" ? 0 : 10), id, bytes }));
    const ready = incoming.filter((m) => m.at <= now);
    if (ready.length) incoming.splice(0, incoming.length, ...incoming.filter((m) => m.at > now));
    const at = cpu();
    for (const m of ready) rig.carrier.receive(m.id, m.bytes);
    rig.carrier.run();
    busy += cpu() - at;
    // Une copie à la fois, comme dans l'ouvrier.
    if (jobs.length) await Promise.all(jobs.splice(0));
  }
  console.log(`${name.padEnd(9)} ${n} joueurs | jeu ${share(busy)} d'un cœur, copies ${share(packing)} au plus | montée ${rate(up.jeu + up.copies + up.serveur)} ko/s : jeu ${rate(up.jeu)}, copies au suivant ${rate(up.copies)}, au serveur ${rate(up.serveur)}`);
}
/** Un plateau où l'on joue un coup toutes les deux secondes, ce qui est vif pour des humains. */
async function board(name: string, n: number, game: Carriable, over: object): Promise<void> {
  const seconds = 600;
  let now = 1e6;
  let [busy, up, copies, served] = [0, 0, 0, 0];
  const rng = seeded(5);
  const engine = game.def.engine!;
  const settings = game.def.settings.parse(over);
  const jobs: (() => Promise<void>)[] = [];
  let same = { text: "", size: 0 };
  const b = new BoardCarrier(game, seats(n), settings as object, { game: engine.create(seats(n), settings as never, { rng, now }), seq: 0, done: {}, since: {}, asleep: [], pausedAt: 0 }, {
    send: (to, kind, text) => void (to !== "j0" && jobs.push(async () => {
      if (kind === Frame.View && same.text !== text) same = { text, size: (await squeeze(text)).length };
      up += 31 + (kind === Frame.View ? same.size : text.length);
    })),
    copy: (to, make) => {
      const state = make();
      jobs.push(async () => void (to === "next" ? (copies += (await pack(state)).length + 34) : (served += (await pack(state)).length + 38)));
      return false;
    },
  }, 1, () => now, rng);
  for (const p of seats(n)) b.join(p.id);
  b.presence(seats(n).map((p) => p.id));
  const table = b as unknown as { t: { game: unknown } };
  let [id, moves] = [1, 0];
  for (let k = 0; k < seconds * 20; k++) {
    now += 50;
    let at = cpu();
    b.run();
    if (k % 40 === 0 && !engine.isOver(table.t.game)) {
      // Le coup prudent que jouerait un absent : le même travail qu'un vrai coup.
      const who = engine.waitingFor!(table.t.game)[0]!;
      const r = engine.autoPlay!(table.t.game, who, { rng, now });
      if (r) (b as unknown as { commit(s: unknown, e: unknown[]): void }).commit(r.state, r.events), moves++, id++;
    }
    for (const j of jobs.splice(0)) await j();
    busy += cpu() - at;
    at = 0;
  }
  console.log(`${name.padEnd(12)} ${n} joueurs | ${share(busy, seconds)} d'un cœur, copies comprises | montée ${rate(up + copies + served, seconds)} ko/s : vues ${rate(up, seconds)}, copies au suivant ${rate(copies, seconds)}, au serveur ${rate(served, seconds)} (${moves} coups en dix minutes)`);
}

for (const [name, sizes, make] of RIGS) for (const n of sizes) await measure(name, n, make);
for (const n of [2, 4, 6]) await board("MonoFlop", n, monoflopCarry, {});
for (const n of [2, 4, 6]) await board("Jour de paie", n, jourDePaieCarry, { months: 12 });
