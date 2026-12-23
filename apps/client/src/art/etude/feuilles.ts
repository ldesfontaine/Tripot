import { bc5, moitie, octetsBc5, type Canaux } from "../../games/common/matter/bc5.js";
import { MATIERES, type Matiere } from "./matiere.glsl.js";
import infos from "../../games/common/matter/sheets/sheets.json";
import { SHEETS_OF } from "../../games/theheist/matters.js";

/*
 * Étude 3D : les feuilles de matières. Deux textures à étages, communes à tout le lieu : changer de matière ne change ni de
 * texture ni d'appel de dessin. Ici, rien ne dépend d'un moteur : on rend des octets, chacun les envoie à sa façon.
 */

export type Couche = keyof typeof infos;
export const COUCHES = SHEETS_OF.casino;
const URLS = import.meta.glob<string>("../../games/common/matter/sheets/*.webp", { query: "?url", import: "default", eager: true });

/** Réglage d'une matière : sa couche, la force de son relief, métal, rugosité ajoutée, duvet d'étoffe, peau. */
interface Reglage {
  c: Couche;
  relief?: number;
  metal?: number;
  rug?: number;
  duvet?: number;
  calme?: number;
  peau?: number;
  /** Répétitions en plus : une étoffe de personnage est plus fine qu'un rideau. */
  serre?: number;
  /** Teintes propres, quand la couche est partagée. */
  uni?: number;
}
const R: Record<Matiere, Reglage> = {
  peint: { c: "lisse", rug: 0.1, relief: 0.6, calme: 0.2 }, noyer: { c: "noyer" }, lambris: { c: "lambris" }, moquette: { c: "moquette", duvet: 0.25 }, marbre: { c: "marbre" }, papier: { c: "papier", relief: 1.3 },
  feutre: { c: "feutre", duvet: 0.45 }, velours: { c: "velours", duvet: 0.9 }, cuir: { c: "cuir", serre: 1.5 }, tissu: { c: "tissu", duvet: 0.35, serre: 1.25 },
  laiton: { c: "laiton", metal: 1, rug: 0.05, relief: 0.4, uni: 0.8 }, acier: { c: "laiton", metal: 0.4, rug: 0.2, relief: 0.12, uni: 0.7 }, porcelaine: { c: "lisse", rug: -0.40, relief: 0.5 }, peau: { c: "lisse", rug: -0.02, relief: 2.2, peau: 1 },
  cheveux: { c: "noyer", rug: 0.18, relief: 1, serre: 3, uni: 0.1 }, lueur: { c: "lisse" }, platre: { c: "lisse", rug: 0.42, relief: 0.15 },
  pave: { c: "pave" }, brique: { c: "brique" }, enduit: { c: "enduit", relief: 0.4 }, beton: { c: "beton", relief: 0.55 }, faience: { c: "faience" }, inox: { c: "laiton", metal: 0.85, rug: 0.04, relief: 0.2, uni: 0.85 },
};

export interface Tables {
  m0: Float32Array;
  m1: Float32Array;
  bas: Float32Array;
  haut: Float32Array;
}
/** Une autre voie pour le noyer, le temps d'une comparaison : ses fichiers sont dans essais/. */
export type Bois = "noyer_code" | "noyer_blender";
const ESSAIS = import.meta.glob<string>("./essais/*.webp", { query: "?url", import: "default", eager: true });
const FICHES = import.meta.glob<Record<string, { bas: number[]; haut: number[] }>>("./essais/essais.json", { import: "default", eager: true });

