import { Btn } from "../../binary.js";
import type * as Net from "../../games/thestick/net.js";
import type * as Robot from "../../games/thestick/robot.js";
import type { Duel, Pose } from "./duel.js";
import { seeded } from "./spikes.js";

/*
 * TheStick sur le banc commun, sans y toucher. Le réseau est reçu en paramètre : on peut mesurer la version
 * d'une autre branche. Sans objets ni événements, chaque coup est un coup de poing, donc facile à juger.
 */

export interface StickKit {
  net: Pick<typeof Net, "BrHost" | "BrClient">;
  robot: Pick<typeof Robot, "robotKeys">;
}
const PACE = 430 / 60;
/** Allonge d'un poing, corps compris : au-delà, à mon écran, le coup vient de nulle part. */
const REACH = 170;
const [STUN, DEAD] = [3, 4];
/** Même tolérance que TheHeist : un quart de seconde à découvert sur le serveur, plus l'aller-retour. */
const SHELTER = 320;

/** Le réseau d'avant le module : une version plus ancienne se mesure encore, par TRIPOT_STICK. */
interface Queue {
  queue: { seq: number }[];
  skip: number;
}
interface Inside {
  remotes?: Map<string, Queue>;
  net?: { play(r: { slot: number }, c: { seq: number }): void };
}
/** Le client du module numérote lui-même, et ne garde pas les gestes faits pendant l'arrêt qu'il affiche. */
interface Own {
  net?: { lastSeq: number; pending: { seq: number }[] };
}

export function stickDuel(kit: StickKit, arena: string, seed: number, rtt: number): Duel {
  const ids = ["a", "b"];
  const settings = { mode: "ffa", lives: 99, roundSec: 3600, items: false, events: undefined, arena } as const;
  const host = new kit.net.BrHost(ids.map((id, color) => ({ id, name: id, color })), settings, seed);
  const net = [0, 1].map((k) => new kit.net.BrClient(k, arena));
  const minds = [0, 1].map((k) => ({ random: seeded(seed * 31 + k), greed: 0.5, caution: 0.7 }));
  const keys = [0, 0];
  const seq = [0, 0];
  const near = [-1e9, -1e9];
  const claims: { seq: number; at: number }[][] = [[], []];
  const waiting: Duel["presses"][] = [[], []];
  const inside = host as unknown as Inside;
  /** Commandes vraiment jouées à ce tick, par place. */
  const ran: Set<number>[] = [new Set(), new Set()];
  if (inside.net) {
    const play = inside.net.play;
    inside.net.play = function (r, c) {
      ran[r.slot]!.add(c.seq);
      play.call(this, r, c);
    };
  }
  const pose = (f: { x: number; y: number; vx: number; vy: number; act: number; inv: number; stop: number }): Pose => ({ x: f.x, y: f.y, z: 0, vx: f.stop ? 0 : f.vx / 60, vy: f.stop ? 0 : f.vy / 60, vz: 0, free: f.act !== STUN && f.act !== DEAD && f.inv === 0 });
  const screen = [null, null] as (ReturnType<(typeof net)[0]["render"]> | null)[];

  const d: Duel = {
    pace: PACE,
    unit: "px",
    marks: [],
    presses: [],
    look(k, now) {
      const c = net[k]!;
      const s = (screen[k] = c.render(now));
      if (!s) return { me: null, foe: null };
      const [me, foe] = [s.fighters[k]!, s.fighters[1 - k]!];
      if (Math.abs(me.x - foe.x) < REACH && Math.abs(me.y - foe.y) < REACH) near[k] = now;
      for (const e of c.events.splice(0))
        if (e.e === "hit" && e.v === k && e.a !== k) {
          d.marks.push({ who: k, at: now, what: "taken" });
          if (now - near[k]! > SHELTER + rtt) d.marks.push({ who: k, at: now, what: "unfair" });
        }
      return { me: pose(me), foe: pose(foe) };
    },
    play(k, now) {
      const c = net[k]!;
      const s = screen[k];
      const me = c.local;
      const was = keys[k]!;
      if (s && me) {
        const tick = Math.round(c.stageTick(now));
        const env = c.env(tick);
        keys[k] = kit.robot.robotKeys({ arena, tick, solids: env.solids, hazard: null, fighters: s.fighters, items: [], friends: () => false }, k, was, minds[k]!);
      }
      const b = keys[k]!;
      const bytes = c.tickInput(b, now);
      const own = (c as unknown as Own).net;
      const kept = !own || own.pending.at(-1)?.seq === own.lastSeq;
      const able = !!me && me.act === 0 && me.stop === 0 && kept;
      seq[k] = own ? own.lastSeq : (seq[k]! + 1) & 0xffff;
      // Pendant l'arrêt affiché, le coup ne part pas à l'écran : ce n'est pas un coup vu.
      if (!kept && b & ~was & Btn.Attack && d.tempting(k)) d.marks.push({ who: k, at: now, what: "held" });
      c.decay(1000 / 60);
      for (const _ of c.touches.splice(0)) claims[k]!.push({ seq: seq[k]!, at: now }), d.marks.push({ who: k, at: now, what: "seen" });
      if (b & ~was & (Btn.Attack | Btn.Jump)) {
        const p = { who: k, seq: seq[k]!, at: now, played: -1 };
        d.presses.push(p);
        waiting[k]!.push(p);
      }
      return { bytes: bytes.length ? bytes : null, dir: { x: (b & Btn.Right ? 1 : 0) - (b & Btn.Left ? 1 : 0), y: 0 }, able };
    },
    receive: (k, bytes, now) => void net[k]!.onSnapshot(bytes, now),
    corrections: (k) => net[k]!.corrections,
    input: (k, bytes) => void host.input(ids[k]!, bytes),
    step(now) {
      for (const s of ran) s.clear();
      const before = ids.map((id) => {
        const r = inside.remotes?.get(id);
        if (!r) return null;
        // Ceux-là seront jetés : le serveur a joué sans eux.
        return { seqs: r.queue.map((q) => q.seq), skip: Math.min(r.skip, r.queue.length) };
      });
      const events = host.step();
      ids.forEach((id, k) => {
        const old = before[k];
        const left = new Set(inside.remotes?.get(id)?.queue.map((q) => q.seq));
        const run = old ? new Set(old.seqs.slice(old.skip).filter((q) => !left.has(q))) : ran[k]!;
        for (const p of waiting[k]!) if (run.has(p.seq)) p.played = now;
        waiting[k] = waiting[k]!.filter((p) => p.played < 0);
        const done = host.world.fighters[k]!.lastSeq;
        let hits = 0;
        for (const e of events) if (e.e === "hit" && e.a === k && e.v !== k) hits++, d.marks.push({ who: k, at: now, what: "landed" });
        const list = claims[k]!;
        while (hits-- > 0 && list.length && list[0]!.seq <= done) d.marks.push({ who: k, at: list.shift()!.at, what: "counted" });
        while (list.length && list[0]!.seq < done - 3) list.shift();
      });
    },
    fresh: () => host.hasFreshSnapshot,
    snapshot: (k) => host.snapshotFor(ids[k]!)!,
    truth: (k) => pose(host.world.fighters[k]!),
    tempting(k) {
      const f = screen[k]?.fighters;
      return !!f && f[k]!.act !== DEAD && f[1 - k]!.act !== DEAD && Math.abs(f[k]!.x - f[1 - k]!.x) < 260 && Math.abs(f[k]!.y - f[1 - k]!.y) < 130;
    },
    over: () => host.world.ended !== null,
  };
  return d;
}
