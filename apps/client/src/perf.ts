/*
 * Mesures de rendu, communes aux trois jeux. Chaque moteur déclare ses images (temps CPU, appels de
 * dessin, triangles) ; le panneau « perf » (touche F2) et le test d'endurance lisent le même relevé.
 */

export interface FrameCost {
  calls: number;
  triangles: number;
  /** Objets vivants sur la carte graphique. */
  geometries: number;
  textures: number;
  /** Cran de qualité en cours, s'il y en a un. */
  level?: string;
  /** Le lieu a-t-il fini d'arriver ? Modèles, grande salle et reflets : avant, compter des triangles ne dit rien. */
  whole?: boolean;
  /** Temps de la carte graphique par image (ms), 0 si le navigateur ne le dit pas. */
  gpu?: number;
  /** Pixels calculés par image. */
  pixels?: number;
  /** Part de la finesse de l'écran, en longueur : 1, un pixel calculé pour un pixel de la dalle. */
  scale?: number;
  /** Le cran a été choisi par la qualité automatique. */
  auto?: boolean;
  /** Plafond du moment, et sa raison. */
  limit?: number;
  why?: string;
}

export interface PerfSample extends FrameCost {
  /** Qui dessine en ce moment (vide : aucun canvas). */
  source: string;
  fps: number;
  /** Temps CPU moyen et maximal par image (ms). */
  cpu: number;
  cpuMax: number;
  /** Images vraiment dessinées : depuis que ce jeu dessine, et par seconde sur les deux dernières. Zéro au repos, là où `fps` garde la dernière mesure. */
  drawn: number;
  rate: number;
  /** Depuis quand ce jeu dessine (ms). */
  since: number;
}

const WINDOW = 256;
const LATELY = 2000;
const cpu = new Float32Array(WINDOW);
const at = new Float64Array(WINDOW);
let count = 0;
let source = "";
let began = 0;
let last: FrameCost = { calls: 0, triangles: 0, geometries: 0, textures: 0 };

/** À appeler à la fin de chaque image dessinée. */
export function reportFrame(from: string, startedAt: number, cost: FrameCost): void {
  if (from !== source) {
    source = from;
    count = 0;
    began = startedAt;
  }
  const now = performance.now();
  cpu[count % WINDOW] = now - startedAt;
  at[count % WINDOW] = now;
  count++;
  last = cost;
}

/** Le canvas a disparu : plus rien à mesurer. */
export function stopReporting(from: string): void {
  if (from === source) {
    source = "";
    count = 0;
  }
}

export function readPerf(): PerfSample {
  const n = Math.min(count, WINDOW);
  let sum = 0;
  let max = 0;
  for (let i = 0; i < n; i++) {
    sum += cpu[i]!;
    max = Math.max(max, cpu[i]!);
  }
  const newest = n ? at[(count - 1) % WINDOW]! : 0;
  const oldest = n ? at[count > WINDOW ? count % WINDOW : 0]! : 0;
  const fps = n > 1 && newest > oldest ? ((n - 1) * 1000) / (newest - oldest) : 0;
  const now = performance.now();
  let lately = 0;
  for (let i = 0; i < n; i++) if (now - at[i]! < LATELY) lately++;
  return { ...last, source, fps, cpu: n ? sum / n : 0, cpuMax: max, drawn: count, rate: (lately * 1000) / Math.max(1, Math.min(LATELY, now - began)), since: source ? now - began : 0 };
}
