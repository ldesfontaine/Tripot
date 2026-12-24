import { ARENA_H, ARENA_W, BEAM, CRACK, Hz, WARN, beamAt, broken, cloudAt, falling, hazardPhase, hazardSide, ropesOf, type ArenaDef, type Env, type Hazard, type Solid } from "@tripot/shared";
import { mixed, type Brush } from "./brush.js";
import { aimAt, front, grain, landmark, lookOf, props, slopes, treads } from "./dress.js";

/*
 * Les lieux de TheStick, en aplats. Peu de choses : de grandes silhouettes presque ton sur ton au fond, du
 * vide, quelques plateformes épaisses et sombres coiffées d'une couleur vive, la seule du lieu, et une ou
 * deux masses de cette couleur. Tout est tracé au pinceau à chaque image, avec le reste : aucune texture,
 * net à toute taille. Les joueurs restent ce qu'il y a de plus clair à l'écran.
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
  chantier: { sky: 0x423e36, far: 0x4a463c, mid: 0x37332c, near: 0x2b2822, haze: 0x5d574a, body: 0x12110f, edge: 0x2f74f2, mark: 0x2b2824 },
  toits: { sky: 0x333953, far: 0x3b415e, mid: 0x2b3047, near: 0x212538, haze: 0x505078, body: 0x0f111a, edge: 0xc93f2e, mark: 0x232739 },
  usine: { sky: 0x4a4030, far: 0x534936, mid: 0x3e3628, near: 0x302a1f, haze: 0x685b42, body: 0x14110c, edge: 0xf0dcae, mark: 0x2d271e },
  volcan: { sky: 0x3c3231, far: 0x463c39, mid: 0x312928, near: 0x251f1f, haze: 0x6d372a, body: 0x0f0c0c, edge: 0xf0371f, mark: 0x2a2221 },
  roue: { sky: 0x5c3a15, far: 0x65411a, mid: 0x4e3013, near: 0x3e260f, haze: 0x845619, body: 0x17110b, edge: 0x5a45e0, mark: 0x33281c },
  cave: { sky: 0x464440, far: 0x504d48, mid: 0x383634, near: 0x2c2927, haze: 0x706148, body: 0x100f0e, edge: 0xb3223f, mark: 0x292724 },
  cirque: { sky: 0x45314c, far: 0x4f3958, mid: 0x38273e, near: 0x2b1e31, haze: 0x634774, body: 0x130c15, edge: 0xf7efe0, mark: 0x2a1e2e },
  train: { sky: 0x683e03, far: 0x724607, mid: 0x573305, near: 0x452908, haze: 0x8f5d11, body: 0x18110a, edge: 0xc92a1b, mark: 0x35281a },
  pistes: { sky: 0x2f4151, far: 0x374a5a, mid: 0x273847, near: 0x1f2e3c, haze: 0x3c5160, body: 0x111a24, edge: 0xffffff, mark: 0x263443 },
  hotel: { sky: 0x513e2c, far: 0x5a4632, mid: 0x443422, near: 0x35281b, haze: 0x7c5c30, body: 0x15100b, edge: 0x8436b5, mark: 0x30261c },
  nuages: { sky: 0x5e3131, far: 0x673837, mid: 0x522929, near: 0x442122, haze: 0x854e47, body: 0x1f1416, edge: 0x2746c8, mark: 0x3a2829 },
};
export const toneOf = (id: string): Tone => TONES[id] ?? TONES.chantier!;
/** Les couleurs d'un terrain, à l'heure où on le joue. */
export const toneFor = (a: ArenaDef): Tone => lookOf(a, toneOf(a.place ?? a.id)).tone;
/** Rangs des solides où l'on ne marche pas : plafonds, murs. */
export const bareOf = (a: ArenaDef): ReadonlySet<number> => lookOf(a, toneOf(a.place ?? a.id)).bare;
/** Où regarder ce terrain, dans une fenêtre de cette taille. */
export const viewOf = (a: ArenaDef, width: number, height: number): { x: number; y: number; z: number } => aimAt(lookOf(a, toneOf(a.place ?? a.id)).frame, width, height);

/** Hasard fixe : le même décor à chaque image. */
const hash = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const wrap = (v: number, n: number): number => ((v % n) + n) % n;

const L = -700;
const R = ARENA_W + 700;
const FLOOR = ARENA_H + 700;
const TOP = -900;

/** Décalage d'un plan selon la caméra : 0 collé à l'écran, 1 à la profondeur du jeu. */
const drift = (b: Brush, cam: { x: number; y: number }, k: number): Brush => b.shift((cam.x - ARENA_W / 2) * (1 - k), (cam.y - ARENA_H / 2) * (1 - k));

/** Relief qui remplit le bas de l'écran. */
function ground(b: Brush, color: number, at: (x: number) => number, step = 40): void {
  // Tranche par tranche : le contour entier serait trop long à découper.
  for (let x = L; x < R; x += step) b.start().line(x, at(x)).line(x + step + 0.6, at(x + step + 0.6)).line(x + step + 0.6, FLOOR).line(x, FLOOR).close().fill(color);
}
const quad = (b: Brush, color: number, ...p: number[]): void => void b.points(p).fill(color);

type Paint = (b: Brush, t: Tone, cam: { x: number; y: number }, tick: number) => void;

