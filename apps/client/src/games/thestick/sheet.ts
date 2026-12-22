import { Sprite, Texture } from "pixi.js";
import { ARENA_H, ARENA_W } from "@tripot/shared";

/*
 * Un théâtre de papier : chaque plan est découpé, texturé et ombré une seule fois dans un canvas, puis
 * glisse plus ou moins vite que la scène. Une feuille ne couvre que la zone qu'elle peint : une texture
 * vide coûte autant de mémoire et de remplissage qu'une pleine.
 */

export type G = CanvasRenderingContext2D;

export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Cadre du décor en unités du monde (déborde de l'arène pour couvrir les dézooms). */
export const FRAME: Region = { x: -700, y: -520, w: ARENA_W + 1400, h: ARENA_H + 1000 };
export const BOTTOM = FRAME.y + FRAME.h;

export interface Look {
  sky: string[];
  far: string;
  mid: string;
  near: string;
  board: string;
  boardTop: string;
  string: string;
}

export interface Layer {
  sheet: Sheet;
  /** 0 : collé à la caméra (ciel), 1 : avec la scène, au-delà : devant. */
  factor: number;
  /** Défilement propre (px par tick) : le paysage vu d'un train. */
  scroll: number;
}
export type NewSheet = (scale: number, region?: Partial<Region>) => Sheet;

export function hash(n: number): number {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

/** Grain de papier : fibres et mouchetis, en gris neutre, posé en « lumière douce ». */
export function paperGrain(): HTMLCanvasElement {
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
export class Sheet {
  readonly canvas = document.createElement("canvas");
  readonly g: G;
  readonly region: Region;

  constructor(
    readonly scale: number,
    private readonly grain: HTMLCanvasElement,
    region: Partial<Region> = {},
  ) {
    const x = region.x ?? FRAME.x;
    const y = region.y ?? FRAME.y;
    this.region = { x, y, w: region.w ?? FRAME.x + FRAME.w - x, h: region.h ?? BOTTOM - y };
    this.canvas.width = Math.round(this.region.w * scale);
    this.canvas.height = Math.round(this.region.h * scale);
    this.g = this.canvas.getContext("2d")!;
    this.g.scale(scale, scale);
    this.g.translate(-x, -y);
  }

  cut(color: string | CanvasGradient, path: (g: G) => void, o: { shadow?: number; rim?: string } = {}): this {
    const g = this.g;
    g.save();
    g.beginPath();
    path(g);
    if (o.shadow !== 0) {
      g.shadowColor = "rgba(20, 8, 24, 0.55)";
      g.shadowBlur = (o.shadow ?? 16) * this.scale * 1.6;
      g.shadowOffsetX = 5 * this.scale;
      g.shadowOffsetY = -7 * this.scale;
    }
    g.fillStyle = color;
    g.fill();
    g.shadowColor = "transparent";
    if (o.rim !== "") {
      g.clip();
      g.lineWidth = 5;
      g.strokeStyle = o.rim ?? "rgba(255, 226, 190, 0.20)";
      g.stroke();
    }
    g.restore();
    return this;
  }

  /** Lueur peinte : une lampe, une fenêtre, un soleil. */
  glow(x: number, y: number, r: number, color: string, strength = 0.6): this {
    const g = this.g;
    const light = g.createRadialGradient(x, y, 0, x, y, r);
    light.addColorStop(0, color);
    light.addColorStop(1, `${color.slice(0, 7)}00`);
    g.save();
    g.globalAlpha = strength;
    g.globalCompositeOperation = "lighter";
    g.fillStyle = light;
    g.fillRect(x - r, y - r, r * 2, r * 2);
    g.restore();
    return this;
  }

  line(color: string, width: number, path: (g: G) => void): this {
    const g = this.g;
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineCap = "round";
    g.beginPath();
    path(g);
    g.stroke();
    return this;
  }

  finish(factor: number, out: Layer[], scroll = 0): void {
    const g = this.g;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    // « source-atop » garderait le grain dans la feuille, mais pas en lumière douce : on repasse par une copie découpée.
    const copy = document.createElement("canvas");
    copy.width = this.canvas.width;
    copy.height = this.canvas.height;
    copy.getContext("2d")!.drawImage(this.canvas, 0, 0);
    g.globalAlpha = 0.5;
    g.globalCompositeOperation = "soft-light";
    g.fillStyle = g.createPattern(this.grain, "repeat")!;
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "destination-in";
    g.drawImage(copy, 0, 0);
    g.restore();
    copy.width = copy.height = 0;
    out.push({ sheet: this, factor, scroll });
  }

  sprite(): Sprite {
    const s = new Sprite(Texture.from(this.canvas));
    s.position.set(this.region.x, this.region.y);
    s.scale.set(1 / this.scale);
    return s;
  }
}

export const poly = (...pts: number[]) => (g: G) => {
  for (let i = 0; i < pts.length; i += 2) g.lineTo(pts[i]!, pts[i + 1]!);
  g.closePath();
};
/** Ovale détaché du tracé précédent (sinon le canvas les relie d'un trait). */
export const oval = (g: G, x: number, y: number, rx: number, ry: number): void => {
  g.moveTo(x + rx, y);
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
};

/** Ligne d'horizon découpée : `top(x)` donne la hauteur, bords compris. */
export const skyline = (top: (x: number) => number, step = 14) => (g: G) => {
  g.moveTo(FRAME.x, BOTTOM);
  for (let x = FRAME.x; x <= FRAME.x + FRAME.w + step; x += step) g.lineTo(x, top(x));
  g.lineTo(FRAME.x + FRAME.w, BOTTOM);
  g.closePath();
};
