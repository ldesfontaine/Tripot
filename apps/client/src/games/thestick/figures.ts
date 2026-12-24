import { Act, Item, attackDef, type RenderFighter } from "@tripot/shared";
import type { Brush } from "./brush.js";
import { Pt, TRAIL, type Body } from "./body.js";
import { drawHeld } from "./things.js";

/* Un stickman, c'est un trait : une tête ronde, un trait pour le corps, quatre pour les membres. Rien d'autre. */

export const LINE = 4.5;
export const HEAD = 8.2;
const WHITE = 0xffffff;

const SPINE = [Pt.Neck, Pt.Hip, Pt.KneeA, Pt.FootA];
const LEG = [Pt.Hip, Pt.KneeB, Pt.FootB];
const ARM_A = [Pt.Neck, Pt.ElbowA, Pt.HandA];
const ARM_B = [Pt.Neck, Pt.ElbowB, Pt.HandB];

function trace(b: Brush, p: Body, list: readonly number[], color: number, wide = LINE): void {
  b.start();
  for (let k = 0; k < list.length; k++) b.line(p.x(list[k]!), p.y(list[k]!));
  b.stroke(wide, color);
}

/** Corps à corps : un liseré couleur du fond détache celui de devant. Seul, on ne le verrait pas. */
export function detach(b: Brush, p: Body, ground: number): void {
  b.home();
  for (const list of [LEG, ARM_B, SPINE, ARM_A]) trace(b, p, list, ground, LINE + 3.6);
  b.disc(p.x(Pt.Head), p.y(Pt.Head), HEAD + 1.8, ground);
}

export function drawStickman(b: Brush, f: RenderFighter, p: Body, color: number, now: number): void {
  b.home();
  // Au moment où il encaisse, il n'est plus qu'un trait blanc ; puis sa couleur revient, et l'on voit comment il se plie.
  const c = p.flash ? WHITE : color;
  trace(b, p, LEG, c);
  trace(b, p, ARM_B, c);
  if (f.item) {
    if (p.lift) b.shift(p.liftX * p.lift, p.liftY * p.lift);
    drawHeld(b, f, p, now);
    b.shift(0, 0);
  }
  trace(b, p, SPINE, c);
  trace(b, p, ARM_A, c);
  b.disc(p.x(Pt.Head), p.y(Pt.Head), HEAD, c);
}

/** Traînées : le corps projeté derrière, l'arc blanc du coup devant. */
export function drawTrails(b: Brush, f: RenderFighter, p: Body, color: number): void {
  b.home();
  if (p.bodyCount > 2) b.streak(p.bodyX, p.bodyY, p.bodyFrom, p.bodyCount, TRAIL, Math.min(30, 9 + Math.hypot(f.vx, f.vy) / 75), color, 0.42);
  if (p.tipCount > 1) b.sweep(p.midX, p.midY, p.tipX, p.tipY, p.tipFrom, p.tipCount, TRAIL, WHITE, 1);
  if (p.phase !== 2 || f.act !== Act.Attack || (f.item && f.item !== Item.Pogo)) return;
  // À mains nues, un croissant net là où le coup porte vraiment.
  const d = attackDef(f);
  const k = Math.min(1, (f.actT - d.startup + 2) / 3);
  const end = 1 - Math.max(0, f.actT - d.startup - d.active + 2) / 3;
  if (f.actDir === 1) crescent(b, f.x, f.y - 62, -Math.PI / 2, 24 + d.box.h * 0.75 * k, 1.05, 9 * end);
  else crescent(b, f.x, f.y + d.box.y + d.box.h / 2, f.face > 0 ? 0 : Math.PI, 14 + d.box.w * 0.92 * k, 0.72, 9 * end);
}

/** Croissant blanc : plein au milieu, pointu aux bouts. */
export function crescent(b: Brush, x: number, y: number, a: number, r: number, open: number, thick: number, color = WHITE, alpha = 1): void {
  if (thick < 0.5) return;
  b.start();
  for (let k = 0; k <= 12; k++) {
    const q = a - open + (2 * open * k) / 12;
    b.line(x + Math.cos(q) * r, y + Math.sin(q) * r);
  }
  for (let k = 11; k > 0; k--) {
    const u = k / 12;
    const q = a - open + 2 * open * u;
    const s = r - thick * Math.sin(u * Math.PI);
    b.line(x + Math.cos(q) * s, y + Math.sin(q) * s);
  }
  b.close().fill(color, alpha);
}

/**
 * Ma marque, une flèche au-dessus de la tête. Grande le temps de se repérer (`fresh` de 1 à 0), puis petite, et elle reste :
 * les couleurs ne suffisent pas toujours à se retrouver dans la mêlée.
 */
export function marker(b: Brush, p: Body, feet: number, color: number, fresh: number, bob: number): void {
  const x = p.x(Pt.Head);
  // Au-dessus de la tête, ou du corps s'il est à la renverse.
  const top = Math.min(p.y(Pt.Head), feet - 50) - HEAD;
  const big = Math.max(0, Math.min(1, fresh));
  if (big > 0) b.at(x, top - 18 + bob, 0, 8).points(ARROW).fill(color, big).home();
  if (big < 1) b.at(x, top - 10, 0, 5.5).points(ARROW).fill(color, 0.9 * (1 - big)).home();
}
const ARROW = [-1, -0.7, 1, -0.7, 0, 0.7];
