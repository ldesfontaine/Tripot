/*
 * Ce que ressent un joueur de TheStick, à l'écran : 144 images par seconde, la vraie minuterie des gestes (8 ms, parfois en retard),
 * deux robots qui se battent, une ligne simulée. Même mesure pour une version plus ancienne.
 *   tsx scripts/ressenti-stick.ts [aller-retour ms] [pertes, ex. 0.01] [secondes] [parties] ; TRIPOT_STICK=<dossier d'un dépôt Tripot>
 */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const root = resolve(process.env.TRIPOT_STICK ?? ".", "packages/shared/src/games/thestick");
const load = (f: string) => import(pathToFileURL(`${root}/${f}`).href);
const { BrHost, BrClient, TICK_MS } = (await load("net.ts")) as typeof import("../packages/shared/src/games/thestick/net.ts");
const { robotKeys } = (await load("robot.ts")) as typeof import("../packages/shared/src/games/thestick/robot.ts");
const [rtt, loss, sec, games] = [40, 0, 60, 6].map((d, i) => Number(process.argv[2 + i] ?? d)) as [number, number, number, number];
const FRAME = 1000 / 144;
const [ATTACK, STUN, DEAD] = [16, 3, 4];
const all = { turn: [] as number[], punch: [] as number[], grant: [] as number[], foe: [] as number[], jerk: 0, foeJerk: 0, run: 0, foeRun: 0, frames: 0, seen: 0, counted: 0, traded: 0, big: [] as number[] };
for (let g = 1; g <= games; g++) {
  let dice = g * 48271 + 11;
  const random = () => (dice = (dice * 16807) % 2147483647) / 2147483647;
  const arena = ["toits", "usine", "cave"][g % 3]!;
  const ids = ["a", "b"];
  const host = new BrHost(ids.map((id, color) => ({ id, name: id, color })), { mode: "ffa", lives: 99, roundSec: 3600, items: false, events: "aucun", arena } as never, g);
  const net = [0, 1].map((k) => new BrClient(k, arena));
  const roads = [0, 1, 2, 3].map(() => ({ last: 0, list: [] as { at: number; go: () => void }[] }));
  let now = 0;
  const post = (k: number, go: () => void) => {
    const q = roads[k]!;
    // TCP : une perte retient tout ce qui suit.
    q.last = Math.max(q.last, now + rtt / 2 + random() * Math.min(12, rtt / 8) + (random() < loss ? Math.max(200, rtt + 200) : 0));
    q.list.push({ at: q.last, go });
  };
  const keys = [0, 0];
  const minds = [0, 1].map(() => ({ random, greed: 0.5, caution: 0.7 }));
  const press = [null, null] as ({ at: number; what: "turn" | "punch"; dir: number; x: number } | null)[];
  const was = [null, null] as ({ me: any; foe: any; step: number; foeStep: number } | null)[];
  const claims = [[], []] as { at: number; done: boolean; told?: boolean }[][];
  const acc = [0, 0];
  const last = [0, 0];
  const wake = [3, 5];
  let step = 0;
  const moved = [[], []] as number[][];
  net.forEach((c, i) => {
    const list = c.corrections as number[];
    list.push = (...v) => (moved[i]!.push(...v), Array.prototype.push.apply(list, v));
  });
  const inputs = (i: number) => {
    const c = net[i]!;
    acc[i]! += now - last[i]!;
    last[i] = now;
    while (acc[i]! >= TICK_MS) {
      acc[i]! -= TICK_MS;
      const s = shown[i];
      if (s && c.local) {
        const tick = Math.round(c.stageTick(now));
        const me = s.fighters[i]!;
        const b = robotKeys({ arena, tick, solids: c.env(tick).solids, hazard: null, cracks: c.cracks, fighters: s.fighters, items: [], friends: () => false } as never, i, keys[i]!, minds[i]!);
        const dir = (b & 2 ? 1 : 0) - (b & 1 ? 1 : 0);
        const old = (keys[i]! & 2 ? 1 : 0) - (keys[i]! & 1 ? 1 : 0);
        if (now > 3000 && !press[i] && me.act === 0 && !me.stop && me.ground) {
          if (b & ~keys[i]! & ATTACK) press[i] = { at: now, what: "punch", dir: 0, x: me.x };
          else if (dir && dir !== old && Math.abs(me.vx) < 40) press[i] = { at: now, what: "turn", dir, x: me.x };
        }
        keys[i] = b;
      }
      const bytes = c.tickInput(keys[i]!, now, now - acc[i]!);
      if (bytes?.length) post(i, () => host.input(ids[i]!, bytes));
      for (const _ of c.touches.splice(0)) claims[i]!.push({ at: now, done: false }), all.seen++;
    }
  };
  const shown = [null, null] as (ReturnType<(typeof net)[0]["render"]> | null)[];
  let frame = 0;
  for (; now < sec * 1000; now += 0.5) {
    for (const q of roads) while (q.list[0] && q.list[0].at <= now) q.list.shift()!.go();
    if (now >= step * TICK_MS) {
      step++;
      const events = host.step();
      for (const e of events) if (e.e === "hit" && e.a !== e.v) {
        const c = claims[e.a as 0 | 1]!.find((x) => !x.done && now - x.at < rtt + 700);
        if (c) (c.done = true), all.counted++;
        // On m'a frappé avant : mon coup, encore en route, n'aura pas lieu. Ce refus-là est juste.
        for (const x of claims[e.v as 0 | 1]!) if (!x.done && now - x.at < rtt + 150) (x.done = true), all.traded++;
      }
      if (host.hasFreshSnapshot) ids.forEach((id, i) => { const b = host.snapshotFor(id); if (b) post(2 + i, () => net[i]!.onSnapshot(b, now)); });
    }
    for (const i of [0, 1]) if (now >= wake[i]!) inputs(i), (wake[i] = now + 8 + (random() < 0.05 ? 6 : 0));
    if (now < frame * FRAME) continue;
    frame++;
    for (const i of [0, 1]) {
      const c = net[i]!;
      if (acc[i]! + now - last[i]! >= TICK_MS) inputs(i);
      c.decay(FRAME);
      const s = (shown[i] = c.render(now));
      c.events.length = 0;
      for (const _ of c.granted.splice(0)) { const l = claims[i]!.filter((y) => y.done && !y.told && now - y.at < rtt + 500); if (l[0]) (l[0].told = true), all.grant.push(now - l[0].at); }
      if (!s || now < 3000) continue;
      const pose = (f: any) => ({ x: f.x, y: f.y, vx: f.vx, vy: f.vy, act: f.act, stop: f.stop, ground: f.ground, inv: f.inv, face: f.face });
      const [me, foe] = [pose(s.fighters[i]), pose(s.fighters[1 - i])];
      const p = press[i];
      if (p) {
        const got = p.what === "punch" ? me.act === 1 : (me.x - p.x) * p.dir > 0.3;
        if (got) all[p.what].push(now - p.at), (press[i] = null);
        else if (now - p.at > 400 || me.act >= STUN) press[i] = null;
      }
      const w = was[i];
      const free = (a: any, b: any) => a.act < STUN && b.act < STUN && !a.stop && !b.stop && !a.inv && a.act !== DEAD;
      let [st, fs] = [NaN, NaN];
      if (w) {
        all.frames++;
        // Le serveur me remet ailleurs que là où je me voyais, sans qu'on m'ait frappé.
        if (free(me, w.me) && host.world.fighters[i]!.act < STUN) for (const v of moved[i]!) if (v > 5) all.big.push(v);
        if (free(me, w.me)) {
          st = Math.abs(me.vx) > 400 && me.ground && Math.abs(me.vx - w.me.vx) < 5 ? Math.abs(me.x - w.me.x) : NaN;
        }
        if (free(foe, w.foe)) {
          const hop = Math.hypot(foe.x - w.foe.x, foe.y - w.foe.y);
          if (hop > 12 && hop < 300) all.foe.push(hop);
          fs = Math.abs(foe.vx) > 400 && foe.ground && Math.abs(foe.vx - w.foe.vx) < 5 ? Math.abs(foe.x - w.foe.x) : NaN;
        }
        // Course régulière : une image qui avance d'un tiers de plus ou de moins que la précédente se sent comme un à-coup.
        if (st === st && w.step === w.step) all.run++, (all.jerk += Math.abs(st - w.step) > w.step / 3 ? 1 : 0);
        if (fs === fs && w.foeStep === w.foeStep) all.foeRun++, (all.foeJerk += Math.abs(fs - w.foeStep) > w.foeStep / 3 ? 1 : 0);
      }
      moved[i]!.length = 0;
      was[i] = { me, foe, step: st, foeStep: fs };
    }
  }
}
const q = (l: number[], p: number) => { const s = [...l].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? NaN; };
const f = (v: number, d = 0) => v.toFixed(d).replace(".", ",");
const min = all.frames / 144 / 60;
const wrong = all.seen - all.counted - all.traded;
console.log([`${rtt} ms${loss ? `, ${loss * 100} % de pertes` : ""}`, `courir ${f(q(all.turn, 0.5))}/${f(q(all.turn, 0.95))} ms`, `frapper ${f(q(all.punch, 0.5))}/${f(q(all.punch, 0.95))} ms`, `accord du coup ${f(q(all.grant, 0.5))}/${f(q(all.grant, 0.95))} ms`, `corrections de plus de 5 px ${f(all.big.length / min, 1)}/min, médiane ${f(q(all.big, 0.5))} px`, `à-coups de ma course ${f((100 * all.jerk) / all.run, 1)} %, de l'autre ${f((100 * all.foeJerk) / all.foeRun, 1)} %`, `sauts de l'autre ${f(all.foe.length / min, 1)}/min`, `coups vus ${all.seen}, échangés ${all.traded}, refusés à tort ${wrong} (${f((100 * wrong) / (all.seen - all.traded))} %)`].join(" | "));
