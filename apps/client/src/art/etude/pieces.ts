/* Étude 3D : lit les pièces écrites par art/blender/etude/pieces.py. Aucun moteur ici : des tableaux prêts à envoyer. */
const URLS = import.meta.glob<string>("./pieces/*.bin", { query: "?url", import: "default", eager: true });

export interface Piece {
  n: number;
  position: Float32Array;
  /** x, y, z, rien : sur huit bits, comme dans le fichier. */
  normal: Int8Array;
  /** Racine de la couleur linéaire, sur huit bits. */
  aCol: Uint8Array;
  /** Matière et fil, ombre de contact, part teintée, lueur. */
  aM: Uint8Array;
  index: Uint16Array;
  skinIndex?: Uint8Array;
  skinWeight?: Uint8Array;
}
interface Tete {
  n: number;
  i: number;
  ech: number;
  mil: [number, number, number];
  os: boolean;
  o: number;
}

export async function pieces(nom: string): Promise<{ parts: Map<string, Piece>; octets: number }> {
  const buf = await (await fetch(URLS[`./pieces/${nom}.bin`]!)).arrayBuffer();
  const lt = new DataView(buf).getUint32(0, true);
  const tete = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, lt))) as Record<string, Tete>;
  const parts = new Map<string, Piece>();
  for (const [id, t] of Object.entries(tete)) {
    let o = 4 + lt + t.o;
    const p16 = new Int16Array(buf, o, t.n * 4);
    const normal = new Int8Array(t.n * 4);
    const n8 = new Int8Array(buf, (o += t.n * 8), t.n * 4);
    const c8 = new Uint8Array(buf, (o += t.n * 4), t.n * 4);
    o += t.n * 4;
    const position = new Float32Array(t.n * 3);
    const aCol = new Uint8Array(t.n * 4);
    const aM = new Uint8Array(t.n * 4);
    for (let i = 0; i < t.n; i++) {
      const a = i * 4;
      for (let k = 0; k < 3; k++) (position[i * 3 + k] = p16[a + k]! * t.ech + t.mil[k]!), (normal[a + k] = n8[a + k]!), (aCol[a + k] = c8[a + k]!);
      aCol[a + 3] = 255;
      aM.set([n8[a + 3]!, c8[a + 3]!, Math.round(((p16[a + 3]! >> 8) / 100) * 255), p16[a + 3]! & 255], a);
    }
    const p: Piece = { n: t.n, position, normal, aCol, aM, index: new Uint16Array(0) };
    if (t.os) (p.skinIndex = new Uint8Array(buf, o, t.n * 4)), (p.skinWeight = new Uint8Array(buf, o + t.n * 4, t.n * 4)), (o += t.n * 8);
    p.index = new Uint16Array(buf, o, t.i);
    parts.set(id, p);
  }
  return { parts, octets: buf.byteLength };
}

/** Pèse les octets d'une pièce en mémoire vidéo. */
export const pese = (p: Piece): number => p.n * (12 + 4 + 4 + 4 + (p.skinIndex ? 8 : 0)) + p.index.byteLength;

/**
 * Une tête d'adulte : un septième de la taille au lieu d'un quart. Le crâne rapetisse autour du cou, le corps grandit
 * d'autant ; le personnage garde sa hauteur, donc ses collisions.
 */
export function proportions(p: Piece, tete: number, k: number, cou = 1.375): void {
  if (!p.skinIndex || !p.skinWeight) return;
  for (let i = 0; i < p.n; i++) {
    let w = 0;
    for (let j = 0; j < 4; j++) if (p.skinIndex[i * 4 + j] === tete) w += p.skinWeight[i * 4 + j]! / 255;
    if (w <= 0) continue;
    const s = 1 + (k - 1) * w;
    const o = i * 3;
    p.position[o] = p.position[o]! * s;
    p.position[o + 1] = cou + (p.position[o + 1]! - cou) * s;
    p.position[o + 2] = p.position[o + 2]! * s;
  }
}