/** Ce qu'il y a derrière : trois plans, jamais plus. */
const BACKS: Record<string, Paint> = {
  chantier(b, t, cam) {
    drift(b, cam, 0.2);
    for (let k = 0; k < 9; k++) {
      const x = -420 + k * 285 + hash(k) * 90;
      const w = 130 + hash(k + 5) * 120;
      const y = 250 + hash(k + 9) * 260;
      quad(b, t.far, x, y + hash(k + 2) * 40, x + w, y, x + w + 14, FLOOR, x - 14, FLOOR);
    }
    drift(b, cam, 0.42);
    for (const [x, w, y, n] of [[-330, 470, 330, 7], [1420, 520, 210, 8]] as const) {
      for (let k = 0; k < n; k++) b.rect(x, y + k * 128, w, 20, t.mid);
      for (let k = 0; k < 4; k++) b.rect(x + 16 + k * ((w - 60) / 3), y, 26, FLOOR, t.mid);
    }
    b.rect(1106, -500, 30, FLOOR + 500, t.mid).rect(1160, -500, 30, FLOOR + 500, t.mid);
    for (let k = 0; k < 15; k++) b.move(k % 2 ? 1121 : 1175, -480 + k * 92).line(k % 2 ? 1175 : 1121, -388 + k * 92).stroke(13, t.mid);
    drift(b, cam, 0.7);
    ground(b, t.near, (x) => 880 - Math.sin(x * 0.0079 + 0.6) * 24 - Math.sin(x * 0.02) * 13);
  },
  toits(b, t, cam) {
    // Une mer de toits pointus et de cheminées, une grosse lune.
    drift(b, cam, 0.12).disc(1180, 210, 118, mixed(t.haze, t.sky, 0.38));
    drift(b, cam, 0.25);
    for (let k = 0; k < 11; k++) {
      const x = -520 + k * 250;
      const y = 400 + hash(k + 3) * 130;
      quad(b, t.far, x, y + 90, x + 120, y, x + 250, y + 96, x + 250, FLOOR, x, FLOOR);
      b.rect(x + 160, y - 34, 30, 120, t.far);
    }
    drift(b, cam, 0.5);
    for (let k = 0; k < 8; k++) {
      const x = -560 + k * 350 + hash(k) * 60;
      const y = 590 + hash(k + 13) * 90;
      quad(b, t.mid, x, y + 120, x + 150, y, x + 330, y + 130, x + 330, FLOOR, x, FLOOR);
      b.rect(x + 210, y - 40, 40, 150, t.mid).rect(x + 203, y - 50, 54, 13, t.mid);
    }
    drift(b, cam, 0.75);
    ground(b, t.near, (x) => 880 + (Math.floor((x + 2000) / 160) % 2) * 26, 80);
  },
  usine(b, t, cam, tick) {
    // De grandes roues dentées qui tournent à peine, des cuves, des tuyaux.
    drift(b, cam, 0.2);
    for (const [x, y, r, n, v] of [[330, 330, 215, 14, 1], [1290, 440, 280, 18, -0.8]] as const) {
      b.disc(x, y, r, t.far);
      for (let k = 0; k < n; k++) b.at(x, y, (k / n) * 6.283 + (tick / 900) * v).rect(r - 14, -20, 44, 40, t.far);
      b.home().disc(x, y, r * 0.36, t.sky);
    }
    drift(b, cam, 0.45);
    for (const [x, w, y] of [[-260, 230, 470], [30, 170, 580], [1390, 250, 430], [1690, 190, 560]] as const) b.box(x, y, w, 900, 34).fill(t.mid);
    for (const y of [150, 205]) b.move(L, y).line(520, y).line(560, y + 40).line(560, 330).stroke(26, t.mid).move(R, y).line(1120, y).stroke(26, t.mid);
    drift(b, cam, 0.72);
    ground(b, t.near, (x) => 870 - (Math.floor((x + 3000) / 200) % 3) * 24, 100);
  },
  volcan(b, t, cam, tick) {
    // Le cratère au loin, des orgues de basalte, et une lueur qui respire.
    drift(b, cam, 0.15);
    quad(b, t.far, 60, FLOOR, 560, 330, 690, 372, 860, 366, 1000, 318, 1560, FLOOR);
    b.halo(780, 330, 300 + Math.sin(tick / 40) * 26, 0xff5a2a, 0.3);
    drift(b, cam, 0.48);
    for (let k = 0; k < 15; k++) {
      const x = k < 8 ? -640 + k * 92 : 1240 + (k - 8) * 104;
      const y = 380 + Math.abs(k < 8 ? k - 2 : k - 11) * 62 + hash(k) * 60;
      quad(b, t.mid, x, y + 24, x + 42, y, x + 92, y + 20, x + 92, FLOOR, x, FLOOR);
    }
    drift(b, cam, 0.8);
    ground(b, t.near, (x) => 905 - Math.sin(x * 0.01) * 16);
    // La coulée, tout en bas.
    ground(b, t.edge, (x) => 968 + Math.sin(x * 0.012 + tick / 50) * 9);
  },
  roue(b, t, cam) {
    // Fin d'après-midi : collines molles et chapiteaux au loin.
    drift(b, cam, 0.12).disc(430, 330, 96, mixed(t.haze, t.sky, 0.38));
    drift(b, cam, 0.22);
    ground(b, t.far, (x) => 610 - Math.sin(x * 0.0035 + 1) * 90);
    drift(b, cam, 0.45);
    for (const [x, w, y] of [[-420, 330, 560], [40, 240, 640], [1330, 270, 610], [1650, 340, 540]] as const) {
      quad(b, t.mid, x, y + 90, x + w / 2, y - 50, x + w, y + 90, x + w - 24, FLOOR, x + 24, FLOOR);
      b.rect(x + w / 2 - 3, y - 92, 6, 50, t.mid);
    }
    drift(b, cam, 0.75);
    ground(b, t.near, (x) => 868 - Math.sin(x * 0.006 + 2) * 28);
  },
  cave(b, t, cam) {
    // Voûtes de pierre, casiers à bouteilles, une ampoule nue.
    drift(b, cam, 0.25);
    for (let k = 0; k < 5; k++) {
      const x = -330 + k * 480;
      b.start().line(x, FLOOR).line(x, 380).arc(x + 190, 380, 190, Math.PI, Math.PI * 2, 18).line(x + 380, FLOOR).close().fill(t.far);
    }
    drift(b, cam, 0.5);
    for (const x0 of [230, 1010]) for (let q = 0; q < 4; q++) for (let k = 0; k < 6; k++) b.ring(x0 + k * 62, 420 + q * 62, 24, 10, t.mid);
    for (const x of [-420, 1700]) b.rect(x, TOP, 330, FLOOR, t.mid);
    drift(b, cam, 0.8);
    ground(b, t.near, () => 872);
    b.rect(L, TOP, R - L, 830, t.near);
  },
  cirque(b, t, cam) {
    // Le chapiteau vu du dedans : de longs pans qui montent vers le mât.
    drift(b, cam, 0.2);
    // Symétriques, le pan du milieu reste clair : c'est là que tombe la lumière.
    for (const m of [-1, 1]) for (const k of [0.6, 2.2, 3.8]) quad(b, t.far, 800 + m * k * 40, TOP, 800 + m * (k + 0.8) * 40, TOP, 800 + m * (k + 0.8) * 330, 640, 800 + m * k * 330, 640);
    drift(b, cam, 0.5);
    for (const s of [-1, 1]) {
      // Rideaux tirés.
      quad(b, t.mid, 800 + s * 1500, TOP, 800 + s * 640, TOP, 800 + s * 700, 260, 800 + s * 860, 560, 800 + s * 900, FLOOR, 800 + s * 1500, FLOOR);
    }
    drift(b, cam, 0.75);
    // Le public : des têtes, rien que des têtes.
    ground(b, t.near, () => 900);
    for (let k = 0; k < 46; k++) b.disc(L + 40 + k * 66 + hash(k) * 22, 896 + hash(k + 60) * 12, 25 + hash(k + 9) * 8, t.near);
  },
  train(b, t, cam, tick) {
    // Le désert file : buttes lentes, poteaux rapides.
    drift(b, cam, 0.1).disc(1230, 170, 84, mixed(t.haze, t.sky, 0.38));
    drift(b, cam, 0.25);
    for (let k = 0; k < 6; k++) {
      const x = 2350 - wrap(k * 520 + tick * 0.7, 3120);
      const [w, y] = [230 + hash(k) * 150, 350 + hash(k + 4) * 150];
      quad(b, t.far, x, y + 60, x + 20, y, x + w, y + 10, x + w + 30, y + 90, x + w + 110, FLOOR, x - 90, FLOOR);
    }
    drift(b, cam, 0.5);
    ground(b, t.mid, (x) => 720 - Math.sin((x + tick * 2.2) * 0.0061) * 34);
    for (let k = 0; k < 6; k++) {
      const x = 2350 - wrap(k * 540 + tick * 7, 3240);
      b.rect(x, 330, 15, 700, t.near).rect(x - 48, 366, 111, 11, t.near);
    }
  },
  pistes(b, t, cam) {
    // Trois montagnes, des sapins : des triangles.
    drift(b, cam, 0.15);
    quad(b, t.far, -500, FLOOR, 130, 190, 760, FLOOR);
    quad(b, t.far, 640, FLOOR, 1210, 90, 1900, FLOOR);
    quad(b, mixed(t.haze, 0xffffff, 0.3), 1210, 90, 1298, 224, 1244, 200, 1206, 246, 1160, 198, 1118, 230);
    quad(b, mixed(t.haze, 0xffffff, 0.3), 130, 190, 196, 300, 142, 276, 96, 316, 58, 306);
    drift(b, cam, 0.45);
    ground(b, t.mid, (x) => 690 - Math.sin(x * 0.0032 + 2.4) * 90);
    for (let k = 0; k < 16; k++) {
      const x = -560 + k * 170 + hash(k) * 70;
      const y = 700 - Math.sin(x * 0.0032 + 2.4) * 90;
      const h = 90 + hash(k + 7) * 70;
      quad(b, t.near, x - h * 0.32, y, x, y - h, x + h * 0.32, y);
    }
    drift(b, cam, 0.75);
    ground(b, t.near, (x) => 890 - Math.sin(x * 0.005) * 22);
  },
  hotel(b, t, cam) {
    // Un hall : papier rayé, grandes fenêtres éteintes, cadres de travers.
    drift(b, cam, 0.3);
    for (let k = 0; k < 20; k++) b.rect(L + k * 150, TOP, 62, FLOOR, t.far);
    drift(b, cam, 0.55);
    for (const x of [330, 1080]) {
      b.start().line(x, 560).line(x, 260).arc(x + 95, 260, 95, Math.PI, Math.PI * 2, 14).line(x + 190, 560).close().fill(t.mid);
      b.rect(x + 90, 170, 10, 390, t.far).rect(x, 330, 190, 10, t.far);
    }
    for (const [x, y, w, h, a] of [[640, 250, 120, 150, -0.05], [850, 300, 130, 96, 0.07]] as const) b.at(x + w / 2, y + h / 2, a).rect(-w / 2, -h / 2, w, h, t.mid).rect(-w / 2 + 13, -h / 2 + 13, w - 26, h - 26, t.far).home();
    b.rect(L, 590, R - L, 16, t.mid);
  },
  nuages(b, t, cam, tick) {
    // Lever de soleil sur une mer de coton.
    drift(b, cam, 0.1).disc(430, 520, 130, mixed(t.haze, t.sky, 0.38));
    const bank = (y: number, r: number, color: number, v: number, seed: number) => {
      for (let k = 0; k < 17; k++) b.disc(-700 + wrap(k * 186 + hash(k + seed) * 60 + tick * v, 3100), y + hash(k + seed + 5) * 40, r * (0.75 + hash(k + seed + 9) * 0.5), color);
      b.rect(L, y + r * 0.35, R - L, 1200, color);
    };
    drift(b, cam, 0.25);
    bank(690, 104, t.far, 0.06, 1);
    drift(b, cam, 0.5);
    bank(800, 112, t.mid, 0.12, 40);
    drift(b, cam, 0.8);
    bank(930, 118, t.near, 0.2, 80);
  },
};

