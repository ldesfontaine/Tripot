import type { MapId } from "@tripot/shared/theheist";
import type { Kind } from "../common/matter/kinds.js";

/*
 * L'ambiance de chaque lieu (docs/AMBIANCES.md) : heure, ciel, lumières, brume, et la couleur de chaque
 * matière. Un motif se dessine dans le shader : ni texture à charger, ni couture.
 */

export const Pat = { Plain: 0, Cobble: 1, Tile: 2, Carpet: 3, Marble: 4, Terrazzo: 5, Wood: 6, Plaster: 7, Brick: 8, Metal: 9, Ballast: 10, Stripe: 11, Glow: 12, Stripes: 13 } as const;

export interface Skin {
  color: number;
  pat: number;
  /** Seconde teinte du motif. */
  alt?: number;
  /** Bas du mur, sur 1 m. */
  base?: number;
  /** Cette surface est l'ampoule de cette lampe : elle s'éteint avec elle. */
  lamp?: number;
  /** De quoi elle est faite, quand le motif ne suffit pas à le dire ; et le bas du mur. */
  kind?: Kind;
  panel?: Kind;
  /** Soubassement que seules les matières travaillées ajoutent, quand un grand pan uni ferait un aplat. */
  wood?: number;
}

type Glow = [color: number, power: number];
/**
 * La nuit d'un lieu. Aucune de ces valeurs ne change qui se voit : cela, ce sont les lampes de maps.ts et les
 * torches de classes.ts. Ici, seulement leur rendu.
 */
export interface Night {
  /** Pénombre : ce qui tombe d'en haut, ce qui remonte du sol. */
  sky: Glow;
  ground: Glow;
  /** Jour frisant de la pénombre : il distingue les murs selon leur orientation. */
  fill: { color: number; power: number; from: [number, number, number] };
  /** Dehors : la lune, arrêtée par les murs. Toujours loin sous le seuil où un corps se voit. */
  moon: { color: number; power: number; from: [number, number, number] } | null;
  /**
   * Teinte de la pénombre, loin des lampes puis au bord d'un îlot. À clarté égale : elles disent d'où vient la lumière, jamais qu'on est vu.
   */
  far: number;
  near: number;
  /** Teinte ajoutée à toutes les lampes du lieu, à clarté égale. */
  tint: number;
  /** Force des lampes et des torches à l'image. */
  lamps: number;
  torch: { color: number; power: number };
  /** Poussière dans l'air : ce qui rend un faisceau visible. */
  haze: number;
}

export interface Ambiance {
  sky: { top: number; mid: number; low: number } | null;
  back: number;
  /** Brume : presque noire. Au loin comme de près, seul ce qui est éclairé se voit. */
  fog: [color: number, near: number, far: number];
  hemi: [sky: number, ground: number, power: number];
  /** Direction d'où vient la lumière (x est, y nord, z haut). */
  sun: { color: number; power: number; from: [number, number, number] };
  /** Lampes : teinte et force des halos. */
  lamps: { color: number; power: number }[];
  rim: number;
  shade: [number, number, number];
  floor: Skin;
  skins: Record<string, Skin>;
  torch: number;
  night: Night;
}

const s = (color: number, pat = Pat.Plain as number, alt?: number, base?: number): Skin => ({ color, pat, ...(alt !== undefined ? { alt } : {}), ...(base !== undefined ? { base } : {}) });
const hex = (c: number): [number, number, number] => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];

