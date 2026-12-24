/*
 * Un petit dessin par région, au trait, et la flèche faîtière pour les tribus : on reconnaît un titre avant de le lire.
 * Tracés dans un carré de 100, à la couleur du texte qui les porte.
 */

const REGION_MOTIFS = [
  // La Brousse : le chapeau du stockman.
  "M8 66c14 12 70 12 84 0M24 62c0-28 8-38 16-38 5 0 6 5 10 5s5-5 10-5c8 0 16 10 16 38M25 52c16 6 34 6 50 0",
  // VKP : le massif, taillé par la mine.
  "M6 80L38 30l12 14 10-18 34 54ZM28 46h20M52 42h16M22 58h34M62 54h16",
  // Les Îles : le cocotier.
  "M46 88c2-22 4-36 10-52M56 36c-8-14-24-14-34-4 14-2 24 0 34 4ZM56 36c2-16 16-22 30-18-12 4-20 10-30 18ZM56 36c14-4 26 4 28 18-8-10-16-14-28-18ZM56 36c-14 2-22 12-22 24 6-10 12-18 22-24ZM24 88h52",
  // Le Grand Sud : le pin colonnaire.
  "M50 8v82M50 14l-6 8M50 14l6 8M50 24l-10 10M50 24l10 10M50 36l-14 11M50 36l14 11M50 49l-17 12M50 49l17 12M50 62l-20 12M50 62l20 12M34 90h32",
  // Grand Nouméa : la cathédrale et ses deux tours.
  "M14 88h72M22 88V36l10-16 10 16v52M58 88V36l10-16 10 16v52M42 52l8-10 8 10M46 88V70a4 4 0 0 1 8 0v18M32 20V10M68 20V10",
  // Le Lagon : le poisson.
  "M10 50c14-24 44-26 60-4l20-18v44L70 54c-16 22-46 20-60-4ZM30 46h1M48 36c8 9 8 19 0 28",
  // Les Baies : la voile au soleil couchant.
  "M48 12v56M48 14c20 12 30 30 32 50H48M42 24c-12 10-20 24-22 40h22M14 70h72l-10 12H24ZM8 92c8-6 14-6 22 0s14 6 22 0 14-6 22 0 12 4 18 0",
];
// La flèche faîtière de la grande case.
const TRIBE_MOTIF = "M50 4v92M50 16a7 7 0 1 0 0-.1M50 34c-14 0-18 8-18 14 10 0 14-4 18-8 4 4 8 8 18 8 0-6-4-14-18-14ZM38 62h24M42 72h16M34 96h32";

/** region : indice de la région, ou undefined pour une tribu. */
export function motif(region: number | undefined): SVGSVGElement {
  const make = (name: string, attrs: Record<string, string>) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  const svg = make("svg", { viewBox: "0 0 100 100", class: "deed-motif", "aria-hidden": "true" }) as SVGSVGElement;
  svg.append(make("path", { d: region === undefined ? TRIBE_MOTIF : REGION_MOTIFS[region]! }));
  return svg;
}
