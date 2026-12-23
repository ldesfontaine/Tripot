import { Btn } from "../../binary.js";
import { BLAST, clocked, type ArenaDef, type Solid } from "./arenas.js";
import { envAt } from "./hazards.js";
import { Act, createWorld, stepFighter, type Fighter } from "./sim.js";

/*
 * Un terrain à la graine passe l'inspection avant d'être joué. On n'estime rien : un bonhomme y saute pour
 * de bon, avec la physique du jeu, depuis chaque appui. Le travail se fait par petits morceaux (chaque
 * `yield`), pendant que le mot de la fin s'affiche : le serveur ne s'arrête jamais.
 */

/** Un appui : des sols qui se touchent et qu'on parcourt sans sauter. */
interface Ground {
  y: number;
  left: number;
  right: number;
  parts: number[];
  to: Set<number>;
}

const flat = (s: Solid): boolean => !s.bounce && !s.drag;

function grounds(solids: readonly Solid[]): Ground[] {
  const order = solids.map((s, k) => ({ s, k })).filter(({ s }) => flat(s) && s.y > 0 && s.w >= 12).sort((a, b) => a.s.x - b.s.x);
  const list: Ground[] = [];
  for (const { s, k } of order) {
    // Sous un plafond trop bas, ou enterré : on ne s'y tient pas.
    if (!s.hill && solids.some((o) => o !== s && !o.thin && o.y < s.y - 1 && o.y + o.h > s.y - 78 && o.x <= s.x + 2 && o.x + o.w >= s.x + s.w - 2)) continue;
    const near = list.find((g) => Math.abs(g.right - s.x) < 9 && Math.abs(solids[g.parts.at(-1)!]!.y - s.y) <= 18);
    if (near) (near.right = Math.max(near.right, s.x + s.w)), near.parts.push(k), (near.y = Math.min(near.y, s.y));
    else list.push({ y: s.y, left: s.x, right: s.x + s.w, parts: [k], to: new Set() });
  }
  return list;
}

const DIRS = [Btn.Left, Btn.Right] as const;
/** Façons de quitter un appui : marcher, sauter, ressauter tôt ou tard, à la verticale, descendre. */
const WAYS = [
  { first: 0, second: -1 },
  { first: 1, second: -1 },
  { first: 1, second: 24 },
  { first: 1, second: 36 },
] as const;

