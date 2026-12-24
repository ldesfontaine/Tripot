#!/usr/bin/env tsx
/*
 * De la touche à l'image : combien de temps avant que mon corps, puis la caméra, bougent à l'écran ; et ce que dure un départ, un arrêt, un saut.
 *   tsx scripts/theheist/ressenti.ts [--essais=24] [--lignes=touche,regles,camera]
 * Le vrai client, le vrai hôte et la vraie caméra, à temps virtuel : images à 60 par seconde, gestes lus sur leur minuterie de 8 ms. La touche tombe
 * n'importe quand dans l'image. Ni le clavier, ni la carte graphique, ni l'écran ne sont comptés : ils s'ajoutent, comme dans tous les jeux.
 */
import { Key, Team, TICK_RATE, newBody, stepBody, type Body, type Env, type Input } from "../../packages/shared/src/games/theheist/body.ts";
import { Chase } from "../../packages/shared/src/games/theheist/camera.ts";
import { CLASSES } from "../../packages/shared/src/games/theheist/classes.ts";
import { HeistClient, HeistHost, TICK_MS } from "../../packages/shared/src/games/theheist/net.ts";
import { Rng } from "../../packages/shared/src/games/theheist/rng.ts";
import { Phase } from "../../packages/shared/src/games/theheist/sim.ts";
import { Space } from "../../packages/shared/src/games/theheist/space.ts";
import { bareStreet } from "../../packages/shared/src/games/theheist/bench.ts";
import { LagQueue } from "../../packages/shared/src/lag.ts";

const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const tries = Number(arg("essais", "24"));
const lines = arg("lignes", "touche,regles,camera").split(",");
const mid = (l: number[]): number => [...l].sort((a, b) => a - b)[l.length >> 1] ?? NaN;
const top = (l: number[]): number => [...l].sort((a, b) => a - b)[Math.floor(l.length * 0.95)] ?? NaN;
const DIR = 0;

