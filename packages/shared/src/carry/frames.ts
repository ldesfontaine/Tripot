/*
 * Ce qui passe entre le porteur et un joueur, et du porteur au serveur : un octet de sorte, puis le contenu.
 */

/** Du porteur vers un joueur. */
export const Frame = {
  /** Instantané du jeu, tel que le serveur l'enverrait. */
  Image: 0,
  /** Vue du jeu, en JSON. */
  View: 1,
  /** Rien à dire, mais je suis là. */
  Beat: 2,
  /** Copie de la partie, pour qui prendrait la suite. */
  Copy: 3,
  /** La dernière : je ne porte plus. */
  Final: 4,
  /** Plateau : réponse à un coup, en JSON. */
  Answer: 5,
  /** Plateau : une copie dont le porteur attend la confirmation avant d'annoncer le coup ; quatre octets de numéro, puis la copie. */
  Hold: 6,
} as const;

/** Une trame, copie comprise ; une copie une fois dépliée ; une vue. */
export const MAX_FRAME = 128 * 1024;
export const MAX_COPY = 384 * 1024;
export const MAX_VIEW = 64 * 1024;
/** La vue d'un plateau, une fois dépliée : elle voyage comprimée. */
export const MAX_BOARD = 256 * 1024;
/** Vers le serveur, une copie part en morceaux : il refuse tout message de plus de 4 Ko. */
const PART = 3900;
export const MAX_PARTS = 32;
/** Premier octet d'un morceau : aucun paquet de jeu ne se fait passer pour lui, seul celui qui porte en envoie. */
export const COPY_MARK = 0xc0;

export const framed = (kind: number, bytes?: Uint8Array): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(1 + (bytes?.length ?? 0));
  out[0] = kind;
  if (bytes) out.set(bytes, 1);
  return out;
};

/** Ce que le porteur dit de sa copie. `final` : il s'est arrêté ; `over` : la partie est finie. */
export interface CopyNote {
  term: number;
  final: boolean;
  over: boolean;
}

export function splitCopy(bytes: Uint8Array, note: CopyNote): Uint8Array<ArrayBuffer>[] {
  const parts = Math.max(1, Math.ceil(bytes.length / PART));
  return Array.from({ length: parts }, (_, k) => {
    const body = bytes.subarray(k * PART, (k + 1) * PART);
    const out = new Uint8Array(8 + body.length);
    new DataView(out.buffer).setUint32(2, note.term);
    out[0] = COPY_MARK;
    out[1] = (note.final ? 1 : 0) | (note.over ? 2 : 0);
    out[6] = k;
    out[7] = parts;
    out.set(body, 8);
    return out;
  });
}

/** Rassemble les morceaux d'une copie, arrivés dans l'ordre. Un morceau de travers fait oublier le reste. */
export class CopyParts {
  private parts: Uint8Array[] = [];

  /** null : pas encore entière, ou illisible. */
  add(d: Uint8Array): (CopyNote & { bytes: Uint8Array }) | null {
    const [k, n] = [d[6] ?? 0, d[7] ?? 0];
    if (d.length < 9 || d[0] !== COPY_MARK || n < 1 || n > MAX_PARTS || k >= n) return this.drop();
    if (k === 0) this.parts = [];
    if (k !== this.parts.length) return this.drop();
    this.parts.push(d.slice(8));
    if (this.parts.length < n) return null;
    const bytes = new Uint8Array(this.parts.reduce((s, p) => s + p.length, 0));
    let at = 0;
    for (const p of this.parts) bytes.set(p, at), (at += p.length);
    this.parts = [];
    return { term: new DataView(d.buffer, d.byteOffset).getUint32(2), final: !!(d[1]! & 1), over: !!(d[1]! & 2), bytes };
  }

  private drop(): null {
    this.parts = [];
    return null;
  }
}
