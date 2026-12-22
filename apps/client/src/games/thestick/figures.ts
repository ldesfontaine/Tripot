import type { Graphics } from "pixi.js";
import { Act, BOW_MAX, Item, Proj, attackDef, type RenderFighter } from "@tripot/shared";

/* Bonshommes et objets de TheStick : traits d'encre épais, remplis à la couleur du joueur. */

const INK = 0x22142a;

type P = { x: number; y: number };

/** Où en est la frappe : préparation (0 à 1), puis coup porté, puis retour. */
function swingOf(f: RenderFighter): { wind: number; hit: boolean; back: number } | null {
  if (f.act !== Act.Attack) return null;
  const d = attackDef(f);
  const after = f.actT - d.startup - d.active;
  return { wind: Math.min(1, f.actT / d.startup), hit: f.actT >= d.startup && after < 0, back: Math.max(0, after / Math.max(1, d.total - d.startup - d.active)) };
}

/** `dark` : lumière éteinte (0 à 1), il ne reste que les yeux. */
export function drawStickman(g: Graphics, f: RenderFighter, color: number, now: number, dark = 0): void {
  const dir = f.face;
  const t = now / 1000;
  let hip: P = { x: f.x, y: f.y - 36 };
  let neck: P = { x: f.x, y: f.y - 66 };
  const planing = f.item === Item.Parapluie && !f.ground && f.vy > 0 && f.vy < 200 && f.act === Act.Free;
  const run = f.ground && Math.abs(f.vx) > 30;
  const phase = f.x * 0.045;
  const sw = run ? Math.sin(phase) * 0.9 : f.ground ? Math.sin(t * 2) * 0.05 : 0.5;
  let legA = sw;
  let legB = -sw;
  let armA = run ? -sw * 0.8 : 0.35;
  let armB = run ? sw * 0.8 : -0.35;
  let rot = 0;
  const air = !f.ground;
  if (air && f.act === Act.Free) {
    legA = 0.9;
    legB = -0.3;
    armA = -2.2;
    armB = -2.6;
  }
  // Frappe : le bras recule et le corps se penche en arrière, puis tout part d'un coup vers la cible.
  let reach = 0;
  let lean = 0;
  const swing = swingOf(f);
  if (swing) {
    const go = swing.hit ? 1 : swing.back ? 1 - swing.back : 0;
    reach = go;
    lean = swing.hit ? 9 : swing.back ? 9 * (1 - swing.back) : -7 * swing.wind;
    if (f.actDir === 1) armA = go ? Math.PI - 0.05 : 0.9 - swing.wind * 1.1;
    else armA = go ? Math.PI / 2 + (1 - go) * 0.5 : -0.5 - swing.wind * 0.9;
    armB = -0.6 - go * 0.5;
    legA = 0.45 + go * 0.35;
    legB = -0.45 - go * 0.25;
  }
  if (f.act === Act.Spray) {
    armA = f.actDir === 1 ? Math.PI - 0.1 : Math.PI / 2;
    armB = armA - 0.35;
    lean = -6;
  }
  if (f.act === Act.Charge) {
    armA = f.actDir === 1 ? Math.PI - 0.3 : Math.PI / 2;
    armB = f.actDir === 1 ? Math.PI - 0.5 : Math.PI / 2 - 0.4 + (f.charge / BOW_MAX) * 0.5;
  }
  if (planing) armA = armB = Math.PI - 0.15;
  if (f.item === Item.Enclume && f.act === Act.Free) armA = armB = 0.12;
  if (f.act === Act.Stun) {
    // Étourdi : il tournoie et ses membres battent l'air (une « ragdoll » de dessin animé).
    rot = f.actT * 0.35 * (f.vx >= 0 ? 1 : -1);
    legA = Math.sin(t * 25) * 1.2;
    legB = Math.cos(t * 23) * 1.2;
    armA = Math.sin(t * 27) * 2;
    armB = Math.cos(t * 21) * 2;
  }
  const center = { x: f.x, y: f.y - 46 };
  const R = (p: P): P => {
    if (!rot) return p;
    const dx = p.x - center.x;
    const dy = p.y - center.y;
    return { x: center.x + dx * Math.cos(rot) - dy * Math.sin(rot), y: center.y + dx * Math.sin(rot) + dy * Math.cos(rot) };
  };
  neck.x += lean * dir;
  // Figé à l'impact, il vibre.
  if (f.stop > 0 && f.act === Act.Stun) center.x += Math.sin(now * 0.9) * 4;
  hip = R(hip);
  neck = R(neck);
  const limb = (o: P, len: number, ang: number): P => R({ x: (rot ? center.x + (o.x - center.x) : o.x) + Math.sin(ang) * len * dir, y: o.y + Math.cos(ang) * len });
  const footA = limb({ x: f.x, y: f.y - 36 }, 36, legA);
  const footB = limb({ x: f.x, y: f.y - 36 }, 36, legB);
  const shoulder = { x: f.x + lean * 0.9 * dir, y: f.y - 62 };
  const handA = limb(shoulder, 30 + reach * 10, armA);
  const handB = limb(shoulder, 28, armB);
  const sh = R(shoulder);
  g.clear();
  if (dark > 0.9) {
    const e = R({ x: f.x + dir * 5, y: f.y - 82 });
    const shut = Math.sin(now / 900 + f.slot * 2) > 0.97;
    for (const d of [-5, 6]) g.ellipse(e.x + d, e.y, 4.6, shut ? 0.8 : 6).fill(0xf5f1f4).circle(e.x + d + dir * 1.6, e.y, shut ? 0 : 2.4).fill(INK);
    return;
  }
  // Traînée du coup : on voit d'où il vient et jusqu'où il porte.
  if (swing?.hit) {
    const d = attackDef(f);
    const up = f.actDir === 1;
    const len = up ? d.box.h : d.box.w;
    const a = up ? { x: f.x + d.box.x + 6, y: f.y - 70 } : { x: f.x + dir * 6, y: f.y + d.box.y - 6 };
    const b = up ? { x: f.x + d.box.x + d.box.w - 6, y: f.y - 70 } : { x: f.x + dir * 6, y: f.y + d.box.y + d.box.h + 4 };
    const c = up ? { x: f.x, y: f.y - 78 - len * 1.25 } : { x: f.x + dir * (d.box.x + len * 1.35), y: f.y + d.box.y + d.box.h / 2 };
    g.moveTo(a.x, a.y).quadraticCurveTo(c.x, c.y, b.x, b.y).fill({ color: 0xfff6e6, alpha: 0.42 });
  }
  g.ellipse(f.x, f.y + 2, 20, 4)
    .fill({ color: 0x000000, alpha: f.ground ? 0.3 : 0.12 })
    .moveTo(hip.x, hip.y)
    .lineTo(neck.x, neck.y)
    .moveTo(hip.x, hip.y)
    .lineTo(footA.x, footA.y)
    .moveTo(hip.x, hip.y)
    .lineTo(footB.x, footB.y)
    .moveTo(sh.x, sh.y)
    .lineTo(handA.x, handA.y)
    .moveTo(sh.x, sh.y)
    .lineTo(handB.x, handB.y)
    .stroke({ width: 13, color: INK, cap: "round", join: "round" });
  const head = R({ x: f.x + dir * (1 + lean), y: f.y - 80 });
  if (f.stop > 0 && f.act === Act.Stun) color = 0xfff6e6;
  g.circle(head.x, head.y, 17).fill(INK);
  // Second passage, à la couleur du joueur, dans le cerne d'encre.
  for (const [a, b] of [[hip, neck], [hip, footA], [hip, footB], [sh, handA], [sh, handB]] as const) g.moveTo(a.x, a.y).lineTo(b.x, b.y);
  g.stroke({ width: 6.5, color, cap: "round", join: "round" });
  g.circle(head.x, head.y, 13).fill(color);
  // Œil et sourcil : l'orientation et l'humeur se lisent d'un coup d'œil.
  g.circle(head.x + dir * 5.5, head.y - 1.5, 2.8).fill(INK);
  if (f.act === Act.Attack || f.act === Act.Charge) g.moveTo(head.x + dir * 1, head.y - 8).lineTo(head.x + dir * 10, head.y - 5).stroke({ width: 2.6, color: INK, cap: "round" });
  if (f.item) drawHeld(g, f, handA, dir, now, planing);
}

