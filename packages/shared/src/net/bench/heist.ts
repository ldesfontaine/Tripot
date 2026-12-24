import { loadMap } from "../../games/theheist/maps.js";
import { chaser, peeker, postedAt, sniper, type Player } from "../../games/theheist/bench.js";
import { Key, St, Team, aimOf, eyeOf, heightOf, newBody, toTurn, type Body, type Input } from "../../games/theheist/body.js";
import { CLASSES, Cls } from "../../games/theheist/classes.js";
import { HeistClient, HeistHost, type Scene } from "../../games/theheist/net.js";
import { LYING, Phase, past, rayMan, type World } from "../../games/theheist/sim.js";
import { Rng } from "../../games/theheist/rng.js";
import type { Space } from "../../games/theheist/space.js";
import type { Duel, Pose } from "./duel.js";

/*
 * TheHeist sur le banc commun : un vigile qui poursuit et tire, un voleur qui court, dans la grande rue
 * éclairée. Mêmes règles de jugement que games/theheist/bench.ts, dont le lien n'est pas
 * réglable de l'extérieur. Appeler `bareStreet()` une fois avant.
 */

const PACE = 5 / 60;
const SHELTER = 320;
const norm = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const ACTS = Key.Main | Key.Jump | Key.Use;

function exposed(space: Space, a: { x: number; y: number; z: number }, me: Body): boolean {
  const d = Math.hypot(me.x - a.x, me.y - a.y) || 1;
  const [ox, oy] = [(-(me.y - a.y) / d) * 0.3, ((me.x - a.x) / d) * 0.3];
  return [-1, 0, 1].some((k) => [0.57, 0.86].some((z) => space.sees(a.x, a.y, a.z + 1.5, me.x + ox * k, me.y + oy * k, me.z + heightOf(me) * z)));
}

/** Ils restent autour du même endroit, et y sont reposés à chaque retour en jeu : sans cela ils se perdent de vue. */
const RING = { x: 16, y: 10.2, r: 3 } as const;
const heading = (a: number): Pick<Input, "dir" | "yaw"> => ({ dir: Math.round((a / (2 * Math.PI)) * 256) & 255, yaw: toTurn(a) });
function dodger(seed: number): Player {
  const rng = new Rng(seed);
  let dir = 0;
  return (_s, net, t) => {
    const b = net.local!;
    if (t % 30 === 0) dir = Math.hypot(b.x - RING.x, b.y - RING.y) > RING.r ? Math.atan2(RING.y - b.y, RING.x - b.x) : rng.next() * 2 * Math.PI;
    return { b: Key.Move | (rng.chance(0.02) ? Key.Jump : 0), ...heading(dir), pitch: 0 };
  };
}
function hunter(): Player {
  const chase = chaser();
  return (s, net, t) => {
    const b = net.local!;
    if (s.actors.some((a) => a.team === Team.Thief && a.vis > 0.6 && a.st !== St.Down && !a.safe)) {
      // Il relâche l'arme une fois par seconde : dans une rue bien éclairée, il tiendrait sinon le même appui toute la partie, et le banc n'en verrait aucun.
      const input = chase(s, net, t);
      return t % 60 < 2 ? { ...input, b: input.b & ~Key.Main } : input;
    }
    const away = Math.hypot(b.x - RING.x, b.y - RING.y) > 2;
    return { b: away ? Key.Move : 0, ...heading(away ? Math.atan2(RING.y - b.y, RING.x - b.x) : t / 40), pitch: 0 };
  };
}

/** Même règle que `sheltered` dans sim.ts, qui n'est pas exportée : à l'abri depuis plus d'un quart de seconde. */
const COVER = 14;
/**
 * Un tir parti dans le vide : il aurait touché quelqu'un là où le tireur le voyait, mais la règle d'abri le refuse. Le jeu a
 * raison, ce n'est pas une faute du réseau.
 */
function refused(w: World, by: number, on: number): boolean {
  const a = w.actors[by]!;
  const b = a.body;
  const g = CLASSES[b.cls]!.weapon;
  const u = aimOf(a.aim);
  const z = eyeOf(b);
  const p = past(w, on, a.view);
  const wall = w.space.ray(b.x, b.y, z, b.x + u.x * g.range, b.y + u.y * g.range, z + u.z * g.range, false);
  const at = (k: number) => rayMan({ ...p, x: p.x + Math.cos(p.face) * k, y: p.y + Math.sin(p.face) * k }, b.x, b.y, z, u, 0.34 + g.fat);
  if ((p.flat ? Math.min(...LYING.map(at)) : at(0)) >= wall) return false;
  return [0, COVER / 2, COVER].every((t) => {
    const q = past(w, on, w.tick - t);
    return ![0.85, 0.3].some((k) => w.space.sees(b.x, b.y, z, q.x, q.y, q.z + q.h * k));
  });
}

