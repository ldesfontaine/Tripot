import type { Graphics } from "pixi.js";
import { ARENA_H, ARENA_W, ARENAS, Hz, WARN, geysers, hazardPhase, hazardSide, rocksAt, rollerAt, type Env, type Hazard } from "@tripot/shared";

/*
 * Événements des arènes, dessinés dans la même encre et le même papier que le reste. L'annonce montre
 * toujours où ça va se passer ; l'action montre exactement ce que calcule la simulation à ce tick.
 */

const INK = 0x22142a;
const AMBER = 0xe8b04a;
const PAPER = 0xf2e6d8;

/** Clignote pendant l'annonce, de plus en plus vite. */
const blink = (t: number): boolean => Math.sin((t * t) / 260) > -0.2;

/** Dessine l'événement ; `front` : ce qui passe devant les joueurs. */
export function drawHazard(g: Graphics, front: Graphics, arenaId: string, hz: Hazard | null, tick: number, env: Env): void {
  g.clear();
  front.clear();
  const { t, on, over } = hazardPhase(hz, tick);
  if (!hz || over || t < 0) return;
  const arena = ARENAS[arenaId]!;
  const dir = hazardSide(hz);
  const warn = Math.min(1, t / WARN);
  switch (hz.kind) {
    case Hz.Vent: {
      const n = on ? 26 : Math.round(3 + warn * 7);
      for (let k = 0; k < n; k++) {
        const y = 60 + ((k * 137) % 740);
        const len = on ? 130 + (k % 4) * 46 : 50;
        const x = ((((k * 311 + dir * t * (on ? 21 : 9)) % 2100) + 2100) % 2100) - 250;
        front.moveTo(x, y).quadraticCurveTo(x + dir * len * 0.6, y - 9, x + dir * len, y + 3).stroke({ width: on ? 4 : 2.5, color: PAPER, alpha: on ? 0.55 : 0.4, cap: "round" });
      }
      // Le linge du voisin y passe aussi.
      if (on) for (let k = 0; k < 3; k++) shirt(front, (((dir * (t * 17 + k * 700)) % 2200) + 2200) % 2200 - 300, 210 + k * 150 + Math.sin(t / 11 + k * 2) * 40, t / 9 + k, [0xc9a0a8, 0xe3b06a, 0x8f7bb0][k]!);
      return;
    }
    case Hz.Tapis: {
      const s = env.solids[0]!;
      for (let x = s.x + 30; x < s.x + s.w - 20; x += 62) {
        if (x > 690 && x < 905) continue;
        const px = on ? s.x + 30 + ((((x - s.x - 30 + dir * t * 3.2) % (s.w - 60)) + s.w - 60) % (s.w - 60)) : x;
        if (px > 690 && px < 905) continue;
        if (on || blink(t)) chevron(g, px, s.y + 6, dir, AMBER, 11);
      }
      return;
    }
    case Hz.Engrenage:
    case Hz.Tonneau:
    case Hz.Elephant: {
      const r = rollerAt(arena, hz, tick)!;
      if (!on) {
        // Une flèche du côté d'où il arrive, à sa hauteur, et le sol qui tremble.
        const edge = hz.kind === Hz.Tonneau ? (dir > 0 ? 200 : 1400) : dir > 0 ? 110 : ARENA_W - 110;
        const y = hz.kind === Hz.Elephant ? 545 : hz.kind === Hz.Tonneau ? 640 : 560;
        if (blink(t)) for (let k = 0; k < 3; k++) chevron(front, edge + dir * (k * 34 + (t % 20)), y, dir, AMBER, 24);
        return;
      }
      if (hz.kind === Hz.Engrenage) gear(g, r.x, r.y, r.r, (r.x / r.r) * 1);
      else if (hz.kind === Hz.Tonneau) barrel(g, r.x, r.y, r.r, r.x / r.r);
      else elephant(g, r.x, r.y, r.dir, tick);
      return;
    }
    case Hz.Geyser:
      for (const x of geysers(hz)) {
        if (!on) {
          for (let k = 0; k < 5; k++) {
            const p = ((t * 0.02 + k / 5) % 1) * (0.4 + warn);
            g.circle(x + Math.sin(k * 9 + t / 13) * 24, 690 - p * 190, 9 + p * 26).fill({ color: 0xcbb7ae, alpha: 0.42 * (1 - p * 0.6) });
          }
          if (blink(t)) g.rect(x - 42, 672, 84, 8).fill(AMBER);
          continue;
        }
        const k = Math.min(1, (t - WARN) / 8);
        const wob = (y: number) => Math.sin(y / 38 + t / 3) * 8;
        const h = 900 * k;
        for (const [w, color] of [[52, 0x8f3a35], [40, 0xe07a3c], [20, 0xf4cf7a]] as const) {
          g.moveTo(x - w, ARENA_H);
          for (let y = ARENA_H; y >= ARENA_H - h; y -= 45) g.lineTo(x - w * (0.8 + (ARENA_H - y) / 4000) + wob(y), y);
          for (let y = ARENA_H - h; y <= ARENA_H; y += 45) g.lineTo(x + w * (0.8 + (ARENA_H - y) / 4000) + wob(y + 60), y);
          g.closePath().fill(color);
        }
      }
      return;
    case Hz.Cailloux:
      for (const [k, r] of rocksAt(arena, hz, tick).entries()) {
        if (r.left < -6) continue;
        // L'ombre grandit là où il va tomber.
        const near = Math.max(0, 1 - r.left / 110);
        if (near > 0 && r.floor < ARENA_H) g.ellipse(r.x, r.floor + 3, 10 + near * 26, 3 + near * 4).fill({ color: INK, alpha: 0.25 + near * 0.45 });
        if (r.left < 62) rock(g, r.x, r.y - 20, k, tick / 9);
      }
      return;
    case Hz.Emballe:
    case Hz.Envers: {
      const w = arena.wheel!;
      const way = hz.kind === Hz.Envers ? -1 : 1;
      if (on || blink(t))
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2 + (on ? way * t * 0.05 : 0);
          const c = Math.cos(a);
          const s = Math.sin(a);
          const [px, py] = [w.x + c * (w.r - 34), w.y + s * (w.r - 34)];
          const [tx, ty] = [-s * way, c * way];
          g.moveTo(px - tx * 9 - c * 11, py - ty * 9 - s * 11).lineTo(px + tx * 9, py + ty * 9).lineTo(px - tx * 9 + c * 11, py - ty * 9 + s * 11).stroke({ width: 6, color: AMBER, cap: "round", join: "round" });
        }
      return;
    }
    case Hz.Plume: {
      const n = on ? 16 : Math.round(warn * 6);
      for (let k = 0; k < n; k++) {
        const x = ((k * 263) % 1500) + 50 + Math.sin(t / 34 + k) * 44;
        const y = 860 - ((t * (0.9 + (k % 3) * 0.3) + k * 173) % 860);
        const a = Math.sin(t / 30 + k) * 0.7;
        front.moveTo(x - Math.cos(a) * 19, y - Math.sin(a) * 19).quadraticCurveTo(x, y - 9, x + Math.cos(a) * 19, y + Math.sin(a) * 19).stroke({ width: 7, color: PAPER, alpha: 0.75, cap: "round" });
      }
    }
  }
}