function drawHeld(g: Graphics, f: RenderFighter, hand: P, dir: number, now: number, planing: boolean): void {
  const aim = f.actDir === 1 && (f.act === Act.Attack || f.act === Act.Spray);
  switch (f.item) {
    case Item.Parapluie: {
      // Ouvert devant soi ou au-dessus en planant ; fermé pour piquer.
      if (f.act === Act.Attack) {
        const [ux, uy] = aim ? [0, -1] : [dir, 0];
        g.moveTo(hand.x, hand.y).lineTo(hand.x + ux * 46, hand.y + uy * 46).stroke({ width: 11, color: INK, cap: "round" }).moveTo(hand.x, hand.y).lineTo(hand.x + ux * 46, hand.y + uy * 46).stroke({ width: 5, color: 0xe0607e, cap: "round" });
      } else umbrella(g, hand.x + (planing ? 0 : dir * 14), hand.y - (planing ? 30 : 0), planing ? 0 : (dir * Math.PI) / 2, 34);
      return;
    }
    case Item.Ventouse:
      plunger(g, hand.x, hand.y, aim ? -Math.PI / 2 : dir > 0 ? 0 : Math.PI);
      return;
    case Item.Poulet:
      chicken(g, hand.x + dir * 6, hand.y - (f.act === Act.Attack ? 0 : 6), f.act === Act.Attack ? (aim ? -Math.PI / 2 : 0) : -Math.PI / 2.6, dir);
      return;
    case Item.Pogo: {
      // Sous les pieds, écrasée juste après le rebond.
      const squash = f.vy < -500 ? 0.6 : 1;
      spring(g, f.x, f.y - 10, 26 * squash, 5);
      g.moveTo(f.x - 15, f.y - 12).lineTo(f.x + 15, f.y - 12).stroke({ width: 6, color: 0xd96542, cap: "round" });
      return;
    }
    case Item.Extincteur: {
      bottle(g, hand.x - dir * 4, hand.y + 4, 0);
      if (f.act !== Act.Spray) return;
      for (let k = 0; k < 13; k++) {
        const p = (now / 260 + k / 13) % 1;
        const side = Math.sin(k * 12.9 + now / 70) * p * 40;
        const [x, y] = f.actDir === 1 ? [hand.x + side, hand.y - 20 - p * 240] : [hand.x + dir * (20 + p * 230), hand.y - 6 + side];
        g.circle(x, y, 7 + p * 17).fill({ color: 0xf5f1f4, alpha: 0.75 * (1 - p) });
      }
      return;
    }
    case Item.Chapeau:
      hat(g, hand.x + dir * 6, hand.y - 12, 0);
      return;
    case Item.Enclume:
      anvil(g, f.x + dir * 4, f.y - 30, 0);
      return;
    case Item.Epee: {
      const ang = f.act === Act.Attack ? (f.actDir === 1 ? -Math.PI / 2 : 0) : -Math.PI / 3;
      const ex = hand.x + Math.cos(ang) * 58 * (f.actDir === 1 ? 1 : dir);
      const ey = hand.y + Math.sin(ang) * 58;
      g.moveTo(hand.x, hand.y).lineTo(ex, ey).stroke({ width: 5, color: 0xded6e0, cap: "round" });
      g.moveTo(hand.x - 8, hand.y - 2).lineTo(hand.x + 8, hand.y + 2).stroke({ width: 4, color: 0x8a5a44 });
      break;
    }
    case Item.Poele:
      g.moveTo(hand.x, hand.y).lineTo(hand.x + dir * 18, hand.y - 6).stroke({ width: 4, color: 0x2a2132 });
      g.circle(hand.x + dir * 32, hand.y - 10, 15).fill(0x3a2c45).circle(hand.x + dir * 32, hand.y - 10, 15).stroke({ width: 3, color: 0x6b6170 });
      break;
    case Item.Gant: {
      // Ressort qui se détend pendant la frappe.
      const out = f.act === Act.Attack ? Math.min(1, f.actT / 8) * 90 : 0;
      g.moveTo(hand.x, hand.y);
      for (let k = 1; k <= 6; k++) g.lineTo(hand.x + (dir * (k * out)) / 6, hand.y + (k % 2 ? -6 : 6));
      g.stroke({ width: 2, color: 0xaaa1ae });
      g.circle(hand.x + dir * (out + 10), hand.y, 13).fill(0xe0607e);
      break;
    }
    case Item.Arc: {
      const pull = (f.charge / BOW_MAX) * 16;
      const ang = f.actDir === 1 ? -Math.PI / 2 : 0;
      const cx = hand.x;
      const cy = hand.y;
      arcAt(g, cx, cy, 26, ang - 1.2, ang + 1.2).stroke({ width: 4, color: 0x8a5a44 });
      const ax = cx + Math.cos(ang - 1.2) * 26;
      const ay = cy + Math.sin(ang - 1.2) * 26;
      const bx = cx + Math.cos(ang + 1.2) * 26;
      const by = cy + Math.sin(ang + 1.2) * 26;
      const mx = cx - Math.cos(ang) * pull;
      const my = cy - Math.sin(ang) * pull;
      g.moveTo(ax, ay).lineTo(mx, my).lineTo(bx, by).stroke({ width: 1.5, color: 0xf2e6d8 });
      break;
    }
    case Item.Banane:
      arcAt(g, hand.x + dir * 6, hand.y - 6, 12, 0.3, 2.6).stroke({ width: 6, color: 0xe8b04a, cap: "round" });
      break;
    case Item.Petard:
      g.rect(hand.x - 4, hand.y - 22, 8, 22).fill(0xb8323a).moveTo(hand.x, hand.y - 22).lineTo(hand.x + 4, hand.y - 32).stroke({ width: 2, color: 0xf2e6d8 });
      break;
  }
}

