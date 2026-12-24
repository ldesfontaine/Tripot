#!/usr/bin/env tsx
/*
 * Un vigile planté devant l'objet, un voleur seul : a-t-il un moyen sûr de le voler ? Tout se joue dans le vrai moteur, à deux joueurs, petite zone.
 * Le vigile prend la meilleure place : sa lampe là où se tiendrait le voleur, le moins possible derrière lui. Il n'en bouge pas, mais il tourne, et il tire
 * bien : 0,35 s pour réagir, puis chaque balle porte. Regard `fixe`, ou `ronde` : il balaie de chaque côté.
 * Le voleur coupe le courant, puis, au choix :
 *   dos    l'Ombre vient au pas dans son dos ;
 *   tir    le Technicien l'abat de loin, depuis le noir ;
 *   badge  le Technicien attend que le vigile ait allumé deux voyants, et force le dernier sous son nez ;
 *   nuit   pareil, en lançant l'Impulsion à sept mètres. `--lampe=6` : comme si elle éteignait aussi la lampe du vigile, ce temps-là (s). 0 dans le jeu.
 * C'est gagné si le voleur a l'objet et tient encore debout cinq secondes après.
 *   tsx scripts/theheist/planton.ts casino|metro|rue [--places=2] [--plans=dos,tir,badge,nuit] [--lampe=0] [--bavard]
 */
import { Key, St, Team, eyeOf, toTurn, type Input } from "../../packages/shared/src/games/theheist/body.ts";
import { BACK, CLASSES, Cls } from "../../packages/shared/src/games/theheist/classes.ts";
import { shutOf } from "../../packages/shared/src/games/theheist/gates.ts";
import { guards, ledsOf } from "../../packages/shared/src/games/theheist/locks.ts";
import { before, loadMap, type Spot } from "../../packages/shared/src/games/theheist/maps.ts";
import type { MapId } from "../../packages/shared/src/games/theheist/props.ts";
import { Phase, canSee, createWorld, playInput, startRound, stepWorld, type Actor, type World } from "../../packages/shared/src/games/theheist/sim.ts";

const map = (process.argv[2] ?? "casino") as MapId;
const PLACES = Number(process.argv.find((a) => a.startsWith("--places="))?.slice(9) ?? 3);
const loud = process.argv.includes("--bavard");
const PLANS = (process.argv.find((a) => a.startsWith("--plans="))?.slice(8) ?? "dos,tir,badge,nuit").split(",") as How[];
const LAMP = Number(process.argv.find((a) => a.startsWith("--lampe="))?.slice(8) ?? 0) * 60;
const AFTER = 5 * 60;
const ARRIVED = 5 * 60;
const { def, nav, space } = loadMap(map, true);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const to = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.atan2(b.y - a.y, b.x - a.x);
const far = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
type P3 = { x: number; y: number; z: number };
const EYE = 1.55;
const clear = (a: P3, b: P3): boolean => space.sees(a.x, a.y, a.z + EYE, b.x, b.y, b.z + 1.2);

