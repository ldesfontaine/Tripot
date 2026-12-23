import { buildTerrain } from "./terrain.js";

/*
 * Arènes de TheStick. Unités : pixels, y vers le bas. La forme change la façon de jouer : terrasses,
 * bloc central, gouffre, plateformes qui tournent, murs où l'on ricoche, trampolines, sol qui file,
 * glace, monte-charges, portes qui communiquent, nuages qui se dissipent.
 */

export const ARENA_W = 1600;
export const ARENA_H = 900;
/** Hors de ces limites : KO. */
export const BLAST = { left: -190, right: ARENA_W + 190, top: -360, bottom: ARENA_H + 150 };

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
  /** Marche d'une pente : on la monte et on la descend en courant, et le dessin la lisse. */
  hill?: boolean;
}

/** Plateforme qui se déplace sans arrêt ; sa position ne dépend que du compteur de l'arène. */
export type Mover = { w: number; period: number; offset: number } & (
  | { kind: "lift"; x: number; y: number; travel: number }
  /** Pendue à un câble de longueur `length`, elle balance de `swing` radians de chaque côté. */
  | { kind: "swing"; x: number; y: number; length: number; swing: number }
  /** Télésiège : elle traverse de gauche à droite et recommence. */
  | { kind: "line"; from: number; to: number; y: number }
  /** Un tronçon d'une poutre qui bascule : il monte et descend de `lean`, d'autant plus qu'il est loin du pivot. */
  | { kind: "tilt"; x: number; y: number; lean: number }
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
  /** Terrain à la graine : sa famille, et l'ambiance qui l'habille. */
  family?: string;
  place?: string;
  /** Événements qui n'y ont pas de sens. */
  without?: readonly number[];
  solids: Solid[];
  /** Nacelles d'une roue : elles tournent sans arrêt et s'ajoutent aux solides, à la fin. */
  wheel?: { x: number; y: number; r: number; count: number; w: number; turnSec: number };
  movers?: Mover[];
  clouds?: Cloud[];
  /** Solides (par leur rang) qui se fissurent sous les pas, cassent, puis reviennent. */
  fragile?: number[];
  /** Objets lourds posés là au départ : caisses, tonneaux. */
  loose?: { kind: number; x: number; y: number }[];
  /** Deux portes face à face : passer `left` fait ressortir en `right`, et inversement. */
  doors?: { left: number; right: number; top: number; bottom: number };
  spawns: Spot[];
  itemSpawns: Spot[];
}

/** L'arène a-t-elle des plateformes qui avancent avec son compteur ? */
export const clocked = (a: ArenaDef): boolean => !!(a.wheel || a.movers);
/** Quelque chose y bouge-t-il sous les pieds ? */
export const moving = clocked;

const thin = (x: number, y: number, w: number): Solid => ({ x, y, w, h: 14, thin: true });

const block = (x: number, y: number, w: number, h = 54): Solid => ({ x, y, w, h });
/** Quatre places de départ sur le même sol, à égale distance les unes des autres. */
const four = (y: number, from: number, to: number): Spot[] => [0, 3, 1, 2].map((k) => ({ x: Math.round(from + ((to - from) * k) / 3), y }));

/*
 * Les lieux : quelques plateformes, du vide autour, et un élément physique propre à chacun. Les quatre
 * départs se valent (mesuré par `pnpm balance:stick`).
 */
