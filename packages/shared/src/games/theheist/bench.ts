import { loadMap } from "./maps.js";
import type { Space } from "./space.js";
import { LagQueue } from "../../lag.js";
import { Key, St, Team, heightOf, toTurn, type Body, type Input } from "./body.js";
import { Cls } from "./classes.js";
import { HeistClient, HeistHost, TICK_MS, type Scene } from "./net.js";
import { Rng } from "./rng.js";
import { Phase, type HeistSettings } from "./sim.js";

/*
 * Banc réseau à temps virtuel : un vrai hôte, de vrais clients, le modèle de latence de la plateforme
 * (aller, gigue, perte retransmise à la TCP) entre les deux. Les joueurs simulés ne lisent que l'écran de leur
 * client. On mesure ce qu'un joueur ressent, et si les tirs sont justes vus de chez lui.
 */

export interface Link {
  /** Aller-retour (ms), gigue de chaque trajet (±ms) et perte. */
  rtt: number;
  jitter: number;
  loss: number;
}
export interface Report {
  link: Link;
  team: number;
  /** Ticks entre l'appui et mon mouvement à l'écran. */
  reaction: number;
  median: number;
  p99: number;
  jolts: number;
  /** Tirs partis droit sur un voleur à mon écran, et combien ont touché. */
  aimed: number;
  hits: number;
  /** Coups reçus ; injustes : à l'écran de la victime, elle était à l'abri depuis plus longtemps que le trajet ne l'explique. */
  taken: number;
  unfair: number;
  down: number;
  up: number;
}

/**
 * La grande rue sans ses couverts : le banc mesure le réseau, et ses joueurs ne savent pas contourner un mur. À appeler avant
 * toute partie de ce processus : les lieux y sont partagés.
 */
export function bareStreet(): void {
  for (const small of [true, false]) {
    const { def } = loadMap("rue", small);
    def.solids = def.solids.filter((s) => s.look !== "palissade" && s.look !== "bac");
  }
}

/** Un quart de seconde à découvert sur le serveur, plus mon propre aller-retour : au-delà, le coup viendrait de nulle part. */
const SHELTER = 320;
export type Player = (s: Scene, net: HeistClient, t: number) => Input;
const norm = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Une partie de mon corps dépasse-t-elle : la tête derrière un muret, une épaule entre deux piliers ? */
function exposed(space: Space, a: { x: number; y: number; z: number }, me: Body): boolean {
  const d = Math.hypot(me.x - a.x, me.y - a.y) || 1;
  const [ox, oy] = [(-(me.y - a.y) / d) * 0.3, ((me.x - a.x) / d) * 0.3];
  return [-1, 0, 1].some((k) => [0.57, 0.86].some((z) => space.sees(a.x, a.y, a.z + 1.5, me.x + ox * k, me.y + oy * k, me.z + heightOf(me) * z)));
}

/** De quoi se cacher au dernier moment, posé dans la grande rue : un muret où l'on s'accroupit, un pilier dont on sort. */
export type Cover = "muret" | "pilier";
const SPOT = { x: 22, y: 11.5 } as const;
/** Joue `run` avec ce couvert en place, puis le retire : les lieux sont partagés par tout le processus. */
export function behind<T>(cover: Cover, run: () => T): T {
  const { def } = loadMap("rue", true);
  const was = def.solids;
  def.solids = [...was, cover === "muret" ? { ...SPOT, hw: 0.15, hd: 0.9, z0: 0, z1: 1, look: "bac" } : { ...SPOT, hw: 0.35, hd: 0.35, z0: 0, z1: 3.3, look: "pilier" }];
  try {
    return run();
  } finally {
    def.solids = was;
  }
}
/** Trajet écrit d'avance : caché une seconde et demie, à découvert une demi-seconde, et de nouveau à couvert. */
export function peeker(cover: Cover): Player {
  return (_s, net, t) => {
    const b = net.local!;
    const out = t % 120 >= 90;
    const to = { x: SPOT.x + 0.85, y: SPOT.y - (cover === "pilier" && out ? 1.5 : 0) };
    const d = Math.hypot(to.x - b.x, to.y - b.y);
    return { b: (d > 0.1 ? Key.Move : 0) | (cover === "muret" && !out ? Key.Duck : 0), dir: Math.round((Math.atan2(to.y - b.y, to.x - b.x) / (2 * Math.PI)) * 256) & 255, yaw: toTurn(Math.PI), pitch: 0 };
  };
}
/** Un vigile posté qui guette ce couvert, et tire dès qu'il voit quelqu'un. */
export function sniper(): Player {
  return (s, net) => {
    const b = net.local!;
    const o = s.actors.find((a) => a.team === Team.Thief && a.vis > 0.6 && a.st !== St.Down);
    const [x, y, z] = o ? [o.x, o.y, o.z + (o.duck ? 0.6 : 1.15)] : [SPOT.x + 0.85, SPOT.y, 1.1];
    return { b: o ? Key.Main : 0, dir: 0, yaw: toTurn(Math.atan2(y - b.y, x - b.x)), pitch: toTurn(Math.atan2(z - b.z - 1.55, Math.hypot(x - b.x, y - b.y))) };
  };
}
export const postedAt = { guard: { x: 14, y: SPOT.y }, thief: { x: SPOT.x + 0.85, y: SPOT.y } } as const;