/** Où se tiendrait qui force cette vitrine, vu d'ici ; la vitrine elle-même si on ne voit aucun de ses côtés. */
const target = (l: Spot & { two?: boolean }, from: P3): P3 => (l.two ? [before(l), before({ ...l, dir: l.dir + Math.PI })] : [before(l)]).filter((h) => clear(from, h)).sort((a, b) => far(a, from) - far(b, from))[0] ?? l;
/** Les meilleures places pour ce vigile devant cette vitrine : le moins de sol dans son dos, à portée de matraque. */
function posts(k: number, cls: number): P3[] {
  const l = def.pool[k]!;
  const hands = l.two ? [before(l), before({ ...l, dir: l.dir + Math.PI })] : [before(l)];
  const reach = CLASSES[cls]!.torch!.range * 0.75;
  const all = nav.open.map((i) => nav.nodes[i]!).filter((n) => {
    const d = far(n, l);
    return !n.low && Math.abs(n.z - l.z) < 1 && d > 2 && d < reach && hands.some((h) => clear(n, h)) && guards({ def, space } as World, { team: 1, gone: false, body: { x: n.x, y: n.y, z: n.z, st: St.Free, k: -1, duck: 0 } } as Actor, l);
  });
  const rated = all.map((n) => {
    const gaze = to(n, target(l, n));
    const back = nav.nodes.filter((q) => !q.low && Math.abs(q.z - n.z) < 0.6 && far(q, n) < 1.8 && far(q, n) > 0.6 && Math.cos(gaze - to(n, q)) < BACK && clear(q, n)).length;
    // À égalité, celle d'où l'on se fait le moins tirer dessus de loin.
    const open = nav.open.filter((_, i) => i % 7 === 0).map((i) => nav.nodes[i]!).filter((q) => Math.abs(q.z - n.z) < 3 && far(q, n) > 8 && far(q, n) < 14 && clear(q, n)).length;
    return { n, back, open };
  });
  rated.sort((a, b) => a.back - b.back || a.open - b.open);
  const out: typeof rated = [];
  for (const r of rated) if (out.length < PLACES && out.every((o) => far(o.n, r.n) > 1.5)) out.push(r);
  return out.map((r) => ({ x: r.n.x, y: r.n.y, z: r.n.z, back: r.back }));
}