export function drawObject(g: Graphics, kind: number, sub: number, x: number, y: number, a: number, now: number): void {
  if (kind < 100) {
    // Objet au sol : petit socle + icône qui flotte.
    const bob = Math.sin(now / 250 + x) * 4;
    g.ellipse(x, y, 18, 4).fill({ color: 0x000000, alpha: 0.3 });
    drawIcon(g, kind, x, y - 22 + bob, now);
    return;
  }
  const p = kind - 100;
  if (p === Proj.Fleche) {
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    g.moveTo(x - dx * 26, y - dy * 26).lineTo(x + dx * 10, y + dy * 10).stroke({ width: 3, color: 0xded6e0 });
    g.poly([x + dx * 14, y + dy * 14, x + dx * 4 - dy * 5, y + dy * 4 + dx * 5, x + dx * 4 + dy * 5, y + dy * 4 - dx * 5]).fill(0xd96542);
  } else if (p === Proj.Pelure) {
    arcAt(g, x, y - 4, 12, Math.PI + 0.3, -0.3).stroke({ width: 5, color: 0xe8b04a, cap: "round" });
  } else if (p === Proj.Ventouse) plunger(g, x, y, a);
  else drawIcon(g, sub, x, y, now, p === Proj.Enclume ? 0 : now / 80);
}

