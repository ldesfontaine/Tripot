import { NetClient, NetHost, type Image, type NetRules } from "../index.js";
import type { Duel, Pose, Press } from "./duel.js";
import { PUSHED, RADIUS, REACH, newDisc, palets, type Disc, type Keys, type Palet } from "./palets.js";
import { seeded } from "./spikes.js";

/** Les palets sur le banc commun, de deux à six joueurs : le module lui-même, avec ses vrais messages. */

const SHELTER = 320;
/** Vus tous deux à l'arrêt, deux palets hors d'atteinte ne peuvent pas se toucher : marge comprise. */
const NEAR = REACH + 40;
/** Une poussée reçue s'affiche un trajet plus tard, plus un instantané et un tick de lecture (ms) : on peut frapper entre-temps. */
const UNAWARE = 70;
/** Temps après un retour au centre pendant lequel un bond est permis. */
const SETTLE = 200;

export function paletsDuel(players: number, seed: number, rtt: number): Duel {
  const ids = Array.from({ length: players }, (_, k) => `p${k}`);
  const waiting: Press[][] = ids.map(() => []);
  let clock = 0;
  const rules: NetRules<Disc, Palet, Keys> = {
    ...palets,
    play(w, slot, i, when) {
      const done = remotes.get(ids[slot]!)!.done;
      if (i.push) for (const p of waiting[slot]!) if (p.seq === done) p.played = clock;
      waiting[slot] = waiting[slot]!.filter((p) => p.seq > done);
      palets.play(w, slot, i, when);
    },
  };
  const world = newDisc(players);
  const host = new NetHost(rules, world, ids);
  const remotes = (host as unknown as { remotes: Map<string, { done: number }> }).remotes;
  const net = ids.map((_, k) => new NetClient(palets, k, k + 1));
  const random = ids.map((_, k) => seeded(seed * 31 + k));
  const images: (Image<Palet> | null)[] = ids.map(() => null);
  const goal = ids.map(() => ({ foe: 0, x: 0, y: 0 }));
  const near = ids.map(() => -1e9);
  const claims: { seq: number; at: number }[][] = ids.map(() => []);
  const jumped = ids.map(() => ids.map(() => ({ warp: 0, at: -1e9 })));
  const real = ids.map(() => ({ warp: 0, at: -1e9 }));
  /** Dernière poussée reçue, au serveur. */
  const pushed = ids.map(() => -1e9);
  const pose = (p: Pick<Palet, "x" | "y" | "vx" | "vy" | "warp">, was: { warp: number; at: number }, now: number): Pose => {
    if (p.warp !== was.warp) (was.warp = p.warp), (was.at = now);
    return { x: p.x, y: p.y, z: 0, vx: p.vx, vy: p.vy, vz: 0, free: now - was.at > SETTLE };
  };

  const d: Duel = {
    players,
    pace: palets.pace,
    unit: "px",
    marks: [],
    presses: [],
    look(k, now) {
      const image = (images[k] = net[k]!.image(now));
      if (!image?.me) return { me: null, foe: null };
      const me = image.me;
      if (image.movers.some((m) => m.id !== k && Math.hypot(m.x - me.x, m.y - me.y) < NEAR)) near[k] = now;
      for (const e of image.events)
        if (e.kind === PUSHED && e.who === k) {
          d.marks.push({ who: k, at: now, what: "taken" });
          if (now - near[k]! > SHELTER + rtt) d.marks.push({ who: k, at: now, what: "unfair" });
        }
      const o = image.movers.find((m) => m.id === (k + 1) % players);
      return { me: pose(me, jumped[k]![k]!, now), foe: o ? pose(o, jumped[k]![o.id]!, now) : null };
    },
    play(k, now, t) {
      const image = images[k];
      const me = image?.me;
      const g = goal[k]!;
      const rnd = random[k]!;
      let keys: Keys = { dx: 0, dy: 0, push: false };
      let hit = false;
      if (me) {
        if (t % 40 === 0) Object.assign(g, { foe: (k + 1 + Math.floor(rnd() * (players - 1))) % players, x: rnd() * 80 - 40, y: rnd() * 80 - 40 });
        const o = image.movers.find((m) => m.id === g.foe)!;
        const home = Math.hypot(me.x, me.y) > RADIUS * 0.7;
        const [dx, dy] = home ? [-me.x, -me.y] : [o.x + g.x - me.x, o.y + g.y - me.y];
        const sign = (v: number) => (Math.abs(v) < 12 ? 0 : Math.sign(v));
        hit = me.cd === 0 && image.movers.some((m) => m.id !== k && m.vis === 1 && Math.hypot(m.x - me.x, m.y - me.y) < REACH);
        keys = { dx: sign(dx), dy: sign(dy), push: (hit && rnd() < 0.3) || rnd() < 0.005 };
      }
      const bytes = net[k]!.tick(keys, now);
      const { seq, pending } = net[k] as unknown as { seq: number; pending: { seq: number }[] };
      const able = pending.at(-1)?.seq === seq;
      if (keys.push && me?.cd === 0) {
        const p = { who: k, seq, at: now, played: -1 };
        d.presses.push(p);
        waiting[k]!.push(p);
        // L'écran ne montre l'effet que si les réponses arrivent.
        if (hit && able && image!.sure) claims[k]!.push({ seq, at: now }), d.marks.push({ who: k, at: now, what: "seen" });
      }
      return { bytes, dir: { x: keys.dx, y: keys.dy }, able: able && !!me };
    },
    receive: (k, bytes, now) => net[k]!.receive(bytes, now),
    corrections: (k) => net[k]!.corrections,
    input(k, bytes) {
      if (!host.input(ids[k]!, bytes)) throw new Error("paquet refusé");
    },
    step(now) {
      clock = now;
      host.step();
      const taken = world.pushes;
      ids.forEach((id, k) => {
        const done = remotes.get(id)!.done;
        const lands = taken.some((p) => p.by === k);
        const hit = lands ? claims[k]!.find((q) => q.seq <= done) : undefined;
        if (lands) d.marks.push({ who: k, at: now, what: "landed" });
        if (hit) d.marks.push({ who: k, at: hit.at, what: "counted" });
        for (const q of claims[k]!) if (q.seq <= done && q !== hit && pushed[k]! >= q.at - UNAWARE - rtt / 2) d.marks.push({ who: k, at: q.at, what: "traded" });
        claims[k] = claims[k]!.filter((q) => q.seq > done);
        if (taken.some((p) => p.on === k)) pushed[k] = now;
      });
    },
    fresh: () => true,
    snapshot: (k) => host.snapshotFor(ids[k]!),
    truth: (k) => pose(world.list[k]!, real[k]!, clock),
    tempting(k) {
      const image = images[k];
      const me = image?.me;
      return !!me && image.movers.some((m) => m.id !== k && Math.hypot(m.x - me.x, m.y - me.y) < 150);
    },
    over: () => false,
  };
  return d;
}
