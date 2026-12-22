/*
 * Un signe par joueur, en plus de sa couleur : le même sur ses terrains et à côté de son nom. Tracé
 * dans un carré de côté 2, centré.
 */
type P = [number, number];
const poly = (n: number, r: (k: number) => number, turn: number): P[] => Array.from({ length: n }, (_, k) => [Math.cos((k / n) * Math.PI * 2 + turn) * r(k), Math.sin((k / n) * Math.PI * 2 + turn) * r(k)]);
const UP = -Math.PI / 2;

export const EMBLEMS: readonly { name: string; points: P[] }[] = [
  { name: "rond", points: poly(28, () => 0.86, 0) },
  { name: "triangle", points: poly(3, () => 1.08, UP).map(([x, y]) => [x, y + 0.2]) },
  { name: "carré", points: [[-0.76, -0.76], [0.76, -0.76], [0.76, 0.76], [-0.76, 0.76]] },
  { name: "étoile", points: poly(10, (k) => (k % 2 ? 0.46 : 1.08), UP) },
  { name: "croix", points: [[-0.32, -0.95], [0.32, -0.95], [0.32, -0.32], [0.95, -0.32], [0.95, 0.32], [0.32, 0.32], [0.32, 0.95], [-0.32, 0.95], [-0.32, 0.32], [-0.95, 0.32], [-0.95, -0.32], [-0.32, -0.32]] },
  { name: "losange", points: [[0, -1.08], [0.74, 0], [0, 1.08], [-0.74, 0]] },
];

/** Le signe du joueur de rang `k`, sur un rond à sa couleur : pour l'interface. */
export function emblemBadge(color: number, k: number): SVGSVGElement {
  const make = (name: string, attrs: Record<string, string>) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, v] of Object.entries(attrs)) el.setAttribute(key, v);
    return el;
  };
  const e = EMBLEMS[k % EMBLEMS.length]!;
  const svg = make("svg", { viewBox: "-1.7 -1.7 3.4 3.4", class: "emblem", role: "img", "aria-label": `Signe : ${e.name}` }) as SVGSVGElement;
  svg.append(make("circle", { r: "1.7", fill: `#${color.toString(16).padStart(6, "0")}` }), make("polygon", { points: e.points.map((p) => p.join(",")).join(" "), fill: "#2a1b2c" }));
  return svg;
}
