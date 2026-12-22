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

/** De la couleur `a` (0) à la couleur `b` (1). */
export function mix(a: number, b: number, k: number): number {
  const part = (s: number) => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * k) << s;
  return part(16) | part(8) | part(0);
}

/** Les couleurs du salon, éclaircies : sur un décor sourd, les joueurs sont ce qu'il y a de plus clair. */
export function bright(color: number): number {
  let [r, g, b] = [(color >> 16) & 255, (color >> 8) & 255, color & 255];
  // On pousse la teinte avant de monter la lumière : un mauve reste mauve, il ne tourne pas au blanc.
  const mid = (r + g + b) / 3;
  const boost = (v: number) => Math.max(0, mid + (v - mid) * 1.75);
  [r, g, b] = [boost(r), boost(g), boost(b)];
  const k = 255 / Math.max(r, g, b, 1);
  const lift = (v: number) => Math.round(v * k + (255 - v * k) * 0.12);
  return (lift(r) << 16) | (lift(g) << 8) | lift(b);
}

export function drawStickman(b: Brush, f: RenderFighter, p: Body, color: number, now: number): void {
  b.home();
  // Au moment où il encaisse, il n'est plus qu'un trait blanc.
  const c = f.stop > 0 && f.act === Act.Stun ? WHITE : color;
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
  if (p.bodyCount > 2) b.streak(p.bodyX, p.bodyY, p.bodyFrom, p.bodyCount, TRAIL, 15, color, 0.3);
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

/** Flèche au-dessus de mon bonhomme, le temps de se repérer. */
export function marker(b: Brush, x: number, y: number, color: number, alpha: number): void {
  b.at(x, y, 0, 8).points([-1, -0.7, 1, -0.7, 0, 0.7]).fill(color, alpha).home();
}
