import { ARENA_H, ARENA_W, type ArenaDef, type Env, type Solid } from "@tripot/shared";
import { mixed, type Brush } from "./brush.js";

/*
 * Les lieux de TheStick, en aplats. Peu de choses : de grandes silhouettes presque ton sur ton au fond, du
 * vide, et quelques plateformes épaisses et sombres coiffées d'une couleur vive, la seule du lieu. Tout est
 * tracé au pinceau à chaque image, avec le reste : aucune texture, net à toute taille.
 */

export interface Tone {
  /** Fond, puis silhouettes, de la plus lointaine à la plus proche : presque la même couleur. */
  sky: number;
  far: number;
  mid: number;
  near: number;
  /** Halo pâle derrière la scène. */
  haze: number;
  /** Corps des plateformes, et la couleur vive du lieu. */
  body: number;
  edge: number;
  /** Petites marques sur les plateformes, à peine visibles. */
  mark: number;
}

export const TONES: Record<string, Tone> = {
  chantier: { sky: 0x33424f, far: 0x3a4a57, mid: 0x2b3843, near: 0x212c36, haze: 0x44596a, body: 0x0e151f, edge: 0x35d6a4, mark: 0x243142 },
  // Tons d'attente des autres lieux, avant leur dessin propre.
  toits: { sky: 0x4a4668, far: 0x534f73, mid: 0x3f3b5a, near: 0x35314d, haze: 0x6b6390, body: 0x14121f, edge: 0x5fd0c5, mark: 0x2b2740 },
  usine: { sky: 0x5b5346, far: 0x655c4e, mid: 0x4e473b, near: 0x423c32, haze: 0x7b6f5c, body: 0x17140f, edge: 0x8fd14f, mark: 0x302a22 },
  volcan: { sky: 0x4d4247, far: 0x574a50, mid: 0x41373c, near: 0x362e32, haze: 0x6d5960, body: 0x151012, edge: 0xff6a3d, mark: 0x2d2427 },
  roue: { sky: 0x7a6a55, far: 0x86745d, mid: 0x6a5b48, near: 0x5a4d3d, haze: 0xa08a6c, body: 0x1b1610, edge: 0xff5d7a, mark: 0x3a3026 },
  cave: { sky: 0x3b4640, far: 0x434f48, mid: 0x323c36, near: 0x2a322d, haze: 0x536258, body: 0x0e1310, edge: 0xd9c24a, mark: 0x222a25 },
  cirque: { sky: 0x55405f, far: 0x5f486a, mid: 0x483651, near: 0x3c2d44, haze: 0x775a85, body: 0x160f1a, edge: 0xffc83d, mark: 0x2e2235 },
  train: { sky: 0xa98f6a, far: 0xb59a74, mid: 0x957d5b, near: 0x7e694c, haze: 0xcdb287, body: 0x1f1811, edge: 0xd8472f, mark: 0x44372a },
  pistes: { sky: 0x8ea6b8, far: 0x9ab1c2, mid: 0x7d95a7, near: 0x6b8295, haze: 0xb4c8d6, body: 0x16202b, edge: 0xf6fbff, mark: 0x32414f },
  hotel: { sky: 0x4f5a4a, far: 0x596553, mid: 0x434d3f, near: 0x384035, haze: 0x6d7b64, body: 0x11150f, edge: 0xe0b254, mark: 0x282f24 },
  nuages: { sky: 0xc49a94, far: 0xd0a8a0, mid: 0xb28883, near: 0x9b7470, haze: 0xe6c0b2, body: 0x2a1c22, edge: 0xfff0d6, mark: 0x4d3840 },
};

/** Hasard fixe : le même décor à chaque image. */
const hash = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const L = -700;
const R = ARENA_W + 700;
const FLOOR = ARENA_H + 700;

/** Décalage d'un plan selon la caméra : 0 collé à l'écran, 1 à la profondeur du jeu. */
const drift = (b: Brush, cam: { x: number; y: number }, k: number): Brush => b.shift((cam.x - ARENA_W / 2) * (1 - k), (cam.y - ARENA_H / 2) * (1 - k));

export function backdrop(b: Brush, a: ArenaDef, cam: { x: number; y: number }, tick: number): void {
  const t = TONES[a.id] ?? TONES.chantier!;
  b.home().rect(L, -900, R - L, FLOOR + 900, t.sky);
  drift(b, cam, 0.1).halo(900, 420, 900, t.haze, 0.42);
  drift(b, cam, 0.2);
  // Tours lointaines, de guingois : une ville en travaux dans la brume.
  for (let k = 0; k < 9; k++) {
    const x = -420 + k * 285 + hash(k) * 90;
    const w = 130 + hash(k + 5) * 120;
    const y = 250 + hash(k + 9) * 260;
    b.start().line(x, y + hash(k + 2) * 40).line(x + w, y).line(x + w + 14, FLOOR).line(x - 14, FLOOR).close().fill(t.far);
  }
  drift(b, cam, 0.42);
  // Une carcasse d'immeuble, ses planchers à nu, et l'ombre d'une grue.
  for (const [x, w, y, n] of [[-330, 470, 330, 7], [1420, 520, 210, 8]] as const) {
    for (let k = 0; k < n; k++) b.rect(x, y + k * 128, w, 20, t.mid);
    for (let k = 0; k < 4; k++) b.rect(x + 16 + k * ((w - 60) / 3), y, 26, FLOOR, t.mid);
  }
  b.rect(1106, -500, 30, FLOOR + 500, t.mid).rect(1160, -500, 30, FLOOR + 500, t.mid);
  for (let k = 0; k < 15; k++) b.move(k % 2 ? 1121 : 1175, -480 + k * 92).line(k % 2 ? 1175 : 1121, -388 + k * 92).stroke(13, t.mid);
  drift(b, cam, 0.7);
  // Tas de gravats, tout en bas, et une masse sombre dans un coin.
  b.start().line(L, FLOOR);
  for (let k = 0; k <= 60; k++) b.line(L + ((R - L) * k) / 60, 880 - Math.sin(k * 0.37 + 0.6) * 24 - Math.sin(k * 0.91) * 13);
  b.line(R, FLOOR).close().fill(t.near);
  b.start().line(1470, -900).line(1700, 140).line(1640, 420).line(1790, 690).line(R, 760).line(R, -900).close().fill(t.near);
  b.shift(0, 0);
  void tick;
}

