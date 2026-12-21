import { Container, Sprite, Texture } from "pixi.js";
import { ARENAS, ARENA_H, ARENA_W, type ArenaDef } from "@tripot/shared";

/*
 * Décors de TheStick : un théâtre de papier. Chaque plan est découpé, texturé et ombré une seule
 * fois dans un canvas, puis glisse plus ou moins vite que la scène (parallaxe). Rien n'est redessiné
 * en jeu. Le fond reste sourd et peu contrasté : les bonshommes, cernés d'encre, passent devant.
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

const SCENES: Record<string, typeof toits> = { toits, usine, volcan };

/** Scène de jeu : carton ondulé posé ou suspendu par des fils. Seul plan calé sur les collisions. */
function stage(a: ArenaDef, l: Look, s: Sheet): void {
  const g = s.g;
  for (const r of a.solids.filter((x) => x.thin)) {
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
  for (const r of a.solids) {
    const deep = !r.thin && r.y > 600 ? 260 : 0;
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

  constructor(id: string) {
    const arena = ARENAS[id] ?? ARENAS.toits!;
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
    this.back.addChild(...this.layers.map((x) => x.sprite));

    const front = sheet(0.5);
    frontStage(look, front);
    const list: typeof this.layers = [];
    front.finish(1.12, list);
    this.layers.push(...list);
    this.front.addChild(...list.map((x) => x.sprite));
  }

  /** Décale chaque plan selon la caméra (centre de l'arène = repos). */
  parallax(camX: number, camY: number): void {
    const dx = camX - ARENA_W / 2;
    const dy = camY - ARENA_H / 2;
    for (const { sprite, factor } of this.layers) sprite.position.set(FRAME.x + dx * (1 - factor), FRAME.y + dy * (1 - factor) * 0.8);
  }

  destroy(): void {
    for (const { sprite } of this.layers) sprite.destroy({ texture: true, textureSource: true });
    this.layers.length = 0;
    this.back.destroy();
    this.front.destroy();
  }
}
