import { ARENA_H, ARENA_W, ARENAS, BALL, BRIDGE, FLASH, Hz, LUSTRE, WARN, bridges, geese, geysers, hazardPhase, hazardSide, rocksAt, rollerAt, strikes, type Env, type Hazard } from "@tripot/shared";
import { INK, mixed, type Brush } from "./brush.js";

/*
 * Événements des arènes, dessinés dans la même encre et le même papier que le reste. L'annonce montre
 * toujours où ça va se passer ; l'action montre exactement ce que calcule la simulation à ce tick.
 */

const AMBER = 0xe8b04a;
const PAPER = 0xf2e6d8;

/** Clignote pendant l'annonce, de plus en plus vite. */
const blink = (t: number): boolean => Math.sin((t * t) / 260) > -0.2;
const wrap = (v: number, n: number): number => ((v % n) + n) % n;

/** Ce qui passe derrière les joueurs. */
export function drawHazard(b: Brush, arenaId: string, hz: Hazard | null, tick: number, env: Env): void {
  const { t, on, over } = hazardPhase(hz, tick);
  if (!hz || over || t < 0) return;
  b.home();
  const arena = ARENAS[arenaId]!;
  const dir = hazardSide(hz);
  const warn = Math.min(1, t / WARN);
  switch (hz.kind) {
    case Hz.Tapis: {
      const s = env.solids[0]!;
      for (let x = s.x + 30; x < s.x + s.w - 20; x += 62) {
        if (x > 690 && x < 905) continue;
        const px = on ? s.x + 30 + wrap(x - s.x - 30 + dir * t * 3.2, s.w - 60) : x;
        if (px > 690 && px < 905) continue;
        if (on || blink(t)) chevron(b, px, s.y + 6, dir, AMBER, 11);
      }
      return;
    }
    case Hz.Frein: {
      // Des étincelles sous les roues, et des flèches sur les toits.
      for (let k = 0; k < 3; k++) {
        const s = env.solids[k]!;
        if (on || blink(t)) for (let x = s.x + 50; x < s.x + s.w - 30; x += 74) chevron(b, x + (on ? (t * 3) % 22 : 0), s.y + 9, 1, AMBER, 10);
        if (!on) continue;
        for (let q = 0; q < 9; q++) {
          const a = wrap(t * 9 + q * 41 + k * 77, 120);
          b.move(s.x + 40 + q * 36 + a * 0.9, 846 - a * 0.35).line(s.x + 58 + q * 36 + a * 1.1, 836 - a * 0.45).stroke(3, q % 2 ? 0xffd27a : 0xff9a4a, 1 - a / 130);
        }
      }
      return;
    }
    case Hz.Engrenage:
    case Hz.Tonneau:
    case Hz.Elephant:
    case Hz.Neige:
    case Hz.Chariot:
    case Hz.Demolition: {
      const r = rollerAt(arena, hz, tick)!;
      if (hz.kind === Hz.Demolition) {
        ball(b, r.x, r.y, r.r, on ? 1 : warn);
        if (!on && blink(t)) b.start().arc(BALL.x, BALL.y, BALL.length, Math.PI / 2 - 0.42, Math.PI / 2 + 0.42, 22).stroke(5, AMBER, 0.75);
        return;
      }
      if (!on) {
        // Une flèche du côté d'où il arrive, à sa hauteur.
        const edge = hz.kind === Hz.Tonneau ? (dir > 0 ? 200 : 1400) : hz.kind === Hz.Chariot ? (dir > 0 ? 130 : 1470) : dir > 0 ? 110 : ARENA_W - 110;
        const y = hz.kind === Hz.Elephant ? 545 : hz.kind === Hz.Tonneau ? 640 : hz.kind === Hz.Chariot ? 650 : hz.kind === Hz.Neige ? 540 : 560;
        if (blink(t)) for (let k = 0; k < 3; k++) chevron(b, edge + dir * (k * 34 + (t % 20)), y, dir, AMBER, 24);
        return;
      }
      if (hz.kind === Hz.Engrenage) gear(b, r.x, r.y, r.r, r.x / r.r);
      else if (hz.kind === Hz.Tonneau) barrel(b, r.x, r.y, r.r, r.x / r.r);
      else if (hz.kind === Hz.Neige) snowball(b, r.x, r.y, r.r, r.x / r.r);
      else if (hz.kind === Hz.Chariot) cart(b, r.x, r.y + r.r, r.dir, t);
      else elephant(b, r.x, r.y, r.dir, tick);
      return;
    }
    case Hz.Geyser:
      for (const x of geysers(hz)) {
        if (!on) {
          for (let k = 0; k < 5; k++) {
            const p = ((t * 0.02 + k / 5) % 1) * (0.4 + warn);
            b.disc(x + Math.sin(k * 9 + t / 13) * 24, 690 - p * 190, 9 + p * 26, 0xcbb7ae, 0.42 * (1 - p * 0.6));
          }
          if (blink(t)) b.rect(x - 42, 672, 84, 8, AMBER);
          continue;
        }
        const h = 900 * Math.min(1, (t - WARN) / 8);
        for (let layer = 0; layer < 3; layer++) {
          const w = layer ? (layer === 1 ? 40 : 20) : 52;
          b.start();
          for (let y = ARENA_H; y >= ARENA_H - h; y -= 45) b.line(x - w * (0.8 + (ARENA_H - y) / 4000) + Math.sin(y / 38 + t / 3) * 8, y);
          for (let y = ARENA_H - h; y <= ARENA_H; y += 45) b.line(x + w * (0.8 + (ARENA_H - y) / 4000) + Math.sin((y + 60) / 38 + t / 3) * 8, y);
          b.close().fill(layer ? (layer === 1 ? 0xe07a3c : 0xf4cf7a) : 0x8f3a35);
        }
      }
      return;
    case Hz.Cailloux:
      for (const [k, r] of rocksAt(arena, hz, tick).entries()) {
        if (r.left < -6) continue;
        // L'ombre grandit là où il va tomber.
        const near = Math.max(0, 1 - r.left / 110);
        if (near > 0 && r.floor < ARENA_H) b.oval(r.x, r.floor + 3, 10 + near * 26, 3 + near * 4, INK, 0.25 + near * 0.45);
        if (r.left < 62) rock(b, r.x, r.y - 20, k, tick / 9);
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
          const px = w.x + c * (w.r - 34);
          const py = w.y + s * (w.r - 34);
          b.move(px + s * way * 9 - c * 11, py - c * way * 9 - s * 11).line(px - s * way * 9, py + c * way * 9).line(px + s * way * 9 + c * 11, py - c * way * 9 + s * 11).stroke(6, AMBER);
        }
      return;
    }
    case Hz.Verglas:
      // Le givre gagne tout ce qui porte.
      for (const s of env.solids) {
        const k = on ? 1 : warn * 0.8;
        // Une plaque bleue et brillante : elle se voit même sur la neige.
        b.rect(s.x, s.y - 2, s.w * k, 15, 0x6fc3f2, 0.92).rect(s.x, s.y - 2, s.w * k, 4, 0xf4fbff);
        for (let q = 0; q < (s.w * k) / 120; q++) b.move(s.x + 26 + q * 120, s.y + 10).line(s.x + 50 + q * 120, s.y + 3).stroke(3, 0xdff4ff, 0.9);
        for (let q = 0; q < (s.w * k) / 46; q++) b.points(ICICLE_AT(s.x + 18 + q * 46, s.y + (s.thin ? 12 : 10), 9 + ((q * 7) % 5) * 3)).fill(0xeaf4ff, 0.9);
        if (on) b.move(s.x + wrap(t * 7 + s.y, s.w - 40), s.y + 2).line(s.x + wrap(t * 7 + s.y, s.w - 40) + 30, s.y + 2).stroke(3, 0xffffff);
      }
      return;
    case Hz.Beton:
      // Une couche fraîche s'étale sur tout ce qui est plat, avec ses bulles.
      for (const s of env.solids) {
        const k = on ? 1 : warn;
        const w = s.w * k;
        b.box(s.x + (s.w - w) / 2, s.y - 7, Math.max(24, w), 15, 7).fill(0x8f8a88).stroke(3, 0x5f5a5c);
        b.rect(s.x + (s.w - w) / 2 + 8, s.y - 5, Math.max(4, w - 16), 3, 0xb8b2ae);
        if (on) for (let q = 0; q < s.w / 90; q++) {
          const p = wrap(t / 50 + q * 0.37, 1);
          b.ring(s.x + 40 + q * 90, s.y - 4, 2 + p * 6, 2, 0xd0cac6, 1 - p);
        }
      }
      return;
    case Hz.Lustre:
      if (!on && blink(t)) for (let k = 0; k < 3; k++) arrowDown(b, LUSTRE.x + 40 + k * 70, 610 + (t % 24), AMBER);
      if (on && t < WARN + 34) b.oval(800, 722, 70 + (t - WARN) * 2, 7, INK, 0.3);
      return;
    case Hz.Orage:
      for (const { cloud, at } of strikes(arena, hz)) {
        const c = arena.clouds![cloud]!;
        const left = at - t;
        if (left > 0 && left < 75) {
          // Il noircit et gronde, puis la foudre tombe.
          const k = 1 - left / 75;
          for (let q = 0; q < 5; q++) b.oval(c.x + (c.w * (q + 0.5)) / 5, c.y + 8 - (q % 2) * 9, c.w * 0.16, 17, 0x3b3547, 0.35 + k * 0.5);
          if (Math.sin(t * 0.9) > 0.4) b.halo(c.x + c.w / 2, c.y, 130, 0xc8b8ff, 0.3 * k);
        }
      }
  }
}

