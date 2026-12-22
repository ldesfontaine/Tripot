import { Container, Graphics, Sprite, Texture } from "pixi.js";
import { ARENAS, ARENA_H, ARENA_W, Hz, WARN, envAt, fallingSolid, hazardPhase, type ArenaDef, type Env, type Hazard, type Solid } from "@tripot/shared";

/*
 * Décors de TheStick : un théâtre de papier. Chaque plan est découpé, texturé et ombré une seule
 * fois dans un canvas, puis glisse plus ou moins vite que la scène (parallaxe). Rien n'est redessiné
 * en jeu, sauf les plateformes qui bougent (nacelles, planches suspendues) : ce sont des images à part,
 * posées chaque fois là où la simulation les place. Le fond reste sourd et peu contrasté : les bonshommes, cernés d'encre, passent devant.
 */

type G = CanvasRenderingContext2D;

/** Cadre du décor en unités du monde (déborde de l'arène pour couvrir les dézooms). */
const FRAME = { x: -700, y: -520, w: ARENA_W + 1400, h: ARENA_H + 1000 } as const;

interface Look {
  sky: [top: string, bottom: string];
  far: string;
  mid: string;
  near: string;
  board: string;
  boardTop: string;
  string: string;
}

const LOOKS: Record<string, Look> = {
  toits: { sky: ["#3b2a4d", "#a86a6b"], far: "#6d4a66", mid: "#553a5a", near: "#40294a", board: "#a87850", boardTop: "#d9824f", string: "#2b1a33" },
  usine: { sky: ["#4a3140", "#b0824f"], far: "#7d5a4f", mid: "#614248", near: "#48303f", board: "#8f6b58", boardTop: "#e0a944", string: "#2b1a33" },
  roue: { sky: ["#2f2247", "#b5705f"], far: "#5e4268", mid: "#4c3358", near: "#3a2549", board: "#a5735a", boardTop: "#e8b04a", string: "#2b1a33" },
  cave: { sky: ["#241626", "#5a3a3c"], far: "#4d3237", mid: "#3f2730", near: "#2c1a26", board: "#7d5b50", boardTop: "#c98a5a", string: "#1d1019" },
  cirque: { sky: ["#4a2038", "#c07050"], far: "#7a3448", mid: "#612a42", near: "#45203a", board: "#b07a58", boardTop: "#e8b04a", string: "#2b1426" },
  volcan: { sky: ["#3a1f33", "#9c4a45"], far: "#74384a", mid: "#592a40", near: "#411d33", board: "#7a4f55", boardTop: "#c9503a", string: "#2b1426" },
};

