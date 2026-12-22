import { Act, BOW_MAX, Item, Proj, attackDef, type RenderFighter, type ShownItem } from "@tripot/shared";
import { INK, mixed, type Brush } from "./brush.js";
import { Pt, TRAIL, type Puppet } from "./puppet.js";

/* Bonshommes et objets de TheStick : traits d'encre épais, remplis à la couleur du joueur. */

const PAPER = 0xfff6e6;
const HALF = Math.PI / 2;

/** Points du squelette d'un membre, de l'attache à l'extrémité. */
const LEG_A = [Pt.Hip, Pt.KneeA, Pt.FootA, Pt.ToeA];
const LEG_B = [Pt.Hip, Pt.KneeB, Pt.FootB, Pt.ToeB];
const ARM_A = [Pt.Neck, Pt.ElbowA, Pt.HandA];
const ARM_B = [Pt.Neck, Pt.ElbowB, Pt.HandB];
const TORSO = [Pt.Hip, Pt.Neck];

function trace(b: Brush, p: Puppet, list: readonly number[], width: number, color: number): void {
  b.start();
  for (let k = 0; k < list.length; k++) b.line(p.x(list[k]!), p.y(list[k]!));
  b.stroke(width, color);
}

/** `dark` : lumière éteinte (0 à 1), il ne reste que les yeux. `gap` : distance au sol, pour l'ombre. */
export function drawStickman(b: Brush, f: RenderFighter, p: Puppet, color: number, now: number, dark = 0, gap = 0): void {
  b.home();
  const dir = p.turn;
  const hx = p.x(Pt.Head);
  const hy = p.y(Pt.Head);
  const c = Math.cos(p.spin);
  const s = Math.sin(p.spin);
  if (dark > 0.9) {
    const shut = Math.sin(now / 900 + f.slot * 2) > 0.97;
    for (let k = -1; k < 2; k += 2) {
      const ex = hx + (dir * 5 + k * 5.5) * c;
      b.oval(ex, hy, 4.6, shut ? 0.8 : 6, PAPER);
      if (!shut) b.disc(ex + dir * 1.6, hy, 2.4, INK);
    }
    return;
  }
  // L'ombre reste au sol pendant qu'il saute, plus pâle à mesure qu'il monte.
  if (gap < 420) b.oval(f.x, f.y + gap + 2, 21 - gap * 0.02, 4, 0x000000, 0.3 - gap * 0.0006);

  // Bras et jambe du fond, un ton plus sombre : on voit lequel passe devant.
  const hurt = f.stop > 0 && f.act === Act.Stun;
  const near = hurt ? PAPER : color;
  const far = mixed(near, INK, 0.3);
  trace(b, p, LEG_B, 13, INK);
  trace(b, p, ARM_B, 12.5, INK);
  trace(b, p, LEG_B, 6.5, far);
  trace(b, p, ARM_B, 6, far);
  b.disc(p.x(Pt.HandB), p.y(Pt.HandB), 7.6, INK).disc(p.x(Pt.HandB), p.y(Pt.HandB), 4.6, far);
  // Ce qu'il vient de ramasser monte du sol jusqu'à sa main.
  const lift = f.item ? p.lift : 0;
  if (f.item) {
    if (lift) b.shift(p.liftX * lift, p.liftY * lift);
    held(b, f, p, now, true);
    b.shift(0, 0);
  }
  trace(b, p, TORSO, 14.5, INK);
  trace(b, p, LEG_A, 13, INK);
  b.disc(hx, hy, 17, INK);
  trace(b, p, TORSO, 8, near);
  trace(b, p, LEG_A, 6.5, near);
  b.disc(hx, hy, 13, near);
  face(b, f, p, now, hx, hy, dir, c, s);
  trace(b, p, ARM_A, 12.5, INK);
  trace(b, p, ARM_A, 6, near);
  if (f.item) {
    if (lift) b.shift(p.liftX * lift, p.liftY * lift);
    held(b, f, p, now, false);
    b.shift(0, 0);
  }
  // Le poing passe par-dessus ce qu'il tient.
  b.disc(p.x(Pt.HandA), p.y(Pt.HandA), 7.8, INK).disc(p.x(Pt.HandA), p.y(Pt.HandA), 4.8, near);
}

