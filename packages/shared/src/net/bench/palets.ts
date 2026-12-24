import type { NetRules, Vec } from "../rules.js";

/** Palets : on glisse, on pousse les autres hors du disque. Le plus petit jeu qui mette tout le module à l'épreuve. */
export interface Palet extends Vec {
  vx: number;
  vy: number;
  /** Ticks avant de pouvoir repousser. */
  cd: number;
  warp: number;
}
export interface Keys {
  dx: number;
  dy: number;
  push: boolean;
}
export interface Disc {
  tick: number;
  list: Palet[];
  /** Poussées de ce tick : par qui, sur qui. */
  pushes: { tick: number; by: number; on: number }[];
}

export const RADIUS = 400;
export const REACH = 60;
const DRAG = 0.9;
const THRUST = 0.5;
export const PUSHED = 1;

/** Un pas, le même sur le serveur et chez le client. Vrai : il pousse. */
function move(p: Palet, i: Keys): boolean {
  const k = THRUST / (Math.hypot(i.dx, i.dy) || 1);
  p.vx = (p.vx + i.dx * k) * DRAG;
  p.vy = (p.vy + i.dy * k) * DRAG;
  p.x += p.vx;
  p.y += p.vy;
  if (p.cd > 0) p.cd--;
  if (!i.push || p.cd > 0) return false;
  p.cd = 30;
  return true;
}
const read = (r: readonly number[]): Palet => ({ x: r[0]! / 16, y: r[1]! / 16, z: 0, vx: r[2]! / 256, vy: r[3]! / 256, cd: r[4]!, warp: r[5]! });
const NONE: Keys = { dx: 0, dy: 0, push: false };

export const palets: NetRules<Disc, Palet, Keys> = {
  every: 3,
  pace: (THRUST * DRAG) / (1 - DRAG),
  input: {
    write: (w, i) => void w.u8((i.dx + 1) | ((i.dy + 1) << 2) | (i.push ? 16 : 0)),
    read(r) {
      const b = r.u8();
      if (b > 31 || (b & 3) === 3 || (b & 12) === 12) throw new RangeError("commande impossible");
      return { dx: (b & 3) - 1, dy: ((b >> 2) & 3) - 1, push: b > 15 };
    },
    rest: () => NONE,
    harmless: (i) => ({ ...i, push: false }),
  },
  play(w, slot, i, { seen }) {
    const me = w.list[slot]!;
    if (!move(me, i)) return;
    w.list.forEach((o, k) => {
      const at = k === slot ? null : seen(k);
      if (!at) return;
      const [dx, dy] = [at.x - me.x, at.y - me.y];
      const d = Math.hypot(dx, dy) || 1;
      if (d > REACH) return;
      o.vx += (dx / d) * 9;
      o.vy += (dy / d) * 9;
      w.pushes.push({ tick: w.tick + 1, by: slot, on: k });
    });
  },
  advance(w) {
    w.tick++;
    w.pushes = w.pushes.filter((p) => p.tick === w.tick);
    for (const p of w.list) if (Math.hypot(p.x, p.y) > RADIUS) Object.assign(p, { x: 0, y: 0, vx: 0, vy: 0, warp: (p.warp + 1) & 255 });
  },
  trace: (w, slot) => ({ x: w.list[slot]!.x, y: w.list[slot]!.y, z: 0 }),
  rows: (w) => w.list.map((p) => [Math.round(p.x * 16), Math.round(p.y * 16), Math.round(p.vx * 256), Math.round(p.vy * 256), p.cd, p.warp]),
  events: (w, slot) => w.pushes.map(({ by, on }) => ({ kind: PUSHED, who: on, data: [by], soon: on === slot || by === slot })),
  me: (rows, slot) => read(rows[slot]!),
  predict: (me, i) => void move(me, i),
  movers: (rows) => rows.map((r, id) => ({ id, vz: 0, ...read(r) })),
};

export const newDisc = (n: number): Disc => ({
  tick: 0,
  pushes: [],
  list: Array.from({ length: n }, (_, k) => ({ x: Math.cos((k / n) * 2 * Math.PI) * 120, y: Math.sin((k / n) * 2 * Math.PI) * 120, z: 0, vx: 0, vy: 0, cd: 0, warp: 0 })),
});
