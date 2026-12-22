/*
 * Arènes de TheStick. Unités : pixels, y vers le bas. La forme change la façon de jouer : terrasses,
 * bloc central, gouffre, plateformes qui tournent, murs où l'on ricoche, trampolines, sol qui file,
 * glace, monte-charges, portes qui communiquent, nuages qui se dissipent.
 */

export const ARENA_W = 1600;
export const ARENA_H = 900;
/** Hors de ces limites : KO. */
export const BLAST = { left: -320, right: ARENA_W + 320, top: -700, bottom: ARENA_H + 260 };

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Solid extends Rect {
  /** Plateforme fine : traversable par-dessous, on en descend avec Bas. */
  thin?: boolean;
  /** Toile tendue : on y rebondit au lieu de s'y poser. */
  bounce?: boolean;
  /** Déplacement pendant ce tick : qui est dessus est emporté. */
  dx?: number;
  dy?: number;
  /** Tapis roulant : vitesse de la surface (px/s). */
  slide?: number;
  /** Sol qui file sous un train (px/s) : le toucher blesse et renvoie en l'air, dans son sens. */
  drag?: number;
  /** Glace : on y accélère et on y freine mal. */
  ice?: boolean;
}

/** Plateforme qui se déplace sans arrêt ; sa position ne dépend que du compteur de l'arène. */
export type Mover = { w: number; period: number; offset: number } & (
  | { kind: "lift"; x: number; y: number; travel: number }
  /** Pendue à un câble de longueur `length`, elle balance de `swing` radians de chaque côté. */
  | { kind: "swing"; x: number; y: number; length: number; swing: number }
  /** Télésiège : elle traverse de gauche à droite et recommence. */
  | { kind: "line"; from: number; to: number; y: number }
);

/** Nuage : présent `on` ticks sur `period`, puis il se dissipe. */
export interface Cloud extends Rect {
  period: number;
  on: number;
  offset: number;
}

export interface Spot {
  x: number;
  y: number;
}

export interface ArenaDef {
  id: string;
  name: string;
  /** En une phrase, dans la salle d'attente. */
  hint: string;
  solids: Solid[];
  /** Nacelles d'une roue : elles tournent sans arrêt et s'ajoutent aux solides, à la fin. */
  wheel?: { x: number; y: number; r: number; count: number; w: number; turnSec: number };
  movers?: Mover[];
  clouds?: Cloud[];
  /** Un grand lustre sert de plateforme au milieu du hall. */
  lustre?: boolean;
  /** Deux portes face à face : passer `left` fait ressortir en `right`, et inversement. */
  doors?: { left: number; right: number; top: number; bottom: number };
  spawns: Spot[];
  itemSpawns: Spot[];
}

/** L'arène a-t-elle des plateformes qui avancent avec son compteur ? */
export const clocked = (a: ArenaDef): boolean => !!(a.wheel || a.movers);
/** Quelque chose y bouge-t-il sous les pieds ? */
export const moving = (a: ArenaDef): boolean => clocked(a) || !!a.lustre;

const thin = (x: number, y: number, w: number): Solid => ({ x, y, w, h: 14, thin: true });