const slid = { x: 0, y: 0 };

export function backdrop(b: Brush, a: ArenaDef, cam: { x: number; y: number }, tick: number): void {
  const place = a.place ?? a.id;
  const l = lookOf(a, toneOf(place));
  const t = l.tone;
  b.home().rect(L, TOP, R - L, FLOOR - TOP, t.sky);
  drift(b, cam, 0.1).halo(l.sun.x, l.sun.y, l.sun.r, t.haze, 0.42);
  slid.x = cam.x + l.slip;
  slid.y = cam.y;
  (BACKS[place] ?? BACKS.chantier!)(b, t, slid, tick);
  b.shift(0, 0);
}

/**
 * Les masses de couleur du lieu, derrière les plateformes : un ou deux objets pleins, propres à chaque
 * endroit, à la profondeur du jeu. Du décor : on passe devant.
 */
const PROPS: Record<string, (b: Brush, t: Tone, tick: number, env: Env) => void> = {
  chantier(b, t, tick) {
    // Un grand panneau rond planté sur le bloc de gauche, barré d'une flèche.
    b.move(184, 604).line(178, 470).stroke(11, mixed(t.edge, t.body, 0.55));
    b.disc(176, 408, 72, t.edge);
    b.at(176, 408, -0.06).rect(-40, -9, 52, 18, t.body).points([8, -26, 44, 0, 8, 26]).fill(t.body).home();
    // Une bâche accrochée au bloc de droite, qui claque un peu.
    const w = (k: number) => Math.sin(tick / 23 + k * 1.3) * 5;
    b.start().line(1338, 604).line(1462, 604).line(1468 + w(1), 700).line(1450 + w(2), 790).line(1426 + w(2), 752).line(1400 + w(3), 812).line(1372 + w(3), 760).line(1348 + w(4), 778).line(1334 + w(4), 690).close().fill(t.edge);
  },
  toits(b, t, tick) {
    // Un château d'eau sur pilotis à gauche ; du linge qui sèche à droite.
    for (const x of [252, 300, 348]) b.rect(x, 520, 8, 144, mixed(t.edge, t.body, 0.6));
    b.rect(232, 400, 144, 128, t.edge).points([222, 402, 304, 340, 386, 402]).fill(t.edge).rect(232, 444, 144, 8, t.body);
    b.move(1080, 660).line(1080, 540).stroke(7, t.body).move(1370, 660).line(1370, 540).stroke(7, t.body).move(1080, 548).curve(1225, 580, 1370, 548, 10).stroke(3, t.body);
    // À hauteur de combat, le décor reste sourd : les joueurs s'y détachent.
    const cloth = mixed(t.edge, t.sky, 0.72);
    for (let k = 0; k < 4; k++) {
      const x = 1112 + k * 62;
      const s = Math.sin(tick / 26 + k * 0.9) * 7;
      b.points([x, 558 + (k % 3) * 3, x + 40, 560 + (k % 3) * 3, x + 40 + s, 618 + (k % 2) * 14, x + s, 616 + (k % 2) * 14]).fill(cloth);
    }
  },
  usine(b, t, tick) {
    // Une cloche d'alerte, et une cheminée qui fume.
    b.rect(1286, 330, 74, 194, t.edge).rect(1276, 318, 94, 20, t.edge).rect(1286, 392, 74, 12, t.body);
    for (let k = 0; k < 4; k++) {
      const q = wrap(tick / 260 + k * 0.25, 1);
      b.disc(1323 + q * 90 + Math.sin(k * 2 + q * 4) * 14, 300 - q * 230, 14 + q * 34, t.edge, 0.55 * (1 - q));
    }
    b.move(320, TOP).line(320, 330).stroke(5, t.body).start().arc(320, 372, 50, Math.PI, Math.PI * 2, 14).line(380, 392).line(260, 392).close().fill(t.edge).disc(320, 398, 11, t.body);
  },
  volcan(b, t, tick) {
    // Deux filets de lave coulent des grands blocs.
    for (const [x, w, y] of [[250, 46, 676], [1290, 62, 676]] as const) {
      b.start().line(x, y).line(x + w, y);
      for (let k = 0; k <= 6; k++) b.line(x + w - 5 + Math.sin(k + tick / 30) * 5, y + 30 + k * 56);
      for (let k = 6; k >= 0; k--) b.line(x + 6 + Math.sin(k * 1.3 + tick / 34) * 5, y + 30 + k * 56);
      b.close().fill(t.edge);
    }
    b.halo(800, 980, 560, t.edge, 0.28);
  },
  roue(b, t, _tick, env) {
    // La roue : une jante, des rayons, un moyeu. Les nacelles y pendent vraiment.
    const c = { x: 800, y: 480 };
    b.move(c.x, c.y).line(650, FLOOR).stroke(20, mixed(t.edge, t.body, 0.45)).move(c.x, c.y).line(950, FLOOR).stroke(20, mixed(t.edge, t.body, 0.45));
    b.ring(c.x, c.y, 285, 13, t.edge).ring(c.x, c.y, 120, 9, t.edge);
    for (let k = 0; k < 6; k++) {
      const s = env.solids[3 + k];
      if (s) b.move(c.x, c.y).line(s.x + s.w / 2, s.y).stroke(6, t.edge);
    }
    b.disc(c.x, c.y, 30, t.edge).disc(c.x, c.y, 12, t.body);
  },
  cave(b, t) {
    // Un tonneau énorme couché contre le mur du fond, et sa flaque.
    // À hauteur de combat, ils restent sourds : les joueurs s'y détachent.
    const dull = mixed(t.edge, t.near, 0.68);
    b.oval(330, 560, 128, 130, dull).oval(330, 560, 98, 100, mixed(dull, t.body, 0.3)).rect(322, 640, 16, 26, t.body);
    b.points([1240, 690, 1262, 470, 1290, 420, 1290, 370, 1318, 370, 1318, 420, 1346, 470, 1368, 690]).fill(dull).rect(1262, 530, 84, 62, t.body);
  },
  cirque(b, t, tick) {
    // Les mâts rayés, et une guirlande de fanions.
    for (const x of [500, 1078]) {
      b.rect(x, TOP, 22, 660 - TOP, t.body);
      for (let k = 0; k < 9; k++) b.points([x, 610 - k * 84, x + 22, 584 - k * 84, x + 22, 620 - k * 84, x, 646 - k * 84]).fill(t.edge);
    }
    for (let k = 0; k < 13; k++) {
      const q = k / 12;
      const [x, y] = [522 + q * 556, 150 + Math.sin(q * Math.PI) * 62];
      const s = Math.sin(tick / 30 + k) * 4;
      b.points([x - 14, y, x + 14, y, x + s, y + 34]).fill(k % 2 ? t.edge : t.body);
    }
  },
  train(b, t, tick) {
    // La locomotive crache devant ; un fanion claque à l'arrière.
    for (let k = 0; k < 5; k++) {
      const q = wrap(tick / 130 + k * 0.2, 1);
      b.disc(1312 - q * 1000, 470 - Math.sin(q * 2.4) * 150, 26 + q * 60, t.edge, 0.5 * (1 - q));
    }
    const flue = mixed(t.edge, t.near, 0.6);
    b.rect(1278, 474, 62, 110, flue).rect(1266, 460, 86, 20, flue);
    // La potence du wagon-grue, d'où pend la charge.
    b.rect(1086, 40, 20, 544, t.body).rect(690, 40, 460, 20, t.body);
    b.move(1096, 190).line(960, 56).stroke(9, t.body);
    b.rect(252, 440, 8, 142, t.body);
    const f = (k: number) => Math.sin(tick / 5 - k * 0.9) * 8;
    b.start().line(256, 444).line(196, 452 + f(1)).line(132, 446 + f(2)).line(148, 474 + f(2)).line(128, 502 + f(2)).line(196, 508 + f(1)).line(256, 502).close().fill(t.edge);
  },
  pistes(b, t, tick) {
    // Le câble du télésiège, et un bonhomme de neige qui n'a rien demandé.
    b.move(L, 246).line(R, 246).stroke(5, t.body);
    b.disc(1330, 566, 46, t.edge).disc(1330, 498, 33, t.edge).disc(1330, 448, 24, t.edge).points([1332, 444, 1366, 452, 1332, 456]).fill(t.body).disc(1322, 442, 3, t.body);
    for (let k = 0; k < 90; k++) b.disc(wrap(k * 337.3 + tick * (0.8 + (k % 4) * 0.3), 2500) - 450, wrap(k * 211.7 + tick * (1.3 + (k % 3) * 0.5), 1300) - 250, 1.6 + (k % 3), t.edge, 0.7);
  },
  hotel(b, t, tick) {
    // Deux grands rideaux, et les portes : ce qui sort par l'une rentre par l'autre.
    // Un peu moins vifs que les tranches : un joueur bleu passe devant.
    const drape = mixed(t.edge, t.near, 0.35);
    for (const s of [-1, 1]) {
      const x = 800 + s * 640;
      const w = Math.sin(tick / 60 + s) * 4;
      b.start().line(x + s * 40, TOP).line(x - s * 110, TOP).line(x - s * 100, 200).line(x - s * 60 + w, 380).line(x + s * 40, 440).close().fill(drape);
      const d = s < 0 ? 40 : 1500;
      b.rect(d, 490, 60, 212, mixed(t.edge, t.near, 0.15)).halo(d + 30, 596, 120, t.edge, 0.4).rect(d - 8, 482, 76, 12, t.edge);
    }
  },
  nuages(b, t, _tick, env) {
    // Deux montgolfières portent les nacelles ; le grand pont pend sous un dirigeable.
    for (let k = 0; k < 2; k++) {
      const s = env.solids[1 + k];
      if (!s) continue;
      const x = s.x + s.w / 2;
      for (const d of [-80, 80]) b.move(x + d, s.y).line(x + d * 0.9, s.y - 190).stroke(3, t.body);
      // Un peu moins vif que les tranches : un joueur bleu passe devant.
      const cloth = mixed(t.edge, t.near, 0.3);
      b.oval(x, s.y - 300, 128, 144, cloth).points([x - 104, s.y - 220, x + 104, s.y - 220, x + 40, s.y - 130, x - 40, s.y - 130]).fill(cloth);
      b.oval(x, s.y - 300, 42, 143, mixed(cloth, 0xffffff, 0.08));
    }
    for (const x of [560, 800, 1040]) b.move(x, 672).line(800 + (x - 800) * 1.3, TOP).stroke(4, t.body);
  },
};