/** L'orientation et l'humeur se lisent d'un coup d'œil : œil, sourcil, bouche. */
function face(b: Brush, f: RenderFighter, p: Puppet, now: number, hx: number, hy: number, dir: number, c: number, s: number): void {
  const px = (x: number, y: number) => hx + x * dir * c - y * s;
  const py = (x: number, y: number) => hy + x * dir * s + y * c;
  if (p.mood === 2) {
    // Sonné : une croix à la place de l'œil, la bouche ouverte.
    b.move(px(2, -6), py(2, -6)).line(px(9, 2), py(9, 2)).stroke(2.6, INK);
    b.move(px(9, -6), py(9, -6)).line(px(2, 2), py(2, 2)).stroke(2.6, INK);
    b.disc(px(6, 7), py(6, 7), 2.6, INK);
    return;
  }
  const blink = Math.sin(now / 1300 + f.slot * 2.1) > 0.985;
  if (blink) b.move(px(3, -1), py(3, -1)).line(px(8.5, -1), py(8.5, -1)).stroke(2.2, INK);
  else b.disc(px(5.5, -1.5), py(5.5, -1.5), 2.9, INK);
  if (p.mood === 1) {
    b.move(px(1, -8), py(1, -8)).line(px(10.5, -5), py(10.5, -5)).stroke(2.8, INK);
    if (p.phase === 2) b.disc(px(8, 6), py(8, 6), 2.4, INK);
  } else if (f.dmg > 120) b.move(px(3, 7), py(3, 7)).line(px(9, 5.5), py(9, 5.5)).stroke(2, INK);
}

/** Flèche au-dessus de mon bonhomme : à quatre, on se retrouve d'un coup d'œil. */
export function marker(b: Brush, x: number, y: number, color: number): void {
  b.at(x, y, 0, 12).points(ARROWHEAD).fill(color).stroke(4, INK).home();
}
const ARROWHEAD = [-1, -0.7, 1, -0.7, 0, 0.7];

/** Traînées : le corps projeté derrière, le coup porté devant. À dessiner sous les bonshommes. */
export function drawTrails(b: Brush, f: RenderFighter, p: Puppet, color: number): void {
  b.home();
  if (p.bodyCount > 2) {
    b.streak(p.bodyX, p.bodyY, p.bodyFrom, p.bodyCount, TRAIL, 40, color, 0.34);
    b.streak(p.bodyX, p.bodyY, p.bodyFrom, p.bodyCount, TRAIL, 13, PAPER, 0.4);
  }
  if (p.tipCount > 1) b.sweep(p.midX, p.midY, p.tipX, p.tipY, p.tipFrom, p.tipCount, TRAIL, PAPER, 0.8);
  if (p.phase !== 2 || f.act !== Act.Attack || (f.item && f.item !== Item.Pogo)) return;
  // À mains nues, un croissant montre jusqu'où le coup porte vraiment.
  const d = attackDef(f);
  const up = f.actDir === 1;
  const k = Math.min(1, (f.actT - d.startup + 2) / 3);
  const len = (up ? d.box.h : d.box.w) * k;
  if (up) b.move(f.x + d.box.x + 6, f.y - 70).curve(f.x, f.y - 78 - len * 1.25, f.x + d.box.x + d.box.w - 6, f.y - 70, 10);
  else b.move(f.x + f.face * 6, f.y + d.box.y - 6).curve(f.x + f.face * (d.box.x + len * 1.35), f.y + d.box.y + d.box.h / 2, f.x + f.face * 6, f.y + d.box.y + d.box.h + 4, 10);
  b.close().fill(PAPER, 0.36);
}

// --- Objets tenus --------------------------------------------------------------------------------------------