export const ARENAS: Record<string, ArenaDef> = {
  chantier: {
    id: "chantier",
    name: "Le Chantier",
    hint: "Une poutrelle balance au bout de ses chaînes. Dessus, elle porte ; devant, elle assomme.",
    solids: [block(460, 710, 680, 58), block(70, 600, 270), block(1260, 600, 270)],
    movers: [{ kind: "swing", x: 800, y: -330, length: 830, swing: 0.3, w: 240, period: 300, offset: 0 }],
    spawns: four(710, 545, 1055),
    itemSpawns: [{ x: 800, y: 460 }, { x: 210, y: 560 }, { x: 1390, y: 560 }, { x: 800, y: 670 }],
  },
  toits: {
    id: "toits",
    name: "Les Toits",
    hint: "Une verrière relie les deux toits. Elle se fissure dès qu'on y marche.",
    solids: [block(150, 660, 570, 60), block(880, 660, 570, 60), thin(720, 668, 160), thin(690, 480, 220), thin(300, 460, 170), thin(1130, 460, 170)],
    fragile: [2],
    spawns: [{ x: 290, y: 660 }, { x: 1310, y: 660 }, { x: 510, y: 660 }, { x: 1090, y: 660 }],
    itemSpawns: [{ x: 800, y: 440 }, { x: 385, y: 420 }, { x: 1215, y: 420 }],
  },
  usine: {
    id: "usine",
    name: "L'Usine",
    hint: "Des caisses plein le tapis : un coup, et elles partent.",
    solids: [block(330, 700, 940, 60), thin(200, 520, 240), thin(1160, 520, 240), thin(680, 500, 240)],
    loose: [{ kind: 21, x: 560, y: 640 }, { kind: 21, x: 1040, y: 640 }, { kind: 21, x: 800, y: 440 }],
    spawns: four(700, 430, 1170),
    itemSpawns: [{ x: 800, y: 440 }, { x: 320, y: 480 }, { x: 1280, y: 480 }],
  },
  volcan: {
    id: "volcan",
    name: "Le Volcan",
    hint: "Les dalles du milieu ne tiennent pas longtemps.",
    solids: [block(115, 670, 495, 70), block(990, 670, 495, 70), thin(622, 610, 170), thin(808, 610, 170), thin(700, 440, 200)],
    fragile: [2, 3, 4],
    spawns: [{ x: 270, y: 670 }, { x: 1330, y: 670 }, { x: 480, y: 670 }, { x: 1120, y: 670 }],
    itemSpawns: [{ x: 800, y: 380 }, { x: 380, y: 620 }, { x: 1220, y: 620 }],
  },
  roue: {
    id: "roue",
    name: "La Grande Roue",
    hint: "Les nacelles tournent sans s'arrêter : bouge avec elles.",
    solids: [block(110, 650, 330, 60), block(1160, 650, 330, 60), block(650, 470, 300, 46)],
    wheel: { x: 800, y: 480, r: 285, count: 6, w: 180, turnSec: 30 },
    spawns: [{ x: 210, y: 650 }, { x: 1390, y: 650 }, { x: 350, y: 650 }, { x: 1250, y: 650 }],
    itemSpawns: [{ x: 800, y: 430 }, { x: 280, y: 600 }, { x: 1320, y: 600 }],
  },
  cave: {
    id: "cave",
    name: "La Cave",
    hint: "On ricoche sur les murs, et les tonneaux roulent dans le puits.",
    solids: [block(60, 120, 60, 640), block(1480, 120, 60, 640), block(120, 690, 564, 60), block(916, 690, 564, 60), thin(705, 540, 190), thin(620, 330, 360)],
    loose: [{ kind: 22, x: 420, y: 640 }, { kind: 22, x: 1180, y: 640 }, { kind: 22, x: 660, y: 290 }, { kind: 22, x: 940, y: 290 }],
    spawns: [{ x: 230, y: 690 }, { x: 1370, y: 690 }, { x: 520, y: 690 }, { x: 1080, y: 690 }],
    itemSpawns: [{ x: 800, y: 500 }, { x: 800, y: 290 }, { x: 300, y: 640 }, { x: 1300, y: 640 }],
  },
  cirque: {
    id: "cirque",
    name: "Le Cirque",
    hint: "Un trapèze au-dessus de la piste, des toiles tendues pour qui tombe.",
    solids: [block(530, 660, 540, 54), { x: 120, y: 780, w: 340, h: 16, bounce: true }, { x: 1140, y: 780, w: 340, h: 16, bounce: true }, thin(240, 540, 180), thin(1180, 540, 180)],
    movers: [{ kind: "swing", x: 800, y: -260, length: 660, swing: 0.52, w: 130, period: 230, offset: 0 }],
    spawns: four(660, 590, 1010),
    itemSpawns: [{ x: 800, y: 300 }, { x: 330, y: 500 }, { x: 1270, y: 500 }, { x: 800, y: 610 }],
  },
  train: {
    id: "train",
    name: "Le Train",
    hint: "Sur les toits d'un train lancé. Le sol te renvoie vers l'arrière.",
    solids: [
      { x: 250, y: 580, w: 280, h: 290 }, { x: 1070, y: 580, w: 280, h: 290 }, { x: 670, y: 670, w: 260, h: 200 },
      { x: -900, y: 870, w: 3400, h: 120, drag: -1150 },
    ],
    movers: [{ kind: "swing", x: 800, y: 60, length: 400, swing: 0.34, w: 170, period: 170, offset: 0 }],
    spawns: [{ x: 290, y: 580 }, { x: 1310, y: 580 }, { x: 470, y: 580 }, { x: 1130, y: 580 }],
    itemSpawns: [{ x: 800, y: 400 }, { x: 370, y: 530 }, { x: 1230, y: 530 }, { x: 800, y: 620 }],
  },
  pistes: {
    id: "pistes",
    name: "Les Pistes",
    hint: "Tout glisse. Les sièges passent au-dessus et ne s'arrêtent pas.",
    solids: [{ ...block(520, 710, 560, 64), ice: true }, { ...block(120, 610, 300, 64), ice: true }, { ...block(1180, 610, 300, 64), ice: true }],
    movers: Array.from({ length: 5 }, (_, k): Mover => ({ kind: "line", from: -520, to: 2120, y: 430, w: 140, period: 1300, offset: k * 260 })),
    spawns: four(710, 600, 1000),
    itemSpawns: [{ x: 800, y: 660 }, { x: 270, y: 560 }, { x: 1330, y: 560 }],
  },
  hotel: {
    id: "hotel",
    name: "L'Hôtel",
    hint: "Sors par une porte, tu rentres par l'autre. Les objets aussi.",
    solids: [block(40, 700, 450, 60), block(1110, 700, 450, 60), block(630, 700, 340, 60), { x: 40, y: -420, w: 60, h: 910 }, { x: 1500, y: -420, w: 60, h: 910 }, thin(470, 530, 190), thin(940, 530, 190)],
    doors: { left: 70, right: 1530, top: 480, bottom: 704 },
    // Le lustre : une plateforme au bout de ses chaînes, qui oscille au-dessus du trou.
    movers: [{ kind: "swing", x: 800, y: -360, length: 690, swing: 0.17, w: 190, period: 260, offset: 0 }],
    spawns: [{ x: 220, y: 700 }, { x: 1380, y: 700 }, { x: 420, y: 700 }, { x: 1180, y: 700 }],
    itemSpawns: [{ x: 800, y: 260 }, { x: 300, y: 650 }, { x: 1300, y: 650 }, { x: 800, y: 660 }],
  },
  nuages: {
    id: "nuages",
    name: "Les Nuages",
    hint: "Les nuages portent un moment, puis se dissipent.",
    solids: [block(480, 670, 640)],
    movers: [
      { kind: "lift", x: 200, y: 580, travel: 95, w: 200, period: 560, offset: 0 },
      { kind: "lift", x: 1200, y: 580, travel: 95, w: 200, period: 560, offset: 280 },
    ],
    clouds: [
      { x: 690, y: 480, w: 220, h: 14, period: 660, on: 500, offset: 0 },
      { x: 400, y: 390, w: 210, h: 14, period: 660, on: 470, offset: 220 },
      { x: 990, y: 390, w: 210, h: 14, period: 660, on: 470, offset: 440 },
    ],
    spawns: four(670, 575, 1025),
    itemSpawns: [{ x: 800, y: 620 }, { x: 640, y: 620 }, { x: 960, y: 620 }, { x: 800, y: 430 }],
  },
};

