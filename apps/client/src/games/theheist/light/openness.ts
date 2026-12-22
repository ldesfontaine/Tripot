import { CELL, gridsOf, sliceZ, type MapDef } from "@tripot/shared/theheist";

/*
 * Ce que l'image ajoute aux grilles partagées, sans effet sur les règles : l'ouverture de chaque endroit (un coin est
 * plus sombre qu'un milieu de pièce) et, dehors, la lune. Deux octets par case et par tranche.
 */

const done = new WeakMap<MapDef, Uint8Array>();
const going = new WeakMap<MapDef, Generator<void, Uint8Array>>();

/** Avance ce calcul ; vrai quand il est prêt. `moon` : direction de la lune, ou rien dans un lieu clos. */
export function bakeOpen(def: MapDef, moon: readonly [number, number, number] | null, more: () => boolean = () => true): boolean {
  if (done.has(def)) return true;
  let g = going.get(def);
  if (!g) going.set(def, (g = open(def, moon)));
  do {
    const r = g.next();
    if (r.done) return done.set(def, r.value), going.delete(def), true;
  } while (more());
  return false;
}
export const openOf = (def: MapDef): Uint8Array => done.get(def)!;

function* open(def: MapDef, moon: readonly [number, number, number] | null): Generator<void, Uint8Array> {
  const { cols, rows, layers, slices, solid, walls } = gridsOf(def);
  const plane = cols * rows;
  const out = new Uint8Array(plane * layers * 2).fill(255);
  const a = new Float32Array(plane);
  const b = new Float32Array(plane);
  const R = 3;
  for (let k = 0; k < layers; k++) {
    for (let c = 0; c < plane; c++) a[c] = solid[k * plane + c] ? 0 : 1;
    // Part de vide alentour, à moins de 90 cm : deux passes, en largeur puis en profondeur.
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        let s = 0;
        for (let d = -R; d <= R; d++) s += i + d < 0 || i + d >= cols ? 0 : a[j * cols + i + d]!;
        b[j * cols + i] = s;
      }
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        let s = 0;
        for (let d = -R; d <= R; d++) s += j + d < 0 || j + d >= rows ? 0 : b[(j + d) * cols + i]!;
        // Le long d'un mur plat, un peu plus de la moitié ; dans un angle, un tiers.
        out[(k * plane + j * cols + i) * 2] = Math.round(255 * Math.min(1, Math.max(0, (s / (2 * R + 1) ** 2 - 0.25) / 0.7)));
      }
    yield;
    if (!moon) continue;
    const z = sliceZ(slices, k);
    const far = 9 / moon[2];
    for (let j = 0; j < rows; j++) {
      if (j % 8 === 7) yield;
      for (let i = 0; i < cols; i++) {
        const o = k * plane + j * cols + i;
        const [x, y] = [(i + 0.5) * CELL, (j + 0.5) * CELL];
        out[o * 2 + 1] = solid[o] || walls.blocks(x, y, z, x + moon[0] * far, y + moon[1] * far, z + moon[2] * far) ? 0 : 255;
      }
    }
  }
  return out;
}
