/*
 * Une copie voyage en JSON comprimé. Les nombres à virgule y perdent leurs dernières décimales, qu'aucun jeu ne lit.
 * Dépliée, elle a une taille maximale : quelques octets bien choisis ne peuvent pas remplir la mémoire.
 */

// Ce paquet tourne côté navigateur et Node : on déclare juste ce qu'on utilise.
interface Stream {
  readable: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> } };
  writable: { getWriter(): { write(b: Uint8Array): Promise<void>; close(): Promise<void> } };
}
declare const CompressionStream: new (format: string) => Stream;
declare const DecompressionStream: new (format: string) => Stream;
declare const TextEncoder: new () => { encode(s: string): Uint8Array };
declare const TextDecoder: new (label: string, o: { fatal: boolean }) => { decode(b: Uint8Array): string };

/** Le format de zlib, que Node sait aussi lire d'un coup. */
const FORMAT = "deflate";

export const toText = (value: unknown): string => JSON.stringify(value, (_, v) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v));

async function through(s: Stream, bytes: Uint8Array, max: number): Promise<Uint8Array | null> {
  const writer = s.writable.getWriter();
  // Illisible : l'erreur se voit à la lecture.
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  const reader = s.readable.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value!.length;
    if (size > max) {
      reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value!);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) out.set(p, at), (at += p.length);
  return out;
}

export const pack = (value: unknown): Promise<Uint8Array> => squeeze(toText(value));
/** Un texte déjà prêt. */
export async function squeeze(text: string): Promise<Uint8Array> {
  return (await through(new CompressionStream(FORMAT), new TextEncoder().encode(text), Infinity))!;
}

/** null : illisible, ou trop gros. Ne lève jamais. */
export async function unpack(bytes: Uint8Array, max: number): Promise<{ value: unknown } | null> {
  try {
    const raw = await through(new DecompressionStream(FORMAT), bytes, max);
    return raw && { value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)) };
  } catch {
    return null;
  }
}