function hash(n: number): number {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

/** Grain de papier : fibres et mouchetis, en gris neutre, posé en « lumière douce ». */
function paperGrain(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#808080";
  g.fillRect(0, 0, 256, 256);
  for (let k = 0; k < 2600; k++) {
    const x = hash(k) * 256;
    const y = hash(k + 0.5) * 256;
    const l = 3 + hash(k + 0.2) * 13;
    const a = hash(k + 0.7) * Math.PI;
    g.strokeStyle = k % 2 ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.11)";
    g.lineWidth = 0.7;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  return c;
}

/** Une feuille découpée : ombre portée derrière, liseré clair là où la lumière accroche. */
class Sheet {
  readonly canvas = document.createElement("canvas");
  readonly g: G;

  constructor(
    private readonly scale: number,
    private readonly grain: HTMLCanvasElement,
  ) {
    this.canvas.width = Math.round(FRAME.w * scale);
    this.canvas.height = Math.round(FRAME.h * scale);
    this.g = this.canvas.getContext("2d")!;
    this.g.scale(scale, scale);
    this.g.translate(-FRAME.x, -FRAME.y);
  }

  cut(color: string, path: (g: G) => void, o: { shadow?: number; rim?: string } = {}): this {
    const g = this.g;
    g.save();
    g.beginPath();
    path(g);
    g.shadowColor = "rgba(20, 8, 24, 0.55)";
    g.shadowBlur = (o.shadow ?? 16) * this.scale * 1.6;
    g.shadowOffsetX = 5 * this.scale;
    g.shadowOffsetY = -7 * this.scale;
    g.fillStyle = color;
    g.fill();
    g.shadowColor = "transparent";
    g.clip();
    g.lineWidth = 5;
    g.strokeStyle = o.rim ?? "rgba(255, 226, 190, 0.20)";
    g.stroke();
    g.restore();
    return this;
  }

  finish(factor: number, layers: { sprite: Sprite; factor: number }[]): void {
    const g = this.g;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-atop";
    g.globalAlpha = 0.5;
    g.fillStyle = g.createPattern(this.grain, "repeat")!;
    g.globalCompositeOperation = "soft-light";
    // « soft-light » déborderait sur le vide : on repasse par une copie découpée.
    const copy = document.createElement("canvas");
    copy.width = this.canvas.width;
    copy.height = this.canvas.height;
    const k = copy.getContext("2d")!;
    k.drawImage(this.canvas, 0, 0);
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "destination-in";
    g.drawImage(copy, 0, 0);
    g.restore();
    const sprite = new Sprite(Texture.from(this.canvas));
    sprite.position.set(FRAME.x, FRAME.y);
    sprite.scale.set(1 / this.scale);
    layers.push({ sprite, factor });
  }
}

const poly = (...pts: number[]) => (g: G) => {
  for (let i = 0; i < pts.length; i += 2) g.lineTo(pts[i]!, pts[i + 1]!);
  g.closePath();
};
/** Ovale détaché du tracé précédent (sinon le canvas les relie d'un trait). */
const oval = (g: G, x: number, y: number, rx: number, ry: number): void => {
  g.moveTo(x + rx, y);
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
};
const BOTTOM = FRAME.y + FRAME.h;

/** Ligne d'horizon découpée : `top(x)` donne la hauteur, bords compris. */
const skyline = (top: (x: number) => number, step = 14) => (g: G) => {
  g.moveTo(FRAME.x, BOTTOM);
  for (let x = FRAME.x; x <= FRAME.x + FRAME.w + step; x += step) g.lineTo(x, top(x));
  g.lineTo(FRAME.x + FRAME.w, BOTTOM);
  g.closePath();
};

// --- Les Toits : une ville de tôle au-dessus du port, linge aux fenêtres, lune en lampion ----------

function toits(l: Look, sheet: (scale: number) => Sheet, out: { sprite: Sprite; factor: number }[]): void {
  const far = sheet(0.4);
  far.cut("#f0cf9a", (g) => g.arc(1180, 120, 120, 0, Math.PI * 2), { shadow: 40, rim: "rgba(255,250,235,0.7)" });
  far.cut("rgba(214, 150, 110, 0.55)", (g) => {
    oval(g, 1150, 92, 26, 20);
    g.closePath();
    oval(g, 1216, 160, 18, 13);
  }, { shadow: 0 });
  for (let k = 0; k < 17; k++) {
    const x = -640 + k * 190 + hash(k) * 60;
    const w = 150 + hash(k + 9) * 90;
    const y = 430 + hash(k + 3) * 170;
    far.cut(l.far, poly(x, BOTTOM, x, y, x + w * (0.3 + hash(k + 5) * 0.4), y - 60 - hash(k) * 50, x + w, y, x + w, BOTTOM));
  }
  far.finish(0.28, out);

  const mid = sheet(0.55);
  for (let k = 0; k < 12; k++) {
    const x = -700 + k * 262 + hash(k + 31) * 70;
    const w = 210 + hash(k + 17) * 60;
    const y = 610 + hash(k + 23) * 130;
    // Toit de tôle à un pan, cheminée ou réservoir, fenêtres allumées.
    if (k % 3 === 0) {
      mid.cut(l.mid, (g) => g.roundRect(x + 38, y - 112, 82, 82, 12));
      mid.cut(l.mid, poly(x + 48, y, x + 56, y - 34, x + 104, y - 34, x + 112, y), { shadow: 4 });
    } else mid.cut(l.mid, poly(x + 40, y, x + 40, y - 84, x + 74, y - 84, x + 74, y), { shadow: 6 });
    mid.cut(l.mid, poly(x, BOTTOM, x, y + 20, x - 14, y + 20, x + w * 0.5, y - 36, x + w + 14, y + 20, x + w, y + 20, x + w, BOTTOM));
    for (let q = 0; q < 6; q++) if (hash(k * 7 + q) > 0.42) mid.cut(q % 4 ? "#dba25a" : "#b07a64", (g) => g.roundRect(x + 30 + (q % 3) * 58, y + 56 + Math.floor(q / 3) * 74, 32, 42, 3), { shadow: 2, rim: "rgba(255,240,200,0.5)" });
  }
  // Fils à linge entre les toits.
  for (const [x0, y0, x1, y1] of [[-120, 640, 330, 590], [1260, 580, 1730, 650]] as const) {
    mid.g.strokeStyle = l.string;
    mid.g.lineWidth = 3;
    mid.g.beginPath();
    mid.g.moveTo(x0, y0);
    mid.g.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + 60, x1, y1);
    mid.g.stroke();
    ["#c9a0a8", "#e3b06a", "#8f7bb0", "#d8c3b0"].forEach((c, k) => {
      const t = 0.18 + k * 0.2;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t + 60 * 2 * t * (1 - t);
      mid.cut(c, k % 2 ? (g) => g.roundRect(x, y, 44, 56, 4) : poly(x, y, x + 58, y, x + 70, y + 24, x + 52, y + 28, x + 52, y + 62, x + 8, y + 62, x + 8, y + 28, x - 10, y + 24), { shadow: 5 });
    });
  }
  mid.finish(0.55, out);
}