if (lines.includes("touche")) {
  bareStreet();
  /** Ce qu'on demande, et ce qui doit bouger d'autant (m) : le corps, puis la caméra. */
  const cases: [string, (on: boolean) => number, (a: { x: number; y: number; z: number }, o: { x: number; y: number; z: number }) => number, number][] = [
    ["Avancer", (on) => (on ? Key.Move : 0), (a, o) => Math.hypot(a.x - o.x, a.y - o.y), 0.02],
    ["S'arrêter", (on) => (on ? 0 : Key.Move), () => 0, 0],
    ["Sauter", (on) => (on ? Key.Jump : 0), (a, o) => a.z - o.z, 0.02],
    ["S'accroupir", (on) => (on ? Key.Duck : 0), (a, o) => o.z - a.z, 0.02],
  ];
  console.log("| Touche | Aller-retour | Le corps bouge | La caméra bouge (2 cm) | La caméra a fait 25 cm |\n|---|---|---:|---:|---:|");
  for (const [name, keys, gap, least] of cases.filter((c) => c[3]))
    for (const rtt of [0, 150, 300]) {
      const seen: number[][] = [[], [], []];
      for (let n = 0; n < tries; n++) {
        const host = new HeistHost([{ id: "a", name: "A", color: 0 }, { id: "b", name: "B", color: 0 }], { maxPlayers: 6, map: "rue", rounds: 1, roundSec: 180 }, 4 + n);
        const w = host.world;
        Object.assign(w, { phase: Phase.Play, phaseEnd: 1e9, eventAt: 1e9 });
        for (const t of w.things) t.k = -1;
        Object.assign(w.actors[0]!.body, { x: 14, y: 11, z: 0 });
        Object.assign(w.actors[1]!.body, { x: 2, y: 2, z: 0 });
        const net = new HeistClient(0, 1);
        const rng = new Rng(7 + n);
        let clock = 0;
        const timers: { at: number; run: () => void }[] = [];
        const link = (): LagQueue => new LagQueue({ latencyMs: rtt / 2, jitterMs: rtt ? 20 : 0, loss: rtt ? 0.02 : 0 }, { now: () => clock, random: () => rng.next(), setTimer: (run, ms) => void timers.push({ at: clock + ms, run }) });
        const [up, down] = [link(), link()];
        const chase = new Chase();
        const press = 2500 + (n / tries) * 100;
        let [acc, last, hostAt] = [0, 0, 0];
        let ground = { x: 0, y: 0, z: 0 };
        let cam0 = { ...ground };
        const got = [NaN, NaN, NaN];
        // Une milliseconde à la fois : la minuterie toutes les 8, l'image toutes les 16,7, le serveur à son pas.
        for (let ms = 0, image = 0; ms < press + 700; ms++) {
          clock = ms;
          timers.sort((x, y) => x.at - y.at);
          while (timers.length && timers[0]!.at <= ms) timers.shift()!.run();
          while (hostAt + TICK_MS <= ms) {
            hostAt += TICK_MS;
            host.step();
            if (host.fresh) { const d = host.snapshotFor("a"); if (d) down.push(() => void net.onSnapshot(d, clock)); }
          }
          const tick = (): void => {
            acc += ms - last;
            last = ms;
            while (acc >= TICK_MS) {
              acc -= TICK_MS;
              const d = net.tickInput({ b: keys(ms >= press), dir: DIR, yaw: 0, pitch: 0 }, ms);
              if (d) up.push(() => void host.input("a", d));
            }
          };
          if (ms % 8 === 0) tick();
          if (ms < (image * 1000) / 60) continue;
          image++;
          if (acc + ms - last >= TICK_MS) tick();
          const s = net.scene(ms, Math.max(-1, Math.min(1, (acc + ms - last) / TICK_MS)));
          if (!s || !net.local) continue;
          const me = s.actors[0]!;
          const at = chase.step(w.space, w.def.ceiling, me, me.team, 0, 0, 1 / 60);
          if (ms < press) {
            ground = { x: me.x, y: me.y, z: me.z };
            cam0 = { ...at };
            continue;
          }
          const body = name === "S'accroupir" ? (me.duck ? 1 : 0) : gap(me, ground);
          if (Number.isNaN(got[0]!) && body >= least) got[0] = ms - press;
          if (Number.isNaN(got[1]!) && gap(at, cam0) >= least) got[1] = ms - press;
          if (Number.isNaN(got[2]!) && gap(at, cam0) >= 0.25) got[2] = ms - press;
        }
        got.forEach((v, i) => !Number.isNaN(v) && seen[i]!.push(v));
      }
      const say = (l: number[]): string => (l.length ? `${Math.round(mid(l))} ms (95 % sous ${Math.round(top(l))})` : "jamais");
      console.log(`| ${name} | ${rtt} ms | ${say(seen[0]!)} | ${say(seen[1]!)} | ${say(seen[2]!)} |`);
    }
}

const space = new Space(200, 200, []);
const envOf = (team: number): Env => ({ space, things: [], team, bag: false, jobs: [], gates: [], gateSt: [], frozen: false, peace: false, emit() {} });
type Order = (t: number, b: Body) => Partial<Input>;
function play(cls: number, order: Order, seconds: number): Body[] {
  const b = Object.assign(newBody(cls), { x: 100, y: 100 });
  const env = envOf(CLASSES[cls]!.team);
  return Array.from({ length: Math.round(seconds * TICK_RATE) }, (_, i) => (stepBody(b, { b: 0, dir: 0, yaw: 0, pitch: 0, ...order(i, b) }, env), { ...b }));
}
const ms = (ticks: number): string => `${Math.round((ticks * 1000) / TICK_RATE)} ms`;
const pace = (b: Body): number => Math.hypot(b.vx, b.vy);
const S = TICK_RATE;