/** Ce qui passe devant les joueurs. */
export function drawHazardFront(b: Brush, arenaId: string, hz: Hazard | null, tick: number): void {
  const { t, on, over } = hazardPhase(hz, tick);
  if (!hz || over || t < 0) return;
  b.home();
  const dir = hazardSide(hz);
  const warn = Math.min(1, t / WARN);
  switch (hz.kind) {
    case Hz.Vent: {
      const n = on ? 26 : Math.round(3 + warn * 7);
      for (let k = 0; k < n; k++) {
        const y = 60 + ((k * 137) % 740);
        const len = on ? 130 + (k % 4) * 46 : 50;
        const x = wrap(k * 311 + dir * t * (on ? 21 : 9), 2100) - 250;
        b.move(x, y).curve(x + dir * len * 0.6, y - 9, x + dir * len, y + 3).stroke(on ? 4 : 2.5, PAPER, on ? 0.55 : 0.4);
      }
      // Le linge du voisin y passe aussi.
      if (on) for (let k = 0; k < 3; k++) shirt(b, wrap(dir * (t * 17 + k * 700), 2200) - 300, 210 + k * 150 + Math.sin(t / 11 + k * 2) * 40, t / 9 + k, k ? (k === 1 ? 0xe3b06a : 0x8f7bb0) : 0xc9a0a8);
      return;
    }
    case Hz.Pont: {
      if (!on) {
        // Le panneau de danger, à hauteur de tête, du côté où il arrive.
        if (blink(t)) for (let k = 0; k < 3; k++) chevron(b, ARENA_W - 90 - k * 34 - (t % 20), BRIDGE.y + BRIDGE.h / 2, -1, AMBER, 24);
        for (let x = 60; x < ARENA_W; x += 80) b.move(x, BRIDGE.y + BRIDGE.h / 2).line(x + 34, BRIDGE.y + BRIDGE.h / 2).stroke(4, AMBER, 0.25 + 0.3 * warn);
        return;
      }
      for (const x of bridges(hz, tick)) if (x > -900 && x < ARENA_W + 900) bridge(b, x);
      return;
    }
    case Hz.Oies: {
      if (!on) {
        const y = geese(hz, tick)[0]!.y;
        if (blink(t)) for (let k = 0; k < 3; k++) chevron(b, (dir > 0 ? 90 : ARENA_W - 90) + dir * (k * 34 + (t % 20)), y, dir, AMBER, 24);
        return;
      }
      for (const [k, o] of geese(hz, tick).entries()) goose(b, o.x, o.y, dir, tick / 3.4 + k);
      return;
    }
    case Hz.Orage:
      for (const { cloud, at } of strikes(ARENAS[arenaId]!, hz)) {
        const k = t - at;
        if (k < 0 || k > FLASH + 8) continue;
        const c = ARENAS[arenaId]!.clouds![cloud]!;
        bolt(b, c.x + c.w / 2, c.y, Math.max(0, 1 - k / (FLASH + 8)), Math.floor(k / 3) + cloud);
      }
      return;
    case Hz.Plume: {
      const n = on ? 16 : Math.round(warn * 6);
      for (let k = 0; k < n; k++) {
        const x = ((k * 263) % 1500) + 50 + Math.sin(t / 34 + k) * 44;
        const y = 860 - ((t * (0.9 + (k % 3) * 0.3) + k * 173) % 860);
        const a = Math.sin(t / 30 + k) * 0.7;
        b.move(x - Math.cos(a) * 19, y - Math.sin(a) * 19).curve(x, y - 9, x + Math.cos(a) * 19, y + Math.sin(a) * 19).stroke(7, PAPER, 0.75);
      }
    }
  }
}

