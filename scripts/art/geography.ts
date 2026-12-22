#!/usr/bin/env tsx
/*
 * Extrait le tracé de la Nouvelle-Calédonie de Natural Earth (domaine public) vers
 * apps/client/src/games/monoflop/scene/caledonie-data.ts. À relancer seulement pour changer de source.
 *
 *   B=https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson
 *   curl -O $B/ne_10m_admin_0_map_subunits.geojson -O $B/ne_10m_reefs.geojson
 *   pnpm tsx scripts/art/geography.ts <dossier>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) throw new Error("usage : geography.ts <dossier des fichiers Natural Earth>");
type P = [number, number];
const load = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8")) as { features: { properties: Record<string, unknown>; geometry: { type: string; coordinates: any } }[] };

/** Kilomètres depuis le centre de la Grande Terre, est et nord positifs. */
const LON0 = 165.5;
const LAT0 = -21.3;
const km = ([lon, lat]: P): P => [(lon - LON0) * Math.cos((LAT0 * Math.PI) / 180) * 111.32, (lat - LAT0) * 111.32];

/** Simplification de Douglas-Peucker (tolérance en km). */
function simplify(p: P[], tol: number): P[] {
  if (p.length < 3) return p;
  const [a, b] = [p[0]!, p.at(-1)!];
  let far = 0;
  let at = 0;
  p.forEach((q, i) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d = l < 1e-9 ? Math.hypot(q[0] - a[0], q[1] - a[1]) : Math.abs((b[0] - a[0]) * (a[1] - q[1]) - (a[0] - q[0]) * (b[1] - a[1])) / l;
    if (d > far) [far, at] = [d, i];
  });
  return far <= tol ? [a, b] : [...simplify(p.slice(0, at + 1), tol).slice(0, -1), ...simplify(p.slice(at), tol)];
}

const lands = load("ne_10m_admin_0_map_subunits.geojson").features.filter((f) => f.properties.SUBUNIT === "New Caledonia").flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates).map((poly: P[][]) => poly[0]!));
const centre = (r: P[]): P => [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length];
const NAMES: [string, P][] = [["Grande Terre", [165.4, -21.2]], ["Bélep", [163.66, -19.71]], ["Ouvéa", [166.58, -20.55]], ["Lifou", [167.24, -20.93]], ["Maré", [167.98, -21.5]], ["Île des Pins", [167.49, -22.61]], ["Île Ouen", [166.8, -22.43]]];
const isles = NAMES.map(([name, at]) => {
  const ring = lands.map((r: P[]) => ({ r, c: centre(r) })).sort((a: { c: P }, b: { c: P }) => Math.hypot(a.c[0] - at[0], a.c[1] - at[1]) - Math.hypot(b.c[0] - at[0], b.c[1] - at[1]))[0]!.r as P[];
  // Un anneau fermé se simplifie en deux moitiés.
  const open = ring.slice(0, -1).map(km);
  const mid = Math.floor(open.length / 2);
  const tol = name === "Grande Terre" ? 0.9 : 0.5;
  return { name, ring: [...simplify(open.slice(0, mid + 1), tol).slice(0, -1), ...simplify([...open.slice(mid), open[0]!], tol).slice(0, -1)] };
});

// Barrière : les tronçons qui longent la Grande Terre, l'île des Pins et les Bélep.
const reefs = load("ne_10m_reefs.geojson").features
  .flatMap((f) => (f.geometry.type === "LineString" ? [f.geometry.coordinates as P[]] : f.geometry.type === "Polygon" ? (f.geometry.coordinates as P[][]) : (f.geometry.coordinates as P[][])))
  .filter((r) => r.every(([x, y]) => x > 163.2 && x < 168.4 && y > -23.2 && y < -19.3))
  .map((r) => simplify(r.map(km), 1.2));

const pack = (r: P[]) => `[${r.flat().map((v) => Math.round(v * 10)).join(",")}]`;
const out = `/*
 * Côtes de Nouvelle-Calédonie et barrière de corail, en dixièmes de kilomètre depuis ${-LAT0}° S, ${LON0}° E
 * (est puis nord). Source : Natural Earth 1:10m, domaine public. Fichier produit par
 * scripts/art/geography.ts : ne pas modifier à la main.
 */
export const COASTS: { name: string; ring: number[] }[] = [
${isles.map((i) => `  { name: ${JSON.stringify(i.name)}, ring: ${pack(i.ring)} },`).join("\n")}
];
export const REEFS: number[][] = [
${reefs.map((r) => `  ${pack(r)},`).join("\n")}
];
`;
writeFileSync("apps/client/src/games/monoflop/scene/caledonie-data.ts", out);
console.log(isles.map((i) => `${i.name} ${i.ring.length} points`).join(", "), `; ${reefs.length} tronçons de récif, ${(out.length / 1024).toFixed(1)} Ko`);
