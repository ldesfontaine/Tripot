#!/usr/bin/env tsx
/*
 * Les gens surgissent-ils ? À temps virtuel, de vrais clients sur un vrai hôte. À chaque image, on compare ce que l'écran devrait montrer
 * (la caméra de l'écran, la lumière de l'écran, l'adversaire là où le montre l'horloge de l'écran) et ce qu'il montre.
 *   tsx scripts/theheist/apparitions.ts [--map=rue,casino,metro] [--rtt=0,60,150] [--secondes=40] [--graines=2] [--joueurs=4]
 *
 *  - premier pixel : retard entre « il devrait se voir » et la première trace de lui ; lisible : quand il est à moitié apparu ;
 *  - à découvert : part du corps déjà dégagée au premier pixel (100 % : il se matérialise en terrain ouvert) ;
 *  - absent : temps, par minute, où l'écran montre l'endroit, éclairé, et personne dedans ;
 *  - caméra seule : part du temps vu qu'un vigile ne doit qu'à sa caméra, pas à ses yeux.
 */
import { St, Team, fromTurn, toTurn, type Input } from "../../packages/shared/src/games/theheist/body.ts";
import { runBench, type Player } from "../../packages/shared/src/games/theheist/bench.ts";
import { Brain } from "../../packages/shared/src/games/theheist/bots.ts";
import { cameraOf } from "../../packages/shared/src/games/theheist/camera.ts";
import { CLASSES } from "../../packages/shared/src/games/theheist/classes.ts";
import { LIT, type LightState } from "../../packages/shared/src/games/theheist/light.ts";
import { MAP_IDS, fieldOf } from "../../packages/shared/src/games/theheist/maps.ts";
import { TICK_MS, type HeistHost, type Scene } from "../../packages/shared/src/games/theheist/net.ts";
import type { MapId } from "../../packages/shared/src/games/theheist/props.ts";
import { Rng } from "../../packages/shared/src/games/theheist/rng.ts";
import { FEEL, GLINT, Phase, canSee, past, pointsOfView, relight } from "../../packages/shared/src/games/theheist/sim.ts";
import type { Space } from "../../packages/shared/src/games/theheist/space.ts";

const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

interface P3 {
  x: number;
  y: number;
  z: number;
}
/** Demi-champ de l'image, en large et en haut. */
const HALF = { h: (46 * Math.PI) / 180, v: (30 * Math.PI) / 180 };
/** Part d'un corps que cette caméra a sous les yeux. */
function bared(space: Space, c: P3, yaw: number, pitch: number, o: P3, h: number): number {
  const d = Math.hypot(o.x - c.x, o.y - c.y) || 1e-6;
  if (Math.abs(wrap(Math.atan2(o.y - c.y, o.x - c.x) - yaw)) > HALF.h || Math.abs(Math.atan2(o.z + h * 0.6 - c.z, d) - pitch) > HALF.v) return 0;
  const [px, py] = [(-(o.y - c.y) / d) * 0.24, ((o.x - c.x) / d) * 0.24];
  let n = 0;
  for (const k of [-1, 0, 1]) for (const e of [0.25, 0.55, 0.85]) if (space.sees(c.x, c.y, c.z, o.x + px * k, o.y + py * k, o.z + h * e)) n++;
  return n / 9;
}

type Cause = "coin" | "lumière" | "tout près" | "désaccord" | "autre";
interface Pop {
  cause: Cause;
  first: number;
  read: number;
  bare: number;
}
interface Watch {
  /** Depuis quand il devrait se voir ; dernière fois qu'un mur le cachait, qu'il était dans le noir (ms). */
  since: number;
  walled: number;
  dark: number;
  shown: boolean;
  open: Pop | null;
  from: number;
}
interface Sum {
  pops: Pop[];
  /** Écran sans personne là où il devrait y avoir quelqu'un (ms), et temps regardé (ms). */
  missing: number;
  watched: number;
  /** Ticks où un vigile voit, et ceux où sa caméra seule voit. */
  seen: number;
  lens: number;
}

