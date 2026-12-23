/// <reference types="vite/client" />
import * as THREE from "three";
import { decode, type Decoded } from "./decode.js";
import { type Sheet } from "./kinds.js";

/*
 * Les feuilles de matières sur la carte graphique : deux textures à étages, une couche par matière, communes à tout ce qui se dessine. Elles
 * naissent grises et plates : le lieu se montre tout de suite, puis ses matières arrivent une à une, sans rien compiler ni déplacer.
 */
const URLS = import.meta.glob<string>("./sheets/*.webp", { query: "?url", import: "default", eager: true });
export type Side = 512 | 1024;

class Decoder {
  private readonly workers: Worker[] = [];
  private readonly waiting = new Map<number, { ok(d: Decoded): void; no(e: Error): void }>();
  private next = 0;
  constructor() {
    const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 1));
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL("./decode.worker.ts", import.meta.url), { type: "module" });
      w.onmessage = (e: MessageEvent<{ id: number; d?: Decoded; why?: string }>) => {
        const p = this.waiting.get(e.data.id);
        this.waiting.delete(e.data.id);
        e.data.d ? p?.ok(e.data.d) : p?.no(new Error(e.data.why));
      };
      w.onerror = () => this.fail();
      this.workers.push(w);
    }
  }
  private fail(): void {
    for (const p of this.waiting.values()) p.no(new Error("ouvrier perdu"));
    this.waiting.clear();
  }
  run(url: string, side: Side, blocks: boolean): Promise<Decoded> {
    const id = this.next++;
    return new Promise((ok, no) => {
      this.waiting.set(id, { ok, no });
      this.workers[id % this.workers.length]!.postMessage({ id, url: new URL(url, location.href).href, side, blocks });
    });
  }
  dispose(): void {
    for (const w of this.workers) w.terminate();
  }
}

/** Range les feuilles dans le cache du navigateur pendant l'attente en salle. */
export const fetchSheets = async (side: Side, sheets: readonly Sheet[]): Promise<void> => {
  for (const s of sheets) await fetch(URLS[`./sheets/${s}-${side}.webp`]!, { priority: "low" } as RequestInit).then((r) => r.arrayBuffer(), () => {});
};

export class Sheets {
  /** À lire dans un shader : relief (x, y), puis (rugosité, mélange). Changer de cran change la texture, pas l'uniforme. */
  readonly relief: { value: THREE.Texture };
  readonly grain: { value: THREE.Texture };
  /** Octets gardés par la carte graphique. */
  bytes = 0;
  private readonly blocks: boolean;
  private side: Side | 0 = 0;
  private gone = false;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly names: readonly Sheet[]) {
    this.blocks = renderer.extensions.has("EXT_texture_compression_rgtc");
    const flat = (): THREE.Texture => {
      const t = new THREE.DataArrayTexture(new Uint8Array(names.length * 2).fill(128), 1, 1, names.length);
      t.format = THREE.RGFormat;
      t.unpackAlignment = 1;
      t.needsUpdate = true;
      return t;
    };
    this.relief = { value: flat() };
    this.grain = { value: flat() };
  }

  /** Charge les feuilles de ce cran, si ce ne sont pas déjà celles-là. */
  async load(side: Side): Promise<void> {
    if (side === this.side) return;
    this.side = side;
    const all = await this.fetch(side).catch((e: unknown) => {
      // Un téléchargement raté ne condamne pas la partie : la demande suivante repart de zéro.
      if (this.side === side) this.side = 0;
      throw e;
    });
    if (this.gone || this.side !== side) return;
    const levels = all[0]!.relief.length;
    const pack = (k: "relief" | "grain"): THREE.Texture => {
      const mips = Array.from({ length: levels }, (_, i) => {
        const size = all[0]![k][i]!.length;
        const data = new Uint8Array(size * all.length);
        all.forEach((d, n) => data.set(d[k][i]!, n * size));
        this.bytes += data.length;
        return { data, width: Math.max(1, side >> i), height: Math.max(1, side >> i) };
      });
      let t: THREE.Texture;
      if (this.blocks) t = new THREE.CompressedArrayTexture(mips, side, side, all.length, THREE.RED_GREEN_RGTC2_Format);
      else {
        const d = new THREE.DataArrayTexture(mips[0]!.data, side, side, all.length);
        d.format = THREE.RGFormat;
        d.unpackAlignment = 1;
        t = d;
      }
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      // Three n'envoie que le premier étage d'un tableau non compressé : la carte graphique calcule les autres.
      t.generateMipmaps = !this.blocks;
      t.anisotropy = side === 1024 ? 8 : 2;
      t.needsUpdate = true;
      // Une fois sur la carte graphique, la copie en mémoire est rendue.
      t.onUpdate = () => {
        for (const m of mips) m.data = new Uint8Array(0);
        if (!this.blocks) (t.image as { data: Uint8Array | null }).data = null;
        t.onUpdate = null;
      };
      return t;
    };
    this.bytes = 0;
    for (const [to, k] of [[this.relief, "relief"], [this.grain, "grain"]] as const) {
      const t = pack(k);
      this.renderer.initTexture(t);
      to.value.dispose();
      to.value = t;
    }
  }
  private async fetch(side: Side): Promise<Decoded[]> {
    const urls = this.names.map((s) => URLS[`./sheets/${s}-${side}.webp`]!);
    let pool: Decoder | null = null;
    try {
      pool = new Decoder();
      const p = pool;
      return await Promise.all(urls.map((u) => p.run(u, side, this.blocks)));
    } catch {
      // Sans ouvrier, la page le fait elle-même, une feuille à la fois.
      const out: Decoded[] = [];
      for (const u of urls) out.push(await decode(u, side, this.blocks)), await new Promise((ok) => setTimeout(ok));
      return out;
    } finally {
      pool?.dispose();
    }
  }
  get ready(): boolean {
    return this.bytes > 0;
  }

  dispose(): void {
    this.gone = true;
    this.relief.value.dispose();
    this.grain.value.dispose();
  }
}