/** `behind` : ce qui passe entre le corps et le bras du fond. */
function held(b: Brush, f: RenderFighter, p: Puppet, now: number, behind: boolean): void {
  const x = p.x(Pt.HandA);
  const y = p.y(Pt.HandA);
  const a = p.tool;
  /** Miroir : une arme orientée à gauche garde son dos du bon côté. */
  const flip = p.turn < 0 ? -1 : 1;
  if (behind) {
    if (f.item === Item.Enclume) anvil(b, (x + p.x(Pt.HandB)) / 2 + p.turn * 4, y + 6, 0, 1);
    else if (f.item === Item.Extincteur) bottle(b, (x + p.x(Pt.HandB)) / 2, y - 4, 0.12 * p.turn);
    return;
  }
  switch (f.item) {
    case Item.Pogo:
      pogo(b, f.x + p.turn * 7, f.y, 1.3 - p.squash * 0.6, p.turn);
      return;
    case Item.Epee:
      sword(b, x, y, a, flip);
      return;
    case Item.Poele:
      pan(b, x, y, a, flip);
      return;
    case Item.Gant: {
      // Le ressort se détend d'un coup et rentre en tremblant.
      const out = p.reach * 90;
      b.at(x, y, a);
      b.move(0, 0);
      for (let k = 1; k <= 7; k++) b.line((k * (out + 6)) / 7, k % 2 ? -6 : 6);
      b.stroke(6.5, INK);
      b.move(0, 0);
      for (let k = 1; k <= 7; k++) b.line((k * (out + 6)) / 7, k % 2 ? -6 : 6);
      b.stroke(2.8, 0xded6e0);
      b.inked(out + 17, 0, 15, 0xe0607e, 4.5);
      b.inked(out + 12, -10 * flip, 6, 0xe0607e, 4);
      b.box(-8, -7, 13, 14, 3).fill(0x8a5a44).stroke(3.5, INK);
      b.home();
      return;
    }
    case Item.Parapluie:
      if (f.act === Act.Attack) {
        // Fermé, il pique.
        b.at(x, y, a).points(CLOSED).fill(0xe0607e).stroke(4, INK).move(36, 0).line(47, 0).stroke(4, INK).home();
      } else {
        const over = a - (p.turn < 0 ? Math.PI : 0) + p.turn * HALF;
        const up = Math.abs(Math.cos(a)) < 0.6;
        umbrella(b, x + Math.cos(a) * (up ? 24 : 12), y + Math.sin(a) * (up ? 24 : 12), up ? a + HALF : over, 34);
      }
      return;
    case Item.Poulet:
      // Il se tord : la tête suit avec un temps de retard.
      chicken(b, x, y, a, flip, now);
      return;
    case Item.Arc: {
      const pull = (f.charge / BOW_MAX) * 24;
      b.at(x, y, a);
      b.start().arc(-9, 0, 27, -1.15, 1.15, 10).stroke(8, INK);
      b.start().arc(-9, 0, 27, -1.15, 1.15, 10).stroke(4, 0xa06a4c);
      b.move(2, -24.6).line(-2 - pull, 0).line(2, 24.6).stroke(1.8, 0xf2e6d8);
      if (f.act === Act.Charge) {
        // La pointe chauffe avec la charge : blanche et vibrante, le tir est au plus fort.
        const full = f.charge >= BOW_MAX;
        b.halo(26 - pull * 0.5, 0, 14 + pull * 1.5 + (full ? Math.sin(now / 34) * 7 : 0), full ? 0xfff2c8 : 0xffa040, 0.2 + (pull / 24) * 0.75);
        b.move(-2 - pull, 0).line(26 - pull * 0.5, 0).stroke(3.4, 0xded6e0);
        b.points(HEAD_ARROW[Math.min(3, Math.floor(pull / 7))]!).fill(0xd96542);
      }
      b.home();
      return;
    }
    case Item.Extincteur: {
      // La lance, reliée à la bouteille.
      const bx = (x + p.x(Pt.HandB)) / 2;
      b.move(bx, y - 24).curve(bx + p.turn * 14, y - 30, x + Math.cos(a) * 4, y + Math.sin(a) * 4, 6).stroke(5, INK);
      b.at(x, y, a).points(NOZZLE).fill(0x3a2c45).stroke(3, INK).home();
      if (f.act !== Act.Spray) return;
      // Un nuage qui s'ouvre : chaque bouffée a son cap, son retard et sa taille.
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      for (let k = 0; k < 22; k++) {
        const seed = (k * 0.618) % 1;
        const q = (now / 310 + k / 22) % 1;
        const side = (seed - 0.5) * 2 * (6 + q * 46);
        const far = 16 + q * (195 + seed * 50);
        b.disc(x + ux * far - uy * side, y + uy * far + ux * side - q * q * 14, 6 + q * (12 + seed * 14), k % 3 ? 0xf5f1f4 : 0xdcd4e2, 0.62 * (1 - q) ** 0.8);
      }
      return;
    }
    case Item.Chapeau:
      hat(b, x + p.turn * 5, y - 7, 0.12 * p.turn);
      return;
    case Item.Ventouse:
      plunger(b, x, y, a);
      return;
    case Item.Banane:
      banana(b, x + p.turn * 4, y - 7, 0);
      return;
    case Item.Petard:
      firework(b, x, y - 14, 0, now);
  }
}

