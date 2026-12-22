import { Act, BOW_MAX, Item, Proj, SHAPES, type RenderFighter, type ShownItem } from "@tripot/shared";
import type { Brush } from "./brush.js";
import { Pt, type Body } from "./body.js";

/*
 * Objets de TheStick : des silhouettes sombres, reconnaissables à leur seule forme, avec une petite touche
 * claire. Ni contour, ni détail. Chacun est dessiné autour de son milieu, couché le long de l'axe x.
 */

const DARK = 0x0c1119;
const PALE = 0xf4efe2;
/** La touche claire de chacun. */
const MARK: Record<number, number> = { 1: PALE, 2: PALE, 3: PALE, 4: 0xff6b5e, 5: 0xffdc4a, 6: 0xff6b5e, 7: 0xff8fb0, 8: 0xff6b5e, 9: 0xffdc4a, 10: 0x7fe0c0, 11: 0xff6b5e, 12: 0xc9a2ff, 13: PALE, 14: 0xffdc4a };

const BLADE = [-14, -3.4, 24, -3.8, 34, 0, 24, 3.8, -14, 3.4];
const SPINDLE = [-20, -2, 8, -6, 27, -1, 27, 1, 8, 6, -20, 2];
const HEN = [-22, -3, -6, -8, 8, -6, 16, -9, 22, -5, 18, 0, 6, 5, -8, 8, -22, 4];
const HAT = [-13, 5, 13, 5, 13, 8, -13, 8];
const ANVIL = [-22, -12, 20, -12, 14, -4, 6, 0, 7, 7, 14, 12, -14, 12, -7, 7, -6, 0, -14, -4];
const CRESCENT = [-13, -4, -6, 3, 2, 5, 9, 2, 13, -5, 11, 4, 3, 10, -7, 8];
const CUP = [8, -4, 14, -10, 20, -10, 20, 10, 14, 10, 8, 4];
const DOME = (() => {
  const p: number[] = [];
  for (let k = 0; k <= 12; k++) p.push(-Math.cos((k / 12) * Math.PI), -Math.sin((k / 12) * Math.PI) * 0.7);
  return p;
})();

/** `flip` : -1 quand il regarde à gauche, pour que l'objet garde son dos du bon côté. */
export function drawThing(b: Brush, kind: number, x: number, y: number, a: number, flip = 1, now = 0): void {
  const m = MARK[kind] ?? PALE;
  b.at(x, y, a, 1, flip);
  switch (kind) {
    case Item.Arc:
      b.start().arc(-10, 0, 25, -1.1, 1.1, 10).stroke(5, DARK).move(1, -22).line(1, 22).stroke(1.4, m);
      break;
    case Item.Epee:
      b.points(BLADE).fill(DARK).move(-12, 2.4).line(25, 2.6).stroke(1.7, m);
      b.move(-14, -8).line(-14, 8).stroke(4.5, DARK).move(-15, 0).line(-28, 0).stroke(5, DARK).disc(-30, 0, 3, m);
      break;
    case Item.Poele:
      b.move(-26, 0).line(4, 0).stroke(5, DARK).disc(14, 0, 14, DARK).start().arc(14, 0, 10, 0.4, 2, 6).stroke(1.8, m);
      break;
    case Item.Gant:
      b.move(-18, 0).line(4, 0).stroke(6, DARK).disc(10, 0, 11, DARK).disc(6, -8, 5, DARK).rect(-7, -8, 4, 16, m);
      break;
    case Item.Banane:
      b.points(CRESCENT).fill(m).disc(-12, -3, 2.6, DARK).disc(12.4, -4, 2.2, DARK);
      break;
    case Item.Petard:
      b.box(-13, -5.5, 22, 11, 2).fill(DARK).rect(-6, -5.5, 4, 11, m).move(9, 0).curve(14, -2, 15, -7, 4).stroke(1.6, DARK);
      b.disc(15, -8, 2.4 + Math.sin(now / 40) * 0.9, 0xffe9a0).halo(15, -8, 15, 0xffb040, 0.8);
      break;
    case Item.Parapluie:
      b.points(SPINDLE).fill(DARK).move(-20, 0).line(-27, 0).curve(-31, 0, -30, 6, 3).stroke(3, DARK).disc(28, 0, 2.4, m);
      break;
    case Item.Ventouse:
      b.move(-21, 0).line(9, 0).stroke(5, DARK).points(CUP).fill(DARK).rect(16, -10, 3, 20, m);
      break;
    case Item.Poulet:
      b.points(HEN).fill(DARK).move(-20, 0).line(-28, -5).move(-20, 0).line(-28, 5).stroke(2.4, DARK).disc(17, -9, 3, 0xff6b5e).disc(23, -3, 2.6, m);
      break;
    case Item.Pogo:
      b.move(-27, 0).line(16, 0).stroke(5, DARK).move(-22, -8).line(-22, 8).stroke(4.5, m).move(10, -8).line(10, 8).stroke(4, DARK);
      b.move(16, -4).line(19, 4).line(22, -4).line(25, 4).line(28, -4).stroke(2, DARK);
      break;
    case Item.Extincteur:
      b.box(-14, -8, 27, 16, 5).fill(DARK).rect(-5, -8, 5, 16, m).move(13, 0).line(18, 0).line(20, -6).stroke(3.4, DARK);
      break;
    case Item.Chapeau:
      b.points(HAT).fill(DARK).box(-8.5, -11, 17, 17, 1.5).fill(DARK).rect(-8.5, 0.5, 17, 3.2, m);
      break;
    case Item.Enclume:
      b.points(ANVIL).fill(DARK).rect(-21, -12, 41, 2, m);
      break;
    case Item.Poutre:
      // Une poutrelle : deux semelles, une âme percée, et le bout marqué à la peinture.
      b.rect(-62, -8, 124, 16, DARK).rect(-62, -2.6, 9, 5.2, m).rect(53, -2.6, 9, 5.2, m);
      for (let k = -2; k <= 2; k++) b.disc(k * 19, 0, 2.6, 0x27313f);
  }
  b.home();
}

