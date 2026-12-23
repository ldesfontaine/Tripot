import * as THREE from "three";
import { DAYS, GAME_TITLES, WEEKDAYS, type Day, type JourDePaie } from "@tripot/shared";
import { canvasTexture, makeCanvas } from "../../common/three/textures.js";
import { box } from "../../common/three/shapes.js";
import { TILE } from "./layout.js";

/* Les jours : de petits cartons imprimés, un aplat et un pictogramme par type de journée. */

type DayKind = JourDePaie.DayKind;

const COLS = 6;
const W = 340;
const H = Math.round((W * TILE.h) / TILE.w);

const INK = "#2a1b2c";
const CREAM = "#fdf4e3";

const LOOK: Record<DayKind, [base: string, ink: string]> = {
  start: ["#4b3357", CREAM],
  courrier: ["#c6cbee", INK],
  affaire: ["#f0c465", INK],
  acheteur: ["#eadbb8", INK],
  loterie: ["#f08a4b", INK],
  dimanche: ["#f7efe0", INK],
  nouvelle: ["#b999c7", INK],
  concours: ["#7486dc", CREAM],
  sortie: ["#d98ca0", INK],
  anniversaire: ["#b8408a", CREAM],
  bricolage: ["#f08a4b", INK],
  shopping: ["#d98ca0", INK],
  heure: ["#39406e", CREAM],
  caisse: ["#f08a4b", INK],
  paie: ["#d6532c", CREAM],
};

type G = CanvasRenderingContext2D;
const line = (g: G, w: number, ...pts: [number, number][]) => {
  g.lineWidth = w;
  g.beginPath();
  pts.forEach(([x, y]) => g.lineTo(x, y));
  g.stroke();
};
const disc = (g: G, x: number, y: number, r: number) => {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
};
const slabShape = (g: G, x: number, y: number, w: number, h: number, r: number) => {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
};

