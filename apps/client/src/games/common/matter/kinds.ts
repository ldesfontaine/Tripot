import infos from "./sheets/sheets.json";

/*
 * Les matières. Chaque sommet porte la sienne (attribut `kind` : numéro × 4 + sens du fil) ; sa couleur reste celle de la direction
 * artistique, la feuille n'apporte que ce qui varie autour d'elle, de moyenne 1. Même liste, même ordre que art/blender/tripot/matieres.py.
 */
export const KINDS = ["peint", "noyer", "lambris", "moquette", "marbre", "papier", "feutre", "velours", "cuir", "tissu", "laiton", "acier", "porcelaine", "peau", "cheveux", "lueur", "platre", "pave", "brique", "enduit", "beton", "faience", "inox"] as const;
export type Kind = (typeof KINDS)[number];
/** Sens du fil : l'axe de la pièce que suivent les veines. */
export const AXIS = { x: 0, y: 1, z: 2 } as const;
export const kindOf = (k: Kind, axis: 0 | 1 | 2 = 0): number => KINDS.indexOf(k) * 4 + axis;

export type Sheet = keyof typeof infos;
export const SHEETS = Object.keys(infos) as Sheet[];

interface Setting {
  sheet: Sheet;
  /** Force du relief. */
  relief?: number;
  metal?: number;
  /** Ajouté à la rugosité de la feuille. */
  rough?: number;
  /** Part gardée des variations de rugosité, pour les feuilles de moyenne 0,5 : une peinture unie ne fait pas de plaques brillantes. */
  calm?: number;
  /** Duvet d'une étoffe : elle s'éclaircit de profil. */
  fuzz?: number;
  skin?: number;
  /** Répétitions en plus : l'étoffe d'un personnage est plus fine qu'un rideau. */
  tight?: number;
  /** 1 : une seule teinte, sans les nuances de la feuille. */
  even?: number;
}
const SET: Record<Kind, Setting> = {
  peint: { sheet: "lisse", rough: 0.1, relief: 0.6, calm: 0.2 }, noyer: { sheet: "noyer" }, lambris: { sheet: "lambris" }, moquette: { sheet: "moquette", fuzz: 0.25 }, marbre: { sheet: "marbre" }, papier: { sheet: "papier", relief: 1.3 },
  feutre: { sheet: "feutre", fuzz: 0.45 }, velours: { sheet: "velours", fuzz: 0.9 }, cuir: { sheet: "cuir", tight: 1.5 }, tissu: { sheet: "tissu", fuzz: 0.35, tight: 1.25 },
  laiton: { sheet: "laiton", metal: 1, rough: 0.05, relief: 0.4, even: 0.8 }, acier: { sheet: "laiton", metal: 0.4, rough: 0.2, relief: 0.12, even: 0.7 }, porcelaine: { sheet: "lisse", rough: -0.4, relief: 0.5 }, peau: { sheet: "lisse", rough: -0.02, relief: 2.2, skin: 1 },
  cheveux: { sheet: "noyer", rough: 0.18, tight: 3, even: 0.9 }, lueur: { sheet: "lisse" }, platre: { sheet: "lisse", rough: 0.42, relief: 0.15, calm: 0.3 },
  pave: { sheet: "pave" }, brique: { sheet: "brique" }, enduit: { sheet: "enduit", relief: 0.4 }, beton: { sheet: "beton", relief: 0.55 }, faience: { sheet: "faience" }, inox: { sheet: "laiton", metal: 0.85, rough: 0.04, relief: 0.2, even: 0.85 },
};

/** Réglages rangés pour la carte graphique : (couche, répétitions en u, en v, relief), (métal, rugosité, duvet, peau), teinte basse et milieu de la feuille, teinte haute et part de rugosité. */
export interface Tables {
  a: Float32Array;
  b: Float32Array;
  low: Float32Array;
  high: Float32Array;
}
/** `sheets` : les feuilles chargées, dans l'ordre de leurs couches. Une matière dont la feuille manque prend la plus neutre. */
export function tables(sheets: readonly Sheet[] = SHEETS): Tables {
  const n = KINDS.length;
  const t: Tables = { a: new Float32Array(n * 4), b: new Float32Array(n * 4), low: new Float32Array(n * 4), high: new Float32Array(n * 4) };
  KINDS.forEach((id, i) => {
    const own = SET[id];
    const s = sheets.includes(own.sheet) ? own : { ...own, sheet: "lisse" as const };
    const f = infos[s.sheet];
    const k = s.tight ?? 1;
    t.a.set([sheets.indexOf(s.sheet), k / f.cote[0]!, k / f.cote[1]!, s.relief ?? 1], i * 4);
    const calm = s.calm ?? 1;
    t.b.set([s.metal ?? 0, (s.rough ?? 0) + 0.5 * (1 - calm), s.fuzz ?? 0, s.skin ?? 0], i * 4);
    const ease = (v: number): number => 1 + (v - 1) * (1 - (s.even ?? 0));
    // Le milieu : la valeur de la feuille qui laisse la couleur du sommet telle quelle.
    t.low.set([...f.bas.map(ease), (1 - f.bas[1]!) / Math.max(1e-3, f.haut[1]! - f.bas[1]!)], i * 4);
    t.high.set([...f.haut.map(ease), calm], i * 4);
  });
  return t;
}

/**
 * La matière probable d'une peinture, pour ce que le jeu dessine lui-même : l'or est du laiton, le brun du noyer, le gris bleuté de l'acier.
 * Les modèles de l'atelier, eux, portent leur matière écrite. Composantes linéaires.
 */
export function kindOfPaint(r: number, g: number, b: number, gold = true): Kind {
  const top = Math.max(r, g, b);
  const low = Math.min(r, g, b);
  const v = Math.sqrt(top);
  const s = top > 0 ? 1 - Math.sqrt(low / top) : 0;
  if (s < 0.25) return b >= r && v > 0.12 && v < 0.85 ? "acier" : "peint";
  const [x, y, z] = [Math.sqrt(r), Math.sqrt(g), Math.sqrt(b)];
  const c = v - Math.sqrt(low);
  const h = 60 * (top === r ? ((y - z) / c + 6) % 6 : top === g ? (z - x) / c + 2 : (x - y) / c + 4);
  if (gold && h > 32 && h < 50 && s > 0.45 && v > 0.45) return "laiton";
  if (h > 8 && h < 34 && s > 0.35 && v < 0.72) return "noyer";
  if ((h > 344 || h < 8) && s > 0.55 && v < 0.62) return "velours";
  if (h > 130 && h < 175 && s > 0.45 && v < 0.5) return "feutre";
  return "peint";
}
/** Une matière par sommet, tirée de sa couleur ; `along` : sens du fil ; `gold` : ici, le jaune est du laiton. */
export function kindsOf(colors: ArrayLike<number>, along: 0 | 1 | 2 = 0, gold = true): Float32Array {
  const out = new Float32Array(colors.length / 3);
  for (let i = 0; i < out.length; i++) out[i] = i && colors[i * 3] === colors[i * 3 - 3] && colors[i * 3 + 1] === colors[i * 3 - 2] && colors[i * 3 + 2] === colors[i * 3 - 1] ? out[i - 1]! : kindOf(kindOfPaint(colors[i * 3]!, colors[i * 3 + 1]!, colors[i * 3 + 2]!, gold), along);
  return out;
}