/** Objet libre ou lancé. */
export function drawLoose(b: Brush, o: ShownItem, x: number, y: number, now: number): void {
  if (o.kind < 100) {
    // Il vient d'apparaître : une lueur le signale, puis plus rien.
    if (o.age < 24) b.home().halo(x, y, 50, PALE, 0.7 * (1 - o.age / 24));
    drawThing(b, o.kind, x, y, o.a, 1, now);
    return;
  }
  const p = o.kind - 100;
  if (p === Proj.Fleche) b.at(x, y, o.a).beam(-70, 0, -14, 0, 4, PALE, 0.25).move(-28, 0).line(8, 0).stroke(2.6, DARK).points([14, 0, 4, -4, 4, 4]).fill(PALE).home();
  else if (p === Proj.Pelure) b.at(x, y - 3).move(-13, 2).line(0, -4).line(13, 2).move(0, -4).line(2, 3).stroke(4, 0xffdc4a).home();
  else drawThing(b, o.sub, x, y, p === Proj.Ventouse ? o.a : p === Proj.Enclume ? 0 : o.age * 0.24 * (o.vx < 0 ? -1 : 1), 1, now);
}

/** Ce qu'il tient. */
export function drawHeld(b: Brush, f: RenderFighter, p: Body, now: number): void {
  const x = p.x(Pt.HandA);
  const y = p.y(Pt.HandA);
  const a = p.tool;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const flip = p.turn < 0 ? -1 : 1;
  /** Tenu par un bout : son milieu est plus loin, dans l'axe. */
  const along = (d: number) => drawThing(b, f.item, x + c * d, y + s * d, a, flip, now);
  switch (f.item) {
    case Item.Epee:
      return along(24);
    case Item.Poele:
    case Item.Poulet:
      return along(20);
    case Item.Ventouse:
      return along(8);
    case Item.Gant: {
      const out = p.reach * 90;
      if (out > 2) {
        b.at(x, y, a).move(0, 0);
        for (let k = 1; k <= 8; k++) b.line((k * out) / 8, k % 2 ? -5 : 5);
        b.stroke(2.4, DARK).home();
      }
      return along(out + 12);
    }
    case Item.Parapluie:
      if (f.act !== Act.Attack && Math.abs(c) < 0.6) {
        b.at(x, y, a + Math.PI / 2).move(0, 6).line(0, -24).stroke(3, DARK);
        b.at(x + c * 22, y + s * 22, a + Math.PI / 2, 34).points(DOME).fill(DARK).at(x + c * 22, y + s * 22, a + Math.PI / 2, 34).move(-1, 0).line(1, 0).stroke(2.6, MARK[7]!).home();
        return;
      }
      return along(18);
    case Item.Arc: {
      const pull = (f.charge / BOW_MAX) * 20;
      b.at(x, y, a).start().arc(-14, 0, 27, -1.1, 1.1, 10).stroke(5, DARK).move(-1, -24).line(-5 - pull, 0).line(-1, 24).stroke(1.4, PALE);
      if (f.act === Act.Charge) {
        const full = f.charge >= BOW_MAX;
        b.move(-5 - pull, 0).line(22 - pull * 0.5, 0).stroke(2.6, DARK).halo(24 - pull * 0.5, 0, 10 + pull * 1.3 + (full ? Math.sin(now / 34) * 6 : 0), 0xffb040, 0.3 + pull / 34);
      }
      b.home();
      return;
    }
    case Item.Pogo:
      return drawThing(b, f.item, f.x + flip * 6, f.y - 27, Math.PI / 2, 1, now);
    case Item.Extincteur: {
      drawThing(b, f.item, (x + p.x(Pt.HandB)) / 2, y + 2, -Math.PI / 2, 1, now);
      if (f.act !== Act.Spray) return;
      for (let k = 0; k < 20; k++) {
        const seed = (k * 0.618) % 1;
        const q = (now / 310 + k / 20) % 1;
        const side = (seed - 0.5) * 2 * (5 + q * 44);
        const far = 14 + q * (195 + seed * 50);
        b.disc(x + c * far - s * side, y + s * far + c * side - q * q * 14, 4 + q * (9 + seed * 12), PALE, 0.55 * (1 - q) ** 0.8);
      }
      return;
    }
    case Item.Enclume:
      return drawThing(b, f.item, (x + p.x(Pt.HandB)) / 2 + flip * 4, y + 6, 0, 1, now);
    case Item.Chapeau:
      return drawThing(b, f.item, x + flip * 4, y - 6, 0.12 * flip, 1, now);
    default:
      if (f.item) drawThing(b, f.item, x + flip * 3, y - 5, f.item === Item.Petard ? -0.9 * flip : 0, flip, now);
  }
}

/** Demi-longueur, pour les ombres et les éclats. */
export const halfOf = (kind: number): number => SHAPES[kind]?.l ?? 14;
