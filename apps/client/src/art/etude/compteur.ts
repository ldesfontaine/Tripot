/*
 * Étude 3D : compte ce que n'importe quel moteur demande à WebGL2, à la porte du contexte : appels de dessin, triangles, octets gardés
 * en mémoire vidéo. Mêmes règles pour tous, sans croire les compteurs de chacun.
 */
type GL = WebGL2RenderingContext;
const PAR_TEXEL: Record<number, number> = {
  0x8229: 1, 0x822b: 2, 0x8051: 3, 0x8058: 4, 0x8c41: 3, 0x8c43: 4, 0x8059: 4, 0x822d: 2, 0x822f: 4, 0x881b: 6, 0x881a: 8, 0x822e: 4, 0x8230: 8, 0x8815: 12, 0x8814: 16, 0x8c3a: 4, 0x8c3d: 4,
  0x81a5: 2, 0x81a6: 4, 0x8cac: 4, 0x88f0: 4, 0x8cad: 8, 0x1908: 4, 0x1907: 3, 0x8d62: 2, 0x1903: 1, 0x8227: 2,
};
/** Octets par bloc de 4 × 4 des formats compressés. */
const PAR_BLOC: Record<number, number> = { 0x83f0: 8, 0x83f1: 8, 0x83f3: 16, 0x8dbb: 8, 0x8dbd: 16, 0x8e8c: 16, 0x8e8d: 16 };
const etages = (w: number, h: number, n: number): number => Array.from({ length: n }, (_, i) => Math.max(1, w >> i) * Math.max(1, h >> i)).reduce((a, b) => a + b, 0);

export interface Compte {
  appels: number;
  triangles: number;
  /** Octets gardés : textures, cibles de rendu, tampons. */
  textures: number;
  cibles: number;
  tampons: number;
  /** Formats inconnus rencontrés : le total serait faux. */
  inconnus: Set<number>;
}