/** Objet au sol ou lancé. */
export function drawObject(b: Brush, o: Omit<ShownItem, "id">, x: number, y: number, now: number): void {
  const { kind, sub, age } = o;
  b.home();
  if (kind < 100) {
    // En tombant il tangue ; posé, il se met à flotter doucement, sans à-coup de l'un à l'autre.
    const calm = Math.min(1, o.rest / 40);
    const bob = Math.sin(o.rest / 15) * 4 * calm;
    if (age < 26) b.halo(x, y - 24, 46, PAPER, 0.75 * (1 - age / 26));
    if (calm) b.oval(x, y, 19 - bob * 0.7, 4, 0x000000, 0.28 * calm);
    icon(b, kind, x, y - 24 + bob, Math.sin(age / 7) * 0.34 * (1 - calm) * Math.min(1, age / 10), now);
    return;
  }
  const a = Math.atan2(o.vy, o.vx);
  const p = kind - 100;
  if (p === Proj.Fleche) {
    b.at(x, y, a);
    b.beam(-90, 0, -20, 0, 7, PAPER, 0.16);
    b.move(-28, 0).line(10, 0).stroke(6.5, INK).move(-28, 0).line(10, 0).stroke(3, 0xded6e0);
    b.points(ARROW).fill(0xd96542).stroke(2.5, INK).points(FEATHER).fill(0xf2e6d8).home();
  } else if (p === Proj.Pelure) peel(b, x, y);
  else if (p === Proj.Ventouse) plunger(b, x, y, a);
  else {
    // Il tourne dans le sens du lancer, et laisse un trait derrière lui.
    const speed = Math.hypot(o.vx, o.vy);
    if (speed > 200) b.at(x, y, a).beam(-Math.min(96, speed * 0.1), 0, -6, 0, 13, PAPER, 0.3).home();
    icon(b, sub, x, y, p === Proj.Enclume ? 0 : age * 0.24 * (o.vx < 0 ? -1 : 1), now);
  }
}

function icon(b: Brush, item: number, x: number, y: number, spin: number, now: number): void {
  switch (item) {
    case Item.Parapluie:
      return umbrella(b, x, y - 6, spin, 22);
    case Item.Ventouse:
      return plunger(b, x - 12, y + 8, spin - 0.7);
    case Item.Poulet:
      return chicken(b, x - 20, y + 6, spin - 0.35, 1, now);
    case Item.Pogo:
      return pogo(b, x, y + 24, 1, 1);
    case Item.Extincteur:
      return bottle(b, x, y, spin);
    case Item.Chapeau:
      return hat(b, x, y + 9, spin);
    case Item.Enclume:
      return anvil(b, x, y + 4, spin, 1);
    case Item.Arc:
      b.at(x - 6, y, spin).start().arc(-9, 0, 23, -1.15, 1.15, 10).stroke(8, INK).start().arc(-9, 0, 23, -1.15, 1.15, 10).stroke(4, 0xa06a4c).move(0, -21).line(0, 21).stroke(1.8, 0xf2e6d8);
      b.home();
      return;
    case Item.Epee:
      return sword(b, x - Math.cos(spin - 0.7) * 22, y - Math.sin(spin - 0.7) * 22, spin - 0.7, 1);
    case Item.Poele:
      return pan(b, x - Math.cos(spin) * 18, y - Math.sin(spin) * 18, spin, 1);
    case Item.Gant:
      b.at(x, y, spin).inked(2, 0, 15, 0xe0607e, 4.5).inked(-3, -10, 6, 0xe0607e, 4).box(-18, -7, 10, 14, 3).fill(0x8a5a44).stroke(3.5, INK).home();
      return;
    case Item.Banane:
      return banana(b, x, y, spin);
    case Item.Petard:
      return firework(b, x, y, spin, now);
  }
}

