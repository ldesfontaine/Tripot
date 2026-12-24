import { describe, expect, it } from "vitest";
import { Key, St, Team, newBody, stepBody, toTurn, type Env, type Input } from "./body.js";
import { Cls } from "./classes.js";
import { Gate, leafOf } from "./gates.js";
import { MAP_IDS, loadMap, type MapDef } from "./maps.js";
import { Phase, Train, createWorld, movingOf, playInput, record, stepWorld, type World } from "./sim.js";
import { Space, type Solid } from "./space.js";

/*
 * Une seule règle dans les trois lieux : ce qu'on voit au travers à l'écran, le regard, la lumière et les tirs le traversent ; le corps, non.
 * Le verre se voit et se tire au travers, mais arrête ce qu'on lance.
 */

/** Ce que l'écran dessine à jour. Un nouveau volume de ces sortes doit se laisser traverser ; un autre, jamais. */
const OPEN = new Set(["grille", "vitre", "rail", "echelle"]);
const GLASS = new Set(["vitre", "fenetre"]);
const PLACES = MAP_IDS.flatMap((id) => [true, false].map((small) => [id, small] as const));
const at = (s: Solid): string => `${s.look} en ${s.x.toFixed(1)} ; ${s.y.toFixed(1)}`;

/** Les volumes fixes, la rame à quai, et les fenêtres fermées. */
function solids(def: MapDef): Solid[] {
  const shut = def.gates.map(() => Gate.Shut);
  return [...def.solids, ...movingOf(def, Train.Docked, shut).filter((s) => !def.solids.includes(s))];
}
/** Perce ce volume d'un côté à l'autre, au milieu ou près du haut : sous un plateau de table, un tir passe entre les pieds. */
function pierce(s: Solid, high: number): [number, number, number, number, number, number] {
  const z = s.z0 + (s.z1 - s.z0) * high;
  return s.hw < s.hd ? [s.x - s.hw - 0.3, s.y, z, s.x + s.hw + 0.3, s.y, z] : [s.x, s.y - s.hd - 0.3, z, s.x, s.y + s.hd + 0.3, z];
}