function drawIcon(g: Graphics, item: number, x: number, y: number, now: number, spin = 0): void {
  const c = Math.cos(spin);
  const s = Math.sin(spin);
  const L = (dx: number, dy: number) => ({ x: x + dx * c - dy * s, y: y + dx * s + dy * c });
  switch (item) {
    case Item.Parapluie:
      return umbrella(g, x, y - 6, spin, 22);
    case Item.Ventouse:
      return plunger(g, x - 12, y + 8, spin - 0.7);
    case Item.Poulet:
      return chicken(g, x, y, spin - 0.5, 1);
    case Item.Pogo:
      spring(g, x, y + 16, 26, 7);
      g.moveTo(x - 15, y - 12).lineTo(x + 15, y - 12).stroke({ width: 6, color: 0xd96542, cap: "round" });
      return;
    case Item.Extincteur:
      return bottle(g, x, y, spin);
    case Item.Chapeau:
      return hat(g, x, y + 4, spin);
    case Item.Enclume:
      return anvil(g, x, y + 4, spin);
    case Item.Arc: {
      arcAt(g, x, y, 16, -1.2 + spin, 1.2 + spin).stroke({ width: 4, color: 0x8a5a44 });
      break;
    }
    case Item.Epee: {
      const a = L(-18, 14);
      const b = L(18, -14);
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 5, color: 0xded6e0, cap: "round" });
      break;
    }
    case Item.Poele: {
      const hnd = L(-20, 0);
      g.moveTo(hnd.x, hnd.y).lineTo(x, y).stroke({ width: 4, color: 0x2a2132 });
      g.circle(x + 8 * c, y + 8 * s, 13).fill(0x3a2c45).circle(x + 8 * c, y + 8 * s, 13).stroke({ width: 3, color: 0x6b6170 });
      break;
    }
    case Item.Gant:
      g.circle(x, y, 13).fill(0xe0607e).circle(x, y, 13).stroke({ width: 3, color: INK });
      break;
    case Item.Banane:
      arcAt(g, x, y, 13, 0.3 + spin, 2.6 + spin).stroke({ width: 7, color: 0xe8b04a, cap: "round" });
      break;
    case Item.Petard: {
      const top = L(0, -14);
      const fuse = L(6, -24);
      g.rect(x - 5, y - 14, 10, 26).fill(0xb8323a);
      g.moveTo(top.x, top.y).lineTo(fuse.x, fuse.y).stroke({ width: 2, color: 0xf2e6d8 });
      if (Math.floor(now / 80) % 2) g.circle(fuse.x, fuse.y, 4).fill(0xe8b04a);
      break;
    }
  }
}