/** Deux piliers à 3,6 m l'un de l'autre : traverser prend deux tiers de seconde. */
const SIDES = [8.6, 12.2] as const;
const LANE = 16.5;
export function betweenPillars<T>(run: () => T): T {
  const { def } = loadMap("rue", true);
  const was = def.solids;
  def.solids = [...was, ...SIDES.map((y) => ({ x: LANE, y, hw: 0.35, hd: 0.45, z0: 0, z1: 3.3, look: "pilier" }))];
  try {
    return run();
  } finally {
    def.solids = was;
  }
}
/** Toutes les deux secondes, il passe d'un pilier à l'autre en courant. `CROSS` : le tick où il part. */
const CROSS = 90;
function crosser(still: () => boolean): Player {
  return (_s, net, t) => {
    const b = net.local!;
    const to = { x: LANE + 0.85, y: SIDES[Math.floor((t + 120 - CROSS) / 120) % 2]! };
    const d = Math.hypot(to.x - b.x, to.y - b.y);
    return { b: d > 0.12 && !still() ? Key.Move : 0, dir: Math.round((Math.atan2(to.y - b.y, to.x - b.x) / (2 * Math.PI)) * 256) & 255, yaw: toTurn(Math.PI), pitch: 0 };
  };
}
/**
 * Un vigile qui surveille le milieu du passage et tire dès qu'il peut toucher, à un dixième de seconde près : réglé comme une
 * horloge, quinze passages identiques n'en vaudraient qu'un.
 */
function warden(seed: number): Player {
  const rng = new Rng(seed);
  let [seen, wait] = [0, 0];
  return (s, net) => {
    const b = net.local!;
    const o = s.actors.find((a) => a.team === Team.Thief && a.vis > 0.6 && a.st !== St.Down);
    const [x, y, z] = o ? [o.x, o.y, o.z + 1.15] : [LANE + 0.85, 10.4, 1.1];
    // Un bout d'épaule derrière un pilier ne vaut pas une balle : il attend de voir le corps.
    const far = Math.hypot(x - b.x, y - b.y);
    const clear = !!o && net.space!.ray(b.x, b.y, b.z + 1.55, x, y, z, false) > far - 0.4;
    if (!clear) (seen = 0), (wait = Math.floor(rng.next() * 7));
    else seen++;
    return { b: seen > wait ? Key.Main : 0, dir: 0, yaw: toTurn(Math.atan2(y - b.y, x - b.x)), pitch: toTurn(Math.atan2(z - b.z - 1.55, far)) };
  };
}

/**
 * `traversée` : d'un pilier à l'autre, à lancer dans `betweenPillars` ; `still` : il s'arrête où il est, pour feinter sans tricher.
 * `chasse` : poursuite à découvert. `couvert` : un vigile guette un voleur qui sort d'un pilier une demi-seconde et y
 * retourne ; à lancer dans `behind("pilier", …)`, qui pose le pilier.
 */