/** Ce qui cloche, en clair ; rien : le terrain est bon. */
export function* inspect(a: ArenaDef, seats: number): Generator<undefined, string[], undefined> {
  const faults: string[] = [];
  const world = createWorld([{ id: "", name: "", color: 0 }], { mode: "ffa", lives: 1, roundSec: 60, items: false, arena: a.id }, 1);
  const blank = world.fighters[0]!;
  const at = (tick: number) => envAt(a, null, tick, clocked(a) ? tick : 0);
  const list = grounds(at(0).solids);
  const under = (f: { x: number; y: number }, solids: readonly Solid[]): number => {
    const k = solids.findIndex((s) => flat(s) && Math.abs(s.y - f.y) < 2 && f.x > s.x - 18 && f.x < s.x + s.w + 18);
    return k < 0 ? -1 : list.findIndex((g) => g.parts.includes(k));
  };
  /** Joue ces touches jusqu'à se poser. Renvoie l'appui atteint, ou -1. */
  const leap = (x: number, y: number, tick: number, keys: (f: Fighter, t: number) => number): number => {
    const f: Fighter = { ...blank, x, y, vx: 0, vy: 0, ground: true, jumps: 1, act: Act.Free, inv: 0, prevButtons: 0 };
    let left = false;
    for (let t = 0; t < 120; t++) {
      const env = at(tick + t);
      stepFighter(f, keys(f, t), env);
      if (f.y > BLAST.bottom || f.x < BLAST.left || f.x > BLAST.right) return -1;
      if (!f.ground) left = true;
      else if (left || t > 90) return under(f, env.solids);
    }
    return -1;
  };

  // 1. Au départ, personne ne tombe, personne n'est coincé.
  const starts: number[] = [];
  for (const [k, s] of a.spawns.slice(0, seats).entries()) {
    const f: Fighter = { ...blank, x: s.x, y: s.y, ground: false };
    for (let t = 0; t < 45; t++) stepFighter(f, 0, at(t));
    const g = f.ground ? under(f, at(44).solids) : -1;
    if (g < 0) faults.push(`départ ${k + 1} : dans le vide`);
    starts.push(g);
    if (a.spawns.slice(0, k).some((o) => Math.hypot(o.x - s.x, o.y - s.y) < 78)) faults.push(`départ ${k + 1} : collé à un autre`);
  }
  if (a.spawns.length < seats) faults.push("pas assez de départs");
  if (faults.length) return faults;
  yield;

  // 2. Tous les sauts possibles depuis chaque appui.
  // Une longue poutre qui bascule coûte cher et se ressemble partout : deux instants suffisent.
  const beam = (a.movers?.length ?? 0) > 6;
  const phases = beam ? [0, 130] : clocked(a) ? [0, 130, 260] : [0];
  for (const [i, g] of list.entries()) {
    const wide = g.right - g.left;
    const spots = [g.left + 12, g.right - 12];
    const pace = Math.max(170, wide / (beam ? 3 : 6));
    for (let x = g.left + 150; x < g.right - 100; x += pace) spots.push(x);
    if (wide < 60) spots.splice(1);
    // Une planche fine se quitte aussi par le bas, de partout.
    const drops = g.parts.filter((k) => at(0).solids[k]!.thin).map((k) => at(0).solids[k]!);
    for (const tick of phases) {
      const solids = at(tick).solids;
      for (const x0 of spots) {
        const part = g.parts.map((k) => solids[k]!).filter((s) => x0 >= s.x - 2 && x0 <= s.x + s.w + 2).sort((p, q) => p.y - q.y)[0] ?? solids[g.parts[0]!]!;
        const x = Math.max(part.x + 4, Math.min(part.x + part.w - 4, x0));
        for (const dir of DIRS)
          for (const [n, w] of WAYS.entries()) {
            if (n === 2) yield;
            const to = leap(x, part.y, tick, (f, t) => {
              // Agrippé à un rebord : il remonte.
              if (f.act === Act.Hang) return f.actT > 5 ? Btn.Jump : 0;
              const hold = (w.first && t < 22) || (w.second > 0 && t >= w.second && t < w.second + 20);
              return dir | (hold ? Btn.Jump : 0);
            });
            if (to >= 0 && to !== i) g.to.add(to);
          }
        yield;
        const up = leap(x, part.y, tick, (f, t) => (f.act === Act.Hang ? (f.actT > 5 ? Btn.Jump : 0) : t < 22 || (t >= 24 && t < 44) ? Btn.Jump : 0));
        if (up >= 0 && up !== i) g.to.add(up);
      }
      for (const s of drops) {
        const down = leap(s.x + s.w / 2, solids[g.parts[drops.indexOf(s)]!]!.thin ? solids[g.parts[drops.indexOf(s)]!]!.y : s.y, tick, (_, t) => (t < 4 ? Btn.Down : 0));
        if (down >= 0 && down !== i) g.to.add(down);
      }
      yield;
    }
  }
  const spread = (from: number, next: (k: number) => Iterable<number>): Set<number> => {
    const seen = new Set([from]);
    for (const k of seen) for (const q of next(k)) seen.add(q);
    return seen;
  };
  const home = starts[0]!;
  const there = spread(home, (k) => list[k]!.to);
  const back = spread(home, (k) => list.flatMap((g, i) => (g.to.has(k) ? [i] : [])));
  for (const [k, g] of starts.entries()) if (!there.has(g) || !back.has(g)) faults.push(`départ ${k + 1} : isolé`);
  for (const [k, g] of list.entries()) {
    if (g.right - g.left < 60) continue;
    if (!there.has(k)) faults.push(`appui à ${Math.round((g.left + g.right) / 2)}, ${g.y} : hors d'atteinte`);
    else if (!back.has(k)) faults.push(`appui à ${Math.round((g.left + g.right) / 2)}, ${g.y} : on n'en revient pas`);
  }

  // 3. Les objets tombent là où l'on peut aller.
  const solids = at(0).solids;
  const good = a.itemSpawns.filter((s) => {
    const k = solids.map((o, q) => ({ o, q })).filter(({ o }) => o.x <= s.x && o.x + o.w >= s.x && o.y > s.y - 20 && o.y < 1000).sort((p, q) => p.o.y - q.o.y)[0];
    return k && flat(k.o) && there.has(list.findIndex((g) => g.parts.includes(k.q)));
  });
  if (good.length < 2) faults.push("objets hors d'atteinte");

  // 4. Une taille pour ce nombre de joueurs, et des départs qui se valent.
  const length = [...there].reduce((n, k) => n + list[k]!.right - list[k]!.left, 0);
  if (length < 200 + seats * 90) faults.push("trop petit");
  if (length > 1500 + seats * 550) faults.push("trop grand");
  const spots = a.spawns.slice(0, seats);
  const near = spots.map((s) => Math.min(...spots.filter((o) => o !== s).map((o) => Math.hypot(o.x - s.x, o.y - s.y))));
  if (Math.min(...near) * 3.2 < Math.max(...near)) faults.push("un départ bien plus exposé qu'un autre");
  // 5. Il faut pouvoir faire tomber quelqu'un : un bord ou un trou.
  const covered = (x: number) => solids.some((s) => s.x <= x && s.x + s.w >= x && s.y > 0);
  let gaps = 0;
  for (let x = -60; x <= 1660; x += 20) if (!covered(x)) gaps++;
  if (gaps < 5) faults.push("on ne peut pas en tomber");
  return faults;
}

/** Tout d'un coup : pour les tests et les mesures. */
export function inspectNow(a: ArenaDef, seats: number): string[] {
  const it = inspect(a, seats);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}