/** Une plateforme : un corps sombre, une tranche vive qui bave un peu, deux ou trois marques. */
export function slab(b: Brush, s: Solid, t: Tone, seed: number, wave = 0, tick = 0, bare = false): void {
  if (s.y > 3000) return;
  const deep = s.thin ? 19 : s.h > 300 ? s.h : s.h + 6;
  b.rect(s.x, s.y + 2, s.w, deep, t.body);
  if (!s.thin && s.w > 100)
    for (let k = 0; k < s.w / 74; k++) {
      const h = hash(seed * 17 + k);
      if (h > 0.5 && k * 74 + 60 < s.w) b.rect(s.x + 14 + k * 74 + h * 14, s.y + 30 + (k % 2) * 9, 14 + h * 10, 5, t.mark);
    }
  // Plafond, mur : on s'y cogne, on n'y marche pas. Pas de tranche vive, un simple filet là où l'on se cogne.
  if (bare) {
    const line = mixed(t.edge, t.body, 0.55);
    if (s.y < 0) b.rect(s.x, s.y + s.h - 5, s.w, 5, line);
    else if (s.h > s.w) {
      b.rect(s.x, s.y, 4, s.h, line).rect(s.x + s.w - 4, s.y, 4, s.h, line);
      for (let y = s.y + 16; y < Math.min(1000, s.y + s.h - 14); y += 34) b.rect(s.x + 10, y, s.w - 20, 7, t.mark);
    }
    return;
  }
  // La couleur : peinte sur le dessus, coupée en biseaux inégaux dessous. Quand le sol rebondit, elle ondule.
  const lift = (x: number) => (wave ? Math.sin(x * 0.05 + tick * 0.33) * wave : 0);
  const n = Math.max(2, Math.round(s.w / 34));
  for (let k = 0; k < n; k++) {
    const [x0, x1] = [s.x - 3 + ((s.w + 6) * k) / n, s.x - 3 + ((s.w + 6) * (k + 1)) / n];
    const d = (q: number) => (s.thin ? 8 : 12) + hash(seed * 31 + q) * (s.thin ? 3 : 9);
    b.points([x0, s.y + lift(x0) - wave, x1 + 0.5, s.y + lift(x1) - wave, x1 + 0.5, s.y + d(k + 1), x0, s.y + d(k)]).fill(t.edge);
  }
}