export const ARENA_IDS = Object.keys(ARENAS);

/** Terrains à la graine déjà construits. Le texte suffit à les refaire : on n'en garde que quelques-uns. */
const built = new Map<string, ArenaDef>();

/** Le lieu : un des onze, ou un terrain à la graine (voir terrain.ts). */
export function arenaOf(w: { arena: string }): ArenaDef {
  // `built` d'abord : le plan du serveur l'emporte sur le nôtre (voir trust).
  const known = built.get(w.arena) ?? ARENAS[w.arena];
  if (known) return known;
  const made = buildTerrain(w.arena);
  if (!made) return ARENAS.toits!;
  if (built.size >= 64) built.delete(built.keys().next().value!);
  built.set(w.arena, made);
  return made;
}

/** Empreinte d'un lieu : deux machines qui ont la même jouent sur le même terrain, au pixel près. */
export function sealOf(a: ArenaDef): string {
  const text = JSON.stringify(a);
  let [h, k] = [2166136261, 5381];
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
    k = (Math.imul(k, 33) + text.charCodeAt(i)) >>> 0;
  }
  return `${h.toString(36)}-${k.toString(36)}`;
}

/** Le lieu tel que le serveur le décrit, s'il diffère du nôtre : c'est le sien qui compte. Renvoie vrai s'il a fallu le prendre. */
export function trust(ground: ArenaDef, seal: string): boolean {
  if (sealOf(arenaOf({ arena: ground.id })) === seal) return false;
  built.delete(ground.id);
  built.set(ground.id, ground);
  return true;
}