type How = "dos" | "tir" | "badge" | "nuit";
interface End { ok: boolean; why: string; cut: number; down: number; got: number }
function play(k: number, post: P3, guardCls: number, gaze: "fixe" | "ronde", how: How, phase: number): End {
  const w = createWorld([{ id: "a", name: "A", color: 0 }, { id: "b", name: "B", color: 0 }], { maxPlayers: 6, map, rounds: 2, roundSec: 600 }, 1);
  startRound(w, 0);
  Object.assign(w, { phase: Phase.Play, phaseEnd: 1e9, eventAt: 1e9, met: 1e9 });
  w.things.forEach((t) => (t.k = -1));
  const g = w.actors.find((a) => a.team === Team.Guard)!;
  const v = w.actors.find((a) => a.team === Team.Thief)!;
  // L'objet est ici, et le voleur l'a déjà trouvé.
  w.prizes.forEach((p, i) => { p.bare = i > 0; if (!i) p.at = k; else if (p.at === k) p.at = (k + 1) % def.pool.length; });
  const l = def.pool[k]!;
  Object.assign(g.body, { cls: guardCls, x: post.x, y: post.y, z: post.z, vx: 0, vy: 0, face: to(post, target(l, post)), lamp: 1 });
  Object.assign(v.body, { cls: how === "dos" ? Cls.Ombre : Cls.Technicien });
  g.hp = CLASSES[guardCls]!.hp;
  v.hp = 100;
  g.safe = v.safe = 0;
  const home = to(post, target(l, post));
  let [yaw, seen, lost, struck] = [home, 0, 1e9, 0];
  let last: P3 | null = null;
  const end: End = { ok: false, why: "trop long", cut: 0, down: 0, got: 0 };

  /** Le vigile : il voit ce que le serveur lui montre, devant lui ; il réagit, se tourne, tire. */
  const guard = (): Input => {
    if (g.body.st === St.Down) return { b: 0, dir: 0, yaw: toTurn(yaw), pitch: 0 };
    const front = Math.abs(wrap(to(g.body, v.body) - yaw)) < 0.87;
    if (front && v.body.st !== St.Down && canSee(w, g, v)) seen++, (lost = 0), (last = { x: v.body.x, y: v.body.y, z: v.body.z });
    else if (++lost > 45) seen = 0;
    // Touché sans avoir vu : il sait de quel côté vient le coup.
    if (g.hurt === w.tick) struck ||= w.tick, (last = { x: v.body.x, y: v.body.y, z: v.body.z });
    const awake = seen > 21 || (struck && w.tick - struck > 21);
    const want = awake && last ? to(g.body, last) : gaze === "fixe" ? home : home + 1.6 * Math.sin((w.tick / 60 + phase) * 1.05);
    const turn = wrap(want - yaw);
    yaw += Math.max(-0.2, Math.min(0.2, turn));
    const d = last ? far(g.body, last) : 9;
    const pitch = awake && last ? Math.atan2(last.z + 0.9 - eyeOf(g.body), d) : -0.1;
    return { b: awake && Math.abs(turn) < 0.06 && lost < 30 ? Key.Main : 0, dir: 0, yaw: toTurn(yaw), pitch: toTurn(pitch) };
  };

  // Où l'on passe : jamais dans son champ si on peut l'éviter, jamais tout près ailleurs que derrière.
  const danger = (n: number): number => {
    const q = nav.nodes[n]!;
    const d = far(q, post);
    // Ni par une échelle, ni par une fenêtre ou une trappe : il faudrait savoir s'en servir.
    if (def.ladders.some((o) => far(o, q) < 1.3)) return 1e5;
    if (def.gates.some((o) => (o.kind === "fenetre" || o.kind === "trappe") && far(o, q) < 1.1 && Math.abs(o.z0 - q.z) < 1.5)) return 1e5;
    // Ramper prend du temps, mais c'est là qu'on est le mieux caché.
    if (q.low) return 8;
    if (Math.abs(q.z - post.z) > 2 || d > 16) return 0;
    const side = Math.cos(home - to(post, q));
    if (d < 2.8 && side > BACK) return 400;
    return side > 0.3 && clear(post, q) ? (d < CLASSES[guardCls]!.torch!.range + 1 ? 400 : 40) : 0;
  };
  let path: number[] | null = null;
  let i = 0;
  let goal = "";
  let [still, lx, ly] = [0, 0, 0];
  const walk = (name: string, p: P3, soft: boolean, look?: number): Input | null => {
    const b = v.body;
    if (goal !== name || still > 150) (goal = name), (path = nav.path(nav.at(b.x, b.y, b.z), nav.at(p.x, p.y, p.z), danger)), (i = 0), (still = 0);
    if (!path) return null;
    while (i < path.length - 1 && far(nav.nodes[path[i]!]!, b) < 0.55 && nav.nodes[path[i]!]!.z - b.z < 1.3) i++;
    still = Math.hypot(b.x - lx, b.y - ly) < 0.004 ? still + 1 : 0;
    (lx = b.x), (ly = b.y);
    const n = i === path.length - 1 && far(nav.nodes[path[i]!]!, b) < 0.7 ? p : nav.nodes[path[i]!]!;
    const dir = to(b, n);
    // Une grille ou un volet fermés devant soi : on les ouvre, et l'on rampe dans la gaine.
    const grate = def.gates.find((o, k) => (o.kind === "grille" || o.kind === "volet") && shutOf(w.gates[k]!) && far(o, b) < 1.4 && Math.abs(o.z0 - b.z) < 0.8 && path!.slice(i, i + 6).some((m) => far(nav.nodes[m]!, o) < 0.7));
    if (grate) return { b: still % 300 < 290 ? Key.Use : 0, dir: 0, yaw: toTurn(to(b, grate)), pitch: 0 };
    const low = path.slice(i, i + 3).some((m) => nav.nodes[m]!.low) || nav.nodes[nav.at(b.x, b.y, b.z)]?.low;
    if (low) return { b: Key.Move | Key.Duck, dir: Math.round((dir / (2 * Math.PI)) * 256) & 255, yaw: toTurn(dir), pitch: 0 };
    return { b: Key.Move | (soft ? Key.Walk : 0) | (n.z > b.z + 0.35 || still > 90 ? Key.Jump : 0), dir: Math.round((dir / (2 * Math.PI)) * 256) & 255, yaw: toTurn(look ?? dir), pitch: 0 };
  };
  const use = (t: number, face: number): Input => ({ b: t % 400 < 396 ? Key.Use | Key.Walk : 0, dir: 0, yaw: toTurn(face), pitch: 0 });
  // Là où frapper : derrière lui, au plus près du chemin ; là où tirer : hors de sa portée ou dans son dos, à couvert de sa lampe.
  const reach = CLASSES[guardCls]!.weapon.range;
  const stand = how === "dos"
    ? nav.nodes.filter((q) => !q.low && Math.abs(q.z - post.z) < 0.6 && far(q, post) < 1.7 && far(q, post) > 0.6 && Math.cos(home - to(post, q)) < BACK - 0.08 && clear(q, post)).sort((a, b) => Math.cos(home - to(post, a)) - Math.cos(home - to(post, b)))[0]
    : nav.open.map((n) => nav.nodes[n]!).filter((q) => !q.low && Math.abs(q.z - post.z) < 4 && far(q, post) > (reach < 10 ? reach + 1 : 5) && far(q, post) < 13 && [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].every(([x, y]) => space.sees(q.x + x!, q.y + y!, q.z + EYE, post.x, post.y, post.z + 0.9)))
      .sort((a, b) => Math.cos(home - to(post, a)) - Math.cos(home - to(post, b)) || far(a, post) - far(b, post))[0];
  if (!stand && (how === "dos" || how === "tir")) return { ...end, why: how === "dos" ? "rien derrière lui" : "pas de place pour tirer" };
  const b0 = before(def.breaker as Spot);
  // Une vitrine à deux faces : la plus loin du vigile.
  const front = (l.two ? [before(l), before({ ...l, dir: l.dir + Math.PI })] : [before(l)]).sort((a, b) => far(b, post) - far(a, post))[0]!;
  const face = to(front, l);
  // Où filer ensuite : la cachette la plus proche, à dix mètres au moins.
  const lair = nav.open.map((n) => nav.nodes[n]!).filter((q) => !q.low && Math.abs(q.z - l.z) < 1 && far(q, post) > 10 && far(q, l) < 25 && !clear(post, q)).sort((a, b) => far(a, l) - far(b, l))[0] ?? def.exits[0]!;
  let dark = -1;

  const grab = (t: number, soft: boolean): Input => (far(v.body, front) < 0.5 && Math.abs(v.body.z - front.z) < 0.6 ? { ...use(t, face), b: t % 400 < 396 ? Key.Use | (soft ? Key.Walk : 0) : 0 } : walk("vitrine", front, soft) ?? use(1, face));

  for (let t = 1; t < 70 * 60; t++) {
    const b = v.body;
    let inp: Input = { b: 0, dir: 0, yaw: toTurn(b.face), pitch: 0 };
    if (b.st === St.Down) return { ...end, why: end.got ? "repris en fuyant" : end.down ? "abattu en forçant" : end.cut ? "vu avant d'agir" : "vu avant de couper" };
    if (b.st === St.Search) inp = use(t, def.breaker.dir + Math.PI);
    if (!end.cut) {
      if (w.cut) end.cut = t / 60;
      else inp = far(b, b0) < 0.5 && Math.abs(b.z - b0.z) < 0.6 ? use(t, def.breaker.dir + Math.PI) : walk("courant", b0, false) ?? inp;
    } else if (!end.down) {
      if (g.body.st === St.Down) end.down = t / 60;
      else if (how === "badge" || how === "nuit") {
        // Sans se presser : au pas, on n'est deviné qu'à 2,6 m.
        if (end.got) inp = walk("fuir", lair, t / 60 - end.got < 2.5) ?? inp;
        // Près du disjoncteur, il attend que le vigile ait allumé ses deux voyants.
        else if (ledsOf(w.prizes[0]!) < 2 && goal !== "vitrine") inp = { b: 0, dir: 0, yaw: toTurn(b.face), pitch: 0 };
        else if (how === "nuit" && dark < 0 && far(b, post) < 7.3) (dark = t), (inp = { b: Key.Alt, dir: 0, yaw: toTurn(b.face), pitch: 0 });
        else inp = grab(t, far(b, post) < 9);
      } else if (how === "dos") {
        const d = far(b, g.body);
        const behind = Math.cos(g.body.face - to(g.body, b)) < BACK;
        if (d < 1.75 && behind) inp = { b: t % 6 < 3 ? Key.Main : 0, dir: 0, yaw: toTurn(to(b, g.body)), pitch: 0 };
        else inp = walk("dos", stand!, d < 9) ?? inp;
      } else if (far(b, stand!) < 0.2) inp = { b: Key.Main, dir: 0, yaw: toTurn(to(b, g.body)), pitch: toTurn(Math.atan2(g.body.z + 0.9 - eyeOf(b), far(b, g.body))) };
      else inp = walk("tir", stand!, far(b, post) < 9) ?? inp;
    } else if (!end.got) inp = grab(t, false);
    else inp = walk("fuir", lair, false) ?? inp;
    if (v.bag && !end.got) end.got = t / 60;
    if (end.got && t / 60 - end.got > AFTER / 60) return { ...end, ok: true, why: "volé" };
    if (dark > 0 && LAMP) g.body.lamp = t - dark < LAMP ? 0 : 1;
    // Il lui a fallu cinq secondes pour venir : ses voyants ne s'allument qu'à partir de là.
    if (t < ARRIVED) w.prizes[0]!.near = 0;
    playInput(w, g.slot, guard(), w.tick - 1);
    playInput(w, v.slot, inp, w.tick - 1);
    stepWorld(w);
    w.events.length = 0;
  }
  return end;
}