/** Chaîne : des maillons qui se suivent, un sur deux vu de côté. Elle part de (x0, y0) et pend jusqu'à (x1, y1). */
export function chain(b: Brush, x0: number, y0: number, x1: number, y1: number, color: number): void {
  const l = Math.hypot(x1 - x0, y1 - y0);
  const a = Math.atan2(y1 - y0, x1 - x0);
  const n = Math.max(1, Math.round(l / 21));
  for (let k = 0; k < n; k++) {
    const q = (k + 0.5) / n;
    const y = y0 + (y1 - y0) * q;
    if (y < -140) continue;
    b.at(x0 + (x1 - x0) * q, y, a);
    if (k % 2) b.move(-11, 0).line(11, 0).stroke(4.5, color);
    else b.box(-13, -6, 26, 12, 6).stroke(4, color);
  }
  b.home();
}

/** Nuage solide : des boules coiffées d'un dessus plat ; il s'effiloche avant de lâcher. */
function puff(b: Brush, x: number, y: number, w: number, k: number, tick: number): void {
  if (k <= 0) {
    if (k < -0.75) for (let q = 0; q < 4; q++) b.disc(x + (w * (q + 0.5)) / 4 + Math.sin(tick / 20 + q) * 9, y + 16 + (q % 2) * 13, 7, 0xfff1e4, (-k - 0.75) * 1.7);
    return;
  }
  const shiver = k < 0.99 ? Math.sin(tick * 0.8) * 3 * (1 - k) : 0;
  for (let q = 0; q < 5; q++) b.oval(x + (w * (q + 0.5)) / 5 + shiver + (1 - k) * (q - 2) * 15, y + 15, (w / 5) * (0.5 + 0.35 * k), 19 * (0.5 + 0.5 * k), 0xfff1e4, 0.35 + 0.65 * k);
  if (k > 0.3) b.rect(x + 6 + shiver, y, w - 12, 9, 0xffffff, Math.min(1, k * 1.2));
}