/** Arc de cercle qui démarre son propre tracé (sinon Pixi le relie au point précédent). */
function arcAt(g: Graphics, x: number, y: number, r: number, a0: number, a1: number): Graphics {
  return g.moveTo(x + Math.cos(a0) * r, y + Math.sin(a0) * r).arc(x, y, r, a0, a1);
}

// --- Objets composés : contour d'encre, puis couleur ------------------------------------------------

/** Repère tourné autour de (x, y). */
const turned = (x: number, y: number, a: number) => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return (dx: number, dy: number): [number, number] => [x + dx * c - dy * s, y + dx * s + dy * c];
};

function shape(g: Graphics, pts: [number, number][], color: number, ink = 4): void {
  const flat = pts.flat();
  g.poly(flat).fill(color).poly(flat).stroke({ width: ink, color: INK, join: "round" });
}

function umbrella(g: Graphics, x: number, y: number, a: number, r: number): void {
  const at = turned(x, y, a);
  const [hx, hy] = at(0, r * 1.15);
  g.moveTo(...at(0, 0)).lineTo(hx, hy).stroke({ width: 4, color: INK, cap: "round" });
  const dome: [number, number][] = Array.from({ length: 13 }, (_, k) => at(-Math.cos((k / 12) * Math.PI) * r, -Math.sin((k / 12) * Math.PI) * r * 0.72));
  for (let k = 4; k > 0; k--) dome.push(at(-r + (k * r) / 2 - r / 4, -r * 0.13), at(-r + ((k - 1) * r) / 2, 0));
  shape(g, dome, 0xe0607e);
  g.moveTo(...at(0, -r * 0.7)).lineTo(...at(0, -2)).stroke({ width: 2, color: 0xf5c9cf });
}