// --- L'Usine : engrenages, cheminées, convoyeur ------------------------------------------------------

const gear = (cx: number, cy: number, r: number, teeth: number) => (g: G) => {
  for (let k = 0; k < teeth * 4; k++) {
    const a = (k / (teeth * 4)) * Math.PI * 2;
    const q = k % 4 < 2 ? r : r * 0.84;
    g.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q);
  }
  g.closePath();
  g.moveTo(cx + r * 0.3, cy);
  g.arc(cx, cy, r * 0.3, 0, Math.PI * 2, true);
};

function usine(l: Look, sheet: (scale: number) => Sheet, out: { sprite: Sprite; factor: number }[]): void {
  const far = sheet(0.4);
  for (let k = 0; k < 9; k++) {
    const x = -600 + k * 345;
    const h = 330 + hash(k + 2) * 210;
    far.cut(l.far, poly(x, BOTTOM, x + 14, h, x + 78, h, x + 92, BOTTOM));
    far.cut("rgba(238, 208, 160, 0.30)", (g) => {
      for (let q = 0; q < 4; q++) oval(g, x + 60 + q * 46, h - 34 - q * 42, 44 + q * 12, 30 + q * 7);
    }, { shadow: 0, rim: "rgba(0,0,0,0)" });
  }
  // Toits en dents de scie.
  far.cut(l.far, (g) => {
    g.moveTo(FRAME.x, BOTTOM);
    for (let x = FRAME.x; x < FRAME.x + FRAME.w; x += 180) {
      g.lineTo(x, 660);
      g.lineTo(x, 570);
      g.lineTo(x + 180, 660);
    }
    g.lineTo(FRAME.x + FRAME.w, BOTTOM);
    g.closePath();
  });
  far.finish(0.28, out);
  const mid = sheet(0.55);
  for (const [x, y, r, t] of [[60, 420, 150, 14], [296, 556, 96, 10], [1420, 360, 176, 16], [1190, 520, 104, 11], [800, 200, 88, 10]] as const) mid.cut(l.mid, gear(x, y, r, t));
  mid.cut(l.mid, skyline((x) => 740 + (Math.floor(x / 210) % 2 ? 0 : 36)));
  for (let k = 0; k < 11; k++) mid.cut(k % 3 ? "#d99b48" : "#a8604f", (g) => g.roundRect(-560 + k * 260, 800, 74, 44, 5), { shadow: 3, rim: "rgba(255,240,200,0.5)" });
  mid.finish(0.55, out);
}

// --- Le Volcan : montagnes empilées, rubans de lave --------------------------------------------------