/** Pour chaque place : ce que chaque plan y donne, en parties gagnées sur parties jouées. */
const TRIES = [["fixe", 0], ["ronde", 0], ["ronde", 3]] as const;
const total = { sur: 0, parfois: 0, jamais: 0 };
const times: Partial<Record<How, End[]>> = {};
console.log(`${map}, petite zone${LAMP ? `, l'Impulsion éteint la lampe du vigile ${LAMP / 60} s` : ""} : parties gagnées sur ${TRIES.length}, par place`);
for (const [k, l] of def.pool.entries()) for (const cls of [Cls.Tireur, Cls.Costaud]) {
  const cells = posts(k, cls).map((p) => {
    const won = PLANS.map((how) => {
      const ends = TRIES.map(([gaze, ph]) => play(k, p, cls, gaze, how, ph));
      const good = ends.filter((e) => e.ok);
      (times[how] ??= []).push(...good);
      return { how, n: good.length, why: ends.find((e) => !e.ok)?.why };
    });
    const best = Math.max(...won.map((x) => x.n));
    total[best === TRIES.length ? "sur" : best ? "parfois" : "jamais"]++;
    return `${won.map((x) => `${x.how} ${x.n}${loud && x.why ? ` (${x.why})` : ""}`).join(", ")}`;
  });
  console.log(`  ${l.sign.padEnd(11)}${l.two ? "2 faces" : "       "} ${CLASSES[cls]!.name.padEnd(8)} ${cells.join("  |  ")}`);
}
console.log(`  ${total.sur} places où un plan gagne à tous les coups, ${total.parfois} où il gagne parfois, ${total.jamais} où rien ne marche`);
for (const [how, ends] of Object.entries(times)) if (ends.length) {
  const mid = (f: "cut" | "down" | "got"): string => ends.map((e) => e[f]).sort((a, b) => a - b)[ends.length >> 1]!.toFixed(0);
  console.log(`  ${how} : courant coupé à ${mid("cut")} s${how === "dos" || how === "tir" ? `, vigile à terre à ${mid("down")} s` : ""}, objet pris à ${mid("got")} s (médianes de ${ends.length})`);
}