/** Un vigile qui suit et tire sur ce qu'il voit. */
export function chaser(): Player {
  return (s, net, t) => {
    const b = net.local!;
    let best = -1;
    let near = 99;
    for (const a of s.actors) if (a.team === Team.Thief && a.vis > 0.6 && a.k < 0 && a.st !== St.Down && !a.safe) {
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < near) (near = d), (best = a.slot);
    }
    if (best < 0) return { b: Key.Move, dir: (Math.floor(t / 90) * 47) & 255, yaw: ((Math.floor(t / 90) * 47) & 255) * 16, pitch: 0 };
    const o = s.actors[best]!;
    const yaw = Math.atan2(o.y - b.y, o.x - b.x);
    return { b: (near > 5 ? Key.Move : 0) | (near < 18 ? Key.Main : 0), dir: Math.round((yaw / (2 * Math.PI)) * 256) & 255, yaw: toTurn(yaw), pitch: toTurn(Math.atan2(o.z + 0.9 - b.z - 1.55, near)) };
  };
}
export function runner(seed: number): Player {
  const rng = new Rng(seed);
  let dir = rng.int(256);
  let x = 0;
  let y = 0;
  return (_s, net, t) => {
    const b = net.local!;
    if (t % 30 === 0) {
      if (Math.hypot(b.x - x, b.y - y) < 0.8 || rng.chance(0.2)) dir = rng.int(256);
      (x = b.x), (y = b.y);
    }
    return { b: Key.Move | (rng.chance(0.01) ? Key.Jump : 0) | (rng.chance(0.01) ? Key.Duck : 0), dir, yaw: dir * 16, pitch: 0 };
  };
}