describe("ce qui se voit au travers", () => {
  it.each(PLACES)("%s, petite zone %s : barreaux, vitres et garde-corps laissent passer, le reste non", (id, small) => {
    const { def } = loadMap(id, small);
    const wrong: string[] = [];
    for (const s of solids(def)) {
      // Une grille à forcer est faite de lames : on ne voit rien au travers tant qu'elle est fermée.
      const open = def.gates.some((g) => leafOf(g) === s) ? s.look === "fenetre" : OPEN.has(s.look);
      if (!!s.clear !== open) wrong.push(`${at(s)} : ${open ? "dessiné à jour mais plein" : "plein à l'écran mais traversé"}`);
      if ((s.clear === "verre") !== GLASS.has(s.look)) wrong.push(`${at(s)} : verre ou non ?`);
      if (s.ramp) continue;
      const alone = new Space(def.w, def.d, [s]);
      const free = (high: number, sight: boolean | "jet"): boolean => {
        const line = pierce(s, high);
        return alone.ray(...line, sight) >= Math.hypot(line[3] - line[0], line[4] - line[1]) - 1e-6;
      };
      const passes = (sight: boolean | "jet"): boolean => free(0.5, sight) && free(0.88, sight);
      if (passes(true) !== open) wrong.push(`${at(s)} : tir et regard`);
      if (passes("jet") !== (open && s.clear !== "verre")) wrong.push(`${at(s)} : objet lancé`);
      if (free(0.5, false)) wrong.push(`${at(s)} : rien ne l'arrête`);
    }
    expect([...new Set(wrong)]).toEqual([]);
  });

  const none: Input = { b: 0, dir: 0, yaw: 0, pitch: 0 };
  /** Un vigile d'un côté, un voleur de l'autre, à hauteur de tir ; rend la vie perdue et la lumière reçue. */
  function duel(w: World, s: Solid, side: number): { lost: number; seen: boolean } | null {
    const [nx, ny] = s.hw < s.hd ? [side, 0] : [0, side];
    const spot = (k: number, slide: number) => ({ x: s.x + nx * k + (nx ? 0 : slide), y: s.y + ny * k + (ny ? 0 : slide) });
    for (const slide of [0, 0.7, -0.7, 1.5, -1.5, 2.5, -2.5]) {
      if (Math.abs(slide) > Math.max(s.hw, s.hd) - 0.3) continue;
      const [a, b] = [spot(-1.3, slide), spot(1.3, slide)];
      const z = [a, b].map((p) => w.space.groundAt(p.x, p.y, s.z0 + 0.4, 0.3));
      // Une place où tenir debout, des deux côtés, sans autre volume entre les deux.
      if (Math.abs(z[0]! - z[1]!) > 0.3 || w.space.ray(a.x, a.y, z[0]! + 1.4, b.x, b.y, z[1]! + 1.4, true) < 2.59) continue;
      const free = (p: { x: number; y: number }, h: number): boolean => {
        let ok = true;
        w.space.near(p.x, p.y, 0.35, (o) => void (ok &&= o.z1 <= h + 0.1 || o.z0 >= h + 1.8));
        return ok;
      };
      if (!free(a, z[0]!) || !free(b, z[1]!)) continue;
      for (const t of w.things) t.k = -1;
      const yaw = Math.atan2(ny, nx);
      const [g, v] = [w.actors.find((q) => q.team === Team.Guard)!, w.actors.find((q) => q.team === Team.Thief)!];
      Object.assign(g.body, newBody(Cls.Tireur), { ...a, z: z[0], face: yaw });
      Object.assign(v.body, newBody(Cls.Ombre), { ...b, z: z[1], face: yaw });
      for (const q of [g, v]) q.safe = 0;
      const hp = (v.hp = 100);
      for (let i = 0; i < 40; i++) {
        record(w);
        playInput(w, g.slot, { ...none, yaw: toTurn(yaw), b: i > 8 && i % 2 ? Key.Main : 0 }, w.tick);
        playInput(w, v.slot, none, w.tick);
        stepWorld(w);
      }
      return { lost: hp - v.hp, seen: w.space.sees(a.x, a.y, z[0]! + 1.5, b.x, b.y, z[1]! + 1.2) };
    }
    return null;
  }
  it("un vigile touche un voleur à travers la grille de la rue, celle du coffre et la vitre des boutiques", () => {
    for (const [id, small, look] of [["rue", true, "grille"], ["rue", false, "vitre"], ["casino", false, "grille"]] as const) {
      const w = createWorld(["g", "v"].map((n) => ({ id: n, name: n, color: 0 })), { maxPlayers: 6, map: id, rounds: 1, roundSec: 180 }, 5);
      const { def, space } = loadMap(id, small);
      Object.assign(w, { def, space });
      w.phase = Phase.Play;
      w.phaseEnd = w.tick + 9000;
      w.eventAt = 1e9;
      const tried = def.solids.filter((s) => s.look === look).flatMap((s) => [1, -1].map((k) => duel(w, s, k))).filter((r) => r);
      expect(tried.length, `${id}, ${look} : une place de chaque côté`).toBeGreaterThan(0);
      for (const r of tried) expect(r, `${id}, ${look}`).toMatchObject({ seen: true, lost: expect.toSatisfy((n: number) => n > 0) });
    }
    // Trois secondes de calcul, plus sur une machine chargée.
  }, 20_000);

  it.each(PLACES)("%s, petite zone %s : le corps, lui, ne passe pas", (id, small) => {
    const { def, space } = loadMap(id, small);
    const env: Env = { space, things: [], team: Team.Guard, bag: false, jobs: [], gates: def.gates, gateSt: def.gates.map(() => Gate.Shut), ladders: [], frozen: false, peace: false, emit: () => {} };
    for (const s of def.solids.filter((o) => o.look === "grille" || o.look === "vitre"))
      for (const way of [1, -1]) {
        const [nx, ny] = s.hw < s.hd ? [way, 0] : [0, way];
        const [x, y] = [s.x - nx * 1, s.y - ny * 1];
        const b = Object.assign(newBody(Cls.Tireur), { x, y, z: space.groundAt(x, y, s.z0 + 0.3, 0.3) });
        for (let i = 0; i < 60; i++) stepBody(b, { b: Key.Move, dir: Math.round((Math.atan2(ny, nx) / (2 * Math.PI)) * 256) & 255, yaw: 0, pitch: 0 }, env);
        expect((b.x - s.x) * nx + (b.y - s.y) * ny, at(s)).toBeLessThan(0);
        expect(b.st).not.toBe(St.Down);
      }
  });
});