export function heistDuel(seed: number, rtt: number, scene: "chasse" | "couvert" | "traversée" = "chasse", still: () => boolean = () => false): Duel {
  const ids = ["p0", "p1"];
  const host = new HeistHost(ids.map((id) => ({ id, name: id, color: 0 })), { maxPlayers: 6, map: "rue", rounds: 4, roundSec: 300 }, 77 + seed);
  const w = host.world;
  w.phase = Phase.Play;
  w.phaseEnd = w.tick + 1e6;
  w.lives = 1e4;
  w.eventAt = w.met = 1e9;
  w.light.lamps.fill(1);
  w.zoneOn.fill(1);
  for (const t of w.things) t.k = -1;
  // Toujours un vigile armé en premier, un voleur en second.
  const guard = w.actors.findIndex((a) => a.team === Team.Guard);
  const arm = w.actors[guard]!;
  arm.pick = [Cls.Technicien, Cls.Tireur];
  arm.body = Object.assign(newBody(Cls.Tireur), { x: arm.body.x, y: arm.body.y, z: arm.body.z });
  const slot = [guard, 1 - guard];
  // Il encaisse sans tomber : un voleur à terre ne mesure rien.
  w.actors[1 - guard]!.hp = 1e6;
  const gather = (): void => {
    if (scene !== "chasse") return;
    slot.forEach((n, k) => {
      const b = w.actors[n]!.body;
      if (b.st !== St.Down && Math.hypot(b.x - RING.x, b.y - RING.y) > RING.r + 6) Object.assign(b, { x: RING.x + (k ? 3 : -3), y: RING.y, z: 0, vx: 0, vy: 0, vz: 0 });
    });
  };
  gather();
  if (scene === "couvert") slot.forEach((n, k) => Object.assign(w.actors[n]!.body, k ? postedAt.thief : postedAt.guard));
  if (scene === "traversée") slot.forEach((n, k) => Object.assign(w.actors[n]!.body, { x: k ? LANE + 0.85 : LANE - 5.7, y: k ? SIDES[0] : 10.4 }));
  const net = slot.map((s, k) => new HeistClient(s, k + 1));
  const bots = scene === "traversée" ? [warden(90 + seed), crosser(still)] : scene === "couvert" ? [sniper(), peeker("pilier")] : [hunter(), dodger(40 + seed)];
  const prev = [0, 0];
  const seq = [0, 0];
  const open = [-1e9, -1e9];
  /** Chaque tir parti à l'écran, dans l'ordre : droit sur quelqu'un, ou non. */
  const shots: { at: number; aimed: boolean }[][] = [[], []];
  const waiting: Duel["presses"][] = [[], []];
  let beat = 0;
  /** Chaque tir du vigile, dans l'ordre : la règle d'abri l'a-t-elle refusé ? Jugé à l'instant où il part. */
  const verdicts: boolean[] = [];
  w.events.push = (...list) => {
    for (const e of list) if (e.e === "shot" && e.h === slot[0]) verdicts.push(!e.n && refused(w, slot[0]!, slot[1]!));
    return Array.prototype.push.apply(w.events, list);
  };
  const scenes = [null, null] as (Scene | null)[];
  const inner = host as unknown as { net: { play(r: { slot: number }, c: { seq: number }): void } };
  /** Commandes vraiment jouées à ce tick, par place. */
  const ran: Set<number>[] = [new Set(), new Set()];
  const play = inner.net.play;
  inner.net.play = function (r, c) {
    ran[r.slot]!.add(c.seq);
    play.call(this, r, c);
  };

  const d: Duel = {
    pace: PACE,
    unit: "m",
    marks: [],
    presses: [],
    look(k, now) {
      const c = net[k]!;
      const s = (scenes[k] = c.scene(now, 1));
      const me = c.local;
      // Un tir annoncé et jamais confirmé ne doit pas prendre la place des suivants.
      while (shots[k]!.length && now - shots[k]![0]!.at > 3500) shots[k]!.shift();
      for (const e of c.takeEvents(now)) {
        if (e.e !== "shot" && e.e !== "hit") continue;
        const covered = e.e === "shot" && e.h === slot[0] && k === 0 ? verdicts.shift() : false;
        if (e.e === "shot" && e.h === slot[k] && shots[k]!.length) {
          const { at, aimed } = shots[k]!.shift()!;
          if (!aimed) continue;
          if (e.n) d.marks.push({ who: k, at, what: "counted" });
          else if (covered) d.marks.push({ who: k, at, what: "sheltered" });
        }
        if (e.e === "hit" && e.h === slot[k]) {
          d.marks.push({ who: k, at: now, what: "taken" });
          if (now - open[k]! > SHELTER + rtt) d.marks.push({ who: k, at: now, what: "unfair" });
        }
      }
      if (!s || !me) return { me: null, foe: null };
      if (open[k]! < 0) open[k] = now;
      const a = s.actors[slot[1 - k]!]!;
      if (a.vis > 0.5 && a.st !== St.Down && exposed(c.space!, a, me)) open[k] = now;
      const mine = s.actors[slot[k]!]!;
      const at = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y, z: p.z });
      const foe: Pose | null = a.vis > 0.6 ? { ...at(a), vx: a.speed / 60, vy: 0, vz: 0, free: a.st !== St.Down && !a.safe } : null;
      return { me: { ...at(mine), vx: me.vx / 60, vy: me.vy / 60, vz: me.vz / 60, free: me.st !== St.Down && c.self.safe === 0 }, foe };
    },
    play(k, now, t) {
      beat = t;
      const c = net[k]!;
      const s = scenes[k];
      const me = c.local;
      let input: Input = { b: 0, dir: 0, yaw: 0, pitch: 0 };
      let aimed = false;
      if (s && me) {
        input = bots[k]!(s, c, t);
        // Le tir part-il droit sur un voleur bien visible, à l'écran ?
        if (k === 0 && input.b & Key.Main && me.cdMain <= 1 && me.reload === 0 && me.ammo > 0 && me.st === St.Free) {
          const o = s.actors[slot[1]!]!;
          const [dx, dy] = [o.x - me.x, o.y - me.y];
          const far = Math.hypot(dx, dy);
          const straight = Math.abs(norm(Math.atan2(dy, dx) - (input.yaw / 4096) * 2 * Math.PI)) < 0.015;
          if (o.vis > 0.9 && o.k < 0 && !o.safe && o.st !== St.Down && far < 16 && straight && c.space!.ray(me.x, me.y, me.z + 1.55, o.x, o.y, o.z + 0.9, false) > far - 0.4) {
            aimed = true;
          }
        }
      }
      const bytes = c.tickInput(input, now);
      let able = !!me && me.st === St.Free && me.ground === 1 && !me.duck;
      // Le client numérote lui-même, et ne garde pas les gestes faits pendant l'arrêt qu'il affiche.
      const own = (c as unknown as { net: { seq: number; pending: { seq: number }[] } }).net;
      seq[k] = own.seq;
      const kept = own.pending.at(-1)?.seq === own.seq;
      able &&= kept;
      // Pendant l'arrêt affiché, l'arme ne part pas à l'écran : ce n'est pas un coup vu.
      if (aimed && !kept) (aimed = false), d.marks.push({ who: k, at: now, what: "held" });
      if (c.mine.splice(0).some((e) => e.e === "fire")) {
        shots[k]!.push({ at: now, aimed });
        if (aimed) d.marks.push({ who: k, at: now, what: "seen" });
      }
      if (input.b & ~prev[k]! & ACTS) {
        const p = { who: k, seq: seq[k]!, at: now, played: -1 };
        d.presses.push(p);
        waiting[k]!.push(p);
      }
      prev[k] = input.b;
      const a = (input.dir / 256) * 2 * Math.PI;
      return { bytes, dir: input.b & Key.Move ? { x: Math.cos(a), y: Math.sin(a) } : { x: 0, y: 0 }, able };
    },
    receive: (k, bytes, now) => void net[k]!.onSnapshot(bytes, now),
    corrections: (k) => net[k]!.corrections,
    input: (k, bytes) => void host.input(ids[slot[k]!]!, bytes),
    step(now) {
      const hp = slot.map((s) => w.actors[s]!.hurt);
      host.step();
      gather();
      slot.forEach((s, k) => {
        const run = new Set(ran[s]);
        ran[s]!.clear();
        for (const p of waiting[k]!) if (run.has(p.seq)) p.played = now;
        waiting[k] = waiting[k]!.filter((p) => p.played < 0);
        if (w.actors[slot[1 - k]!]!.hurt !== hp[1 - k]) d.marks.push({ who: k, at: now, what: "landed" });
      });
    },
    fresh: () => host.fresh,
    snapshot: (k) => host.snapshotFor(ids[slot[k]!]!),
    truth(k) {
      const a = w.actors[slot[k]!]!;
      const b = a.body;
      return { x: b.x, y: b.y, z: b.z, vx: b.vx / 60, vy: b.vy / 60, vz: b.vz / 60, free: b.st !== St.Down && a.safe === 0 };
    },
    tempting(k) {
      // Il coupe juste avant de sortir : il voit tout, et le serveur le croit encore à l'abri.
      if (scene === "couvert" && k === 1) return beat % 120 === 88;
      if (scene === "traversée" && k === 1) return beat % 120 === CROSS - 1;
      const s = scenes[k];
      const [a, b] = s ? [s.actors[slot[k]!]!, s.actors[slot[1 - k]!]!] : [];
      return !!a && !!b && b.vis > 0.6 && b.st !== St.Down && Math.hypot(a.x - b.x, a.y - b.y) < 15;
    },
    over: () => w.phase !== Phase.Play,
  };
  return d;
}
