/* Pictogrammes de MonoFlop, dessinés à la main au trait plein (repère : carré de côté 2, centré). */

export type IconName = "hut" | "plane" | "wave" | "knot" | "stamp" | "siren" | "bars" | "palm";

type G = CanvasRenderingContext2D;

const poly = (g: G, pts: [number, number][]) => {
  g.beginPath();
  pts.forEach(([x, y]) => g.lineTo(x, y));
  g.closePath();
  g.fill();
};

const ICONS: Record<IconName, (g: G, back: string) => void> = {
  /** Case ronde : toit de paille haut, mur bas, porte. */
  hut: (g, back) => {
    g.beginPath();
    g.moveTo(0, -1);
    g.quadraticCurveTo(0.25, -0.1, 0.9, 0.28);
    g.lineTo(-0.9, 0.28);
    g.quadraticCurveTo(-0.25, -0.1, 0, -1);
    g.fill();
    g.fillRect(-0.62, 0.38, 1.24, 0.5);
    g.fillStyle = back;
    g.fillRect(-0.16, 0.46, 0.32, 0.42);
  },
  plane: (g) => {
    g.rotate(Math.PI / 4);
    g.beginPath();
    g.ellipse(0, 0, 0.17, 0.98, 0, 0, Math.PI * 2);
    g.fill();
    poly(g, [[0, -0.28], [0.98, 0.3], [0.98, 0.5], [0, 0.22], [-0.98, 0.5], [-0.98, 0.3]]);
    poly(g, [[0, 0.55], [0.42, 0.86], [0.42, 0.98], [0, 0.86], [-0.42, 0.98], [-0.42, 0.86]]);
  },
  /** La vie déferle : trois vagues qui s'enroulent. */
  wave: (g) => {
    g.lineWidth = 0.24;
    g.lineCap = "round";
    for (const y of [-0.55, 0.05, 0.65]) {
      g.beginPath();
      g.moveTo(-0.9, y + 0.16);
      g.bezierCurveTo(-0.5, y - 0.42, -0.25, y - 0.2, 0, y + 0.1);
      g.bezierCurveTo(0.25, y + 0.38, 0.5, y + 0.16, 0.9, y - 0.2);
      g.stroke();
    }
  },
  /** La coutume : une étoffe pliée, nouée d'un lien. */
  knot: (g, back) => {
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(s * 0.34, -0.66, 0.34, 0.19, s * -0.5, 0, Math.PI * 2);
      g.fill();
    }
    g.beginPath();
    g.roundRect(-0.9, -0.42, 1.8, 1.14, 0.2);
    g.fill();
    g.strokeStyle = back;
    g.lineWidth = 0.13;
    for (const y of [-0.1, 0.38]) {
      g.beginPath();
      g.moveTo(-0.9, y);
      g.lineTo(0.9, y);
      g.stroke();
    }
    g.fillStyle = back;
    g.fillRect(-0.15, -0.5, 0.3, 1.3);
  },
  /** L'administration : un tampon encreur. */
  stamp: (g) => {
    g.beginPath();
    g.arc(0, -0.62, 0.34, 0, Math.PI * 2);
    g.fill();
    poly(g, [[-0.16, -0.4], [0.16, -0.4], [0.26, 0.16], [-0.26, 0.16]]);
    g.beginPath();
    g.roundRect(-0.8, 0.12, 1.6, 0.42, 0.12);
    g.fill();
    g.fillRect(-0.8, 0.7, 1.6, 0.16);
  },
  siren: (g, back) => {
    g.beginPath();
    g.arc(0, 0.2, 0.52, Math.PI, 0);
    g.lineTo(0.52, 0.56);
    g.lineTo(-0.52, 0.56);
    g.fill();
    g.fillRect(-0.74, 0.62, 1.48, 0.24);
    g.lineWidth = 0.16;
    g.lineCap = "round";
    for (const a of [-2.5, -1.95, -1.19, -0.64]) {
      g.beginPath();
      g.moveTo(Math.cos(a) * 0.74, 0.2 + Math.sin(a) * 0.74);
      g.lineTo(Math.cos(a) * 1.05, 0.2 + Math.sin(a) * 1.05);
      g.stroke();
    }
    g.fillStyle = back;
    g.fillRect(-0.08, -0.05, 0.16, 0.42);
  },
  bars: (g) => {
    g.lineWidth = 0.18;
    g.strokeRect(-0.78, -0.78, 1.56, 1.56);
    for (const x of [-0.39, 0, 0.39]) g.fillRect(x - 0.08, -0.78, 0.16, 1.56);
  },
  palm: (g) => {
    g.lineWidth = 0.17;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(-0.1, 0.95);
    g.quadraticCurveTo(0.16, 0.3, 0.08, -0.34);
    g.stroke();
    for (const [dx, dy, bend] of [[-0.95, 0.1, -0.75], [-0.75, -0.5, -0.95], [0.1, -0.98, -0.9], [0.95, -0.42, -0.95], [1, 0.18, -0.7]] as const) {
      g.beginPath();
      g.moveTo(0.08, -0.36);
      g.quadraticCurveTo(dx * 0.55, bend, dx, dy);
      g.quadraticCurveTo(dx * 0.5, bend + 0.42, 0.08, -0.36);
      g.fill();
    }
    g.beginPath();
    g.arc(-0.08, -0.2, 0.13, 0, Math.PI * 2);
    g.arc(0.2, -0.17, 0.13, 0, Math.PI * 2);
    g.fill();
  },
};

export function drawIcon(g: G, name: IconName, x: number, y: number, r: number, ink: string, back: string): void {
  g.save();
  g.translate(x, y);
  g.scale(r, r);
  g.fillStyle = ink;
  g.strokeStyle = ink;
  ICONS[name](g, back);
  g.restore();
}