/** Pictogrammes (repère centré, rayon 1). `back` : couleur du fond, pour évider. */
const ICONS: Partial<Record<DayKind, (g: G, back: string, day: Day) => void>> = {
  courrier: (g, back, day) => {
    for (let k = (day.letters ?? 1) - 1; k >= 0; k--) {
      g.save();
      g.translate(k * 0.3, k * -0.34);
      g.fillStyle = k ? back : g.strokeStyle;
      slabShape(g, -0.95, -0.5, 1.7, 1.15, 0.12);
      if (k) {
        g.lineWidth = 0.13;
        g.stroke();
      } else {
        g.strokeStyle = back;
        line(g, 0.13, [-0.85, -0.38], [-0.1, 0.18], [0.65, -0.38]);
      }
      g.restore();
    }
  },
  affaire: (g, back) => {
    g.save();
    g.rotate(-0.35);
    g.beginPath();
    g.moveTo(-0.95, 0);
    g.lineTo(-0.4, -0.55);
    g.lineTo(0.95, -0.55);
    g.lineTo(0.95, 0.55);
    g.lineTo(-0.4, 0.55);
    g.closePath();
    g.fill();
    g.fillStyle = back;
    disc(g, -0.38, 0, 0.15);
    g.fillRect(0.02, -0.22, 0.66, 0.12);
    g.fillRect(0.02, 0.08, 0.44, 0.12);
    g.restore();
  },
  acheteur: (g, back) => {
    slabShape(g, -0.85, -0.8, 1.7, 1.35, 0.14);
    g.beginPath();
    g.moveTo(-0.4, 0.5);
    g.lineTo(-0.5, 0.98);
    g.lineTo(0.05, 0.5);
    g.fill();
    g.fillStyle = back;
    for (const y of [-0.5, -0.2, 0.1]) g.fillRect(-0.55, y, y === 0.1 ? 0.7 : 1.1, 0.13);
  },
  loterie: (g, back) => {
    g.save();
    g.rotate(-0.2);
    slabShape(g, -0.98, -0.55, 1.96, 1.1, 0.12);
    g.fillStyle = back;
    disc(g, -0.98, 0, 0.2);
    disc(g, 0.98, 0, 0.2);
    for (const x of [-0.42, 0, 0.42]) disc(g, x, 0, 0.15);
    g.restore();
  },
  dimanche: (g) => {
    // Un hamac entre deux clous.
    disc(g, -0.9, -0.5, 0.1);
    disc(g, 0.9, -0.5, 0.1);
    g.beginPath();
    g.moveTo(-0.9, -0.5);
    g.quadraticCurveTo(0, 1.15, 0.9, -0.5);
    g.quadraticCurveTo(0, 0.45, -0.9, -0.5);
    g.fill();
    disc(g, -0.42, -0.12, 0.2);
  },
  nouvelle: (g, back) => {
    // Un journal plié.
    slabShape(g, -0.85, -0.75, 1.5, 1.5, 0.12);
    slabShape(g, 0.45, -0.35, 0.45, 1.1, 0.12);
    g.fillStyle = back;
    g.fillRect(-0.65, -0.52, 1.1, 0.26);
    for (const y of [-0.08, 0.16, 0.4]) g.fillRect(-0.65, y, y === 0.4 ? 0.7 : 1.1, 0.11);
  },
  concours: (g, back) => {
    // Une médaille et ses rubans.
    g.beginPath();
    g.moveTo(-0.5, 0.1);
    g.lineTo(-0.62, 0.98);
    g.lineTo(0, 0.6);
    g.lineTo(0.62, 0.98);
    g.lineTo(0.5, 0.1);
    g.fill();
    disc(g, 0, -0.25, 0.68);
    g.fillStyle = back;
    disc(g, 0, -0.25, 0.46);
    g.fillStyle = g.strokeStyle;
    g.fillRect(-0.09, -0.55, 0.18, 0.6);
  },
  sortie: (g) => {
    // Trois ballons.
    g.lineWidth = 0.07;
    for (const [x, y] of [[-0.5, -0.3], [0.5, -0.35], [0, -0.6]] as const) {
      disc(g, x, y, 0.36);
      line(g, 0.07, [x, y + 0.3], [0, 0.95]);
    }
  },
  anniversaire: (g, back) => {
    slabShape(g, -0.85, 0, 1.7, 0.85, 0.12);
    for (const x of [-0.45, 0, 0.45]) {
      g.fillRect(x - 0.06, -0.5, 0.12, 0.52);
      disc(g, x, -0.7, 0.12);
    }
    g.strokeStyle = back;
    line(g, 0.12, [-0.85, 0.3], [-0.5, 0.45], [-0.15, 0.3], [0.2, 0.45], [0.55, 0.3], [0.85, 0.42]);
  },
  bricolage: (g) => {
    // Un marteau.
    g.save();
    g.rotate(0.7);
    slabShape(g, -0.62, -0.95, 1.24, 0.5, 0.1);
    g.fillRect(-0.13, -0.6, 0.26, 1.6);
    g.restore();
  },
  shopping: (g, back) => {
    // Un sac et ses anses.
    slabShape(g, -0.72, -0.35, 1.44, 1.25, 0.12);
    g.lineWidth = 0.15;
    g.beginPath();
    g.arc(0, -0.35, 0.4, Math.PI, 0);
    g.stroke();
    g.fillStyle = back;
    disc(g, -0.32, -0.08, 0.1);
    disc(g, 0.32, -0.08, 0.1);
  },
  heure: (g, back) => {
    // Une horloge, et sa flèche qui revient en arrière.
    disc(g, 0.05, 0.08, 0.72);
    g.strokeStyle = back;
    g.lineCap = "round";
    line(g, 0.15, [0.05, -0.32], [0.05, 0.1], [0.34, 0.28]);
    g.strokeStyle = g.fillStyle;
    g.lineWidth = 0.15;
    g.beginPath();
    g.arc(0.05, 0.08, 0.95, -Math.PI * 0.35, -Math.PI * 0.85, true);
    g.stroke();
    g.beginPath();
    g.moveTo(-1.08, -0.2);
    g.lineTo(-0.98, -0.72);
    g.lineTo(-0.52, -0.42);
    g.fill();
  },
  caisse: (g, back) => {
    // Une urne, et le billet qu'on y glisse.
    g.save();
    g.rotate(0.1);
    slabShape(g, -0.36, -0.98, 0.72, 0.8, 0.06);
    g.fillStyle = back;
    g.fillRect(-0.2, -0.78, 0.4, 0.11);
    g.restore();
    slabShape(g, -0.85, -0.25, 1.7, 1.15, 0.12);
    g.fillStyle = back;
    g.fillRect(-0.5, -0.1, 1.0, 0.13);
    disc(g, 0, 0.45, 0.2);
  },
  paie: (g, back) => {
    slabShape(g, -1.0, -0.5, 1.7, 1.0, 0.14);
    g.strokeStyle = back;
    g.lineWidth = 0.1;
    g.beginPath();
    g.roundRect(-0.72, -0.24, 1.7, 1.0, 0.14);
    g.fill();
    g.stroke();
    g.fillStyle = back;
    disc(g, 0.13, 0.26, 0.24);
  },
};

/** Pictogramme d'un type de journée, dans la couleur de trait courante. */
export const dayIcon = (g: G, kind: DayKind, back: string): void => ICONS[kind]?.(g, back, DAYS[1]!);

function wrap(g: G, text: string, max: number): string[] {
  const out: string[] = [];
  for (const w of text.split(" ")) {
    const cur = out.at(-1);
    if (cur !== undefined && g.measureText(`${cur} ${w}`).width <= max) out[out.length - 1] = `${cur} ${w}`;
    else out.push(w);
  }
  return out;
}