function chevron(g: Graphics, x: number, y: number, dir: number, color: number, r: number): void {
  g.moveTo(x - dir * r * 0.55, y - r).lineTo(x + dir * r * 0.55, y).lineTo(x - dir * r * 0.55, y + r).stroke({ width: r * 0.62 + 4, color: INK, cap: "round", join: "round" });
  g.moveTo(x - dir * r * 0.55, y - r).lineTo(x + dir * r * 0.55, y).lineTo(x - dir * r * 0.55, y + r).stroke({ width: r * 0.42, color, cap: "round", join: "round" });
}

function shirt(g: Graphics, x: number, y: number, spin: number, color: number): void {
  const c = Math.cos(spin * 0.6) * 0.9;
  const s = Math.sin(spin * 0.6) * 0.9;
  const at = (dx: number, dy: number): [number, number] => [x + dx * c - dy * s, y + dx * s + dy * c];
  const pts = [[-26, -28], [26, -28], [46, -6], [30, 4], [26, -4], [26, 34], [-26, 34], [-26, -4], [-30, 4], [-46, -6]].flatMap(([a, b]) => at(a!, b!));
  g.poly(pts).fill(color).poly(pts).stroke({ width: 4, color: INK, join: "round" });
}

function gear(g: Graphics, x: number, y: number, r: number, spin: number): void {
  const pts: number[] = [];
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2 + spin;
    const q = k % 4 < 2 ? r + 6 : r - 12;
    pts.push(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  g.poly(pts).fill(0xb0763f).poly(pts).stroke({ width: 6, color: INK, join: "round" });
  g.circle(x, y, r * 0.42).fill(0x7d4d33).circle(x, y, r * 0.42).stroke({ width: 5, color: INK });
  // Des yeux : il est plus pressé que méchant.
  for (const d of [-1, 1]) g.circle(x + d * 11, y - 5, 8).fill(PAPER).circle(x + d * 11 + 3, y - 4, 3.6).fill(INK);
}

function barrel(g: Graphics, x: number, y: number, r: number, spin: number): void {
  g.circle(x, y, r).fill(0x8a5540).circle(x, y, r).stroke({ width: 7, color: INK });
  g.circle(x, y, r * 0.8).stroke({ width: 6, color: 0x4a3a44 });
  for (let k = 0; k < 4; k++) {
    const a = spin + (k * Math.PI) / 4;
    g.moveTo(x - Math.cos(a) * r * 0.76, y - Math.sin(a) * r * 0.76).lineTo(x + Math.cos(a) * r * 0.76, y + Math.sin(a) * r * 0.76);
  }
  g.stroke({ width: 3, color: 0x5f382f });
  g.circle(x + Math.cos(spin) * r * 0.36, y + Math.sin(spin) * r * 0.36, 7).fill(INK);
}

function rock(g: Graphics, x: number, y: number, k: number, spin: number): void {
  const pts: number[] = [];
  for (let q = 0; q < 7; q++) {
    const a = spin + (q / 7) * Math.PI * 2;
    const r = 19 + ((q * 7 + k * 5) % 5) * 2.4;
    pts.push(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  g.poly(pts).fill(0x8a4a48).poly(pts).stroke({ width: 5, color: INK, join: "round" });
}

/** Éléphant en carton, cartable au dos : il est en retard, rien de personnel. */
function elephant(g: Graphics, x: number, y: number, dir: number, tick: number): void {
  const step = tick / 9;
  const SKIN = 0x9a8aa3;
  const at = (dx: number, dy: number) => ({ x: x + dx * dir, y: y + dy + Math.abs(Math.sin(step)) * -5 });
  for (const [k, dx] of [-58, -26, 30, 60].entries()) {
    const p = at(dx, 34);
    const swing = Math.sin(step + (k % 2) * Math.PI) * 17 * dir;
    g.moveTo(p.x, p.y).lineTo(p.x + swing, y + 100).stroke({ width: 40, color: INK, cap: "round" });
    g.moveTo(p.x, p.y).lineTo(p.x + swing, y + 100).stroke({ width: 29, color: 0x84748f, cap: "round" });
  }
  const body = at(0, 0);
  g.ellipse(body.x, body.y, 98, 66).fill(SKIN).ellipse(body.x, body.y, 98, 66).stroke({ width: 7, color: INK });
  const bag = at(-34, -58);
  g.roundRect(bag.x - 27, bag.y - 24, 54, 44, 9).fill(0xd96542).roundRect(bag.x - 27, bag.y - 24, 54, 44, 9).stroke({ width: 6, color: INK });
  const head = at(92, -28);
  const tip = at(150, 40 + Math.sin(step * 0.7) * 14);
  const bend = at(146, -26);
  g.moveTo(head.x, head.y).quadraticCurveTo(bend.x, bend.y, tip.x, tip.y).stroke({ width: 33, color: INK, cap: "round" });
  g.circle(head.x, head.y, 47).fill(SKIN).circle(head.x, head.y, 47).stroke({ width: 7, color: INK });
  g.moveTo(head.x, head.y).quadraticCurveTo(bend.x, bend.y, tip.x, tip.y).stroke({ width: 21, color: SKIN, cap: "round" });
  const ear = at(70, -26);
  const flap = 1 + Math.sin(step * 1.4) * 0.14;
  g.ellipse(ear.x, ear.y, 27 * flap, 39).fill(0xb79fb0).ellipse(ear.x, ear.y, 27 * flap, 39).stroke({ width: 6, color: INK });
  const eye = at(110, -40);
  g.circle(eye.x, eye.y, 5.5).fill(INK);
  const brow = at(104, -56);
  g.moveTo(brow.x - 9, brow.y - 3 * dir).lineTo(brow.x + 9, brow.y + 3 * dir).stroke({ width: 4.5, color: INK, cap: "round" });
}

/** Noir complet à la cave : 0 lumière allumée, 1 éteinte. L'ampoule hésite avant de lâcher. */
export function darkness(hz: Hazard | null, tick: number): number {
  if (hz?.kind !== Hz.Noir) return 0;
  const { t, on } = hazardPhase(hz, tick);
  if (on) return 1;
  return t >= 0 && t < WARN && Math.sin(t * 0.9) * Math.sin(t * 0.23) > 0.45 ? 0.7 : 0;
}
