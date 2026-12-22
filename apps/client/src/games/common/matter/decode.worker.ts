import { decode } from "./decode.js";

/** Un ouvrier décode plusieurs feuilles, l'une après l'autre. */
self.onmessage = async (e: MessageEvent<{ id: number; url: string; side: number; blocks: boolean }>) => {
  const { id, url, side, blocks } = e.data;
  try {
    const d = await decode(url, side, blocks);
    (self as unknown as Worker).postMessage({ id, d }, [...d.relief, ...d.grain].map((a) => a.buffer));
  } catch (why) {
    (self as unknown as Worker).postMessage({ id, why: String(why) });
  }
};