function volcan(l: Look, sheet: (scale: number) => Sheet, out: { sprite: Sprite; factor: number }[]): void {
  const far = sheet(0.4);
  const cone = (x: number) => 230 + Math.abs(x - 800) ** 1.13 * 0.32 - (Math.abs(x - 800) < 120 ? (120 - Math.abs(x - 800)) * -0.38 : 0) + Math.sin(x * 0.021) * 13;
  far.cut("rgba(232, 150, 96, 0.55)", (g) => {
    for (let q = 0; q < 5; q++) oval(g, 800 + Math.sin(q * 1.9) * 60, 150 - q * 78, 92 + q * 26, 54 + q * 8);
  }, { shadow: 20, rim: "rgba(255,220,170,0.4)" });
  far.cut(l.far, skyline(cone, 10));
  for (const [s, w] of [[-1, 34], [0.35, 24], [1, 28]] as const)
    far.cut("#e07a3c", (g) => {
      const at = (t: number) => 800 + s * (60 + t * 330) + Math.sin(t * 9 + s) * 24;
      for (let t = 0; t <= 1.001; t += 0.05) g.lineTo(at(t) - w * (0.4 + t * 0.6), 262 + t * 520);
      for (let t = 1; t >= -0.001; t -= 0.05) g.lineTo(at(t) + w * (0.4 + t * 0.6), 262 + t * 520);
      g.closePath();
    }, { shadow: 6, rim: "rgba(255,226,150,0.6)" });
  far.finish(0.28, out);
  const mid = sheet(0.55);
  mid.cut(l.mid, skyline((x) => 610 + Math.sin(x * 0.0061 + 1) * 80 + Math.sin(x * 0.019) * 30));
  for (let k = 0; k < 9; k++) {
    const x = -520 + k * 330 + hash(k) * 80;
    const y = 640 + Math.sin(x * 0.0061 + 1) * 80;
    mid.cut(l.near, poly(x - 40, y + 90, x - 14, y - 70 - hash(k + 4) * 70, x + 6, y - 40, x + 24, y - 96 - hash(k + 8) * 40, x + 54, y + 90));
  }
  mid.finish(0.55, out);
}

// --- La Grande Roue : une fête foraine à la tombée de la nuit ------------------------------------------

function roue(l: Look, sheet: (scale: number) => Sheet, out: { sprite: Sprite; factor: number }[]): void {
  const far = sheet(0.4);
  for (let k = 0; k < 9; k++) {
    // Chapiteaux rayés, fanion au sommet.
    const x = -620 + k * 330 + hash(k) * 80;
    const w = 210 + hash(k + 5) * 90;
    const y = 520 + hash(k + 2) * 90;
    far.cut(l.far, poly(x, BOTTOM, x, y + 70, x - 18, y + 70, x + w / 2, y - 70, x + w + 18, y + 70, x + w, y + 70, x + w, BOTTOM));
    far.cut("rgba(236, 196, 150, 0.28)", (g) => {
      for (let q = 0; q < 3; q++) {
        g.moveTo(x + w / 2, y - 66);
        g.lineTo(x + w * (0.12 + q * 0.32), y + 70);
        g.lineTo(x + w * (0.26 + q * 0.32), y + 70);
        g.closePath();
      }
    }, { shadow: 0, rim: "rgba(0,0,0,0)" });
    far.cut("#d9824f", poly(x + w / 2, y - 70, x + w / 2, y - 112, x + w / 2 + 34, y - 98, x + w / 2 + 3, y - 86), { shadow: 3 });
  }
  far.finish(0.28, out);
  const mid = sheet(0.55);
  // Pieds de la roue, guirlandes d'ampoules.
  mid.cut(l.mid, poly(560, BOTTOM, 780, 462, 820, 462, 1040, BOTTOM, 990, BOTTOM, 800, 520, 610, BOTTOM));
  mid.cut(l.mid, skyline((x) => 780 + Math.sin(x * 0.011) * 22));
  for (const [x0, y0, x1, y1] of [[-300, 300, 420, 420], [1180, 420, 1900, 300]] as const) {
    mid.g.strokeStyle = l.string;
    mid.g.lineWidth = 3;
    mid.g.beginPath();
    mid.g.moveTo(x0, y0);
    mid.g.quadraticCurveTo((x0 + x1) / 2, Math.max(y0, y1) + 90, x1, y1);
    mid.g.stroke();
    for (let k = 1; k < 12; k++) {
      const t = k / 12;
      const cy = Math.max(y0, y1) + 90;
      mid.cut(k % 3 ? "#f0cf9a" : "#e0785a", (g) => oval(g, (1 - t) ** 2 * x0 + 2 * t * (1 - t) * ((x0 + x1) / 2) + t * t * x1, (1 - t) ** 2 * y0 + 2 * t * (1 - t) * cy + t * t * y1 + 11, 8, 10), { shadow: 10, rim: "rgba(255,246,214,0.8)" });
    }
  }
  mid.finish(0.55, out);
}