/** Le lieu, tel que le combat le connaît, et les signes qui annoncent ce qui arrive. */
export function stage(b: Brush, a: ArenaDef, env: Env, tick = 0, hz: Hazard | null = null, cracks: readonly number[] = []): void {
  const place = a.place ?? a.id;
  const look = lookOf(a, toneOf(place));
  const t = look.tone;
  const first = a.solids.length;
  const { t: ht, on, over } = hazardPhase(hz, tick);
  const warned = !!hz && !over && ht >= 0;
  if (a.family) {
    props(b, a, look, place);
    landmark(b, look, place, tick);
    slopes(b, look);
  } else PROPS[a.id]?.(b, t, tick, env);
  const shaky = warned && hz!.kind === Hz.Eboulement ? falling(a, hz!) : -1;
  const wave = warned && hz!.kind === Hz.Rebond ? (on ? 5 : (ht / WARN) * 4) : 0;
  const movers = a.movers?.length ?? 0;
  const wheel = a.wheel?.count ?? 0;
  env.solids.forEach((s, k) => {
    const m = a.movers?.[k - first];
    if (m?.kind === "swing") for (const r of ropesOf(m, s)) chain(b, r.x0, r.y0, r.x1, r.y1, t.body);
    else if (m?.kind === "line") b.move(s.x + s.w / 2, 246).line(s.x + s.w / 2, s.y - 30).line(s.x + 14, s.y - 2).stroke(4, t.body).move(s.x + s.w / 2, s.y - 30).line(s.x + s.w - 14, s.y - 2).stroke(4, t.body);
    // Les nuages ont leur propre forme.
    if (k >= first + movers + wheel) return;
    if (s.hill) {
      // Une pente est déjà dessinée d'un trait. Une poutre qui bascule se dessine d'un bout à l'autre.
      if (m?.kind === "tilt" && (a.movers![k - first - 1] as { kind?: string; x?: number } | undefined)?.kind !== "tilt") plank(b, env, t, k);
      else if (m?.kind === "tilt" && Math.abs(env.solids[k - 1]!.x + env.solids[k - 1]!.w - s.x) > 3) plank(b, env, t, k);
      return;
    }
    if (s.drag) {
      // Le ballast qui file.
      b.rect(L, s.y, R - L, 400, t.body);
      for (let q = 0; q < 34; q++) b.rect(R - wrap(q * 93 + tick * 19, R - L), s.y + 8 + (q % 4) * 15, 46 + (q % 3) * 22, 5, q % 5 ? t.mark : t.edge);
      return;
    }
    if (s.bounce) {
      // Un trampoline : la toile creuse entre deux poteaux, tenue par des ressorts, et de petites balles y sautent.
      const pad = mixed(t.edge, 0xffffff, 0.4);
      const [l, r] = [s.x + 22, s.x + s.w - 22];
      for (const [x, d] of [[s.x + 4, -1], [s.x + s.w - 4, 1]] as const) {
        b.points([x - 6, s.y - 12, x + 6, s.y - 12, x + 7 + d * 14, s.y + 320, x - 7 + d * 14, s.y + 320]).fill(t.body).disc(x, s.y - 12, 8, t.edge);
        const to = d < 0 ? l : r;
        b.move(x, s.y - 6);
        for (let q = 1; q <= 4; q++) b.line(x + ((to - x) * q) / 5, s.y - 4 + (q % 2 ? 7 : -5) + q);
        b.line(to, s.y + 2).stroke(3, pad);
      }
      const dip = (x: number) => s.y + 2 + 4 * ((x - l) / (r - l)) * (1 - (x - l) / (r - l)) * Math.min(30, 12 + s.w / 16);
      const cuts = 12;
      for (let q = 0; q < cuts; q++) {
        const [x0, x1] = [l + ((r - l) * q) / cuts, l + ((r - l) * (q + 1)) / cuts];
        b.points([x0, dip(x0), x1 + 0.5, dip(x1), x1 + 0.5, dip(x1) + 9, x0, dip(x0) + 9]).fill(pad);
      }
      const n = Math.max(1, Math.floor(s.w / 110));
      for (let q = 0; q < n; q++) {
        const u = wrap(tick / 46 + q * 0.37, 1);
        const x = l + ((r - l) * (q + 0.5)) / n;
        b.disc(x, dip(x) - 7 - 4 * u * (1 - u) * 62, 6.5, pad);
      }
      return;
    }
    const f = a.fragile?.indexOf(k) ?? -1;
    if (f >= 0) return glass(b, s, t, cracks[f] ?? 0, tick);
    if (k === shaky && !on) {
      // Elle tremble et perd des miettes : dans une seconde, elle n'est plus là.
      const q = ht / WARN;
      b.shift(Math.sin(tick * 1.7) * 3.4 * q, Math.cos(tick * 2.3) * 1.8 * q);
      slab(b, s, t, k + 1);
      b.shift(0, 0);
      for (let c = 0; c < 9 * q; c++) {
        const d = wrap(tick * 7 + c * 53, 130);
        b.rect(s.x + hash(c + 3) * s.w, s.y + 40 + d, 6, 6, t.body, 1 - d / 130);
      }
      return;
    }
    slab(b, s, t, k + 1, wave, tick, look.bare.has(k));
    if (a.family && k < first) grain(b, s, t, place, look.chance, k);
    if (s.slide) treads(b, s, t, tick);
    if (warned && hz!.kind === Hz.Verglas) frost(b, s, on ? 1 : ht / WARN, tick);
  });
  for (const c of a.clouds ?? []) puff(b, c.x, c.y, c.w, cloudAt(c, tick), tick);
}