// --- Formes : points constants, tracés dans un repère tourné ------------------------------------------------------

const BLADE = [10, -5, 50, -4.5, 60, 0, 50, 4.5, 10, 5];
const FULLER = [16, -1.3, 46, -1.1, 46, 1.1, 16, 1.3];
const CLOSED = [-10, -2.5, 8, -5.5, 38, -1.5, 38, 1.5, 8, 5.5, -10, 2.5];
const ARROW = [15, 0, 3, -5.5, 3, 5.5];
const FEATHER = [-30, 0, -36, -5, -26, -5, -20, 0, -26, 5, -36, 5];
const HEAD_ARROW = [0, 1, 2, 3].map((k) => [38 - k * 3.5, 0, 26 - k * 3.5, -5, 26 - k * 3.5, 5]);
const NOZZLE = [-4, -4, 10, -4, 18, -8, 18, 8, 10, 4, -4, 4];
const RUBBER = [20, -6, 32, -14, 39, -14, 39, 14, 32, 14, 20, 6];
const HEN = [0, -5, 16, -10, 30, -8, 42, -9, 48, -3, 42, 3, 30, 6, 14, 10, 0, 5];
const COMB = [36, -9, 38, -17, 42, -11, 46, -15, 46, -6];
const BEAK = [47, -4, 57, -1, 47, 2];
const FEET = [2, 4, -9, 9, -4, 3, -11, -1, 2, -3];
const TANK = [-8, -10, -5, -15, 5, -15, 8, -10, 8, 17, -8, 17];
const LABEL = [-8, 0, 8, 0, 8, 8, -8, 8];
const HAT = [-12, 0, -10, -24, 10, -24, 12, 0];
const BAND = [-12, -2, -11.4, -9, 11.4, -9, 12, -2];
const ANVIL = [-30, -14, 22, -14, 22, -3, 8, 2, 8, 8, 18, 15, -18, 15, -8, 8, -8, 2, -16, -3];
const SHINE = [-24, -11, 18, -11, 18, -8, -22, -8];
/** Toile du parapluie, rayon 1 : le dôme puis ses festons. */
const DOME = (() => {
  const p: number[] = [];
  for (let k = 0; k <= 12; k++) p.push(-Math.cos((k / 12) * Math.PI), -Math.sin((k / 12) * Math.PI) * 0.72);
  for (let k = 4; k > 0; k--) p.push(-1 + k / 2 - 0.25, -0.13, -1 + (k - 1) / 2, 0);
  return p;
})();
const PANELS = [-0.5, -0.02, -0.34, -0.66, 0, -0.72, 0, -0.02];

function sword(b: Brush, x: number, y: number, a: number, flip: number): void {
  b.at(x, y, a, 1, flip);
  b.points(BLADE).fill(0xe6dfe8).stroke(4, INK).points(FULLER).fill(0xb3a8b8);
  b.move(8, -11).line(8, 11).stroke(8, INK).move(8, -11).line(8, 11).stroke(4, 0xe8b04a);
  b.move(-7, 0).line(5, 0).stroke(8, INK).move(-7, 0).line(5, 0).stroke(4, 0x8a5a44).home();
}

function pan(b: Brush, x: number, y: number, a: number, flip: number): void {
  b.at(x, y, a, 1, flip);
  b.move(-5, 0).line(20, 0).stroke(8.5, INK).move(-5, 0).line(20, 0).stroke(4, 0x8a5a44);
  b.oval(35, 0, 19, 16.5, INK).oval(35, 0, 15.5, 13, 0x5b5162).oval(36, 1.5, 10.5, 8, 0x3f3648).home();
}

function umbrella(b: Brush, x: number, y: number, a: number, r: number): void {
  b.at(x, y, a);
  b.move(0, -r * 0.7).line(0, r * 1.1).curve(0, r * 1.35, -r * 0.2, r * 1.3, 4).stroke(r * 0.14 + 3, INK);
  b.at(x, y, a, r).points(DOME).fill(0xe0607e).stroke(4, INK).points(PANELS).fill(0xf0919f);
  b.at(x, y, a).move(0, -r * 0.7).line(0, -r * 0.88).stroke(4, INK).home();
}