// --- La Cave : briques, tonneaux, bouteilles, une ampoule nue --------------------------------------------

function cave(l: Look, sheet: (scale: number) => Sheet, out: { sprite: Sprite; factor: number }[]): void {
  const far = sheet(0.4);
  far.cut(l.far, (g) => g.rect(FRAME.x, FRAME.y, FRAME.w, FRAME.h), { shadow: 0 });
  for (let row = 0; row < 26; row++)
    for (let k = 0; k < 19; k++) {
      if (hash(row * 31 + k) > 0.44) continue;
      const x = FRAME.x + k * 160 + (row % 2) * 80;
      far.cut(hash(row + k * 7) > 0.5 ? "#573a3d" : "#452c32", (g) => g.roundRect(x, FRAME.y + row * 72, 148, 60, 5), { shadow: 2, rim: "rgba(255,226,190,0.08)" });
    }
  far.finish(0.28, out);
  const mid = sheet(0.55);
  // Voûte, puis étagère à bouteilles et tonneaux couchés.
  mid.cut(l.mid, (g) => {
    g.rect(FRAME.x, FRAME.y, FRAME.w, FRAME.h);
    for (const cx of [-60, 800, 1660]) {
      g.moveTo(cx + 370, BOTTOM);
      g.lineTo(cx + 370, 330);
      g.arc(cx, 330, 370, 0, Math.PI, true);
      g.lineTo(cx - 370, BOTTOM);
      g.closePath();
    }
  });
  for (const [x, y, r] of [[560, 760, 74], [716, 760, 74], [638, 634, 74], [1040, 770, 64]] as const) {
    mid.cut("#6b4438", (g) => oval(g, x, y, r, r));
    mid.cut("#4a2d30", (g) => oval(g, x, y, r * 0.78, r * 0.78), { shadow: 3 });
    mid.cut("#8a5f48", (g) => oval(g, x, y, r * 0.13, r * 0.13), { shadow: 2 });
  }
  for (let k = 0; k < 9; k++) mid.cut(k % 3 ? "#a8604f" : "#c99a52", (g) => {
    const x = 1010 + k * 26;
    g.roundRect(x, 420, 17, 50, 4);
    g.rect(x + 5, 398, 7, 26);
  }, { shadow: 3 });
  mid.cut(l.near, (g) => g.rect(990, 470, 262, 12), { shadow: 6 });
  mid.cut("#f0cf9a", (g) => oval(g, 800, 118, 16, 21), { shadow: 90, rim: "rgba(255,250,235,0.9)" });
  mid.finish(0.62, out);
}

// --- Le Cirque : la toile rayée vue de l'intérieur, et des gradins pleins -----------------------------------

