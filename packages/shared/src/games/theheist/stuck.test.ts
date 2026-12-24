import { describe, expect, it } from "vitest";
import { Key, St, Team, newBody, stepBody, type Env } from "./body.js";
import { Brain } from "./bots.js";
import { Cls } from "./classes.js";
import { Gate } from "./gates.js";
import { MAP_IDS, loadMap } from "./maps.js";
import type { MapId } from "./props.js";
import { Rng } from "./rng.js";
import { Phase, createWorld, stepWorld } from "./sim.js";

/* Personne ne reste pris quelque part. Chaque place vient d'une partie où quelqu'un y est resté, robot ou corps du jeu. */

describe("une échelle ne retient que qui la veut", () => {
  it.each(MAP_IDS)("%s : longée de biais au pied, on passe ; prise de face, on monte", (id: MapId) => {
    for (const small of [true, false]) {
      const { def, space } = loadMap(id, small);
      const env: Env = { space, things: [], team: Team.Thief, bag: false, jobs: [], gates: def.gates, gateSt: def.gates.map(() => Gate.Open), ladders: def.ladders, frozen: false, peace: false, emit: () => {} };
      for (const l of def.ladders) {
        const go = (off: number): number => {
          const b = Object.assign(newBody(Cls.Ombre), { x: l.x, y: l.y, z: l.z0, face: l.dir });
          for (let t = 0; t < 30; t++) stepBody(b, { b: Key.Move, dir: Math.round(((l.dir + off) / (2 * Math.PI)) * 256) & 255, yaw: 0, pitch: 0 }, env);
          return b.z - l.z0;
        };
        const name = `${small ? "petite" : "grande"} zone, ${l.x.toFixed(1)} ; ${l.y.toFixed(1)}`;
        expect(go(0), `${name}, de face`).toBeGreaterThan(0.5);
        for (const off of [0.9, -0.9]) expect(go(off), `${name}, de biais`).toBeLessThan(0.05);
      }
    }
  });
});

describe("un robot voleur ressort d'où il s'est coincé", () => {
  it.each([
    ["metro", 4, "la gaine sous le quai, au pied de la trappe", { x: 5.25, y: 29.3, z: 0 }],
    ["metro", 4, "la fosse de la rampe, billetterie", { x: 22.25, y: 3.2, z: 0 }],
    ["metro", 6, "l'autre fosse", { x: 38.25, y: 6.2, z: 0 }],
    ["casino", 6, "le rideau des coulisses", { x: 28.4, y: 37.2, z: 0 }],
    ["casino", 4, "le pied de l'échelle des coulisses", { x: 27.24, y: 38.38, z: 0 }],
    ["rue", 4, "sous l'échafaudage, contre la caisse", { x: 16.52, y: 23.75, z: 0 }],
    ["casino", 4, "la gaine coudée du salon", { x: 16, y: 7.5, z: 0 }],
  ] as const)("%s, %i joueurs : %s", (map, n, _, from) => {
    for (let seed = 1; seed <= 6; seed++) {
      const w = createWorld(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { maxPlayers: 6, map, rounds: 1, roundSec: 180 }, seed);
      w.phase = Phase.Play;
      Object.assign(w, { phaseEnd: 1e6, eventAt: 1e9 });
      const me = w.actors.find((a) => a.team === Team.Thief)!;
      for (const a of w.actors) a.bot = a === me ? new Brain(new Rng(seed * 31), "vif", a.slot) : null;
      for (const g of w.actors) if (g.team === Team.Guard) g.gone = true;
      Object.assign(me.body, from, { st: St.Free });
      // Une vitrine à deux pas le retiendrait à bon droit : il sait celle-là vide.
      for (const p of w.prizes) if (Math.hypot(p.x - from.x, p.y - from.y) < 6) p.bare = p.seen = true;
      let out = -1;
      for (let t = 1; t <= 12 * 60 && out < 0; t++) {
        stepWorld(w);
        w.events.length = 0;
        if (Math.hypot(me.body.x - from.x, me.body.y - from.y) > 3.5) out = t;
      }
      expect(out, `graine ${seed}, resté en ${me.body.x.toFixed(1)} ; ${me.body.y.toFixed(1)} ; ${me.body.z.toFixed(1)}`).toBeGreaterThan(0);
    }
    // Douze secondes simulées, six fois : plus long sur une machine chargée.
  }, 20_000);
});