/** Une poutre qui bascule sur son pivot : ses tronçons se suivent à partir du rang `k`. */
function plank(b: Brush, env: Env, t: Tone, k: number): void {
  const one = env.solids[k]!;
  let q = k;
  while (env.solids[q + 1]?.hill && Math.abs(env.solids[q]!.x + env.solids[q]!.w - env.solids[q + 1]!.x) <= 3) q++;
  const end = env.solids[q]!;
  const half = q > k ? (end.y - one.y) / (q - k) / 2 : 0;
  const [x0, y0, x1, y1] = [one.x, one.y - half, end.x + end.w, end.y + half];
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  // Le pivot : un triangle, et l'axe.
  b.points([cx, cy + 12, cx + 64, cy + 92, cx - 64, cy + 92]).fill(t.body);
  b.points([x0, y0, x1, y1, x1 - 5, y1 + 30, x0 + 5, y0 + 30]).fill(t.body);
  b.points([x0 - 2, y0, x1 + 2, y1, x1 + 1, y1 + 12, x0 - 1, y0 + 12]).fill(t.edge);
  b.disc(cx, cy + 24, 13, t.edge).disc(cx, cy + 24, 5, t.body);
}

/** Dalle fragile : une vitre sombre au bord vif, que les fissures gagnent. */
function glass(b: Brush, s: Solid, t: Tone, crack: number, tick: number): void {
  if (broken(crack, tick)) return;
  const age = crack ? Math.min(1, (tick - crack) / CRACK) : 0;
  const j = age ? Math.sin(tick * 1.9) * 2 * age : 0;
  b.shift(0, j);
  // Ça casse, et ça se voit avant d'y poser le pied : une plaque pâle, ébréchée, fendue de part en part.
  const pale = mixed(t.edge, t.haze, 0.45);
  const dark = mixed(t.edge, t.body, 0.55);
  const [x, y, w] = [s.x, s.y, s.w];
  const q = (k: number) => hash(k + x * 0.37);
  b.points([x + 2, y, x + w - 2, y, x + w - 6 - q(1) * 8, y + 23, x + w * 0.62, y + 29, x + w * 0.3, y + 22, x + 5 + q(2) * 8, y + 25]).fill(dark);
  b.points([x + 2, y, x + w - 2, y, x + w - 5, y + 10, x + 5, y + 10]).fill(pale);
  for (const c of w > 100 ? [0.3 + q(3) * 0.1, 0.62 + q(4) * 0.1] : [0.5]) {
    const cx = x + w * c;
    b.move(cx, y - 1).line(cx + 8, y + 8).line(cx - 4, y + 15).line(cx + 5, y + 30).stroke(4, t.body);
  }
  for (let k = 0; k < 9 * age; k++) {
    const x = s.x + 14 + hash(k + s.x) * (s.w - 28);
    b.move(x, s.y).line(x + 5 - hash(k) * 10, s.y + 6).line(x + 4 - hash(k + 4) * 14, s.y + 13).stroke(2, 0xffffff);
  }
  b.shift(0, 0);
}

