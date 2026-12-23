import { describe, expect, it } from "vitest";
import { ARENAS, ARENA_H, ARENA_IDS, ARENA_W, Act, HEAVY, createWorld, envAt, hazardPhase, stepWorld } from "@tripot/shared";
import { robotKeys } from "../../../../../packages/shared/src/games/thestick/robot.js";
import { Framing, watch } from "./framing.js";

/** Le plan large d'une fenêtre de 1366 × 768, barre du haut retirée. */
const Z = Math.min(1366 / 1660, 716 / 930);
const WIDE = { x: ARENA_W / 2, y: ARENA_H / 2 - 30, w: 1366 / Z, h: 716 / Z };

interface Seen { closer: number; mean: number; lost: number; danger: number; turns: number; fastest: number; drift: number }

/** Un combat entier vu par la caméra. */
export function follow(arena: string, seats: number, seconds: number, seed: number): Seen {
  let s = seed;
  const random = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const w = createWorld(Array.from({ length: seats }, (_, k) => ({ id: `p${k}`, name: "", color: k })), { mode: "ffa", lives: 99, roundSec: 600, items: true, events: "normal", arena }, seed);
  const keys = w.fighters.map(() => 0);
  const cam = new Framing();
  const r = { closer: 0, mean: 0, lost: 0, danger: 0, turns: 0, fastest: 0, drift: 0 };
  let [way, peak, n] = [0, 1, 0];
  const moves: number[] = [];
  for (let t = 0; t < seconds * 60; t++) {
    const env = envAt(ARENAS[arena]!, w.hazard, w.tick, w.wheel, w.cracks);
    const view = { arena, tick: w.tick, solids: env.solids, cracks: [...w.cracks], hazard: w.hazard, fighters: w.fighters, items: w.items, friends: () => false };
    w.fighters.forEach((f, k) => (keys[k] = f.act === Act.Dead ? 0 : robotKeys(view, k, keys[k]!, { random, greed: 0.5, caution: 0.7 })));
    stepWorld(w, keys);
    const things = [...w.items.map((i) => ({ kind: i.kind, x: i.x, y: i.y, vx: i.vx, vy: i.vy })), ...w.projectiles.map((p) => ({ kind: 100 + p.kind, x: p.x, y: p.y, vx: p.vx, vy: p.vy }))];
    const [x, y, z] = [cam.x, cam.y, cam.zoom];
    watch(cam, w.fighters, things, WIDE, 1000 / 60, !hazardPhase(w.hazard, w.tick).over);
    if (t < 60) continue;
    n++;
    r.mean += cam.zoom;
    if (cam.zoom > 1.12) r.closer++;
    r.fastest = Math.max(r.fastest, Math.abs(cam.zoom - z) * 60);
    moves.push(Math.hypot(cam.x - x, cam.y - y) * 60 * Z * cam.zoom);
    // Un changement d'avis : elle repart dans l'autre sens après un mouvement qui se voit.
    if (way >= 0 ? cam.zoom > peak : cam.zoom < peak) peak = cam.zoom;
    else if (Math.abs(cam.zoom - peak) > 0.08) {
      way = way >= 0 ? -1 : 1;
      peak = cam.zoom;
      r.turns++;
    }
    const inside = (o: { x: number; y: number }, air: number, zoom: number, cx: number, cy: number) => Math.abs(o.x - cx) < WIDE.w / zoom / 2 - air && Math.abs(o.y - 40 - cy) < WIDE.h / zoom / 2 - air;
    for (const f of w.fighters) if (f.act !== Act.Dead && inside(f, 20, 1, WIDE.x, WIDE.y) && !inside(f, 0, cam.zoom, cam.x, cam.y)) r.lost++;
    // Un objet dangereux : à moins d'un tiers de seconde de quelqu'un, et pourtant hors du cadre.
    for (const o of things) {
      if (Math.hypot(o.vx, o.vy) < 330 || (o.kind < 100 && o.kind < HEAVY)) continue;
      const near = w.fighters.some((f) => f.act !== Act.Dead && Math.hypot(o.x + o.vx * 0.33 - f.x, o.y + o.vy * 0.33 - f.y + 40) < 90);
      if (near && inside(o, 0, 1, WIDE.x, WIDE.y) && !inside(o, -10, cam.zoom, cam.x, cam.y)) r.danger++;
    }
  }
  moves.sort((a, b) => a - b);
  const min = seconds / 60;
  return { closer: r.closer / n, mean: r.mean / n, lost: r.lost / min, danger: r.danger / min, turns: r.turns / min, fastest: r.fastest, drift: moves[Math.floor(moves.length * 0.95)]! };
}

describe("la caméra", () => {
  it("se rapproche d'un groupe, puis s'écarte avant que quelqu'un sorte", () => {
    const cam = new Framing();
    const pair = [700, 760].map((x) => ({ x, y: 700, vx: 0, vy: 0, act: 0, lives: 1 }));
    for (let t = 0; t < 400; t++) watch(cam, pair, [], WIDE, 1000 / 60, false);
    expect(cam.zoom).toBeGreaterThan(1.25);
    for (let t = 0; t < 40; t++) {
      pair[1]!.vx = 1300;
      pair[1]!.x += 1300 / 60;
      watch(cam, pair, [], WIDE, 1000 / 60, false);
      expect(Math.abs(pair[1]!.x - cam.x)).toBeLessThan(WIDE.w / cam.zoom / 2);
    }
  });

  it("reste au large pendant un événement", () => {
    const cam = new Framing();
    const pair = [700, 760].map((x) => ({ x, y: 700, vx: 0, vy: 0, act: 0, lives: 1 }));
    for (let t = 0; t < 300; t++) watch(cam, pair, [], WIDE, 1000 / 60, true);
    expect(cam.zoom).toBe(1);
    expect(cam.x).toBe(WIDE.x);
  });

  it("sur des combats entiers, ne perd personne et ne cache aucun danger", () => {
    const rows = ARENA_IDS.flatMap((id) => [2, 4].map((seats) => ({ id, seats, ...follow(id, seats, 40, 7) })));
    if (process.env.MESURES) console.table(rows.map((r) => ({ lieu: r.id, joueurs: r.seats, "proche %": Math.round(r.closer * 100), moyen: +r.mean.toFixed(2), "perdus/min": +r.lost.toFixed(1), "dangers/min": +r.danger.toFixed(1), "demi-tours/min": +r.turns.toFixed(1), "zoom/s": +r.fastest.toFixed(1), "glisse px/s": Math.round(r.drift) })));
    const mean = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0) / rows.length;
    expect(mean((r) => r.lost)).toBeLessThan(3);
    expect(mean((r) => r.danger)).toBeLessThan(2);
  }, 120_000);
});
