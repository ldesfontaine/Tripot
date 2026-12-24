/* Chemins vers un point : ceux qui ne se touchent pas, et ce qu'un vigile immobile en tient. Servi par discretion.ts et emplacements.ts. */
import { arrivalsOf, loadMap, type MapDef, type Spot } from "../../packages/shared/src/games/theheist/maps.ts";
import type { MapId } from "../../packages/shared/src/games/theheist/props.ts";

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
export interface Route {
  nodes: { x: number; y: number; z: number }[];
  length: number;
}
const GAP = 2.5;
export function routesTo(id: MapId, small: boolean, from: Spot[], goal: { x: number; y: number; z: number }, sides: Spot[]): Route[] {
  const { nav } = loadMap(id, small);
  const ends = sides.map((g) => nav.at(g.x, g.y, g.z));
  const shut = new Uint8Array(nav.nodes.length);
  const out: Route[] = [];
  for (let k = 0; k < 9; k++) {
    let best: Route | null = null;
    for (const end of ends) for (const s of from) {
      const start = nav.at(s.x, s.y, s.z);
      const near = (n: number) => Math.min(Math.hypot(nav.nodes[n]!.x - s.x, nav.nodes[n]!.y - s.y), Math.hypot(nav.nodes[n]!.x - goal.x, nav.nodes[n]!.y - goal.y));
      const p = nav.path(start, end, (n) => (shut[n] && near(n) > 4 ? 1e4 : 0));
      if (!p || p.some((n) => shut[n] && near(n) > 4)) continue;
      const nodes = p.map((n) => nav.nodes[n]!);
      let length = 0;
      for (let i = 1; i < nodes.length; i++) length += Math.hypot(nodes[i]!.x - nodes[i - 1]!.x, nodes[i]!.y - nodes[i - 1]!.y);
      if (!best || length < best.length) best = { nodes, length };
    }
    if (!best || (out[0] && best.length > Math.max(out[0].length * 2.4, out[0].length + 18))) break;
    out.push(best);
    for (const q of best.nodes) nav.nodes.forEach((n, i) => Math.abs(n.z - q.z) < 1.6 && Math.hypot(n.x - q.x, n.y - q.y) < GAP && (shut[i] = 1));
  }
  return out;
}
/** Combien de routes un vigile immobile garde sous les yeux : champ de 100°, 11 m, deux mètres de chemin au moins, hors des trois derniers. */
export function held(id: MapId, small: boolean, routes: Route[], goal: { x: number; y: number }): { n: number; x: number; y: number; z: number } {
  const { nav, space } = loadMap(id, small);
  let best = { n: 0, x: 0, y: 0, z: 0 };
  nav.open.forEach((i, k) => {
    const p = nav.nodes[i]!;
    if (k % 7 || Math.hypot(p.x - goal.x, p.y - goal.y) > 18) return;
    const seen = routes.map((r) => r.nodes.filter((q) => { const g = Math.hypot(q.x - goal.x, q.y - goal.y); const d = Math.hypot(q.x - p.x, q.y - p.y); return g > 3 && g < 20 && d < 11 && space.sees(p.x, p.y, p.z + 1.55, q.x, q.y, q.z + 1); }).map((q) => Math.atan2(q.y - p.y, q.x - p.x)));
    for (let a = 0; a < 12; a++) {
      const yaw = (a / 12) * 2 * Math.PI;
      const n = seen.filter((l) => l.filter((t) => Math.abs(wrap(t - yaw)) < 0.87).length >= 4).length;
      if (n > best.n) best = { n, x: +p.x.toFixed(1), y: +p.y.toFixed(1), z: p.z };
    }
  });
  return best;
}
/**
 * Un vigile immobile peut-il tout fermer ? De chaque place à moins de 18 m du but et dans douze directions, on retire du lieu ce qu'il voit (100°,
 * 11 m, hors des trois derniers mètres) : reste-t-il un chemin raisonnable, d'une arrivée au but ? Rend les places d'où il n'en reste aucun.
 * `every` : une place essayée sur tant ; à sept, une ou deux places fautives sur quatre cents apparaissent ou non au hasard.
 */
