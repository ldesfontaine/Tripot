import { decode, decodeCouleur } from "./decode.js";

/** Un ouvrier décode plusieurs feuilles, l'une après l'autre. */
self.onmessage = async (e: MessageEvent<{ id: number; url: string; side: number; blocks: boolean; couleur?: boolean }>) => {
  const { id, url, side, blocks, couleur } = e.data;
  try {
    if (couleur) {
      const d = await decodeCouleur(url, side, blocks);
      return (self as unknown as Worker).postMessage({ id, d }, d.map((a) => a.buffer));
    }
    const d = await decode(url, side, blocks);
    (self as unknown as Worker).postMessage({ id, d }, [...d.relief, ...d.grain].map((a) => a.buffer));
  } catch (why) {
    (self as unknown as Worker).postMessage({ id, why: String(why) });
  }
};