export function compte(gl: GL): Compte {
  const c: Compte = { appels: 0, triangles: 0, textures: 0, cibles: 0, tampons: 0, inconnus: new Set() };
  const g = gl as unknown as Record<string, (...a: any[]) => any>;
  const garde = { textures: new Map<object, Map<string, number>>(), cibles: new Map<object, number>(), tampons: new Map<object, number>() };
  let lie: object | null = null;
  const parUnite = new Map<string, object | null>();
  let unite = 0;
  let rendu: object | null = null;
  const tampon = new Map<number, object | null>();
  let vao: object | null = null;
  const indices = new Map<object | null, object | null>();
  const wrap = (nom: string, f: (a: any[]) => void): void => {
    const vrai = g[nom]!.bind(gl);
    g[nom] = (...a: any[]) => (f(a), vrai(...a));
  };
  const texel = (f: number): number => PAR_TEXEL[f] ?? (c.inconnus.add(f), 4);
  const face = (t: number): number => (t >= 0x8515 && t <= 0x851a ? 0x8513 : t);
  const pose = (cible: number, cle: string, octets: number): void => {
    lie = parUnite.get(`${unite}:${face(cible)}`) ?? null;
    if (!lie) return;
    let m = garde.textures.get(lie);
    if (!m) garde.textures.set(lie, (m = new Map()));
    c.textures += octets - (m.get(cle) ?? 0);
    m.set(cle, octets);
  };
  wrap("activeTexture", ([u]) => void (unite = u));
  wrap("bindTexture", ([t, o]) => void parUnite.set(`${unite}:${t}`, o));
  wrap("texStorage2D", ([t, n, f, w, h]) => pose(t, "tout", etages(w, h, n) * texel(f) * (t === 0x8513 ? 6 : 1)));
  wrap("texStorage3D", ([t, n, f, w, h, d]) => pose(t, "tout", PAR_BLOC[f] ? Array.from({ length: n }, (_, i) => Math.ceil(Math.max(1, w >> i) / 4) * Math.ceil(Math.max(1, h >> i) / 4)).reduce((a, b) => a + b, 0) * PAR_BLOC[f]! * d : etages(w, h, n) * texel(f) * d));
  wrap("texImage2D", (a) => {
    const [t, l, f] = a;
    const [w, h] = a.length >= 9 ? [a[3], a[4]] : [a[5]?.width ?? 0, a[5]?.height ?? 0];
    pose(t, `${t}:${l}`, w * h * texel(f));
  });
  wrap("texImage3D", ([t, l, f, w, h, d]) => pose(t, `${t}:${l}`, w * h * d * texel(f)));
  wrap("compressedTexImage3D", ([t, l, , , , , , v]) => pose(t, `${t}:${l}`, v?.byteLength ?? 0));
  wrap("compressedTexImage2D", ([t, l, , , , , v]) => pose(t, `${t}:${l}`, v?.byteLength ?? 0));
  wrap("generateMipmap", ([t]) => {
    const o = parUnite.get(`${unite}:${t}`);
    const m = o && garde.textures.get(o);
    if (!m || m.has("tout")) return;
    const base = [...m].filter(([k]) => k.endsWith(":0")).reduce((s, [, v]) => s + v, 0);
    pose(t, "mips", base / 3);
  });
  wrap("deleteTexture", ([o]) => {
    for (const v of garde.textures.get(o)?.values() ?? []) c.textures -= v;
    garde.textures.delete(o);
  });
  wrap("bindRenderbuffer", ([, o]) => void (rendu = o));
  const cible = (octets: number): void => {
    if (!rendu) return;
    c.cibles += octets - (garde.cibles.get(rendu) ?? 0);
    garde.cibles.set(rendu, octets);
  };
  wrap("renderbufferStorage", ([, f, w, h]) => cible(w * h * texel(f)));
  wrap("renderbufferStorageMultisample", ([, n, f, w, h]) => cible(Math.max(1, n) * w * h * texel(f)));
  wrap("deleteRenderbuffer", ([o]) => void ((c.cibles -= garde.cibles.get(o) ?? 0), garde.cibles.delete(o)));
  wrap("bindVertexArray", ([o]) => void (vao = o));
  wrap("bindBuffer", ([t, o]) => void (t === 0x8893 ? indices.set(vao, o) : tampon.set(t, o)));
  wrap("bufferData", ([t, v]) => {
    const o = t === 0x8893 ? indices.get(vao) : tampon.get(t);
    if (!o) return;
    const n = typeof v === "number" ? v : (v?.byteLength ?? 0);
    c.tampons += n - (garde.tampons.get(o) ?? 0);
    garde.tampons.set(o, n);
  });
  wrap("deleteBuffer", ([o]) => void ((c.tampons -= garde.tampons.get(o) ?? 0), garde.tampons.delete(o)));
  const dessin = (mode: number, n: number, fois: number): void => {
    c.appels++;
    c.triangles += (mode === 4 ? n / 3 : mode === 5 || mode === 6 ? Math.max(0, n - 2) : 0) * fois;
  };
  wrap("drawArrays", ([m, , n]) => dessin(m, n, 1));
  wrap("drawElements", ([m, n]) => dessin(m, n, 1));
  wrap("drawRangeElements", ([m, , , n]) => dessin(m, n, 1));
  wrap("drawArraysInstanced", ([m, , n, k]) => dessin(m, n, k));
  wrap("drawElementsInstanced", ([m, n, , , k]) => dessin(m, n, k));
  return c;
}

/** Temps de la carte graphique par image, si le navigateur le dit (Chrome et Edge sur PC). */
export class Chrono {
  private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private readonly file: WebGLQuery[] = [];
  private ouvert = false;
  readonly releves: number[] = [];
  constructor(private readonly gl: GL) {
    this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  }
  get dispo(): boolean {
    return !!this.ext;
  }
  debut(): void {
    if (!this.ext || this.file.length > 8) return;
    const q = this.gl.createQuery()!;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.file.push(q);
    this.ouvert = true;
  }
  fin(): void {
    if (!this.ext) return;
    if (this.ouvert) this.gl.endQuery(this.ext.TIME_ELAPSED_EXT), (this.ouvert = false);
    while (this.file.length && this.gl.getQueryParameter(this.file[0]!, this.gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.file.shift()!;
      if (!this.gl.getParameter(this.ext.GPU_DISJOINT_EXT)) this.releves.push((this.gl.getQueryParameter(q, this.gl.QUERY_RESULT) as number) / 1e6);
      this.gl.deleteQuery(q);
    }
  }
}