function paintDay(g: G, day: Day, x: number, y: number): void {
  const [base, ink] = LOOK[day.kind];
  g.save();
  g.beginPath();
  g.rect(x, y, W, H);
  g.clip();
  g.fillStyle = base;
  g.fillRect(x, y, W, H);
  g.fillStyle = g.strokeStyle = ink;
  g.textBaseline = "alphabetic";
  if (day.d > 0) {
    g.font = "800 104px 'Bricolage Grotesque Variable', sans-serif";
    g.fillText(String(day.d), x + 20, y + 96);
  }
  const icon = ICONS[day.kind];
  if (icon) {
    g.save();
    g.translate(x + W - 66, y + 62);
    g.scale(40, 40);
    icon(g, base, day);
    g.restore();
  }
  let size = 42;
  let text: string[];
  do {
    g.font = `700 ${size}px 'DM Sans Variable', sans-serif`;
    text = wrap(g, day.name, W - 40);
    size -= 2;
  } while (size > 28 && (text.length > 2 || text.some((l) => g.measureText(l).width > W - 40)));
  text.forEach((l, k) => g.fillText(l, x + 20, y + H - 22 - (text.length - 1 - k) * (size + 3)));
  g.restore();
}

export function dayAtlas(anisotropy: number): THREE.CanvasTexture {
  const [c, g] = makeCanvas(COLS * W, Math.ceil(DAYS.length / COLS) * H);
  for (const day of DAYS) paintDay(g, day, (day.d % COLS) * W, Math.floor(day.d / COLS) * H);
  const t = canvasTexture(c);
  t.anisotropy = anisotropy;
  return t;
}

/** Carton d'un jour, coordonnées de texture dans l'atlas (les flancs prennent la couleur du bord). */
export function dayGeometry(d: number): THREE.BufferGeometry {
  const g = box(TILE.w, TILE.top, TILE.h, 0.035);
  const rows = Math.ceil(DAYS.length / COLS);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const u = 0.004 + 0.992 * (pos.getX(i) / TILE.w + 0.5);
    const v = 0.004 + 0.992 * (pos.getZ(i) / TILE.h + 0.5);
    uv.setXY(i, ((d % COLS) + u) / COLS, 1 - (Math.floor(d / COLS) + v) / rows);
  }
  g.translate(0, TILE.top / 2, 0);
  return g;
}

/** Bandeau du titre : seule texture redessinée en jeu, une fois par mois. */
export class TitleBand {
  private readonly canvas: HTMLCanvasElement;
  private readonly g: G;
  readonly texture: THREE.CanvasTexture;
  private shown = "";

  constructor(anisotropy: number) {
    [this.canvas, this.g] = makeCanvas(1024, 282);
    this.texture = canvasTexture(this.canvas, true, true);
    this.texture.anisotropy = anisotropy;
  }

  draw(month: number, months: number): void {
    const key = `${month}/${months}`;
    if (key === this.shown) return;
    this.shown = key;
    const g = this.g;
    g.clearRect(0, 0, 1024, 282);
    g.fillStyle = INK;
    g.textBaseline = "alphabetic";
    g.font = "800 158px 'Bricolage Grotesque Variable', sans-serif";
    g.fillText(GAME_TITLES["jour-de-paie"], 14, 146, 990);
    g.fillStyle = "#a5401f";
    g.font = "600 74px 'DM Sans Variable', sans-serif";
    g.fillText(months > 1 ? `Mois ${month} sur ${months}` : "Un seul mois", 20, 244);
    this.texture.needsUpdate = true;
  }
}

/** Papier du bloc : lignes de bloc-notes en bas, jours de la semaine au-dessus des colonnes. */
export function padTexture(pad: { w: number; h: number }, head: number, cell: { w: number; h: number }): THREE.CanvasTexture {
  const S = 1536 / pad.w;
  const [c, g] = makeCanvas(1536, Math.round(pad.h * S));
  g.fillStyle = "#efe2c8";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#5a4354";
  g.font = "700 30px 'DM Sans Variable', sans-serif";
  g.textAlign = "center";
  WEEKDAYS.forEach((w, k) => g.fillText(w, (0.25 + (k + 0.5) * cell.w) * S, (head - 0.06) * S));
  // Coin libre : le bloc-notes, piste du dé.
  const x = (0.25 + 3 * cell.w) * S;
  const y = (head + 4 * cell.h) * S;
  g.strokeStyle = "rgba(90, 80, 160, 0.28)";
  g.lineWidth = 2;
  for (let k = 1; k < 7; k++) {
    g.beginPath();
    g.moveTo(x + 14, y + k * cell.h * S * 0.145);
    g.lineTo(x + 4 * cell.w * S - 8, y + k * cell.h * S * 0.145);
    g.stroke();
  }
  return canvasTexture(c);
}