export function closers(id: MapId, small: boolean, from: Spot[], goal: { x: number; y: number }, sides: Spot[], every = 2): { n: number; of: number; x: number; y: number; z: number; all: { x: number; y: number; z: number; yaw: number }[] } {
  const { nav, space } = loadMap(id, small);
  const { nodes } = nav;
  const { first, to } = nav as unknown as { first: Int32Array; to: Int32Array };
  const ends = sides.map((g) => nav.at(g.x, g.y, g.z)).filter((n) => n >= 0);
  const starts = from.map((s) => nav.at(s.x, s.y, s.z)).filter((n) => n >= 0);
  const seen = new Uint32Array(nodes.length);
  const queue = new Int32Array(nodes.length);
  let run = 0;
  /** Pas jusqu'au but en évitant `shut`, au plus `most` ; Infinity s'il n'y en a pas. */
  const steps = (shut: Uint32Array | null, mark: number, most: number): number => {
    run++;
    let [head, tail] = [0, 0];
    for (const s of starts) if (seen[s] !== run) (seen[s] = run), (queue[tail++] = s);
    for (let d = 0; tail > head && d <= most; d++) {
      const level = tail;
      for (; head < level; head++) {
        const a = queue[head]!;
        if (ends.includes(a)) return d;
        for (let e = first[a]!; e < first[a + 1]!; e++) {
          const b = to[e]!;
          if (seen[b] !== run && !(shut && shut[b] === mark)) (seen[b] = run), (queue[tail++] = b);
        }
      }
    }
    return Infinity;
  };
  const short = steps(null, 0, 1e6);
  // La même tolérance que `routesTo`, en pas d'un demi-mètre.
  const most = Math.max(short * 2.4, short + 36);
  const shut = new Uint32Array(nodes.length);
  let mark = 0;
  const all: { x: number; y: number; z: number; yaw: number }[] = [];
  let best = { n: 0, of: 0, x: 0, y: 0, z: 0, all };
  const near = nodes.flatMap((q, i) => (Math.hypot(q.x - goal.x, q.y - goal.y) < 30 && Math.hypot(q.x - goal.x, q.y - goal.y) > 3 ? [i] : []));
  nav.open.forEach((i, k) => {
    const p = nodes[i]!;
    if (k % every || Math.hypot(p.x - goal.x, p.y - goal.y) > 18) return;
    best.of++;
    const view = near.flatMap((n) => { const q = nodes[n]!; const d = Math.hypot(q.x - p.x, q.y - p.y); return d < 11 && (d < 0.6 || space.sees(p.x, p.y, p.z + 1.55, q.x, q.y, q.z + 1)) ? [[n, d < 0.6 ? 9 : Math.atan2(q.y - p.y, q.x - p.x)] as const] : []; });
    // Même en regardant partout à la fois, il en resterait un : inutile d'essayer chaque direction.
    mark++;
    for (const [n] of view) shut[n] = mark;
    if (steps(shut, mark, most) < Infinity) return;
    for (let a = 0; a < 12; a++) {
      const yaw = (a / 12) * 2 * Math.PI;
      mark++;
      for (const [n, t] of view) if (t === 9 || Math.abs(wrap(t - yaw)) < 0.87) shut[n] = mark;
      if (steps(shut, mark, most) < Infinity) continue;
      all.push({ x: p.x, y: p.y, z: p.z, yaw: +yaw.toFixed(2) });
      best = { ...best, n: best.n + 1, x: +p.x.toFixed(1), y: +p.y.toFixed(1), z: p.z };
      break;
    }
  });
  return best;
}

/** D'où un voleur vient à une vitrine : toutes les entrées du lieu. */
export const approachesOf = (def: MapDef): Spot[] => arrivalsOf(def);