export const ARENAS: Record<string, ArenaDef> = {
  toits: {
    id: "toits",
    name: "Les Toits",
    hint: "Trois plateformes au-dessus d'un grand toit. La plus simple.",
    solids: [{ x: 260, y: 690, w: 1080, h: 70 }, { x: 520, y: 610, w: 46, h: 80 }, { x: 1080, y: 630, w: 60, h: 60 }, thin(400, 500, 290), thin(910, 500, 290), thin(660, 340, 280)],
    spawns: [{ x: 420, y: 690 }, { x: 1180, y: 690 }, { x: 800, y: 340 }, { x: 800, y: 690 }],
    itemSpawns: [{ x: 800, y: 300 }, { x: 540, y: 450 }, { x: 1060, y: 450 }, { x: 800, y: 620 }],
  },
  usine: {
    id: "usine",
    name: "L'Usine",
    hint: "Un bloc au centre, un mur à chaque bout.",
    solids: [{ x: 200, y: 720, w: 1200, h: 60 }, { x: 700, y: 640, w: 200, h: 80 }, thin(300, 540, 260), thin(1040, 540, 260), thin(690, 420, 220), { x: 120, y: 600, w: 80, h: 180 }, { x: 1400, y: 600, w: 80, h: 180 }],
    spawns: [{ x: 380, y: 720 }, { x: 1220, y: 720 }, { x: 430, y: 540 }, { x: 1170, y: 540 }],
    itemSpawns: [{ x: 800, y: 380 }, { x: 430, y: 500 }, { x: 1170, y: 500 }],
  },
  volcan: {
    id: "volcan",
    name: "Le Volcan",
    hint: "Un gouffre au milieu, des appuis étroits au-dessus.",
    solids: [{ x: 230, y: 680, w: 470, h: 80 }, { x: 900, y: 680, w: 470, h: 80 }, thin(640, 520, 320), thin(330, 470, 200), thin(1070, 470, 200), thin(770, 300, 60)],
    spawns: [{ x: 400, y: 680 }, { x: 1200, y: 680 }, { x: 430, y: 470 }, { x: 1170, y: 470 }],
    itemSpawns: [{ x: 800, y: 480 }, { x: 800, y: 260 }, { x: 430, y: 430 }, { x: 1170, y: 430 }],
  },
  roue: {
    id: "roue",
    name: "La Grande Roue",
    hint: "Presque pas de sol : les nacelles tournent, il faut bouger avec elles.",
    solids: [{ x: 130, y: 640, w: 330, h: 70 }, { x: 1140, y: 640, w: 330, h: 70 }, thin(690, 470, 220)],
    wheel: { x: 800, y: 470, r: 270, count: 7, w: 190, turnSec: 38 },
    spawns: [{ x: 280, y: 640 }, { x: 1320, y: 640 }, { x: 760, y: 470 }, { x: 840, y: 470 }],
    itemSpawns: [{ x: 800, y: 430 }, { x: 280, y: 600 }, { x: 1320, y: 600 }],
  },
  cave: {
    id: "cave",
    name: "La Cave",
    hint: "Deux murs où l'on ricoche. On sort par le puits ou par le plafond.",
    solids: [
      { x: 40, y: 60, w: 70, h: 760 }, { x: 1490, y: 60, w: 70, h: 760 },
      { x: 110, y: 700, w: 540, h: 80 }, { x: 950, y: 700, w: 540, h: 80 },
      thin(700, 540, 200), thin(110, 480, 190), thin(1300, 480, 190), thin(560, 330, 480),
    ],
    spawns: [{ x: 300, y: 700 }, { x: 1300, y: 700 }, { x: 640, y: 330 }, { x: 960, y: 330 }],
    itemSpawns: [{ x: 800, y: 500 }, { x: 800, y: 290 }, { x: 205, y: 440 }, { x: 1395, y: 440 }],
  },
  cirque: {
    id: "cirque",
    name: "Le Cirque",
    hint: "Des trampolines de chaque côté : tomber n'est pas perdu.",
    solids: [
      { x: 500, y: 650, w: 600, h: 60 },
      { x: 80, y: 790, w: 400, h: 16, bounce: true }, { x: 1120, y: 790, w: 400, h: 16, bounce: true },
      thin(210, 450, 210), thin(1180, 450, 210), thin(690, 300, 220),
    ],
    spawns: [{ x: 620, y: 650 }, { x: 980, y: 650 }, { x: 315, y: 450 }, { x: 1285, y: 450 }],
    itemSpawns: [{ x: 800, y: 260 }, { x: 315, y: 410 }, { x: 1285, y: 410 }, { x: 800, y: 610 }],
  },
  train: {
    id: "train",
    name: "Le Train",
    hint: "Sur les toits d'un train lancé. Le sol te renvoie vers l'arrière.",
    solids: [
      { x: 190, y: 560, w: 370, h: 290 }, { x: 1040, y: 560, w: 370, h: 290 }, { x: 640, y: 650, w: 320, h: 200 },
      thin(690, 480, 220), thin(270, 410, 190), thin(1140, 410, 190),
      { x: -900, y: 850, w: 3400, h: 120, drag: -1150 },
    ],
    spawns: [{ x: 300, y: 560 }, { x: 1300, y: 560 }, { x: 740, y: 650 }, { x: 860, y: 650 }],
    itemSpawns: [{ x: 800, y: 440 }, { x: 330, y: 370 }, { x: 1270, y: 370 }, { x: 800, y: 610 }],
  },
  pistes: {
    id: "pistes",
    name: "Les Pistes",
    hint: "Tout glisse. Le télésiège passe au-dessus, il ne s'arrête pas.",
    solids: [
      { x: 570, y: 720, w: 460, h: 60, ice: true }, { x: 170, y: 630, w: 320, h: 160, ice: true }, { x: 1110, y: 630, w: 320, h: 160, ice: true },
      thin(690, 545, 220),
    ],
    movers: Array.from({ length: 6 }, (_, k): Mover => ({ kind: "line", from: -480, to: 2080, y: 380, w: 130, period: 1500, offset: k * 250 })),
    spawns: [{ x: 350, y: 630 }, { x: 1250, y: 630 }, { x: 690, y: 720 }, { x: 910, y: 720 }],
    itemSpawns: [{ x: 800, y: 505 }, { x: 350, y: 590 }, { x: 1250, y: 590 }, { x: 800, y: 680 }],
  },
  chantier: {
    id: "chantier",
    name: "Le Chantier",
    hint: "Deux monte-charges et une poutrelle au bout d'un câble.",
    solids: [{ x: 460, y: 710, w: 680, h: 70 }, { x: 70, y: 620, w: 220, h: 70 }, { x: 1310, y: 620, w: 220, h: 70 }, thin(690, 550, 220)],
    movers: [
      { kind: "lift", x: 300, y: 590, travel: 130, w: 150, period: 420, offset: 0 },
      { kind: "lift", x: 1150, y: 590, travel: 130, w: 150, period: 420, offset: 210 },
      { kind: "swing", x: 800, y: -420, length: 770, swing: 0.36, w: 250, period: 330, offset: 0 },
    ],
    spawns: [{ x: 620, y: 710 }, { x: 980, y: 710 }, { x: 185, y: 620 }, { x: 1415, y: 620 }],
    itemSpawns: [{ x: 800, y: 510 }, { x: 185, y: 580 }, { x: 1415, y: 580 }, { x: 800, y: 670 }],
  },
  hotel: {
    id: "hotel",
    name: "L'Hôtel",
    hint: "Sors par une porte, tu rentres par l'autre. Les tirs aussi.",
    solids: [
      { x: 40, y: 720, w: 450, h: 70 }, { x: 1110, y: 720, w: 450, h: 70 }, { x: 630, y: 720, w: 340, h: 70 },
      { x: 40, y: -420, w: 60, h: 930 }, { x: 1500, y: -420, w: 60, h: 930 },
      thin(100, 440, 230), thin(1270, 440, 230), thin(470, 560, 190), thin(940, 560, 190),
    ],
    doors: { left: 70, right: 1530, top: 500, bottom: 724 },
    lustre: true,
    spawns: [{ x: 330, y: 720 }, { x: 1270, y: 720 }, { x: 215, y: 440 }, { x: 1385, y: 440 }],
    itemSpawns: [{ x: 800, y: 260 }, { x: 215, y: 400 }, { x: 1385, y: 400 }, { x: 800, y: 680 }],
  },
  nuages: {
    id: "nuages",
    name: "Les Nuages",
    hint: "Les nuages portent un moment, puis se dissipent.",
    solids: [{ x: 500, y: 660, w: 600, h: 56 }],
    movers: [
      { kind: "lift", x: 215, y: 580, travel: 95, w: 190, period: 560, offset: 0 },
      { kind: "lift", x: 1195, y: 580, travel: 95, w: 190, period: 560, offset: 280 },
    ],
    clouds: [
      { x: 690, y: 490, w: 220, h: 14, period: 660, on: 500, offset: 0 },
      { x: 410, y: 400, w: 200, h: 14, period: 660, on: 470, offset: 220 },
      { x: 990, y: 400, w: 200, h: 14, period: 660, on: 470, offset: 440 },
      { x: 20, y: 720, w: 190, h: 14, period: 600, on: 430, offset: 300 },
      { x: 1390, y: 720, w: 190, h: 14, period: 600, on: 430, offset: 0 },
      { x: 720, y: 270, w: 160, h: 14, period: 720, on: 420, offset: 360 },
    ],
    spawns: [{ x: 590, y: 660 }, { x: 1010, y: 660 }, { x: 730, y: 660 }, { x: 870, y: 660 }],
    itemSpawns: [{ x: 800, y: 620 }, { x: 640, y: 620 }, { x: 960, y: 620 }, { x: 800, y: 450 }],
  },
};

export const ARENA_IDS = Object.keys(ARENAS);
export const arenaOf = (w: { arena: string }): ArenaDef => ARENAS[w.arena] ?? ARENAS.toits!;