/** Une plateforme : un corps sombre, une tranche vive qui bave un peu, deux ou trois marques. */
export function slab(b: Brush, s: Solid, t: Tone, seed: number): void {
  const deep = s.thin ? 19 : Math.min(64, s.h + 6);
  b.rect(s.x, s.y + 2, s.w, deep, t.body);
  if (!s.thin)
    for (let k = 0; k < s.w / 74; k++) {
      const h = hash(seed * 17 + k);
      if (h > 0.5 && k * 74 + 60 < s.w) b.rect(s.x + 14 + k * 74 + h * 14, s.y + 30 + (k % 2) * 9, 14 + h * 10, 5, t.mark);
    }
  // La couleur : peinte sur le dessus, coupée en biseaux inégaux dessous.
  b.start().line(s.x - 3, s.y).line(s.x + s.w + 3, s.y);
  const n = Math.max(2, Math.round(s.w / 34));
  for (let k = n; k >= 0; k--) {
    const x = s.x - 3 + ((s.w + 6) * k) / n;
    const d = (s.thin ? 8 : 12) + hash(seed * 31 + k) * (s.thin ? 3 : 9);
    b.line(Math.min(s.x + s.w + 3, x + (k === 0 ? 0 : 5)), s.y + d);
    if (k) b.line(x - 11, s.y + d - 1);
  }
  b.close().fill(t.edge);
}

/** Chaîne : des maillons qui se suivent, un sur deux vu de côté. Elle part de (x0, y0) et pend jusqu'à (x1, y1). */
export function chain(b: Brush, x0: number, y0: number, x1: number, y1: number, color: number): void {
  const l = Math.hypot(x1 - x0, y1 - y0);
  const a = Math.atan2(y1 - y0, x1 - x0);
  const n = Math.max(1, Math.round(l / 21));
  for (let k = 0; k < n; k++) {
    const q = (k + 0.5) / n;
    b.at(x0 + (x1 - x0) * q, y0 + (y1 - y0) * q, a);
    if (k % 2) b.move(-11, 0).line(11, 0).stroke(4.5, color);
    else b.box(-13, -6, 26, 12, 6).stroke(4, color);
  }
  b.home();
}

export function stage(b: Brush, a: ArenaDef, env: Env, tick = 0): void {
  const t = TONES[a.id] ?? TONES.chantier!;
  const first = a.solids.length;
  props(b, a, t, tick);
  env.solids.forEach((s, k) => {
    const m = a.movers?.[k - first];
    if (m?.kind === "swing") {
      // Une poutrelle au bout de deux chaînes : elles se rejoignent plus haut, hors du cadre.
      for (const x of [s.x + 26, s.x + s.w - 26]) chain(b, m.x + (x - s.x - s.w / 2) * 0.7, m.y, x, s.y, t.body);
    } else if (m?.kind === "lift") for (const x of [s.x + 14, s.x + s.w - 14]) b.rect(x - 2, -900, 4, s.y + 900, t.body);
    slab(b, s, t, k + 1);
  });
}

/**
 * Les masses de couleur du lieu, derrière les plateformes : un ou deux objets pleins, propres à chaque
 * endroit, à la profondeur du jeu. Du décor : on passe devant.
 */
function props(b: Brush, a: ArenaDef, t: Tone, tick: number): void {
  if (a.id !== "chantier") return;
  // Un grand panneau rond planté sur le bloc de gauche, barré d'une flèche.
  b.move(214, 604).line(208, 470).stroke(11, mixed(t.edge, t.body, 0.55));
  b.disc(206, 408, 72, t.edge);
  b.at(206, 408, -0.06).rect(-40, -9, 52, 18, t.body).points([8, -26, 44, 0, 8, 26]).fill(t.body).home();
  // Une bâche accrochée au bloc de droite, qui claque un peu.
  const w = (k: number) => Math.sin(tick / 23 + k * 1.3) * 5;
  b.start().line(1328, 604).line(1452, 604).line(1458 + w(1), 700).line(1440 + w(2), 790).line(1416 + w(2), 752).line(1390 + w(3), 812).line(1362 + w(3), 760).line(1338 + w(4), 778).line(1324 + w(4), 690).close().fill(t.edge);
}
