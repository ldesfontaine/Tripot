import type { ByteReader, ByteWriter } from "../binary.js";

/*
 * Un instantané est une table d'entiers : une ligne par chose à montrer. On n'envoie que ce qui a changé depuis
 * une table que le joueur a déjà.
 */

export type Row = readonly number[];
export type Rows = readonly Row[];
/** Colonnes d'une ligne : le masque tient dans un entier. */
const MAX_WIDTH = 31;
const MAX_ROWS = 4096;
const NONE: Row = [];

export function writeRows(w: ByteWriter, rows: Rows, base: Rows): void {
  const changed: { gap: number; row: Row; old: Row; mask: number }[] = [];
  let last = -1;
  rows.forEach((row, i) => {
    if (row.length > MAX_WIDTH) throw new RangeError("ligne trop large");
    // La même ligne, gardée d'une fois sur l'autre : rien à comparer.
    if (row === base[i]) return;
    const old = base[i]?.length === row.length ? base[i]! : NONE;
    let mask = 0;
    row.forEach((v, k) => v !== (old[k] ?? 0) && (mask |= 1 << k));
    // Une ligne neuve se dit même si elle ne contient que des zéros.
    if (!mask && base[i]?.length === row.length) return;
    changed.push({ gap: i - last - 1, row, old, mask });
    last = i;
  });
  w.varuint(rows.length).varuint(changed.length);
  for (const { gap, row, old, mask } of changed) {
    w.varuint(gap).u8(row.length).varuint(mask);
    row.forEach((v, k) => mask & (1 << k) && w.svar(v - (old[k] ?? 0)));
  }
}

export function readRows(r: ByteReader, base: Rows): Rows {
  const n = r.varuint();
  if (n > MAX_ROWS) throw new RangeError("trop de lignes");
  const rows: Row[] = Array.from({ length: n }, (_, i) => base[i] ?? NONE);
  let at = -1;
  for (let k = r.varuint(); k > 0; k--) {
    at += r.varuint() + 1;
    const width = r.u8();
    const mask = r.varuint();
    if (at >= n || width > MAX_WIDTH) throw new RangeError("ligne invalide");
    const old = rows[at]!.length === width ? rows[at]! : NONE;
    rows[at] = Array.from({ length: width }, (_, j) => (old[j] ?? 0) + (mask & (1 << j) ? r.svar() : 0));
  }
  return rows;
}
