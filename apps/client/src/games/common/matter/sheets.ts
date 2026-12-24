/// <reference types="vite/client" />
import * as THREE from "three";
import { decode, decodeCouleur, type Decoded } from "./decode.js";
import { type Sheet } from "./kinds.js";

/*
 * Les feuilles de matières sur la carte graphique : deux textures à étages, une couche par matière, communes à tout ce qui se dessine. Elles
 * naissent grises et plates : le lieu se montre tout de suite, puis ses matières arrivent une à une, sans rien compiler ni déplacer.
 */
const URLS = import.meta.glob<string>("./sheets/*.webp", { query: "?url", import: "default", eager: true });
export type Side = 512 | 1024;

type Colors = Uint8Array<ArrayBuffer>[];
class Decoder {
  private readonly workers: Worker[] = [];
  private readonly waiting = new Map<number, { ok(d: never): void; no(e: Error): void }>();
  private next = 0;
  constructor() {
    const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 1));
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL("./decode.worker.ts", import.meta.url), { type: "module" });
      w.onmessage = (e: MessageEvent<{ id: number; d?: Decoded | Colors; why?: string }>) => {
        const p = this.waiting.get(e.data.id);
        this.waiting.delete(e.data.id);
        e.data.d ? p?.ok(e.data.d as never) : p?.no(new Error(e.data.why));
      };
      w.onerror = () => this.fail();
      this.workers.push(w);
    }
  }
  private fail(): void {
    for (const p of this.waiting.values()) p.no(new Error("ouvrier perdu"));
    this.waiting.clear();
  }
  run(url: string, side: Side, blocks: boolean): Promise<Decoded>;
  run(url: string, side: Side, blocks: boolean, couleur: true): Promise<Colors>;
  run(url: string, side: Side, blocks: boolean, couleur = false): Promise<Decoded | Colors> {
    const id = this.next++;
    return new Promise<Decoded | Colors>((ok, no) => {
      this.waiting.set(id, { ok, no });
      this.workers[id % this.workers.length]!.postMessage({ id, url: new URL(url, location.href).href, side, blocks, couleur });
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

/** Feuilles avec leurs couleurs, propres à un lieu : `url(nom, taille, gris)`. */
export interface Painted {
  names: readonly string[];
  url(name: string, side: Side, grey: boolean): string;
}

export class Sheets {
  /** Couleurs, pour les feuilles peintes seulement. */
  readonly paint: { value: THREE.Texture };
  private readonly names: readonly string[];
  private readonly inks: boolean;
  /** À lire dans un shader : relief (x, y), puis (rugosité, mélange). Changer de cran change la texture, pas l'uniforme. */
  readonly relief: { value: THREE.Texture };
  readonly grain: { value: THREE.Texture };
  /** Octets gardés par la carte graphique. */
  bytes = 0;
  private readonly blocks: boolean;
  private side: Side | 0 = 0;
  private gone = false;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly from: readonly Sheet[] | Painted) {
    const names = (this.names = "names" in from ? from.names : from);
    this.inks = renderer.extensions.has("WEBGL_compressed_texture_s3tc_srgb");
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
    const grey = new THREE.DataArrayTexture(new Uint8Array(names.length * 4).fill(96), 1, 1, names.length);
    grey.needsUpdate = true;
    this.paint = { value: grey };
  }

  /** Charge les feuilles de ce cran, si ce ne sont pas déjà celles-là. */
  async load(side: Side): Promise<void> {
    if (side === this.side) return;
    this.side = side;
    const [all, colors] = await this.fetch(side).catch((e: unknown) => {
      // Un téléchargement raté ne condamne pas la partie : la demande suivante repart de zéro.
      if (this.side === side) this.side = 0;
      throw e;
    });
    if (this.gone || this.side !== side) return;
    this.bytes = 0;
    const pack = (k: (n: number) => readonly Uint8Array[], format: THREE.CompressedPixelFormat | null, plain: THREE.PixelFormat, space: string): THREE.Texture => {
      const mips = k(0).map((first, i) => {
        const data = new Uint8Array(first.length * this.names.length);
        for (let n = 0; n < this.names.length; n++) data.set(k(n)[i]!, n * first.length);
        this.bytes += data.length;
        return { data, width: Math.max(1, side >> i), height: Math.max(1, side >> i) };
      });
      let t: THREE.Texture;
      if (format !== null) t = new THREE.CompressedArrayTexture(mips, side, side, this.names.length, format);
      else {
        const d = new THREE.DataArrayTexture(mips[0]!.data, side, side, this.names.length);
        d.format = plain;
        d.unpackAlignment = 1;
        t = d;
      }
      t.colorSpace = space as THREE.ColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      // Three n'envoie que le premier étage d'un tableau non compressé : la carte graphique calcule les autres.
      t.generateMipmaps = format === null;
      t.anisotropy = side === 1024 ? 8 : 2;
      t.needsUpdate = true;
      // Une fois sur la carte graphique, la copie en mémoire est rendue.
      t.onUpdate = () => {
        for (const m of mips) m.data = new Uint8Array(0);
        if (format === null) (t.image as { data: Uint8Array | null }).data = null;
        t.onUpdate = null;
      };
      return t;
    };
    const two = this.blocks ? THREE.RED_GREEN_RGTC2_Format : null;
    const put = (to: { value: THREE.Texture }, t: THREE.Texture): void => {
      this.renderer.initTexture(t);
      to.value.dispose();
      to.value = t;
    };
    put(this.relief, pack((n) => all[n]!.relief, two, THREE.RGFormat, THREE.NoColorSpace));
    put(this.grain, pack((n) => all[n]!.grain, two, THREE.RGFormat, THREE.NoColorSpace));
    if (colors.length) put(this.paint, pack((n) => colors[n]!, this.inks ? THREE.RGB_S3TC_DXT1_Format : null, THREE.RGBAFormat, THREE.SRGBColorSpace));
  }
  private async fetch(side: Side): Promise<[Decoded[], Colors[]]> {
    const own = "names" in this.from ? this.from : null;
    const urls = this.names.map((s) => own?.url(s, side, true) ?? URLS[`./sheets/${s}-${side}.webp`]!);
    const inks = own ? this.names.map((s) => own.url(s, side, false)) : [];
    let pool: Decoder | null = null;
    try {
      pool = new Decoder();
      const p = pool;
      return await Promise.all([Promise.all(urls.map((u) => p.run(u, side, this.blocks))), Promise.all(inks.map((u) => p.run(u, side, this.inks, true)))]);
    } catch {
      // Sans ouvrier, la page le fait elle-même, une feuille à la fois.
      const out: [Decoded[], Colors[]] = [[], []];
      const rest = (): Promise<unknown> => new Promise((ok) => setTimeout(ok));
      for (const u of urls) out[0].push(await decode(u, side, this.blocks)), await rest();
      for (const u of inks) out[1].push(await decodeCouleur(u, side, this.inks)), await rest();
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
    this.paint.value.dispose();
  }
}