export function tables(bois?: Bois): Tables {
  const n = MATIERES.length;
  const t: Tables = { m0: new Float32Array(n * 4), m1: new Float32Array(n * 4), bas: new Float32Array(n * 4), haut: new Float32Array(n * 4) };
  MATIERES.forEach((id, i) => {
    const r = R[id];
    const f = r.c === "noyer" && bois ? { ...infos[r.c], ...FICHES["./essais/essais.json"]![bois]! } : infos[r.c];
    const k = r.serre ?? 1;
    t.m0.set([Math.max(0, COUCHES.indexOf(r.c)), k / f.cote[0]!, k / f.cote[1]!, r.relief ?? 1], i * 4);
    t.m1.set([r.metal ?? 0, (r.rug ?? 0) + 0.5 * (1 - (r.calme ?? 1)), r.duvet ?? 0, r.peau ?? 0], i * 4);
    const mix = (v: number): number => 1 + (v - 1) * (1 - (r.uni ?? 0));
    t.bas.set([...f.bas.map(mix), (1 - f.bas[1]!) / Math.max(1e-3, f.haut[1]! - f.bas[1]!)], i * 4);
    t.haut.set([...f.haut.map(mix), r.calme ?? 1], i * 4);
  });
  return t;
}

/** Une taille de mipmap des deux textures : toutes les couches à la suite. */
export interface Etage {
  cote: number;
  relief: Uint8Array;
  grain: Uint8Array;
}
export interface Feuilles {
  cote: number;
  couches: number;
  compressees: boolean;
  etages: Etage[];
  /** Octets reçus du réseau, octets en mémoire vidéo, puis temps de décodage et de compression (ms). */
  poids: number;
  memoire: number;
  decode: number;
  compresse: number;
}

/** Chaque tuile garde une marge de son propre motif : le filtre du WebP bave d'une tuile à l'autre. */
const MARGE = 16;
/** Les quatre tuiles d'une image grise. Le bas de la feuille est au bas de l'image. */
async function decoupe(url: string, n: number): Promise<{ c: Canaux; octets: number }> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} : ${r.status}`);
  const b = await r.blob();
  const im = await createImageBitmap(b, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const w = (n + 2 * MARGE) * 2;
  const g = new OffscreenCanvas(w, w).getContext("2d", { willReadFrequently: true })!;
  g.drawImage(im, 0, 0);
  im.close();
  const px = g.getImageData(0, 0, w, w).data;
  const tuile = (x0: number, y0: number): Uint8Array => {
    const out = new Uint8Array(n * n);
    // L'image a son haut en premier, la texture son bas.
    for (let y = 0, o = 0; y < n; y++) for (let x = 0, i = (((y0 ? w / 2 : 0) + MARGE + n - 1 - y) * w + (x0 ? w / 2 : 0) + MARGE) * 4; x < n; x++, i += 4) out[o++] = px[i]!;
    return out;
  };
  return { c: [tuile(0, 0), tuile(n, 0), tuile(0, n), tuile(n, n)], octets: b.size };
}

export async function charge(cote: 512 | 1024, compressees: boolean, bois?: Bois): Promise<Feuilles> {
  const L = COUCHES.length;
  const t0 = performance.now();
  const lues = await Promise.all(COUCHES.map((c) => decoupe(c === "noyer" && bois ? ESSAIS[`./essais/${bois}-${cote}.webp`]! : URLS[`../../games/common/matter/sheets/${c}-${cote}.webp`]!, cote)));
  const t1 = performance.now();
  const etages: Etage[] = [];
  let niveau = lues.map((l) => l.c);
  for (let n: number = cote; ; n >>= 1) {
    const pas = compressees ? octetsBc5(n) : n * n * 2;
    const e: Etage = { cote: n, relief: new Uint8Array(pas * L), grain: new Uint8Array(pas * L) };
    niveau.forEach(([x, y, r, g], k) => {
      if (compressees) bc5(x, y, n, e.relief, pas * k), bc5(r, g, n, e.grain, pas * k);
      else for (let i = 0, o = pas * k; i < n * n; i++, o += 2) (e.relief[o] = x[i]!), (e.relief[o + 1] = y[i]!), (e.grain[o] = r[i]!), (e.grain[o + 1] = g[i]!);
    });
    etages.push(e);
    if (n === 1) break;
    niveau = niveau.map((c) => moitie(c, n));
    // Laisse respirer la page entre deux tailles.
    await new Promise((ok) => setTimeout(ok));
  }
  return { cote, couches: L, compressees, etages, poids: lues.reduce((s, l) => s + l.octets, 0), memoire: etages.reduce((s, e) => s + e.relief.length + e.grain.length, 0), decode: t1 - t0, compresse: performance.now() - t1 };
}
