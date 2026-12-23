import { describe, expect, it } from "vitest";
import { ARENAS, Act, Btn, createWorld, envAt, hurtRect, stepWorld, type RenderFighter, type World } from "@tripot/shared";
import { robotKeys } from "../../../../../packages/shared/src/games/thestick/robot.js";
import { Body, Pt } from "./body.js";

/* Le pantin est un décor : ce qu'on voit doit rester d'accord avec ce qui touche, et le corps ne jamais se casser. */

const BONES = [[Pt.Head, Pt.Neck, 11.5], [Pt.Neck, Pt.Hip, 25], [Pt.Hip, Pt.KneeA, 17.5], [Pt.KneeA, Pt.FootA, 17.5], [Pt.Hip, Pt.KneeB, 17.5], [Pt.KneeB, Pt.FootB, 17.5], [Pt.Neck, Pt.ElbowA, 14.5], [Pt.ElbowA, Pt.HandA, 14.5], [Pt.Neck, Pt.ElbowB, 14.5], [Pt.ElbowB, Pt.HandB, 14.5]] as const;
/** Ce qui compte pour toucher : la tête et le tronc. */
const CORE = [Pt.Head, Pt.Neck, Pt.Hip];

function random(seed: number): () => number {
  let s = seed * 7919 + 1;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

/** Combats de robots dans tous les lieux ; `see` reçoit chaque corps à chaque image. */
function fights(hz: number, see: (f: World["fighters"][0], b: Body, w: World) => void): void {
  for (const [n, arena] of ["chantier", "toits", "hotel", "usine", "nuages"].entries()) {
    const w = createWorld([0, 1, 2].map((k) => ({ id: `p${k}`, name: "", color: k })), { mode: "ffa", lives: 9, roundSec: 600, items: true, events: "aucun", arena }, 11 + n);
    const bodies = w.fighters.map(() => new Body());
    const rnd = random(5 + n);
    const minds = w.fighters.map((_, k) => ({ random: rnd, greed: k / 3, caution: 0.7 }));
    const keys = [0, 0, 0];
    for (let t = 0; t < 700; t++) {
      const solids = envAt(ARENAS[arena]!, w.hazard, w.tick, w.wheel).solids;
      const view = { arena, tick: w.tick, solids, hazard: null, fighters: w.fighters, items: w.items, friends: () => false };
      w.fighters.forEach((_, k) => (keys[k] = robotKeys(view, k, keys[k]!, minds[k]!)));
      for (const e of stepWorld(w, keys)) if (e.e === "hit") bodies[e.v]!.struck(w.fighters[e.v]!.vx, w.fighters[e.v]!.vy, Math.min(1, e.kb / 1300), e.y);
      w.fighters.forEach((f, k) => {
        const b = bodies[k]!;
        if (f.act === Act.Dead) return b.renew();
        for (let q = 0; q < hz / 60; q++) b.update({ ...f, local: false } as RenderFighter, 1000 / hz, { edge: 0, gap: 0, outcome: 0, solids });
        see(f, b, w);
      });
    }
  }
}

describe("le corps d'un stickman", () => {
  it.each([60, 120])("ne se casse jamais et reste où les coups le touchent, à %i images par seconde", (hz) => {
    const off: number[] = [];
    let stretch = 0;
    let wanted = 0;
    let seen = 0;
    fights(hz, (f, b) => {
      seen++;
      for (const [i, j, l] of BONES) {
        const d = Math.hypot(b.x(i) - b.x(j), b.y(i) - b.y(j));
        expect(Number.isFinite(d)).toBe(true);
        // L'étirement voulu au départ d'un vol se déduit : au-delà, c'est un os cassé.
        stretch = Math.max(stretch, d / l / b.long);
      }
      wanted = Math.max(wanted, b.long);
      // Intouchable, il se relève ou vient d'arriver : l'écart ne trompe personne.
      if (f.inv > 0) return;
      const r = hurtRect(f);
      for (const p of CORE) off.push(Math.hypot(Math.max(r.x - b.x(p), 0, b.x(p) - r.x - r.w), Math.max(r.y - b.y(p), 0, b.y(p) - r.y - r.h)));
    });
    off.sort((a, b) => a - b);
    const at = (q: number) => off[Math.floor(off.length * q)]!;
    console.log(`${hz} Hz, ${seen} corps : tête et tronc hors de la zone de coup, médiane ${at(0.5).toFixed(1)} px, 95 % ${at(0.95).toFixed(1)}, 99 % ${at(0.99).toFixed(1)}, pire ${off.at(-1)!.toFixed(0)} ; os étiré au plus de ${((stretch - 1) * 100).toFixed(0)} %`);
    expect(at(0.5)).toBe(0);
    expect(at(0.95)).toBeLessThan(5);
    // Les rares écarts : il se relève, et son corps finit de rejoindre sa place.
    expect(at(0.99)).toBeLessThan(12);
    expect(off.at(-1)!).toBeLessThan(24);
    expect(stretch).toBeLessThan(1.1);
    expect(wanted).toBeLessThan(1.7);
  }, 60_000);

  it("se tient debout, mollit quand on le touche, devient un pantin quand il s'envole, puis se relève", () => {
    const w = createWorld([0, 1].map((k) => ({ id: `p${k}`, name: "", color: k })), { mode: "ffa", lives: 9, roundSec: 600, items: false, events: "aucun", arena: "chantier" }, 4);
    for (let k = 0; k < 90; k++) stepWorld(w, [0, 0]);
    const [a, v] = w.fighters as [World["fighters"][0], World["fighters"][0]];
    Object.assign(a, { x: 560, y: 710, face: 1, inv: 0 });
    Object.assign(v, { x: 604, y: 710, inv: 0, dmg: 60 });
    const b = new Body();
    const solids = ARENAS.chantier!.solids;
    const see = () => b.update({ ...v, local: false } as RenderFighter, 1000 / 60, { edge: 0, gap: 0, outcome: 0, solids });
    for (let k = 0; k < 40; k++) see();
    expect(b.tone).toBeGreaterThan(0.95);
    expect(v.y - b.y(Pt.Head)).toBeGreaterThan(62);
    let least = 1;
    let lowest = 99;
    for (let k = 0; k < 200; k++) {
      for (const e of stepWorld(w, [k === 0 ? Btn.Attack : 0, 0])) if (e.e === "hit") b.struck(v.vx, v.vy, 0.7, e.y);
      if (v.act === Act.Dead) break;
      see();
      least = Math.min(least, b.tone);
      if (v.ground) lowest = Math.min(lowest, v.y - b.y(Pt.Head));
    }
    expect(least).toBeLessThan(0.1);
    // Il s'est affalé : la tête est descendue bien en dessous de sa taille.
    expect(lowest).toBeLessThan(45);
    if (v.act !== Act.Dead) expect(b.tone).toBeGreaterThan(0.9);
  });
});