// --- Pièces --------------------------------------------------------------------------------------------

function chevron(b: Brush, x: number, y: number, dir: number, color: number, r: number): void {
  for (let pass = 0; pass < 2; pass++) b.move(x - dir * r * 0.55, y - r).line(x + dir * r * 0.55, y).line(x - dir * r * 0.55, y + r).stroke(pass ? r * 0.42 : r * 0.62 + 4, pass ? color : INK);
}

function arrowDown(b: Brush, x: number, y: number, color: number): void {
  for (let pass = 0; pass < 2; pass++) b.move(x - 22, y).line(x, y + 14).line(x + 22, y).stroke(pass ? 9 : 17, pass ? color : INK);
}

const SHIRT = [-26, -28, 26, -28, 46, -6, 30, 4, 26, -4, 26, 34, -26, 34, -26, -4, -30, 4, -46, -6];
function shirt(b: Brush, x: number, y: number, spin: number, color: number): void {
  b.at(x, y, Math.sin(spin * 0.6) * 0.9, Math.cos(spin * 0.6) * 0.3 + 0.8).shape(SHIRT, color).home();
}

/** Glaçon : un point, une longueur (le même tableau resservi à chaque appel). */
const icicle = new Float32Array(6);
function ICICLE_AT(x: number, y: number, h: number): Float32Array {
  icicle.set([x - 5, y, x + 5, y, x + 0.5, y + h]);
  return icicle;
}