function plunger(b: Brush, x: number, y: number, a: number): void {
  b.at(x, y, a);
  b.move(-14, 0).line(22, 0).stroke(9, INK).move(-14, 0).line(22, 0).stroke(4.5, 0xd8b48a);
  b.shape(RUBBER, 0xd14a4a).home();
}

/** Poulet en plastique : un corps mou, un bec, une crête. */
function chicken(b: Brush, x: number, y: number, a: number, flip: number, now: number): void {
  b.at(x, y, a + Math.sin(now / 90 + x * 0.02) * 0.04, 1, flip);
  b.shape(FEET, 0xd96542, 2.5).shape(COMB, 0xd14a4a, 2.5).shape(BEAK, 0xd96542, 2.5).shape(HEN, 0xf0c860);
  b.disc(43, -4, 2, INK).home();
}

function pogo(b: Brush, x: number, y: number, long: number, dir: number): void {
  b.home();
  coil(b, x, y, 20 * long, 6.5, INK);
  coil(b, x, y, 20 * long, 3, 0xded6e0);
  const s = y - 20 * long;
  b.move(x, s).line(x + dir * 4, s - 30).stroke(9, INK).move(x, s).line(x + dir * 4, s - 30).stroke(4.5, 0xd96542);
  b.move(x - 13, s + 2).line(x + 13, s + 2).stroke(8.5, INK).move(x - 13, s + 2).line(x + 13, s + 2).stroke(4, 0xe8b04a);
  b.move(x - 7 + dir * 4, s - 31).line(x + 7 + dir * 4, s - 31).stroke(8, INK);
}

function coil(b: Brush, x: number, bottom: number, h: number, width: number, color: number): void {
  b.move(x, bottom);
  for (let k = 1; k < 6; k++) b.line(x + (k % 2 ? 6 : -6), bottom - (k * h) / 6);
  b.line(x, bottom - h).stroke(width, color);
}

function bottle(b: Brush, x: number, y: number, a: number): void {
  b.at(x, y, a).shape(TANK, 0xc8402f).points(LABEL).fill(0xf5e6d8);
  b.move(0, -15).line(0, -20).line(11, -20).stroke(4.5, INK).home();
}

function hat(b: Brush, x: number, y: number, a: number): void {
  b.at(x, y, a).shape(HAT, 0x5a3a6b).shape(BAND, 0xe8b04a, 2);
  b.move(-21, 0).line(21, 0).stroke(9, INK).move(-20, 0).line(20, 0).stroke(4, 0x5a3a6b).home();
}

function anvil(b: Brush, x: number, y: number, a: number, flip: number): void {
  b.at(x, y, a, flip, 1).shape(ANVIL, 0x6b6170, 5).points(SHINE).fill(0x93879a).home();
}

function banana(b: Brush, x: number, y: number, a: number): void {
  b.at(x, y, a);
  b.start().arc(0, -4, 13, 0.3, 2.7, 8).stroke(12, INK).start().arc(0, -4, 13, 0.3, 2.7, 8).stroke(6.5, 0xf0c04a);
  b.disc(-12, 1.6, 3, 0x6b4a2a).home();
}

function peel(b: Brush, x: number, y: number): void {
  for (let pass = 0; pass < 2; pass++) {
    const w = pass ? 5 : 10;
    const c = pass ? 0xf0c04a : INK;
    b.move(x, y - 12).curve(x - 14, y - 11, x - 17, y - 2, 5).stroke(w, c);
    b.move(x, y - 12).curve(x + 13, y - 12, x + 18, y - 3, 5).stroke(w, c);
    b.move(x, y - 13).curve(x + 2, y - 6, x - 3, y - 2, 4).stroke(w, c);
  }
}

function firework(b: Brush, x: number, y: number, a: number, now: number): void {
  b.at(x, y, a);
  b.box(-6, -13, 12, 27, 2).fill(0xc8402f).stroke(4, INK).rect(-6, -3, 12, 5, 0xf5e6d8);
  b.move(0, -14).curve(1, -20, 7, -24, 4).stroke(2.4, 0xf2e6d8);
  const spark = 3.4 + Math.sin(now / 34) * 1.6;
  b.halo(7, -25, 26, 0xffa040, 0.5).disc(7, -25, spark, 0xffd27a).home();
}
