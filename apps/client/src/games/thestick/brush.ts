/*
 * Le pinceau de TheStick : tout ce qui bouge (bonshommes, objets, dangers, étincelles, halos) s'écrit
 * dans un seul tampon de sommets, réutilisé d'une image à l'autre, et part en un seul appel de dessin.
 * Rien n'est créé en jeu : ni objet, ni tableau.
 *
 * Couleurs en alpha prémultiplié : un sommet sans opacité ajoute sa lumière au lieu de couvrir. L'encre
 * et les lueurs (lampes, éclairs, explosions) vivent donc dans le même maillage.
 */

export const INK = 0x22142a;

/** Sommets au plus ; les indices tiennent sur 16 bits. */
const VERTS = 60_000;
const INDICES = 180_000;
/** Points d'un tracé au plus. */
const POINTS = 512;

/** Cercles unité, du plus grossier au plus fin. */
const CIRCLES = [8, 12, 18, 28, 44].map((n) => {
  const t = new Float32Array((n + 1) * 2);
  for (let k = 0; k <= n; k++) {
    t[k * 2] = Math.cos((k / n) * Math.PI * 2);
    t[k * 2 + 1] = Math.sin((k / n) * Math.PI * 2);
  }
  return t;
});
const circleFor = (r: number): Float32Array => CIRCLES[r < 3 ? 0 : r < 8 ? 1 : r < 26 ? 2 : r < 80 ? 3 : 4]!;

export class Brush {
  /** x, y, couleur (rvba sur 32 bits). */
  readonly floats = new Float32Array(VERTS * 3);
  readonly colors = new Uint32Array(this.floats.buffer);
  readonly indices = new Uint16Array(INDICES);
  verts = 0;
  count = 0;

  // Repère courant : rotation, échelle, position.
  private ma = 1;
  private mb = 0;
  private mc = 0;
  private md = 1;
  private mx = 0;
  private my = 0;
  /** Décalage appliqué à tous les repères : un objet qui rejoint la main. */
  private ox = 0;
  private oy = 0;
  /** Tracé en cours, dans le repère du monde. */
  private readonly path = new Float32Array(POINTS * 2);
  private n = 0;
  private closed = false;
  // Découpe d'un contour creux : voisins de chaque point.
  private readonly next = new Uint16Array(POINTS);
  private readonly prev = new Uint16Array(POINTS);

  begin(): void {
    this.verts = this.count = this.n = 0;
    this.home();
  }

  // --- Repère -----------------------------------------------------------------------------------

  /** Les tracés suivants se font autour de (x, y), tournés de `a`, à l'échelle (sx, sy). */
  at(x: number, y: number, a = 0, sx = 1, sy = sx): this {
    const c = Math.cos(a);
    const s = Math.sin(a);
    this.ma = c * sx;
    this.mb = s * sx;
    this.mc = -s * sy;
    this.md = c * sy;
    this.mx = x + this.ox;
    this.my = y + this.oy;
    return this;
  }

  /** Déplace tout ce qui suit, jusqu'à `shift(0, 0)`. */
  shift(x: number, y: number): this {
    this.ox = x;
    this.oy = y;
    return this.home();
  }

  home(): this {
    this.ma = this.md = 1;
    this.mb = this.mc = 0;
    this.mx = this.ox;
    this.my = this.oy;
    return this;
  }

  // --- Sommets ------------------------------------------------------------------------------------

  private full(verts: number, indices: number): boolean {
    return this.verts + verts > VERTS || this.count + indices > INDICES;
  }

  /** Sommet déjà dans le repère du monde. */
  private put(x: number, y: number, color: number): number {
    const i = this.verts++;
    this.floats[i * 3] = x;
    this.floats[i * 3 + 1] = y;
    this.colors[i * 3 + 2] = color;
    return i;
  }

  private tri(a: number, b: number, c: number): void {
    this.indices[this.count++] = a;
    this.indices[this.count++] = b;
    this.indices[this.count++] = c;
  }

  // --- Tracés ---------------------------------------------------------------------------------------

  move(x: number, y: number): this {
    this.n = 0;
    this.closed = false;
    return this.line(x, y);
  }