function cirque(l: Look, sheet: (scale: number) => Sheet, out: { sprite: Sprite; factor: number }[]): void {
  const far = sheet(0.4);
  for (let k = 0; k < 16; k += 1) {
    const x0 = FRAME.x + (k * FRAME.w) / 16;
    const x1 = FRAME.x + ((k + 1) * FRAME.w) / 16;
    far.cut(k % 2 ? "#8c3f4c" : "#6b2d44", poly(800, -330, x0, 560, x0, BOTTOM, x1, BOTTOM, x1, 560), { shadow: 5, rim: "rgba(255,226,190,0.1)" });
  }
  far.finish(0.28, out);
  const mid = sheet(0.55);
  for (let row = 0; row < 3; row++) {
    // Le public : des têtes découpées, rang après rang.
    const y = 610 + row * 78;
    for (let k = 0; k < 34; k++) {
      const x = -690 + k * 90 + (row % 2) * 45 + hash(k + row * 40) * 20;
      const r = 20 + hash(k * 3 + row) * 7;
      mid.cut(row === 1 ? l.mid : l.near, (g) => {
        oval(g, x, y - 34 - hash(k + row) * 10, r, r + 2);
        g.roundRect(x - 34, y - 14, 68, 90, 22);
      }, { shadow: 7 });
    }
  }
  for (const x of [180, 1420]) {
    mid.cut("#d9a24a", (g) => {
      for (let q = 0; q < 10; q++) {
        const a = -Math.PI / 2 + (q * Math.PI) / 5;
        const r = q % 2 ? 26 : 60;
        g.lineTo(x + Math.cos(a) * r, 190 + Math.sin(a) * r);
      }
      g.closePath();
    }, { shadow: 10 });
  }
  mid.finish(0.55, out);
}

const SCENES: Record<string, typeof toits> = { toits, usine, volcan, roue, cave, cirque };
/** Arènes dont les plateformes fines sont des planches suspendues, donc mobiles. */
const HUNG = new Set(["toits"]);

/** Scène de jeu : carton ondulé posé ou suspendu par des fils. Seul plan calé sur les collisions. */
function stage(a: ArenaDef, l: Look, s: Sheet): void {
  const g = s.g;
  const fixed = a.solids.filter((x) => !(x.thin && HUNG.has(a.id)));
  for (const r of fixed.filter((x) => x.thin)) {
    // Les plateformes fines pendent des cintres.
    g.strokeStyle = l.string;
    g.lineWidth = 2.5;
    for (const x of [r.x + 22, r.x + r.w - 22]) {
      g.beginPath();
      g.moveTo(x, FRAME.y);
      g.lineTo(x, r.y + 4);
      g.stroke();
    }
  }
  for (const r of fixed) {
    if (r.bounce) {
      trampoline(r, l, s);
      continue;
    }
    const deep = !r.thin && r.y > 600 && r.w > 100 ? 260 : 0;
    s.cut(l.board, (c) => c.roundRect(r.x, r.y, r.w, r.h + deep, r.thin ? 4 : 7), { shadow: 14 });
    // Tranche du carton : la cannelure.
    g.save();
    g.beginPath();
    g.roundRect(r.x, r.y, r.w, r.h + deep, r.thin ? 4 : 7);
    g.clip();
    g.strokeStyle = "rgba(50, 24, 30, 0.34)";
    g.lineWidth = 2;
    const y0 = r.y + (r.thin ? 9.5 : 26);
    const amp = r.thin ? 2.4 : 6;
    g.beginPath();
    for (let x = r.x; x <= r.x + r.w; x += 3) g.lineTo(x, y0 + Math.sin(x * (r.thin ? 0.6 : 0.36)) * amp);
    g.stroke();
    if (deep) {
      const shade = g.createLinearGradient(0, r.y + 40, 0, r.y + r.h + deep);
      shade.addColorStop(0, "rgba(40, 16, 34, 0)");
      shade.addColorStop(1, "rgba(40, 16, 34, 0.75)");
      g.fillStyle = shade;
      g.fillRect(r.x, r.y + 40, r.w, r.h + deep);
    }
    g.fillStyle = l.boardTop;
    g.fillRect(r.x, r.y, r.w, r.thin ? 5 : 11);
    g.fillStyle = "rgba(255, 240, 214, 0.5)";
    g.fillRect(r.x, r.y, r.w, 2);
    g.restore();
  }
}

