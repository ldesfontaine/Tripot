import { expect, it } from "vitest";
import { Phase, Rng, cameraOf, createWorld, toTurn } from "@tripot/shared/theheist";
import { pointsOfView, rayMan } from "../../../../../packages/shared/src/games/theheist/sim.js";
import { aimFrom } from "./aim.js";

/** La caméra d'épaule, comme en jeu : 3,1 m derrière, 52 cm à droite, un demi-mètre au-dessus des yeux. */
const EYE = 1.6;
const camera = (yaw: number, pitch: number) => {
  const c = Math.cos(pitch) * 3.1;
  return { x: -Math.cos(yaw) * c + Math.sin(yaw) * 0.52, y: -Math.sin(yaw) * c - Math.cos(yaw) * 0.52, z: EYE + 0.5 - Math.sin(pitch) * 3.1 };
};
/** Tourne le regard jusqu'à poser le viseur sur ce point. */
function settle(t: { x: number; y: number; z: number }): { yaw: number; pitch: number } {
  let look = { yaw: Math.atan2(t.y, t.x), pitch: 0 };
  for (let i = 0; i < 200; i++) {
    const c = camera(look.yaw, look.pitch);
    look = { yaw: Math.atan2(t.y - c.y, t.x - c.x), pitch: Math.atan2(t.z - c.z, Math.hypot(t.x - c.x, t.y - c.y)) };
  }
  return look;
}
/** Le sol arrête le regard, comme en jeu ; sans lui (un vide derrière l'adversaire), le calcul doit tenir aussi. */
const floor = (o: { z: number }, u: { z: number }): number => (u.z < 0 ? Math.min(24, o.z / -u.z) : 24);
it.each([["avec un sol", floor], ["sans rien derrière", () => 24]] as const)("viseur posé sur un corps, %s, du contact à douze mètres, des pieds à la tête et de tous côtés : le coup part dedans", (_, walls) => {
  const missed: string[] = [];
  for (const d of [0.6, 0.8, 1, 1.4, 2, 3, 5, 12])
    for (let k = 0; k < 12; k++)
      for (const z of [0.4, 0.8, 1.2, 1.6]) {
        const a = (k / 12) * 2 * Math.PI;
        const foe = { x: Math.cos(a) * d, y: Math.sin(a) * d, z: 0 };
        const look = settle({ ...foe, z });
        const { yaw, pitch } = aimFrom(camera(look.yaw, look.pitch), look, { x: 0, y: 0, z: 0 }, EYE, walls, [foe]);
        const u = { x: Math.cos(yaw) * Math.cos(pitch), y: Math.sin(yaw) * Math.cos(pitch), z: Math.sin(pitch) };
        if (rayMan({ ...foe, h: 1.8 }, 0, 0, EYE, u, 0.34) === Infinity) missed.push(`${d} m, ${Math.round((a * 180) / Math.PI)}°, hauteur ${z}`);
      }
  expect(missed).toEqual([]);
});
it("viseur à côté du corps : le coup ne va pas le chercher", () => {
  const foe = { x: 5, y: 0, z: 0 };
  const look = settle({ x: 5, y: 1.2, z: 1.2 });
  const { yaw } = aimFrom(camera(look.yaw, look.pitch), look, { x: 0, y: 0, z: 0 }, EYE, () => 24, [foe]);
  expect(Math.abs(yaw)).toBeGreaterThan(0.1);
});
it("le serveur retrouve la caméra de l'écran à partir de la visée reçue", () => {
  const w = createWorld(["g", "v"].map((id) => ({ id, name: id, color: 0 })), { maxPlayers: 6, map: "rue", rounds: 1, roundSec: 180 }, 3);
  w.phase = Phase.Play;
  const rng = new Rng(5);
  const a = w.actors[0]!;
  const off: number[] = [];
  for (let i = 0; i < 400; i++) {
    const n = w.nav.nodes[rng.pick(w.nav.open)]!;
    Object.assign(a.body, { x: n.x, y: n.y, z: n.z, k: -1, duck: 0 });
    const look = { yaw: rng.range(-3.1, 3.1), pitch: rng.range(-0.6, 0.2) };
    const cam = cameraOf(w.space, w.def.ceiling, a.body, a.team, look.yaw, look.pitch);
    const walls = (o: { x: number; y: number; z: number }, u: { x: number; y: number; z: number }, far: number): number => w.space.ray(o.x, o.y, o.z, o.x + u.x * far, o.y + u.y * far, o.z + u.z * far, true);
    const { yaw, pitch } = aimFrom(cam, look, n, n.z + 1.55, walls, []);
    a.aim = { b: 0, dir: 0, yaw: toTurn(yaw), pitch: toTurn(pitch) };
    a.view = w.tick;
    off.push(Math.min(...pointsOfView(w, a).map((e) => Math.hypot(e.x - cam.x, e.y - cam.y, e.z - cam.z))));
  }
  off.sort((p, q) => p - q);
  expect(off[200]).toBeLessThan(0.05);
  expect(off[360]).toBeLessThan(0.3);
});
