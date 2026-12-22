/*
 * Arènes de TheStick. Unités : pixels, y vers le bas. La forme change la façon de jouer : terrasses,
 * bloc central, gouffre, plateformes qui tournent, murs où l'on ricoche, trampolines.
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
  spawns: Spot[];
  itemSpawns: Spot[];
}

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
};

export const ARENA_IDS = Object.keys(ARENAS);
export const arenaOf = (w: { arena: string }): ArenaDef => ARENAS[w.arena] ?? ARENAS.toits!;