export function runBench(links: Link[], o: { seconds: number; seed?: number; settings?: Partial<HeistSettings>; round?: number; setup?: (h: HeistHost) => void; players?: Player[] }): { reports: Report[]; host: HeistHost } {
  const rng = new Rng(o.seed ?? 5);
  const ids = links.map((_, i) => `p${i}`);
  const host = new HeistHost(ids.map((id) => ({ id, name: id, color: 0 })), { maxPlayers: 6, map: "rue", rounds: 4, roundSec: 300, robots: "aucun", ...o.settings }, 77 + (o.seed ?? 0));
  const w = host.world;
  w.phase = Phase.Play;
  w.phaseEnd = w.tick + 99999;
  w.lives = 9999;
  w.eventAt = w.met = 1e9;
  // Le banc mesure le réseau : toutes les lampes allumées, un tireur et un voleur.
  w.light.lamps.fill(1);
  w.zoneOn.fill(1);
  w.actors[0]!.pick = [Cls.Technicien, Cls.Tireur];
  o.setup?.(host);
  let now = 0;
  const timers: { at: number; k: number; fn: () => void }[] = [];
  let order = 0;
  const deps = { now: () => now, random: () => rng.next(), setTimer: (fn: () => void, ms: number) => timers.push({ at: now + ms, k: order++, fn }) };
  const players = links.map((link, i) => {
    const lag = { latencyMs: link.rtt / 2, jitterMs: link.jitter, loss: link.loss };
    return { i, link, net: new HeistClient(i, i + 1), play: o.players?.[i] ?? (w.actors[i]!.team === Team.Guard ? chaser() : runner(40 + i)), up: new LagQueue(lag, deps), down: new LagQueue(lag, deps), phase: rng.range(0, TICK_MS), bytesUp: 0, bytesDown: 0, pressed: -1, reaction: -1, x: 0, y: 0, aimed: 0, hits: 0, taken: 0, unfair: 0, open: -1e9, shots: 0, direct: 0, waiting: 0 };
  });
  for (let t = 0; t < o.seconds * 60; t++) {
    now = t * TICK_MS;
    timers.sort((a, b) => a.at - b.at || a.k - b.k);
    while (timers.length && timers[0]!.at <= now) timers.shift()!.fn();
    for (const p of players) {
      const at = now + p.phase;
      const s = p.net.scene(at, 1);
      const me = p.net.local;
      let input: Input = { b: 0, dir: 0, yaw: 0, pitch: 0 };
      if (s && me) {
        // Avant ma première image, rien ne peut me paraître juste ou injuste.
        if (p.open < 0) p.open = now;
        input = p.play(s, p.net, t);
        if (p.pressed < 0 && input.b & Key.Move && me.st === St.Free) (p.pressed = t), (p.x = me.x), (p.y = me.y);
        const space = p.net.space!;
        // Découvert : un adversaire me voit d'une ligne droite, tel que je le vois.
        for (const a of s.actors) if (a.team !== p.net.team && a.vis > 0.5 && a.st !== St.Down && exposed(space, a, me)) p.open = now;
        // Le tir part-il droit sur un voleur bien visible, à l'écran ?
        if (input.b & Key.Main && me.cdMain <= 1 && me.reload === 0 && me.ammo > 0 && me.st === St.Free) {
          const yaw = (input.yaw / 4096) * 2 * Math.PI;
          const o2 = s.actors.find((a) => a.team === Team.Thief && a.vis > 0.9 && a.k < 0 && !a.safe && a.st !== St.Down && Math.hypot(a.x - me.x, a.y - me.y) < 16 && Math.abs(norm(Math.atan2(a.y - me.y, a.x - me.x) - yaw)) < 0.015);
          const d = o2 ? Math.hypot(o2.x - me.x, o2.y - me.y) : 0;
          if (o2 && space.ray(me.x, me.y, me.z + 1.55, o2.x, o2.y, o2.z + 0.9, false) > d - 0.4 && !s.things.some((q) => Math.hypot(q.x - me.x, q.y - me.y) < d && Math.abs(norm(Math.atan2(q.y - me.y, q.x - me.x) - yaw)) < 0.3)) p.aimed++, p.shots++;
        }
      }
      const data = p.net.tickInput(input, at);
      if (p.pressed >= 0 && p.reaction < 0 && p.net.local && Math.hypot(p.net.local.x - p.x, p.net.local.y - p.y) > 0.0005) p.reaction = t - p.pressed;
      p.bytesUp += data.length;
      p.up.push(() => void host.input(ids[p.i]!, data));
      p.net.mine.length = 0;
      for (const e of p.net.takeEvents(at)) {
        if (e.e === "shot" && e.h === p.i) {
          p.direct += e.n;
          if (p.shots > 0) p.shots--, (p.hits += e.n), (p.waiting += e.n ? 0 : 1);
        }
        // Un coup resté en suspens se confirme après le tir.
        if (e.e === "hit" && e.n === p.i) p.direct > 0 ? p.direct-- : p.waiting > 0 && (p.waiting--, p.hits++);
        if (e.e === "hit" && e.h === p.i) {
          p.taken++;
          if (now - p.open > SHELTER + p.link.rtt) p.unfair++;
        }
      }
    }
    host.step();
    if (host.fresh)
      for (const p of players) {
        const data = host.snapshotFor(ids[p.i]!)!;
        p.bytesDown += data.length;
        p.down.push(() => void p.net.onSnapshot(data, now));
      }
  }
  const reports = players.map((p): Report => {
    const c = [...p.net.corrections].sort((a, b) => a - b);
    return { link: p.link, team: w.actors[p.i]!.team, reaction: p.reaction, median: c[Math.floor(c.length / 2)] ?? 0, p99: c[Math.floor(c.length * 0.99)] ?? 0, jolts: c.filter((x) => x > 0.3).length / Math.max(1, c.length), aimed: p.aimed, hits: p.hits, taken: p.taken, unfair: p.unfair, down: p.bytesDown / o.seconds, up: p.bytesUp / o.seconds };
  });
  return { reports, host };
}
