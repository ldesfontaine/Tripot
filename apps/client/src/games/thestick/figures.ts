import type { Graphics } from "pixi.js";
import { Act, BOW_MAX, Item, Proj, type RenderFighter } from "@tripot/shared";

/* Bonshommes et objets de TheStick : traits d'encre épais, remplis à la couleur du joueur. */

const INK = 0x22142a;

type P = { x: number; y: number };

export function drawStickman(g: Graphics, f: RenderFighter, color: number, now: number): void {
  const dir = f.face;
  const t = now / 1000;
  let hip: P = { x: f.x, y: f.y - 36 };
  let neck: P = { x: f.x, y: f.y - 66 };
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
  // Frappe : le bras avant part vers la cible (ou vers le haut).
  let reach = 0;
  if (f.act === Act.Attack) {
    reach = Math.min(1, f.actT / 6);
    if (f.actDir === 1) armA = Math.PI - 0.1 * (1 - reach);
    else armA = Math.PI / 2 + (1 - reach) * 0.6;
  }
  if (f.act === Act.Charge) {
    armA = f.actDir === 1 ? Math.PI - 0.3 : Math.PI / 2;
    armB = f.actDir === 1 ? Math.PI - 0.5 : Math.PI / 2 - 0.4 + (f.charge / BOW_MAX) * 0.5;
  }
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
  hip = R(hip);
  neck = R(neck);
  const limb = (o: P, len: number, ang: number): P => R({ x: (rot ? center.x + (o.x - center.x) : o.x) + Math.sin(ang) * len * dir, y: o.y + Math.cos(ang) * len });
  const footA = limb({ x: f.x, y: f.y - 36 }, 36, legA);
  const footB = limb({ x: f.x, y: f.y - 36 }, 36, legB);
  const shoulder = { x: f.x, y: f.y - 62 };
  const handA = limb(shoulder, 30 + reach * 8, armA);
  const handB = limb(shoulder, 28, armB);
  const sh = R(shoulder);
  g.clear()
    .ellipse(f.x, f.y + 2, 20, 4)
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
  const head = R({ x: f.x + dir * 1, y: f.y - 80 });
  g.circle(head.x, head.y, 17).fill(INK);
  // Second passage, à la couleur du joueur, dans le cerne d'encre.
  for (const [a, b] of [[hip, neck], [hip, footA], [hip, footB], [sh, handA], [sh, handB]] as const) g.moveTo(a.x, a.y).lineTo(b.x, b.y);
  g.stroke({ width: 6.5, color, cap: "round", join: "round" });
  g.circle(head.x, head.y, 13).fill(color);
  // Œil et sourcil : l'orientation et l'humeur se lisent d'un coup d'œil.
  g.circle(head.x + dir * 5.5, head.y - 1.5, 2.8).fill(INK);
  if (f.act === Act.Attack || f.act === Act.Charge) g.moveTo(head.x + dir * 1, head.y - 8).lineTo(head.x + dir * 10, head.y - 5).stroke({ width: 2.6, color: INK, cap: "round" });
  if (f.item) drawHeld(g, f, handA, dir);
}

function drawHeld(g: Graphics, f: RenderFighter, hand: P, dir: number): void {
  switch (f.item) {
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
  } else drawIcon(g, p === Proj.Banane ? Item.Banane : p === Proj.Petard ? Item.Petard : sub, x, y, now, now / 80);
}

function drawIcon(g: Graphics, item: number, x: number, y: number, now: number, spin = 0): void {
  const c = Math.cos(spin);
  const s = Math.sin(spin);
  const L = (dx: number, dy: number) => ({ x: x + dx * c - dy * s, y: y + dx * s + dy * c });
  switch (item) {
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