function gear(b: Brush, x: number, y: number, r: number, spin: number): void {
  b.start();
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2 + spin;
    const q = k % 4 < 2 ? r + 6 : r - 12;
    b.line(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  b.close().fill(0xb0763f).stroke(6, INK);
  b.inked(x, y, r * 0.42, 0x7d4d33, 5);
  // Des yeux : il est plus pressé que méchant.
  for (let d = -1; d < 2; d += 2) b.disc(x + d * 11, y - 5, 8, PAPER).disc(x + d * 11 + 3, y - 4, 3.6, INK);
}

function barrel(b: Brush, x: number, y: number, r: number, spin: number): void {
  b.inked(x, y, r, 0x8a5540, 7).ring(x, y, r * 0.8, 6, 0x4a3a44);
  for (let k = 0; k < 4; k++) {
    const a = spin + (k * Math.PI) / 4;
    b.move(x - Math.cos(a) * r * 0.74, y - Math.sin(a) * r * 0.74).line(x + Math.cos(a) * r * 0.74, y + Math.sin(a) * r * 0.74).stroke(3, 0x5f382f);
  }
  b.disc(x + Math.cos(spin) * r * 0.36, y + Math.sin(spin) * r * 0.36, 7, INK);
}

function rock(b: Brush, x: number, y: number, k: number, spin: number): void {
  b.start();
  for (let q = 0; q < 7; q++) {
    const a = spin + (q / 7) * Math.PI * 2;
    const r = 19 + ((q * 7 + k * 5) % 5) * 2.4;
    b.line(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  b.close().fill(0x8a4a48).stroke(5, INK);
}

/** La boule de neige a déjà avalé un ski, une moufle et un bonnet. */
function snowball(b: Brush, x: number, y: number, r: number, spin: number): void {
  b.at(x, y, spin);
  if (r > 45) {
    b.move(-r * 0.4, -r * 1.02).line(r * 0.95, -r * 0.86).stroke(13, INK).move(-r * 0.4, -r * 1.02).line(r * 0.95, -r * 0.86).stroke(7, 0xc8503a);
    b.move(-r * 0.75, r * 0.72).line(-r * 0.95, r * 0.95).stroke(18, INK).move(-r * 0.75, r * 0.72).line(-r * 0.95, r * 0.95).stroke(11, 0xe8a33c);
  }
  b.home().disc(x, y, r + 3, 0x5d6b86).disc(x, y, r - 2.5, 0xf7fafd);
  b.at(x, y, spin);
  for (let k = 0; k < 6; k++) b.oval(Math.cos(k * 2.4) * r * 0.55, Math.sin(k * 2.4) * r * 0.55, r * 0.16, r * 0.1, 0xd3deec);
  b.home().start().arc(x, y, r - 9, 0.35, 1.9, 12).stroke(r * 0.14, 0xc3d1e4, 0.8);
}

const TRUNK = [-44, -10, 20, -10, 20, -46, -44, -46];
const CASE = [-34, -46, 34, -46, 34, -72, -34, -72];
const HATBOX = [-16, -72, 18, -72, 18, -94, -16, -94];
/** Chariot à bagages, trop chargé pour s'arrêter. `y` : le sol. */
function cart(b: Brush, x: number, y: number, dir: number, t: number): void {
  const shake = Math.sin(t * 0.9) * 2;
  b.oval(x, y + 2, 58, 6, 0x000000, 0.28).at(x, y + shake * 0.4, shake * 0.012, dir, 1);
  b.start().line(-50, -14).line(-56, -104).arc(-36, -104, 20, Math.PI, Math.PI * 1.5, 5).line(36, -124).arc(36, -104, 20, -Math.PI / 2, 0, 5).line(50, -14).stroke(10, INK);
  b.start().line(-50, -14).line(-56, -104).arc(-36, -104, 20, Math.PI, Math.PI * 1.5, 5).line(36, -124).arc(36, -104, 20, -Math.PI / 2, 0, 5).line(50, -14).stroke(5, 0xe0b254);
  b.shape(TRUNK, 0x8a5136).rect(-20, -46, 7, 36, 0xd9a24a);
  b.at(x + dir * (4 + shake), y, shake * 0.02, dir, 1).shape(CASE, 0x9c3a3a).rect(-8, -62, 16, 6, 0x5f2229).shape(HATBOX, 0xe6cfa0).rect(-16, -86, 34, 5, 0xb0604a);
  b.at(x, y + shake * 0.4, 0, dir, 1).box(-58, -16, 116, 9, 3).fill(0xb0352f).stroke(4, INK);
  for (let q = -1; q < 2; q += 2) b.at(x + q * 38, y - 6, (x / 9) * 1).inked(0, 0, 8, 0x5b5162, 4).rect(-1, -6, 2, 12, 0xd9ccd6);
  b.home();
}

function ball(b: Brush, x: number, y: number, r: number, k: number): void {
  // Le câble monte bien au-dessus de l'écran.
  const a = Math.atan2(y - BALL.y, x - BALL.x);
  const tx = x - Math.cos(a) * r;
  const ty = y - Math.sin(a) * r;
  b.move(tx, ty).line(BALL.x, BALL.y).stroke(8, INK, k).move(tx, ty).line(BALL.x, BALL.y).stroke(3, 0x8d8890, k);
  b.inked(tx, ty, 10, 0x8d8890, 5).inked(x, y, r, 0x4b4750, 7);
  b.start().arc(x, y, r - 16, 3.5, 4.7, 10).stroke(9, 0x827d88).disc(x + r * 0.3, y + r * 0.32, r * 0.2, 0x3a3640).disc(x - r * 0.36, y + r * 0.1, r * 0.11, 0x3a3640);
}

/** Le pont : une poutre à hauteur de tête, portée par deux piles qui filent. */
function bridge(b: Brush, x: number): void {
  const { y, h, w } = BRIDGE;
  b.rect(x - w / 2 - 4, -560, w + 8, 560 + y, INK).rect(x - w / 2 + 2, -560, w - 4, 560 + y, 0x8c6a52);
  for (let q = 0; q < 12; q++) b.rect(x - w / 2 + 2, -560 + q * 84, w - 4, 5, 0x6f5140);
  b.box(x - w / 2 - 12, y - 6, w + 24, h + 6, 5).fill(0xa8482e).stroke(6, INK);
  for (let q = 0; q < 4; q++) b.move(x - w / 2 - 6 + q * 28, y + h - 8).line(x - w / 2 + 14 + q * 28, y + h - 26).stroke(9, q % 2 ? 0xf2e6d8 : 0xe8b04a);
  b.move(x + w / 2 + 40, y + 20).line(x + w / 2 + 150, y + 20).stroke(4, PAPER, 0.5).move(x + w / 2 + 30, y + 60).line(x + w / 2 + 190, y + 60).stroke(4, PAPER, 0.35);
}

const BODY = [-30, 2, -20, -12, 6, -13, 22, -6, 22, 4, 4, 13, -18, 11];
const TAIL = [-28, -4, -48, -9, -44, 2, -28, 6];
const BILL = [60, -9, 76, -5, 60, -1];
function goose(b: Brush, x: number, y: number, dir: number, beat: number): void {
  const w = Math.sin(beat);
  b.at(x, y + w * -4, 0, dir * 1.2, 1.2);
  wing(b, -6, -6, w, 0xb9a894);
  b.shape(TAIL, 0x5b4d46).shape(BODY, 0xfaf3e6);
  b.move(18, -2).curve(34, -2, 46, -7, 5).stroke(15, INK).move(18, -2).curve(34, -2, 46, -7, 5).stroke(8, 0x4a4042);
  b.shape(BILL, 0xe08a3a, 3).inked(54, -7, 9, 0x4a4042, 4).disc(57, -9, 2, PAPER);
  wing(b, 2, -2, w, 0xeadfcd);
  b.home();
}
function wing(b: Brush, x: number, y: number, w: number, color: number): void {
  b.move(x - 12, y).line(x - 26, y - w * 46 - 4).line(x - 6, y - w * 40 - 6).line(x + 12, y).close().fill(color).stroke(4, INK);
}

/** Éclair : le même dessin pendant trois ticks, puis un autre. */
function bolt(b: Brush, x: number, y: number, k: number, seed: number): void {
  b.halo(x, y - 40, 260, 0xcfc4ff, 0.75 * k);
  for (let pass = 0; pass < 2; pass++) {
    b.start();
    for (let q = 0; q <= 11; q++) b.line(x + (q === 11 ? 0 : Math.sin(seed * 12.9 + q * 78.2) * 34), -560 + ((y + 560) * q) / 11);
    b.stroke(pass ? 6 * k + 1 : 20 * k + 2, pass ? 0xfffdf4 : 0xb9a8ff, pass ? 0.99 : 0.6 * k);
  }
  b.oval(x, y, 96, 9, 0xfffdf4, k);
}

/** Éléphant en carton, cartable au dos : il est en retard, rien de personnel. */
function elephant(b: Brush, x: number, y: number, dir: number, tick: number): void {
  const step = tick / 9;
  const SKIN = 0x9a8aa3;
  const up = Math.abs(Math.sin(step)) * -5;
  b.at(x, y, 0, dir, 1);
  for (let k = 0; k < 4; k++) {
    const dx = -58 + k * 39;
    const swing = Math.sin(step + (k % 2) * Math.PI) * 17;
    b.move(dx, 34 + up).line(dx + swing, 86).stroke(40, INK).move(dx, 34 + up).line(dx + swing, 86).stroke(29, mixed(SKIN, INK, 0.18));
  }
  b.oval(0, up, 101.5, 69.5, INK).oval(0, up, 94.5, 62.5, SKIN);
  b.box(-61, -82 + up, 54, 44, 9).fill(0xd96542).stroke(6, INK);
  const tip = 40 + Math.sin(step * 0.7) * 14;
  b.move(92, -28 + up).curve(146, -26 + up, 150, tip + up, 10).stroke(33, INK);
  b.inked(92, -28 + up, 47, SKIN, 7).move(92, -28 + up).curve(146, -26 + up, 150, tip + up, 10).stroke(21, SKIN);
  const flap = 1 + Math.sin(step * 1.4) * 0.14;
  b.oval(70, -26 + up, 30 * flap, 42, INK).oval(70, -26 + up, 24 * flap, 36, 0xb79fb0);
  b.disc(110, -40 + up, 5.5, INK).move(95, -59 + up).line(113, -53 + up).stroke(4.5, INK).home();
}

/** Noir complet à la cave : 0 lumière allumée, 1 éteinte. L'ampoule hésite avant de lâcher. */
export function darkness(hz: Hazard | null, tick: number): number {
  if (hz?.kind !== Hz.Noir) return 0;
  const { t, on } = hazardPhase(hz, tick);
  if (on) return 1;
  return t >= 0 && t < WARN && Math.sin(t * 0.9) * Math.sin(t * 0.23) > 0.45 ? 0.7 : 0;
}
