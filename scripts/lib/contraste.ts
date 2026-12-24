/*
 * Ce que le joueur voit : la couleur d'un bonhomme de TheStick contre le décor réellement dessiné derrière lui. Le lieu est peint
 * sans navigateur (mêmes triangles, même vignettage que la carte graphique), puis lu à chaque place où un bonhomme peut se trouver.
 */
import { Brush } from "../../apps/client/src/games/thestick/brush.ts";
import { HOURS, seeded } from "../../apps/client/src/games/thestick/dress.ts";
import { backdrop, foreground, stage, toneFor, viewOf } from "../../apps/client/src/games/thestick/flat.ts";
import { ARENA_IDS, FAMILIES, arenaOf, clocked, envAt, terrainId } from "../../packages/shared/src/index.ts";
import { Raster } from "./raster.ts";

type Matrix = readonly (readonly [number, number, number])[];
export const EYES: Record<string, Matrix> = {
  normale: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  deutéranopie: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
};

const LINEAR = Float64Array.from({ length: 256 }, (_, v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
/** OKLab, clarté puis teinte, vu par cet œil. */
function lab(r8: number, g8: number, b8: number, m: Matrix): [number, number, number] {
  const [lr, lg, lb] = [LINEAR[r8]!, LINEAR[g8]!, LINEAR[b8]!];
  const [r, g, b] = m.map((row) => Math.min(1, Math.max(0, row[0] * lr + row[1] * lg + row[2] * lb))) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * mm - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * mm + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * mm - 0.808675766 * s];
}

/** L'image mesurée : petite, les à-plats n'ont pas besoin de plus. La fenêtre de référence est celle d'un portable. */
const SCREEN = { w: 1280, h: 720 };
export const SHOT = { w: 320, h: 180 };
/** La place d'un bonhomme debout, en unités du monde. */
const BODY = { w: 40, h: 84 };
const STEP = 40;

export interface Scene {
  id: string;
  /** Rgb du décor, ligne par ligne. */
  pixels: Uint8Array;
  /** Part de lumière laissée par le vignettage, point par point : le bonhomme s'assombrit avec le décor. */
  shade: Float32Array;
  /** Les places possibles : rangs des pixels que couvre un bonhomme à cet endroit. */
  spots: { x: number; y: number; at: number[] }[];
}

/**
 * Tous les décors : les lieux dessinés à la main, et pour les terrains tirés au hasard chaque lieu à chacune de ses heures (le
 * plan du terrain change peu ce qu'il y a derrière, l'heure le teinte entièrement).
 */
export function DECORS(): string[] {
  const hours = new Map<string, string>();
  for (const family of Object.values(FAMILIES))
    for (const place of family.places)
      for (let seed = 1; seed <= 24; seed++) {
        const id = terrainId(family.id, place, seed, 4);
        // L'heure d'un terrain se tire de sa graine, comme dans dress.ts : la liste ne change pas quand les couleurs changent.
        const key = `${place} ${Math.floor(seeded(id)(1) * HOURS.length)}`;
        if (!hours.has(key)) hours.set(key, id);
      }
  return [...ARENA_IDS, ...hours.values()];
}

export function paint(id: string, tick = 60): Scene {
  const a = arenaOf({ arena: id });
  const b = new Brush();
  b.begin();
  const seen = viewOf(a, SCREEN.w, SCREEN.h);
  const env = envAt(a, null, tick, clocked(a) ? tick : 0);
  backdrop(b, a, seen, tick);
  stage(b, a, env, tick, null);
  foreground(b, a, tick);
  const z = (seen.z * SHOT.w) / SCREEN.w;
  const r = new Raster(SHOT.w, SHOT.h, 1);
  r.paint(b, { x: seen.x, y: seen.y, z }, toneFor(a).sky);
  const shade = new Float32Array(SHOT.w * SHOT.h);
  for (let y = 0; y < SHOT.h; y++)
    for (let x = 0; x < SHOT.w; x++) shade[y * SHOT.w + x] = 1 - 0.55 * Math.min(1, (((x + 0.5) / SHOT.w - 0.5) * 2) ** 2 / 2 + (((y + 0.5) / SHOT.h - 0.5) * 2) ** 2 / 2) ** 1.3;
  // Le cadre du terrain : ses sols et l'air autour, là où l'on se bat. Un bonhomme n'est jamais dans un bloc plein.
  const look = frame(a, env.solids);
  const spots: Scene["spots"] = [];
  for (let fy = look.top + BODY.h; fy <= look.bottom; fy += STEP)
    for (let fx = look.left; fx <= look.right; fx += STEP) {
      if (env.solids.some((s) => !s.thin && fx + BODY.w / 2 > s.x && fx - BODY.w / 2 < s.x + s.w && fy - 4 > s.y && fy - BODY.h < s.y + s.h)) continue;
      const at: number[] = [];
      const to = (wx: number, wy: number): [number, number] => [Math.floor((wx - seen.x) * z + SHOT.w / 2), Math.floor((wy - seen.y) * z + SHOT.h / 2)];
      const [x0, y0] = to(fx - BODY.w / 2, fy - BODY.h);
      const [x1, y1] = to(fx + BODY.w / 2, fy - 4);
      for (let y = Math.max(0, y0); y <= Math.min(SHOT.h - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(SHOT.w - 1, x1); x++) at.push(y * SHOT.w + x);
      if (at.length) spots.push({ x: fx, y: fy, at });
    }
  return { id, pixels: r.pixels(0.55, 0), shade, spots };
}

function frame(a: ReturnType<typeof arenaOf>, solids: ReturnType<typeof envAt>["solids"]): { left: number; right: number; top: number; bottom: number } {
  const walk = [...solids.filter((s) => s.y > 0 && s.y < 1000 && !s.drag), ...a.spawns.map((s) => ({ x: s.x, y: s.y, w: 0 }))];
  return { left: Math.max(0, Math.min(...walk.map((s) => s.x)) - 80), right: Math.min(1600, Math.max(...walk.map((s) => s.x + s.w)) + 80), top: Math.max(0, Math.min(...walk.map((s) => s.y)) - 160), bottom: Math.min(900, Math.max(...walk.map((s) => s.y)) + 40) };
}

/**
 * Écart entre un trait de cette couleur et le décor d'un point, en OKLab × 100. Sur un trait fin, l'œil lit la clarté bien avant la
 * teinte : la teinte ne compte que pour moitié.
 */
const CHROMA = 0.5;

/** Pour chaque place, l'écart médian entre le bonhomme et ce qu'il y a derrière lui. */
export function gaps(scene: Scene, color: number, eye: Matrix): number[] {
  const rgb = [(color >> 16) & 255, (color >> 8) & 255, color & 255] as const;
  const cache = new Float64Array(SHOT.w * SHOT.h).fill(-1);
  const at = (i: number): number => {
    if (cache[i]! >= 0) return cache[i]!;
    const s = scene.shade[i]!;
    const p = lab(Math.round(rgb[0] * s), Math.round(rgb[1] * s), Math.round(rgb[2] * s), eye);
    const q = lab(scene.pixels[i * 3]!, scene.pixels[i * 3 + 1]!, scene.pixels[i * 3 + 2]!, eye);
    return (cache[i] = 100 * Math.hypot(p[0] - q[0], CHROMA * (p[1] - q[1]), CHROMA * (p[2] - q[2])));
  };
  return scene.spots.map((spot) => {
    const d = spot.at.map(at).sort((a, b) => a - b);
    return d[d.length >> 1]!;
  });
}

/**
 * Le seuil : sous 16, le trait se perd (vu à l'écran : le bleu des Pistes était à 5, l'orange du Train à 6), et 95 places sur 100
 * doivent l'atteindre, les autres passant devant un des gros objets vifs du lieu.
 */
export const LEAST = 16;
/**
 * Contre le noir. Le centre de chaque fond garde au moins les deux tiers de la clarté qu'il avait sur 78cf657 (clarte-78cf657.json),
 * et chaque plateforme reste détachée de ce qui l'entoure d'au moins 10 points de clarté (le décor le plus faible d'alors : 9,7).
 */
export const CENTRE_LEAST = 2 / 3;
export const SOL_LEAST = 10;
export const reached = (d: number[]): number => [...d].sort((a, b) => a - b)[Math.floor(0.05 * (d.length - 1))]!;

/** Le décor seul, sans plateformes ni gros objets : clarté (OKLab × 100) de chaque point, vignettage compris. */
function behind(id: string, tick: number): { light: Float32Array; seen: { x: number; y: number; z: number } } {
  const a = arenaOf({ arena: id });
  const b = new Brush();
  b.begin();
  const seen = viewOf(a, SCREEN.w, SCREEN.h);
  backdrop(b, a, seen, tick);
  const r = new Raster(SHOT.w, SHOT.h, 1);
  r.paint(b, { x: seen.x, y: seen.y, z: (seen.z * SHOT.w) / SCREEN.w }, toneFor(a).sky);
  const px = r.pixels(0.55, 0);
  const light = new Float32Array(SHOT.w * SHOT.h);
  for (let i = 0; i < light.length; i++) light[i] = 100 * lab(px[i * 3]!, px[i * 3 + 1]!, px[i * 3 + 2]!, EYES.normale!)[0];
  return { light, seen };
}
const median = (v: number[]): number => v.sort((a, b) => a - b)[v.length >> 1]!;

/**
 * Deux garde-fous contre le noir. `centre` : la clarté du milieu de l'image, là où tombe la lumière du lieu. `sol` : pour la
 * plateforme la moins détachée, de combien le fond qui l'entoure est plus clair que son corps (en clarté, × 100).
 */
export function light(id: string, tick = 60): { centre: number; sol: number } {
  const a = arenaOf({ arena: id });
  const { light, seen } = behind(id, tick);
  const centre: number[] = [];
  for (let y = Math.floor(SHOT.h * 0.3); y < SHOT.h * 0.65; y++) for (let x = Math.floor(SHOT.w * 0.35); x < SHOT.w * 0.65; x++) centre.push(light[y * SHOT.w + x]!);
  const z = (seen.z * SHOT.w) / SCREEN.w;
  const body = toneFor(a).body;
  const ink = lab((body >> 16) & 255, (body >> 8) & 255, body & 255, EYES.normale!)[0] * 100;
  let sol = Infinity;
  const env = envAt(a, null, tick, clocked(a) ? tick : 0);
  for (const s of env.solids) {
    if (s.drag || s.y <= 0 || s.y >= 900) continue;
    // Le tour de la plateforme, à 30 unités : au-dessus, sur les côtés et dessous.
    const around: number[] = [];
    const h = Math.min(s.h, 200);
    for (let wy = s.y - 30; wy <= s.y + h + 30; wy += 10)
      for (let wx = s.x - 30; wx <= s.x + s.w + 30; wx += 10) {
        if (wx > s.x - 4 && wx < s.x + s.w + 4 && wy > s.y - 4 && wy < s.y + h + 4) continue;
        const x = Math.floor((wx - seen.x) * z + SHOT.w / 2);
        const y = Math.floor((wy - seen.y) * z + SHOT.h / 2);
        if (x < 0 || y < 0 || x >= SHOT.w || y >= SHOT.h) continue;
        // Le corps s'assombrit avec le vignettage, comme ce qui l'entoure.
        const shade = 1 - 0.55 * Math.min(1, (((x + 0.5) / SHOT.w - 0.5) * 2) ** 2 / 2 + (((y + 0.5) / SHOT.h - 0.5) * 2) ** 2 / 2) ** 1.3;
        around.push(light[y * SHOT.w + x]! - ink * Math.cbrt(shade ** 2.4));
      }
    if (around.length) sol = Math.min(sol, median(around));
  }
  return { centre: median(centre), sol };
}