function player(slot: number, seed: number, host: () => HeistHost, sum: Sum): Player {
  const watch = new Map<number, Watch>();
  let brain: Brain | null = null;
  let team = -1;
  let last: Input = { b: 0, dir: 0, yaw: 0, pitch: 0 };
  return (s: Scene, net, t) => {
    const w = host().world;
    const a = w.actors[slot]!;
    if (w.phase !== Phase.Play || s.phase !== Phase.Play) return watch.clear(), { b: 0, dir: 0, yaw: last.yaw, pitch: 0 };
    if (!brain || team !== a.team) (team = a.team), (brain = new Brain(new Rng(seed), team === Team.Guard ? "vif" : "prudent", slot));
    const now = t * TICK_MS;
    const me = net.local!;
    const space = net.space!;
    const pitch = wrap(fromTurn(last.pitch));
    const yaw = fromTurn(last.yaw);
    sum.watched += TICK_MS;
    const cam = cameraOf(space, s.map.ceiling, me, team, yaw, pitch);
    const night = CLASSES[me.cls]!.night;
    if (me.st !== St.Down)
      for (const o of w.actors) {
        if (o.team === team || o.gone) continue;
        const p = past(w, o.slot, Math.round(s.tick));
        const k = watch.get(o.slot) ?? { since: -1, walled: -1e9, dark: -1e9, shown: false, open: null, from: 0 };
        watch.set(o.slot, k);
        if (p.k >= 0 || o.body.k >= 0 || p.st === St.Down || o.body.st === St.Down) {
          Object.assign(k, { since: -1, shown: false, open: null });
          continue;
        }
        const bare = bared(space, cam, yaw, pitch, p, p.h);
        const d = Math.hypot(p.x - me.x, p.y - me.y, p.z - me.z);
        const field = fieldOf(s.map);
        const light = Math.max(field.at(p.x, p.y, p.z + p.h * 0.8, s.light as LightState), field.at(p.x, p.y, p.z + p.h * 0.35, s.light as LightState));
        const close = d < (o.bag ? GLINT : FEEL);
        const known = light >= LIT || close || (night > 0 && (d < night || o.body.lamp === 1));
        if (!bare) k.walled = now;
        if (!known) k.dark = now;
        const due = bare > 0 && known;
        if (!due) k.since = -1;
        else if (k.since < 0) k.since = now;
        const pose = s.actors[o.slot];
        const vis = pose?.seen ? pose.vis : 0;
        const shown = vis > 0.01;
        if (due && !shown) sum.missing += TICK_MS;
        if (shown && !k.shown && bared(space, cam, yaw, pitch, pose!, p.h) > 0) {
          const late = k.since < 0 ? 0 : now - k.since;
          const cause: Cause = late > 250 ? "désaccord" : now - k.walled < 300 ? "coin" : now - k.dark < 300 ? (close && light < LIT ? "tout près" : "lumière") : "autre";
          k.open = { cause, first: late, read: -1, bare };
          k.from = now - late;
          sum.pops.push(k.open);
        }
        if (k.open && k.open.read < 0 && vis >= 0.5) k.open.read = now - k.from;
        if (!shown) k.open = null;
        k.shown = shown;
        if (team === Team.Guard && canSee(w, a, o)) {
          sum.seen++;
          if (!canSee(w, a, o, pointsOfView(w, a).slice(0, 1))) sum.lens++;
        }
      }
    last = brain.think(w, a);
    // On ne regarde pas toujours l'horizon : le regard descend et remonte lentement, sauf quand on tire.
    return (last = { ...last, pitch: toTurn(-0.2 + 0.25 * Math.sin(t / 97 + slot)) });
  };
}

const mid = (v: number[], k = 0.5): number => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * k))] ?? 0;
const ms = (v: number[]): string => `${Math.round(mid(v))} / ${Math.round(mid(v, 0.9))}`;
const seconds = Number(arg("secondes", "40"));
const seeds = Number(arg("graines", "2"));
const n = Number(arg("joueurs", "4"));
console.log("| Lieu, aller-retour | Apparitions | Premier pixel (ms, médiane / 9 sur 10) | Lisible (ms) | À découvert | Absent (ms par minute) | Caméra seule | Causes |\n|---|---:|---:|---:|---:|---:|---:|---|");
for (const map of arg("map", MAP_IDS.join(",")).split(",") as MapId[])
  for (const rtt of arg("rtt", "0,60,150").split(",").map(Number)) {
    const sum: Sum = { pops: [], missing: 0, watched: 0, seen: 0, lens: 0 };
    for (let seed = 1; seed <= seeds; seed++) {
      let host: HeistHost | null = null;
      runBench(Array.from({ length: n }, () => ({ rtt, jitter: rtt ? 10 : 0, loss: 0 })), {
        seconds, seed, settings: { map },
        setup: (h) => {
          host = h;
          // Le banc allume tout : on rend au lieu sa nuit.
          h.world.zoneOn = Uint8Array.from(h.world.def.zones, (z) => (z.off ? 0 : 1));
          relight(h.world);
        },
        players: Array.from({ length: n }, (_, i) => player(i, seed * 31 + i, () => host!, sum)),
      });
    }
    const { pops } = sum;
    const share = (c: Cause): number => Math.round((pops.filter((p) => p.cause === c).length / Math.max(1, pops.length)) * 100);
    const causes = (["coin", "lumière", "tout près", "désaccord", "autre"] as const).filter((c) => share(c)).map((c) => `${c} ${share(c)} %`).join(", ");
    console.log(`| ${map}, ${rtt} ms | ${pops.length} | ${ms(pops.map((p) => p.first))} | ${ms(pops.filter((p) => p.read >= 0).map((p) => p.read))} | ${Math.round(mid(pops.map((p) => p.bare)) * 100)} % | ${Math.round((sum.missing / Math.max(1, sum.watched)) * 60_000)} | ${sum.seen ? Math.round((sum.lens / sum.seen) * 100) : 0} % | ${causes} |`);
  }