export const AMBIANCES: Record<MapId, Ambiance> = {
  rue: {
    sky: { top: 0x070d1c, mid: 0x14233f, low: 0x3a4460 },
    back: 0x101a2c,
    fog: [0x090d18, 14, 90],
    hemi: [0x86bcff, 0xa0948c, 1.75],
    sun: { color: 0xffaa20, power: 6.2, from: [0.72, 0.54, 0.43] },
    lamps: [{ color: 0xffc870, power: 0.95 }],
    rim: 0x7a4e1c,
    shade: hex(0x284266),
    floor: s(0xa89d8e, Pat.Cobble, 0x847b70),
    skins: {
      facade: s(0xe4d8c4, Pat.Plaster, 0xd8b07c, 0x7d766d), boutique: s(0xd8b07c, Pat.Plaster, 0xc99b66, 0x5c6773), mur: s(0xb98a66, Pat.Brick, 0xa47555),
      dalle: s(0x8f8a82, Pat.Terrazzo, 0x7a756e), pilier: s(0xd9cdb8, Pat.Plaster), vitre: s(0xbfd8e2), comptoir: s(0x7a4f35, Pat.Wood, 0x633d28), rayon: s(0x6b5a48, Pat.Wood, 0x574838),
      auvent: s(0xb84336, Pat.Stripe, 0xefe6d5), escalier: s(0xa9a196, Pat.Terrazzo, 0x938b80), rail: s(0x363a40), echelle: s(0x8f979c, Pat.Metal, 0x747c82), conteneur: s(0x35627a, Pat.Metal, 0x2c5267), palette: s(0xb08a5a, Pat.Wood, 0x92704a),
      voiture: s(0x4d7a5e), fourgon: s(0xefe6d5), kiosque: s(0x4d7a5e, Pat.Wood, 0x416a50), jardiniere: s(0xa8a093, Pat.Terrazzo, 0x958d81), rideau: s(0x8b949b, Pat.Metal, 0x727b82), grille: s(0x7d6a3c), paravent: { ...s(0x3e4a5c, Pat.Stripes, 0x323d4d), kind: "tissu" }, palissade: s(0x6e5136, Pat.Wood, 0x5a4129), bac: s(0x5b6d5a, Pat.Wood, 0x4a5a4a), caisse: s(0x9a7448, Pat.Wood, 0x82603a), echafaud: s(0x8a6d45, Pat.Wood, 0x745a38), planche: s(0x9a7448, Pat.Wood, 0x82603a), lampadaire: s(0x363a40),
      // Sur les toits, et ce qui coupe la rue.
      hotel: s(0xd9cdb8, Pat.Plaster, 0xcbbca4, 0x5a3324), cabane: s(0x8ba0a8, Pat.Plaster, 0x7a9099), zinc: s(0x5c6773, Pat.Metal, 0x4d5762), souche: s(0xa8674c, Pat.Brick, 0x93573f), acrotere: s(0xb7ab98, Pat.Plaster, 0xa39782), pigeonnier: s(0x7d6248, Pat.Stripes, 0x68503a), reservoir: s(0x6b747b, Pat.Metal, 0x59626a), enseigne: s(0x2f3a44), pied: s(0x363a40), bache: { ...s(0x4a5a78, Pat.Stripes, 0x3d4b66), kind: "tissu" }, morris: s(0x6e2f2c, Pat.Plain, undefined, 0x2e3237),
      front1: s(0xe4d8c4, Pat.Plaster, 0xd8b07c, 0x7d766d), front2: s(0xd8b07c, Pat.Plaster, 0xc99b66, 0xa85d44), front3: s(0x8ba0a8, Pat.Plaster, 0x7a9099, 0x35627a),
    },
    torch: 0xfff0cc,
    night: { sky: [0x7f9fd0, 0.45], ground: [0x8a7f78, 0.26], fill: { color: 0x9db8e8, power: 0.3, from: [0.8, -0.45, 0.3] }, moon: { color: 0xa9c4ff, power: 0.5, from: [0.5, 0.42, 0.76] }, far: 0x8d9fd0, near: 0xffc48e, tint: 0xffe9cc, lamps: 3.2, torch: { color: 0xfff1d6, power: 4.2 }, haze: 0.03 },
  },
  casino: {
    sky: null,
    back: 0x140f0d,
    fog: [0x070609, 12, 60],
    hemi: [0xeadcc8, 0x8c6d5f, 1.6],
    sun: { color: 0xffe0aa, power: 0.68, from: [0.22, -0.24, 0.95] },
    lamps: [{ color: 0xffc45c, power: 1.25 }],
    rim: 0x6e5028,
    shade: hex(0x2e181a),
    floor: s(0x441f23, Pat.Carpet, 0x62472f),
    skins: {
      mur: { ...s(0xcbbba0, Pat.Plaster, 0xbfae92, 0x3d261c), kind: "papier", panel: "lambris" }, salon: { ...s(0xcbbba0, Pat.Plaster, 0xbfae92, 0x3d261c), kind: "papier", panel: "lambris" }, coulisse: s(0x8d8375, Pat.Plaster, 0x7f7567, 0x4a4038), dalle: s(0x3a1c20, Pat.Carpet, 0x523b28), escalier: s(0xddd3c0, Pat.Marble, 0xb9ab92),
      rail: s(0xc89b3c), echelle: s(0x9a8250, Pat.Metal, 0x80693c), podium: s(0x8f8372, Pat.Marble, 0x73685a), colonne: s(0xd8ccb8, Pat.Marble, 0xb7a98f), roulette: s(0x1f6b4e, Pat.Plain, undefined, 0x3d261c), tapis: s(0x1f6b4e, Pat.Plain, undefined, 0x3d261c), rangee: s(0x3d261c, Pat.Wood, 0x2f1c14),
      comptoir: s(0x5a3324, Pat.Wood, 0x45251a), sofa: s(0x8c232a), bar: s(0x3d261c, Pat.Stripes), jardiniere: s(0xddd3c0, Pat.Marble, 0xb9ab92), grille: s(0x3a3d42), etagere: s(0x6b5338, Pat.Wood, 0x57432c), cloison: s(0x4a181d, Pat.Plain, undefined, 0x3d261c), rideau: s(0x4a4e54, Pat.Metal, 0x3a3d42),
      // Couverts et passages de la grande salle.
      gaine: s(0x7f8a90, Pat.Metal, 0x6b757b), paravent: { ...s(0x5a1a22, Pat.Stripes, 0x471219), kind: "velours", panel: "lambris", wood: 0x3d261c }, ilot: { ...s(0x3d261c, Pat.Wood, 0x2f1c14), kind: "noyer" }, bac: { ...s(0x6b4a30, Pat.Wood, 0x573a25), kind: "noyer" }, jupe: { ...s(0x4a181d, Pat.Stripes, 0x3a1116), kind: "velours" }, tenture: { ...s(0x6e1f28, Pat.Stripes, 0x5a1a22), kind: "velours" },
    },
    torch: 0xfff0cc,
    night: { sky: [0x8c97bc, 0.5], ground: [0x766a72, 0.42], fill: { color: 0xa0a9cc, power: 0.44, from: [0.75, -0.5, 0.35] }, moon: null, far: 0x9a9ca4, near: 0xffba84, tint: 0xffe6c4, lamps: 3.4, torch: { color: 0xfff1d6, power: 4.2 }, haze: 0.03 },
  },
  metro: {
    sky: null,
    back: 0x171e25,
    fog: [0x05080c, 12, 70],
    hemi: [0xd2e0e8, 0x8a949c, 1.9],
    sun: { color: 0xdcecf5, power: 1.35, from: [0.2, -0.3, 0.92] },
    lamps: [{ color: 0xe6f4fa, power: 1.1 }],
    rim: 0x2d4254,
    shade: hex(0x28323b),
    floor: s(0x34393e, Pat.Ballast, 0x4d453e),
    skins: {
      mur: s(0xd8dde0, Pat.Tile, 0xb4bcc2, 0x4a5662), carrelage: s(0xd8dde0, Pat.Tile, 0xb4bcc2, 0x2563a8), technique: s(0x7c8488, Pat.Plaster, 0x70787c, 0xd4622a), tunnel: s(0x2a3036, Pat.Brick, 0x22272c), quai: s(0x8d9499, Pat.Terrazzo, 0x848b90), rampe: { ...s(0x6c7378, Pat.Plain), kind: "beton" },
      dalle: s(0x7d8994, Pat.Plaster, 0x707c87), escalier: { ...s(0x8b949b, Pat.Stripes), kind: "beton" }, rail: s(0xe0ae2b), portique: { ...s(0xb5bdc2), kind: "inox" }, kiosque: s(0x2563a8, Pat.Metal, 0x1f5590), pilier: s(0xd8dde0, Pat.Tile, 0xb4bcc2, 0x2563a8), caisson: s(0x5f706a, Pat.Metal, 0x52625c),
      cabine: s(0x2e5875, Pat.Metal, 0x264a63), platelage: s(0x8a6d45, Pat.Wood, 0x745a38), echelle: s(0x8f979c, Pat.Metal, 0x747c82), banquette: s(0x2e5875), wagon: s(0xc6cdd2, Pat.Metal, 0xb2babf), vitre: s(0x9db4c2), rideau: s(0x7a8288, Pat.Metal, 0x656d73), panneau: { ...s(0x2e5875, Pat.Stripes, 0x264a63), kind: "peint" }, bac: s(0x69757c, Pat.Metal, 0x5a656b),
    },
    torch: 0xf4fbff,
    night: { sky: [0x7fa0b0, 0.32], ground: [0x5f7078, 0.24], fill: { color: 0x9cc0cc, power: 0.22, from: [0.7, -0.55, 0.35] }, moon: null, far: 0x94a0c4, near: 0xffd2a4, tint: 0xffdcb0, lamps: 2.5, torch: { color: 0xf4fbff, power: 4.2 }, haze: 0.03 },
  },
};

/** Couleurs des quais A (sud) et B (nord), et des lampes de service, au métro. */
export const METRO = { a: 0x2563a8, b: 0xd4622a, service: 0xf5b864, stop: 0xe0483e, go: 0x3cc96e, edge: 0xe0ae2b } as const;
