import { describe, expect, it } from "vitest";
import { bareStreet } from "./bench.js";
import { Key, toTurn, type Input } from "./body.js";
import { HeistClient, HeistHost, TICK_MS } from "./net.js";
import { Phase } from "./sim.js";

const press = (b: number, dir: number, yaw = dir): Input => ({ b, dir: Math.round((dir / (2 * Math.PI)) * 256) & 255, yaw: toTurn(yaw), pitch: 0 });

describe("la course à l'écran", () => {
  it.each([60, 90, 144])("avance d'autant à chaque image, à %i images par seconde, corps compris", (hz) => {
    bareStreet();
    const host = new HeistHost([{ id: "a", name: "A", color: 0 }, { id: "b", name: "B", color: 0 }], { maxPlayers: 6, map: "rue", rounds: 1, roundSec: 180 }, 4);
    const w = host.world;
    w.phase = Phase.Play;
    w.phaseEnd = 1e6;
    w.eventAt = 1e9;
    for (const t of w.things) t.k = -1;
    const me = w.actors[0]!;
    Object.assign(me.body, { x: 14, y: 11, z: 0 });
    const net = new HeistClient(0, 1);
    let ticks = 0;
    let turn = 0;
    const seen: number[] = [];
    const faces: number[] = [];
    const frame = 1000 / hz;
    for (let n = 1; n * frame < 1100; n++) {
      const now = n * frame;
      // Les gestes partent d'une minuterie qui bat à côté des images.
      while ((ticks + 1) * TICK_MS <= now + 1.3) {
        ticks++;
        turn = -0.2 + ticks * 0.003;
        const bytes = net.tickInput(press(Key.Move, turn), ticks * TICK_MS);
        if (bytes) host.input("a", bytes);
        host.step();
        if (host.fresh) net.onSnapshot(host.snapshotFor("a")!, ticks * TICK_MS);
      }
      const s = net.scene(now, now / TICK_MS - ticks);
      if (now < 500 || !s) continue;
      seen.push(s.actors[0]!.x), faces.push(s.actors[0]!.face);
    }
    const steps = (l: number[]): number[] => l.slice(1).map((x, i) => x - l[i]!);
    const spread = (l: number[]): number => Math.max(...l) - Math.min(...l);
    expect(Math.min(...steps(seen))).toBeGreaterThan(0);
    // Moins d'un centimètre d'écart d'une image à l'autre, à plus de cinq mètres par seconde.
    expect(spread(steps(seen))).toBeLessThan(0.01);
    expect(spread(steps(faces))).toBeLessThan(0.006);
    // Le premier cas prépare aussi le lieu.
  }, 20_000);
});