/** Verglas : une pellicule blanche gagne tout, avec des reflets qui filent. */
function frost(b: Brush, s: Solid, k: number, tick: number): void {
  if (s.y > 3000 || s.h > 300) return;
  b.rect(s.x - 3, s.y - 2, (s.w + 6) * k, 9, 0xe9f3fb);
  for (let q = 0; q < (s.w * k) / 90; q++) b.points([s.x + 16 + q * 90, s.y + 6, s.x + 30 + q * 90, s.y + 6, s.x + 23 + q * 90, s.y + 18 + (q % 3) * 6]).fill(0xe9f3fb);
  if (k >= 1) b.rect(s.x + wrap(tick * 6 + s.y, Math.max(1, s.w - 40)), s.y - 1, 40, 3, 0xffffff);
}

/** Les ombres du premier plan, par-dessus le bas de la scène. */
export function foreground(b: Brush, a: ArenaDef, tick: number): void {
  front(b, a, lookOf(a, toneOf(a.place ?? a.id)), a.place ?? a.id, tick);
}

/** Ce qui passe devant les joueurs : vent, poussières qui montent, poutre qui traverse, averse qui menace. */
export function omens(b: Brush, a: ArenaDef, hz: Hazard | null, tick: number): void {
  const { t, on, over } = hazardPhase(hz, tick);
  if (!hz || over || t < 0) return;
  const tone = toneFor(a);
  const warn = Math.min(1, t / WARN);
  b.home();
  switch (hz.kind) {
    case Hz.Vent: {
      const dir = hazardSide(hz);
      const n = on ? 34 : Math.round(warn * 12);
      for (let k = 0; k < n; k++) {
        const v = on ? 27 + (k % 5) * 4 : 9;
        const q = wrap(k * 311 + t * v, 2300) - 350;
        const x = dir > 0 ? q : ARENA_W - q;
        const y = 60 + ((k * 137) % 800) + Math.sin(t / 9 + k) * 8;
        b.move(x, y).line(x - dir * (on ? 90 : 34), y + 4).stroke(on ? 2.6 : 2, 0xffffff, on ? 0.42 : 0.3);
      }
      return;
    }
    case Hz.Plume: {
      const n = on ? 44 : Math.round(warn * 22);
      for (let k = 0; k < n; k++) b.disc(((k * 263) % 1640) - 20 + Math.sin(t / 40 + k) * 22, 900 - wrap(t * (1.2 + (k % 4) * 0.5) + k * 173, 960), 2.4 + (k % 3), 0xffffff, 0.55);
      return;
    }
    case Hz.Averse: {
      // De la poussière tombe du plafond par colonnes : ça craque là-haut.
      if (on) return;
      for (let k = 0; k < 14 * warn; k++) {
        const x = 260 + ((k * 397) % 1080);
        const y = wrap(t * 9 + k * 71, 420) - 60;
        b.move(x, y).line(x, y - 34).stroke(3, tone.edge, 0.7 * (1 - y / 400));
      }
      return;
    }
    case Hz.Traverse: {
      // Son bout dépasse et tremble au bord de l'écran, à la hauteur où elle passera.
      const p = beamAt(a, hz, tick);
      const edge = p.dir > 0 ? -BEAM.w + 10 + warn * 70 : ARENA_W - 10 - warn * 70;
      const x = on ? p.x : edge + Math.sin(tick * 1.4) * 4;
      for (const d of [40, BEAM.w - 40]) chain(b, x + d + p.dir * -60, -520, x + d, p.y, tone.body);
      b.rect(x, p.y, BEAM.w, BEAM.h, tone.body).rect(x, p.y, BEAM.w, 5, 0x2a3140);
      for (let k = 0; k < 4; k++) b.disc(x + 48 + k * 55, p.y + 17, 6, 0x2a3140);
      const tip = p.dir > 0 ? x + BEAM.w - 26 : x;
      b.rect(tip, p.y, 26, BEAM.h, tone.edge);
    }
  }
}

/** Panne de lumière : 0 rien, entre deux ça clignote, 1 il ne reste que des silhouettes. */
export function darkness(hz: Hazard | null, tick: number): number {
  const { t, on, over } = hazardPhase(hz, tick);
  if (hz?.kind !== Hz.Noir || over || t < 0) return 0;
  if (on) return 1;
  return t > 14 && Math.sin((t * t) / 90) > 0.35 ? 0.6 : 0;
}