function plunger(g: Graphics, x: number, y: number, a: number): void {
  const at = turned(x, y, a);
  g.moveTo(...at(-14, 0)).lineTo(...at(22, 0)).stroke({ width: 9, color: INK, cap: "round" }).moveTo(...at(-14, 0)).lineTo(...at(22, 0)).stroke({ width: 4.5, color: 0xd8b48a, cap: "round" });
  shape(g, [at(20, -6), at(32, -14), at(39, -14), at(39, 14), at(32, 14), at(20, 6)], 0xd14a4a);
}

/** Poulet en plastique : un corps mou, un bec, une crête. */
function chicken(g: Graphics, x: number, y: number, a: number, dir: number): void {
  const at = (dx: number, dy: number) => turned(x, y, dir > 0 ? a : Math.PI - a)(dx, dy * (dir > 0 ? 1 : -1));
  shape(g, [at(0, -5), at(16, -10), at(30, -8), at(42, -9), at(48, -3), at(42, 3), at(30, 6), at(14, 10), at(0, 5)], 0xf0c860);
  shape(g, [at(36, -9), at(38, -17), at(42, -11), at(46, -15), at(46, -6)], 0xd14a4a, 2.5);
  shape(g, [at(47, -4), at(56, -1), at(47, 2)], 0xd96542, 2.5);
  g.circle(...at(43, -4), 1.9).fill(INK);
}

function spring(g: Graphics, x: number, bottom: number, h: number, w: number): void {
  for (const [width, color] of [[7, INK], [3, 0xded6e0]] as const) {
    g.moveTo(x - w, bottom + 10);
    for (let k = 1; k <= 6; k++) g.lineTo(x + (k % 2 ? w : -w), bottom + 10 - (k * h) / 6);
    g.stroke({ width, color, cap: "round", join: "round" });
  }
}

function bottle(g: Graphics, x: number, y: number, a: number): void {
  const at = turned(x, y, a);
  shape(g, [at(-8, -10), at(-5, -15), at(5, -15), at(8, -10), at(8, 17), at(-8, 17)], 0xc8402f);
  g.moveTo(...at(0, -15)).lineTo(...at(0, -20)).lineTo(...at(12, -20)).stroke({ width: 4.5, color: INK, cap: "round", join: "round" });
}

function hat(g: Graphics, x: number, y: number, a: number): void {
  const at = turned(x, y, a);
  shape(g, [at(-12, 0), at(-10, -24), at(10, -24), at(12, 0)], 0x5a3a6b);
  shape(g, [at(-12, -2), at(-11.4, -9), at(11.4, -9), at(12, -2)], 0xe8b04a, 2);
  g.moveTo(...at(-21, 0)).lineTo(...at(21, 0)).stroke({ width: 9, color: INK, cap: "round" }).moveTo(...at(-20, 0)).lineTo(...at(20, 0)).stroke({ width: 4, color: 0x5a3a6b, cap: "round" });
}

function anvil(g: Graphics, x: number, y: number, a: number): void {
  const at = turned(x, y, a);
  shape(g, [at(-30, -14), at(22, -14), at(22, -3), at(8, 2), at(8, 8), at(18, 15), at(-18, 15), at(-8, 8), at(-8, 2), at(-16, -3)], 0x6b6170, 5);
}