if (lines.includes("regles")) {
  console.log("\n| Classe | Devant | De côté | En reculant | Au pas | Accroupi | Départ, 90 % | Arrêt | Distance d'arrêt | Demi-tour |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
  for (const c of CLASSES) {
    const full = (dir: number, b = 0): number => pace(play(c.id, () => ({ b: Key.Move | b, dir }), 2).at(-1)!);
    const run = full(0);
    const go = play(c.id, (t) => ({ b: t < S ? Key.Move : 0 }), 2);
    const back = play(c.id, (t) => ({ b: Key.Move, dir: t < S ? 0 : 128 }), 3).slice(S);
    const after = full(128);
    console.log(`| ${c.name} | ${run.toFixed(2)} | ${full(64).toFixed(2)} | ${after.toFixed(2)} | ${full(0, Key.Walk).toFixed(2)} | ${full(0, Key.Duck).toFixed(2)} | ${ms(go.findIndex((b) => pace(b) > run * 0.9) + 1)} | ${ms(go.slice(S).findIndex((b) => pace(b) < 0.05) + 1)} | ${(go.at(-1)!.x - go[S - 1]!.x).toFixed(2)} m | ${ms(back.findIndex((b) => b.vx < -after * 0.9) + 1)} |`);
  }
  const jump = play(2, (t) => ({ b: Key.Move | (t === S ? Key.Jump : 0) }), 3).slice(S);
  const high = jump.reduce((k, b, i) => (b.z > jump[k]!.z ? i : k), 0);
  const land = jump.findIndex((b, i) => i > 2 && b.ground);
  console.log(`\nSaut : ${jump[high]!.z.toFixed(2)} m, montée ${ms(high + 1)}, en l'air ${ms(land + 1)}, ${(jump[land]!.x - jump[0]!.x).toFixed(2)} m en course.`);
  const still = play(2, (t) => ({ b: (t >= 4 ? Key.Move : 0) | (t === 1 ? Key.Jump : 0) }), 1);
  console.log(`Saut sur place, puis avancer en l'air : ${pace(still.filter((b) => !b.ground).at(-1)!).toFixed(1)} m/s avant de toucher le sol.`);
  const slide = play(2, (t) => ({ b: Key.Move | (t >= S && t < S + 50 ? Key.Duck : 0) }), 3).slice(S);
  const end = slide.findIndex((b, i) => i > 2 && b.st === 0);
  console.log(`Glissade : ${pace(slide[0]!).toFixed(1)} m/s au départ, ${ms(end)}, ${(slide[end]!.x - slide[0]!.x).toFixed(2)} m.`);
}

if (lines.includes("camera")) {
  const chase = new Chase();
  const run = play(2, (t) => ({ b: (t >= S && t < 3 * S ? Key.Move : 0) | (t >= 4 * S && t < 5 * S ? Key.Duck : 0) | (t === 6 * S ? Key.Jump : 0) }), 8);
  const at = run.map((b) => ({ b, c: chase.step(space, Infinity, { x: b.x, y: b.y, z: b.z, k: -1, duck: b.duck, st: b.st, air: !b.ground }, Team.Thief, 0, 0, 1 / 60) }));
  const gap = (i: number): number => at[i]!.b.x - at[i]!.c.x;
  const rest = gap(S - 2);
  console.log(`\nCaméra d'épaule : à ${rest.toFixed(2)} m du corps à l'arrêt, ${(gap(3 * S - 2) - rest).toFixed(2)} m de retard en course ; après l'arrêt du corps, elle bouge encore ${ms(at.slice(3 * S).findIndex((p, i, l) => i > 8 && Math.abs(p.c.x - l.at(60)!.c.x) < 0.01) - at.slice(3 * S).findIndex((p) => pace(p.b) < 0.05))}.`);
  const low = at.slice(4 * S, 5 * S - 2).map((p) => p.c.z);
  const [z0, z1] = [at[4 * S - 1]!.c.z, low.at(-1)!];
  console.log(`S'accroupir : la vue descend de ${(z0 - z1).toFixed(2)} m, 90 % en ${ms(low.findIndex((z) => z0 - z > 0.9 * (z0 - z1)) + 1)}.`);
  const j = at.slice(6 * S);
  const peak = (f: (p: (typeof j)[0]) => number): number => j.reduce((k, p, i) => (f(p) > f(j[k]!) ? i : k), 0);
  const [pb, pc] = [peak((p) => p.b.z), peak((p) => p.c.z)];
  console.log(`Saut : le corps monte de ${(j[pb]!.b.z).toFixed(2)} m, la vue de ${(j[pc]!.c.z - at[6 * S - 1]!.c.z).toFixed(2)} m, son sommet ${ms(pc - pb)} plus tard.`);
}