function trampoline(r: Solid, l: Look, s: Sheet): void {
  for (const x of [r.x + 16, r.x + r.w - 34]) s.cut(l.near, (g) => g.rect(x, r.y + 8, 18, 220), { shadow: 6 });
  s.cut("#e0607e", (g) => g.roundRect(r.x, r.y - 2, r.w, 13, 6), { shadow: 12, rim: "rgba(255,240,220,0.55)" });
  // Les ressorts, entre la toile et le cadre.
  const g = s.g;
  g.strokeStyle = "rgba(245, 230, 210, 0.75)";
  g.lineWidth = 3;
  for (let x = r.x + 26; x < r.x + r.w - 16; x += 26) {
    g.beginPath();
    for (let q = 0; q < 6; q++) g.lineTo(x + (q % 2 ? 5 : -5), r.y + 14 + q * 5);
    g.stroke();
  }
}

/** Une planche à part (nacelle, plateforme suspendue), peinte une fois. */
function plank(w: number, l: Look, grain: HTMLCanvasElement): Sprite {
  const pad = 14;
  const c = document.createElement("canvas");
  c.width = w + pad * 2;
  c.height = 44;
  const g = c.getContext("2d")!;
  g.shadowColor = "rgba(20, 8, 24, 0.55)";
  g.shadowBlur = 12;
  g.shadowOffsetY = 4;
  g.fillStyle = l.board;
  g.beginPath();
  g.roundRect(pad, 10, w, 16, 4);
  g.fill();
  g.shadowColor = "transparent";
  g.save();
  g.clip();
  g.fillStyle = l.boardTop;
  g.fillRect(pad, 10, w, 5);
  g.fillStyle = "rgba(255, 240, 214, 0.5)";
  g.fillRect(pad, 10, w, 2);
  g.globalAlpha = 0.35;
  g.globalCompositeOperation = "soft-light";
  g.fillStyle = g.createPattern(grain, "repeat")!;
  g.fillRect(0, 0, c.width, c.height);
  g.restore();
  const sprite = new Sprite(Texture.from(c));
  sprite.pivot.set(c.width / 2, 10);
  return sprite;
}

/** Rideau et rampe : le cadre du petit théâtre, hors de la zone de jeu. */
function frontStage(l: Look, s: Sheet): void {
  for (const side of [-1, 1]) {
    const edge = side < 0 ? -330 : ARENA_W + 330;
    for (let k = 0; k < 5; k++) {
      const x = edge + side * (k * 74);
      s.cut(k % 2 ? "#6a2a40" : "#7c3249", (g) => {
        g.moveTo(x - side * 20, FRAME.y);
        g.bezierCurveTo(x - side * 46, 100, x + side * 26, 420, x - side * 8, BOTTOM);
        g.lineTo(x + side * 120, BOTTOM);
        g.lineTo(x + side * 120, FRAME.y);
        g.closePath();
      }, { shadow: 22 });
    }
  }
  s.cut(l.near, skyline((x) => 1010 + Math.sin(x * 0.012) * 18 + (Math.floor(x / 96) % 2) * 10), { shadow: 26 });
}

export class ArenaArt {
  readonly back = new Container();
  readonly front = new Container();
  private readonly layers: { sprite: Sprite; factor: number }[] = [];
  /** Planches mobiles, et les fils ou la roue qui les portent. */
  private readonly planks: { sprite: Sprite; solid: number }[] = [];
  private readonly rig = new Graphics();
  private readonly arena: ArenaDef;

  constructor(id: string) {
    const arena = ARENAS[id] ?? ARENAS.toits!;
    this.arena = arena;
    const look = LOOKS[id] ?? LOOKS.toits!;
    const grain = paperGrain();
    const sheet = (scale: number) => new Sheet(scale, grain);

    const sky = sheet(0.25);
    const fade = sky.g.createLinearGradient(0, -100, 0, 760);
    fade.addColorStop(0, look.sky[0]);
    fade.addColorStop(1, look.sky[1]);
    sky.g.fillStyle = fade;
    sky.g.fillRect(FRAME.x, FRAME.y, FRAME.w, FRAME.h);
    sky.finish(0, this.layers);
    (SCENES[id] ?? toits)(look, sheet, this.layers);
    const board = sheet(1);
    stage(arena, look, board);
    board.finish(1, this.layers);
    this.back.addChild(...this.layers.map((x) => x.sprite), this.rig);
    if (HUNG.has(arena.id)) arena.solids.forEach((s, i) => s.thin && this.planks.push({ sprite: plank(s.w, look, grain), solid: i }));
    for (let k = 0; k < (arena.wheel?.count ?? 0); k++) this.planks.push({ sprite: plank(arena.wheel!.w, look, grain), solid: arena.solids.length + k });
    for (const p of this.planks) this.back.addChild(p.sprite);
    this.update(envAt(arena, null, 0, 0), null, 0);

    const front = sheet(0.5);
    frontStage(look, front);
    const list: typeof this.layers = [];
    front.finish(1.12, list);
    this.layers.push(...list);
    this.front.addChild(...list.map((x) => x.sprite));
  }