  line(x: number, y: number): this {
    if (this.n >= POINTS) return this;
    this.path[this.n * 2] = this.ma * x + this.mc * y + this.mx;
    this.path[this.n * 2 + 1] = this.mb * x + this.md * y + this.my;
    this.n++;
    return this;
  }

  curve(cx: number, cy: number, x: number, y: number, steps = 8): this {
    // Le départ est relu dans le repère du monde : la courbe s'y calcule directement.
    const x0 = this.path[this.n * 2 - 2]!;
    const y0 = this.path[this.n * 2 - 1]!;
    const x1 = this.ma * cx + this.mc * cy + this.mx;
    const y1 = this.mb * cx + this.md * cy + this.my;
    const x2 = this.ma * x + this.mc * y + this.mx;
    const y2 = this.mb * x + this.md * y + this.my;
    for (let k = 1; k <= steps && this.n < POINTS; k++) {
      const t = k / steps;
      const u = 1 - t;
      this.path[this.n * 2] = u * u * x0 + 2 * u * t * x1 + t * t * x2;
      this.path[this.n * 2 + 1] = u * u * y0 + 2 * u * t * y1 + t * t * y2;
      this.n++;
    }
    return this;
  }

  /** Arc, ajouté au tracé en cours (ou début d'un nouveau après `move` absent). */
  arc(x: number, y: number, r: number, a0: number, a1: number, steps = 12): this {
    for (let k = 0; k <= steps; k++) {
      const a = a0 + ((a1 - a0) * k) / steps;
      this.line(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    return this;
  }

  /** Commence un tracé vide : pour enchaîner sur un arc ou une liste de points. */
  start(): this {
    this.n = 0;
    this.closed = false;
    return this;
  }

  /** Contour fermé à partir de points constants [x, y, x, y…]. */
  points(pts: ArrayLike<number>): this {
    this.start();
    for (let k = 0; k < pts.length; k += 2) this.line(pts[k]!, pts[k + 1]!);
    return this.close();
  }

  close(): this {
    this.closed = true;
    return this;
  }

  /** Trait à bouts et angles ronds. */
  stroke(width: number, color: number, alpha = 1): this {
    // Style en aplats : un cerne d'encre ne se dessine pas.
    if (color === INK) return this;
    const c = pack(color, alpha);
    const r = width / 2;
    const n = this.n;
    const last = this.closed ? n : n - 1;
    if (n === 1) return this.dot(this.path[0]!, this.path[1]!, r, c);
    if (this.full(n * 40, n * 60)) return this;
    // Un trait transparent ne doit pas se recouvrir lui-même : bande continue, sans pastilles aux angles.
    if (alpha < 1) return this.ribbon(r, c);
    // Écrit à plat, sans appel par segment : c'est la boucle la plus chaude du jeu.
    const { path: p, floats, colors, indices } = this;
    let v = this.verts;
    let q = this.count;
    for (let k = 0; k < last; k++) {
      const i = k * 2;
      const j = k + 1 === n ? 0 : i + 2;
      const dx = p[j]! - p[i]!;
      const dy = p[j + 1]! - p[i + 1]!;
      const l = r / (Math.sqrt(dx * dx + dy * dy) || 1);
      const nx = -dy * l;
      const ny = dx * l;
      for (let e = 0; e < 4; e++) {
        const o = (v + e) * 3;
        const at = e === 1 || e === 2 ? j : i;
        floats[o] = p[at]! + (e < 2 ? nx : -nx);
        floats[o + 1] = p[at + 1]! + (e < 2 ? ny : -ny);
        colors[o + 2] = c;
      }
      indices[q++] = v;
      indices[q++] = v + 1;
      indices[q++] = v + 2;
      indices[q++] = v;
      indices[q++] = v + 2;
      indices[q++] = v + 3;
      v += 4;
    }
    const t = circleFor(r);
    const m = t.length / 2 - 1;
    for (let k = 0; k < n; k++) {
      const x = p[k * 2]!;
      const y = p[k * 2 + 1]!;
      for (let e = 0; e < m; e++) {
        const o = (v + e) * 3;
        floats[o] = x + t[e * 2]! * r;
        floats[o + 1] = y + t[e * 2 + 1]! * r;
        colors[o + 2] = c;
        if (e < 2) continue;
        indices[q++] = v;
        indices[q++] = v + e - 1;
        indices[q++] = v + e;
      }
      v += m;
    }
    this.verts = v;
    this.count = q;
    return this;
  }

  /** Bande d'épaisseur constante le long du tracé, sans recouvrement. */
  private ribbon(r: number, c: number): this {
    const p = this.path;
    const n = this.n;
    const first = this.verts;
    for (let k = 0; k < n; k++) {
      const i = Math.max(0, k - 1) * 2;
      const j = Math.min(n - 1, k + 1) * 2;
      const dx = p[j]! - p[i]!;
      const dy = p[j + 1]! - p[i + 1]!;
      const l = Math.sqrt(dx * dx + dy * dy) || 1;
      const nx = (-dy / l) * r;
      const ny = (dx / l) * r;
      this.put(p[k * 2]! + nx, p[k * 2 + 1]! + ny, c);
      this.put(p[k * 2]! - nx, p[k * 2 + 1]! - ny, c);
      if (!k) continue;
      const a = first + k * 2;
      this.tri(a - 2, a - 1, a);
      this.tri(a - 1, a + 1, a);
    }
    return this;
  }

  private dot(x: number, y: number, r: number, c: number): this {
    const t = circleFor(r);
    const n = t.length / 2 - 1;
    if (this.full(n + 1, n * 3)) return this;
    const a = this.verts;
    for (let k = 0; k < n; k++) this.put(x + t[k * 2]! * r, y + t[k * 2 + 1]! * r, c);
    for (let k = 1; k < n - 1; k++) this.tri(a, a + k, a + k + 1);
    return this;
  }

  /** Remplit le contour en cours, creux compris (découpe par oreilles). */
  fill(color: number, alpha = 1): this {
    const n = this.n;
    if (n < 3 || this.full(n, n * 3)) return this;
    const c = pack(color, alpha);
    const p = this.path;
    const base = this.verts;
    let area = 0;
    for (let k = 0, j = n - 1; k < n; j = k++) {
      area += p[j * 2]! * p[k * 2 + 1]! - p[k * 2]! * p[j * 2 + 1]!;
      this.put(p[k * 2]!, p[k * 2 + 1]!, c);
      this.next[k] = (k + 1) % n;
      this.prev[k] = (k + n - 1) % n;
    }
    const sign = area > 0 ? 1 : -1;
    let left = n;
    let i = 0;
    let stuck = 0;
    while (left > 3 && stuck <= left) {
      const a = this.prev[i]!;
      const b = this.next[i]!;
      if (this.ear(a, i, b, sign)) {
        this.tri(base + a, base + i, base + b);
        this.next[a] = b;
        this.prev[b] = a;
        left--;
        stuck = 0;
      } else stuck++;
      i = b;
    }
    this.tri(base + this.prev[i]!, base + i, base + this.next[i]!);
    return this;
  }

  private ear(a: number, i: number, b: number, sign: number): boolean {
    const p = this.path;
    const ax = p[a * 2]!, ay = p[a * 2 + 1]!, bx = p[i * 2]!, by = p[i * 2 + 1]!, cx = p[b * 2]!, cy = p[b * 2 + 1]!;
    if (((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) * sign <= 0) return false;
    for (let k = this.next[b]!; k !== a; k = this.next[k]!) {
      const x = p[k * 2]!, y = p[k * 2 + 1]!;
      const u = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) * sign;
      const v = ((cx - bx) * (y - by) - (cy - by) * (x - bx)) * sign;
      const w = ((ax - cx) * (y - cy) - (ay - cy) * (x - cx)) * sign;
      // Un point posé sur le bord compte aussi : la couper laisserait un pli.
      if (u >= 0 && v >= 0 && w >= 0) return false;
    }
    return true;
  }

  // --- Formes toutes faites ------------------------------------------------------------------------------

  oval(x: number, y: number, rx: number, ry: number, color: number, alpha = 1): this {
    const t = circleFor(Math.max(rx, ry));
    const n = t.length / 2 - 1;
    if (this.full(n, n * 3)) return this;
    const c = pack(color, alpha);
    const a = this.verts;
    for (let k = 0; k < n; k++) {
      const px = x + t[k * 2]! * rx;
      const py = y + t[k * 2 + 1]! * ry;
      this.put(this.ma * px + this.mc * py + this.mx, this.mb * px + this.md * py + this.my, c);
    }
    for (let k = 1; k < n - 1; k++) this.tri(a, a + k, a + k + 1);
    return this;
  }

  disc(x: number, y: number, r: number, color: number, alpha = 1): this {
    return this.oval(x, y, r, r, color, alpha);
  }

  /** Disque cerné d'encre. */
  inked(x: number, y: number, r: number, color: number, ink = 4): this {
    return this.disc(x, y, r + ink * 0, color);
  }

  ring(x: number, y: number, r: number, width: number, color: number, alpha = 1): this {
    const t = circleFor(r);
    const n = t.length / 2 - 1;
    if (this.full(n * 2, n * 6)) return this;
    const c = pack(color, alpha);
    const a = this.verts;
    for (let k = 0; k < n; k++)
      for (let side = -1; side <= 1; side += 2) {
        const q = r + (side * width) / 2;
        const px = x + t[k * 2]! * q;
        const py = y + t[k * 2 + 1]! * q;
        this.put(this.ma * px + this.mc * py + this.mx, this.mb * px + this.md * py + this.my, c);
      }
    for (let k = 0; k < n; k++) {
      const i = a + k * 2;
      const j = a + ((k + 1) % n) * 2;
      this.tri(i, i + 1, j);
      this.tri(i + 1, j + 1, j);
    }
    return this;
  }

  rect(x: number, y: number, w: number, h: number, color: number, alpha = 1): this {
    return this.start().line(x, y).line(x + w, y).line(x + w, y + h).line(x, y + h).close().fill(color, alpha);
  }

  /** Rectangle aux coins ronds, comme tracé (à remplir ou à cerner ensuite). */
  box(x: number, y: number, w: number, h: number, r: number): this {
    const q = Math.PI / 2;
    this.start();
    this.arc(x + w - r, y + r, r, -q, 0, 4).arc(x + w - r, y + h - r, r, 0, q, 4).arc(x + r, y + h - r, r, q, q * 2, 4).arc(x + r, y + r, r, q * 2, q * 3, 4);
    return this.close();
  }

  /** Forme pleine cernée d'encre, à partir de points constants. */
  shape(pts: ArrayLike<number>, color: number, ink = 4, line = INK): this {
    this.points(pts).fill(color);
    return this.stroke(ink, line);
  }

  // --- Lumière ------------------------------------------------------------------------------------------------

  /** Halo rond : la lumière s'ajoute à ce qui est dessous et s'éteint vers le bord. */
  halo(x: number, y: number, r: number, color: number, strength = 1): this {
    const t = circleFor(Math.max(r, 30));
    const n = t.length / 2 - 1;
    if (this.full(n * 2 + 1, n * 9)) return this;
    const mid = glow(color, strength * 0.34);
    const heart = this.put(this.ma * x + this.mc * y + this.mx, this.mb * x + this.md * y + this.my, glow(color, strength));
    // Deux couronnes : la chute de lumière est douce, sans disque visible.
    for (let k = 0; k < n; k++)
      for (let ring = 0; ring < 2; ring++) {
        const q = ring ? r : r * 0.42;
        const px = x + t[k * 2]! * q;
        const py = y + t[k * 2 + 1]! * q;
        this.put(this.ma * px + this.mc * py + this.mx, this.mb * px + this.md * py + this.my, ring ? 0 : mid);
      }
    for (let k = 0; k < n; k++) {
      const i = heart + 1 + k * 2;
      const j = heart + 1 + ((k + 1) % n) * 2;
      this.tri(heart, i, j);
      this.tri(i, i + 1, j);
      this.tri(i + 1, j + 1, j);
    }
    return this;
  }

  /** Bande de lumière autour d'un segment, éteinte à `spread`. */
  beam(x0: number, y0: number, x1: number, y1: number, spread: number, color: number, strength: number): this {
    if (this.full(6, 12)) return this;
    const ax = this.ma * x0 + this.mc * y0 + this.mx, ay = this.mb * x0 + this.md * y0 + this.my;
    const bx = this.ma * x1 + this.mc * y1 + this.mx, by = this.mb * x1 + this.md * y1 + this.my;
    const l = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2) || 1;
    const tx = (bx - ax) / l, ty = (by - ay) / l;
    const nx = -ty * spread, ny = tx * spread;
    const c = glow(color, strength);
    const a = this.put(ax, ay, c);
    this.put(bx, by, c);
    this.put(ax + nx - tx * spread * 0.5, ay + ny - ty * spread * 0.5, 0);
    this.put(bx + nx + tx * spread * 0.5, by + ny + ty * spread * 0.5, 0);
    this.put(ax - nx - tx * spread * 0.5, ay - ny - ty * spread * 0.5, 0);
    this.put(bx - nx + tx * spread * 0.5, by - ny + ty * spread * 0.5, 0);
    this.tri(a, a + 1, a + 2);
    this.tri(a + 1, a + 3, a + 2);
    this.tri(a, a + 4, a + 1);
    this.tri(a + 1, a + 4, a + 5);
    this.tri(a, a + 2, a + 4);
    this.tri(a + 1, a + 5, a + 3);
    return this;
  }

  /** Traînée qui s'effile : largeur et opacité pleines en tête, nulles en queue. Points du plus ancien au plus récent. */
  streak(xs: ArrayLike<number>, ys: ArrayLike<number>, from: number, n: number, size: number, width: number, color: number, alpha: number, light = false): this {
    if (n < 2 || this.full(n * 2, n * 6)) return this;
    const first = this.verts;
    for (let k = 0; k < n; k++) {
      const i = (from + k) % size;
      const a = (from + Math.max(0, k - 1)) % size;
      const b = (from + Math.min(n - 1, k + 1)) % size;
      const dx = xs[b]! - xs[a]!;
      const dy = ys[b]! - ys[a]!;
      const l = Math.sqrt(dx * dx + dy * dy) || 1;
      const q = k / (n - 1);
      const w = (width / 2) * q;
      const c = light ? glow(color, alpha * q) : pack(color, alpha * q);
      this.put(xs[i]! + (-dy / l) * w, ys[i]! + (dx / l) * w, c);
      this.put(xs[i]! - (-dy / l) * w, ys[i]! - (dx / l) * w, c);
      if (!k) continue;
      const v = first + k * 2;
      this.tri(v - 2, v - 1, v);
      this.tri(v - 1, v + 1, v);
    }
    return this;
  }

  /** Surface balayée entre deux lignes (le milieu et la pointe d'une lame), pleine en tête, éteinte en queue. */
  sweep(x0: ArrayLike<number>, y0: ArrayLike<number>, x1: ArrayLike<number>, y1: ArrayLike<number>, from: number, n: number, size: number, color: number, alpha: number): this {
    if (n < 2 || this.full(n * 2, n * 6)) return this;
    const first = this.verts;
    for (let k = 0; k < n; k++) {
      const i = (from + k) % size;
      const q = (k / (n - 1)) ** 1.5;
      this.put(x0[i]!, y0[i]!, pack(color, alpha * q * 0.15));
      this.put(x1[i]!, y1[i]!, pack(color, alpha * q));
      if (!k) continue;
      const v = first + k * 2;
      this.tri(v - 2, v - 1, v);
      this.tri(v - 1, v + 1, v);
    }
    return this;
  }
}

/** Couleur prémultipliée, dans l'ordre des octets attendu par la carte (rvba). */
export function pack(color: number, alpha: number): number {
  const a = alpha <= 0 ? 0 : alpha >= 1 ? 1 : alpha;
  return ((Math.round(a * 255) << 24) | (Math.round((color & 255) * a) << 16) | (Math.round(((color >> 8) & 255) * a) << 8) | Math.round(((color >> 16) & 255) * a)) >>> 0;
}

/** Lumière : la couleur s'ajoute, sans rien couvrir. */
export const glow = (color: number, strength: number): number => (pack(color, strength) & 0xffffff) >>> 0;

/** Mélange de deux couleurs (0 : la première). */
export function mixed(a: number, b: number, t: number): number {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  const ch = (s: number) => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * k) << s;
  return ch(16) | ch(8) | ch(0);
}
