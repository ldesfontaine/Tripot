import type { Shot } from "../../apps/client/src/art/lumiere.ts";

/* Prises de vue de l'éclairage : la caméra du jeu, derrière l'épaule, et la même scène dans chaque état. */

const rad = Math.PI / 180;
interface Spot {
  x: number;
  y: number;
  z: number;
  /** Regard, en degrés. */
  yaw: number;
  others: { x: number; y: number; z?: number; dir: number; guard?: boolean }[];
}
const torch = (slot: number, x: number, y: number, z: number, yaw: number, pitch = -0.09, half = 14, range = 14) => ({ slot, x: x + Math.cos(yaw) * 0.45 + Math.sin(yaw) * 0.22, y: y + Math.sin(yaw) * 0.45 - Math.cos(yaw) * 0.22, z: z + 1.25, yaw, pitch, range, cos: Math.cos(half * rad), power: 1.1 });

const view = (s: Spot) => (state: string): Shot => {
  const yaw = s.yaw * rad;
  const [c, n] = [Math.cos(yaw), Math.sin(yaw)];
  const eye: [number, number, number] = [s.x - c * 2.7 + n * 0.5, s.y - n * 2.7 - c * 0.5, s.z + 1.95];
  const torches = state === "torche" ? [torch(0, s.x, s.y, s.z, yaw)] : state === "torches" ? [torch(0, s.x, s.y, s.z, yaw), ...s.others.filter((o) => o.guard).map((o, i) => torch(i + 1, o.x, o.y, o.z ?? s.z, o.dir * rad, -0.06, 30, 8.5))] : [];
  return {
    anchor: [s.x + n * 0.3, s.y - c * 0.3, s.z + 1.6], from: eye, to: [eye[0] + c * 4, eye[1] + n * 4, eye[2] - 0.6], fov: 60,
    lamps: state === "lampes" ? "toutes" : "aucune",
    torches,
    flashes: state === "fusee" ? [{ x: s.x + c * 6, y: s.y + n * 6, z: s.z + 0.15, r: 6.5, power: 1.1 }] : [],
    bodies: [{ x: s.x, y: s.y, z: s.z, dir: yaw, guard: true, color: 0x4f8fd6 }, ...s.others.map((o) => ({ x: o.x, y: o.y, z: o.z ?? s.z, dir: o.dir * rad, guard: !!o.guard }))],
    night: state === "nuit" ? 17 : 0,
  };
};

const P = 1.1;
export const VIEWS = {
  casino: [
    view({ x: 23, y: 10, z: 0, yaw: 90, others: [{ x: 19.4, y: 17.4, dir: -70 }, { x: 25.6, y: 14.2, dir: 200, guard: true }] }),
    view({ x: 5, y: 9.6, z: 0, yaw: 85, others: [{ x: 6.2, y: 14, dir: -90 }] }),
    view({ x: 13.4, y: 24, z: 3.6, yaw: -45, others: [{ x: 23, y: 12.6, z: 0, dir: 90 }] }),
  ],
  rue: [
    view({ x: 8, y: 11, z: 0, yaw: 0, others: [{ x: 13.8, y: 9.6, dir: 180 }, { x: 19, y: 11.4, dir: 180, guard: true }] }),
    view({ x: 12, y: 25.4, z: 0, yaw: 0, others: [{ x: 18, y: 26, dir: 180 }] }),
    view({ x: 9, y: 15, z: 0, yaw: 110, others: [{ x: 7.4, y: 19.2, dir: -90 }] }),
  ],
  metro: [
    view({ x: 14, y: 12.4, z: P, yaw: 0, others: [{ x: 19.6, y: 13, dir: 180 }, { x: 24, y: 8, dir: 200, guard: true }] }),
    view({ x: 12, y: 26.9, z: P, yaw: 0, others: [{ x: 18, y: 26.6, dir: 180 }] }),
    view({ x: 28, y: 9, z: P, yaw: -90, others: [{ x: 28, y: 3.6, dir: 90 }] }),
  ],
};