  /** Place les planches comme la simulation à ce tick, avec leurs fils ou la roue. */
  update(env: Env, hz: Hazard | null, tick: number): void {
    if (!this.planks.length) return;
    const g = this.rig.clear();
    const { t, on } = hazardPhase(hz, tick);
    const wheel = this.arena.wheel;
    if (wheel) {
      g.circle(wheel.x, wheel.y + 4, wheel.r).stroke({ width: 13, color: 0x3a2549 }).circle(wheel.x, wheel.y + 4, wheel.r).stroke({ width: 5, color: 0x8a5a6a });
      for (const p of this.planks) {
        const s = env.solids[p.solid]!;
        g.moveTo(wheel.x, wheel.y + 4).lineTo(s.x + s.w / 2, s.y + 4).stroke({ width: 5, color: 0x6b4a63 });
        g.circle(s.x + s.w / 2, s.y + 4, 9).fill(0xe8b04a);
      }
      g.circle(wheel.x, wheel.y + 4, 26).fill(0x5a3a5a);
      for (const p of this.planks) {
        const s = env.solids[p.solid]!;
        p.sprite.position.set(s.x + s.w / 2, s.y);
      }
      return;
    }
    const loose = hz?.kind === Hz.Fil && t >= 0 ? fallingSolid(this.arena, hz) : -1;
    for (const p of this.planks) {
      const s = this.arena.solids[p.solid]!;
      let y = s.y;
      let tilt = 0;
      const shaking = p.solid === loose && !on;
      const fallen = p.solid === loose && on ? t - WARN : -1;
      if (shaking) tilt = Math.sin(t * 1.3) * 0.02 * (0.3 + t / WARN);
      if (fallen >= 0) {
        y += fallen * fallen * 0.42;
        tilt = Math.min(1.2, fallen * 0.05);
      }
      p.sprite.visible = y < ARENA_H + 400;
      p.sprite.position.set(s.x + s.w / 2, y);
      p.sprite.rotation = tilt;
      for (const side of [-1, 1]) {
        const x = s.x + s.w / 2 + side * (s.w / 2 - 22);
        // Le fil lâché pend et se balance.
        if (fallen >= 0) g.moveTo(x, FRAME.y).quadraticCurveTo(x, s.y - 260, x + Math.sin(tick / 9) * 26, s.y - 70);
        else g.moveTo(x, FRAME.y).lineTo(x, s.y + 4 + (shaking ? Math.sin(t * 1.3) * side * 2 : 0));
        g.stroke({ width: 2.5, color: shaking && Math.floor(t / 8) % 2 ? 0xe8b04a : 0x2b1a33 });
      }
    }
  }

  /** Décale chaque plan selon la caméra (centre de l'arène = repos). */
  parallax(camX: number, camY: number): void {
    const dx = camX - ARENA_W / 2;
    const dy = camY - ARENA_H / 2;
    for (const { sprite, factor } of this.layers) sprite.position.set(FRAME.x + dx * (1 - factor), FRAME.y + dy * (1 - factor) * 0.8);
  }

  destroy(): void {
    for (const { sprite } of this.layers) sprite.destroy({ texture: true, textureSource: true });
    for (const { sprite } of this.planks) sprite.destroy({ texture: true, textureSource: true });
    this.rig.destroy();
    this.layers.length = 0;
    this.back.destroy();
    this.front.destroy();
  }
}
