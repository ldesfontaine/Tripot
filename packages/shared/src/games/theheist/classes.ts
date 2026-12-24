/*
 * Les quatre classes, deux par camp. Tout l'équilibrage des armes, des lampes et des pouvoirs est ici.
 * Les durées sont en ticks (60 par seconde), les distances en mètres.
 */

export const Cls = { Tireur: 0, Costaud: 1, Ombre: 2, Technicien: 3 } as const;

export interface TorchDef {
  range: number;
  /** Demi-angle du faisceau, en radians. */
  half: number;
  power: number;
}
export interface Weapon {
  /** Corps à corps : le dos assomme d'un coup. */
  melee: boolean;
  range: number;
  /** Dégâts à bout portant, puis à portée maximale ; `near` : distance où ils commencent à baisser. */
  damage: number;
  far: number;
  near: number;
  /** Largeur du tir. */
  fat: number;
  every: number;
  mag: number;
  reload: number;
}
export interface ClassDef {
  id: number;
  team: 0 | 1;
  name: string;
  line: string;
  power: string;
  hp: number;
  run: number;
  torch: TorchDef | null;
  /** Vision de nuit d'un voleur. */
  night: number;
  weapon: Weapon;
  /** Ce que le même clic fait avec un adversaire à portée de bras : `CLOSE`. */
  club?: Weapon;
  /** Recharge du pouvoir. */
  cd: number;
}

const rad = Math.PI / 180;
/*
 * Les armes : à même distance et de face, un vigile abat toujours avant d'être abattu. Un voleur doit y mettre beaucoup de balles, ou passer derrière.
 * `duels.test.ts` le vérifie, `scripts/theheist/duels.ts` en donne le tableau.
 */
export const CLASSES: readonly ClassDef[] = [
  { id: 0, team: 1, name: "Tireur", line: "Précis de loin.", power: "Fusée éclairante", hp: 100, run: 5.1, torch: { range: 12, half: 14 * rad, power: 1.1 }, night: 0, weapon: { melee: false, range: 24, damage: 34, far: 34, near: 24, fat: 0.16, every: 34, mag: 6, reload: 96 }, cd: 1080 },
  { id: 1, team: 1, name: "Costaud", line: "Redoutable de près.", power: "Charge", hp: 140, run: 4.7, torch: { range: 8.5, half: 30 * rad, power: 1.1 }, night: 0, weapon: { melee: false, range: 8, damage: 100, far: 26, near: 3, fat: 0.4, every: 58, mag: 4, reload: 110 }, cd: 600 },
  { id: 2, team: 0, name: "Ombre", line: "Frappe dans le dos.", power: "Métamorphose", hp: 100, run: 5.6, torch: null, night: 17, weapon: { melee: false, range: 18, damage: 8, far: 5, near: 6, fat: 0.06, every: 18, mag: 8, reload: 90 }, club: { melee: true, range: 1.9, damage: 30, far: 30, near: 1.9, fat: 0.3, every: 30, mag: 1, reload: 0 }, cd: 900 },
  { id: 3, team: 0, name: "Technicien", line: "Fait tomber la nuit.", power: "Impulsion", hp: 100, run: 5.35, torch: null, night: 13, weapon: { melee: false, range: 20, damage: 12, far: 8, near: 6, fat: 0.06, every: 15, mag: 10, reload: 90 }, cd: 1080 },
];

/**
 * À cette distance devant soi, l'Ombre lève sa matraque au lieu de tirer (m). Plus que n'atteint la matraque : à un pas du dos d'un vigile, un clic trop tôt
 * brasse l'air sans bruit, il ne réveille pas tout le lieu.
 */
export const CLOSE = 2.6;
/** Ce que porte un coup parti, dans l'événement `fire` : la classe, ou ceci pour le petit pistolet de l'Ombre. */
export const POP = 4;
export const firedBy = (cls: number, club: boolean): number => (cls === Cls.Ombre && !club ? POP : cls);

/** Métamorphose. */
export const DISGUISE_TICKS = 600;
/** Fusée éclairante : portée du lancer, rayon et durée. */
export const FLARE = { reach: 14, r: 6.5, power: 1.1, ticks: 480 } as const;
/** Charge : durée, élan, dégâts, temps au sol. */
export const CHARGE = { ticks: 84, speed: 1.75, damage: 55, stun: 60 } as const;
/** Impulsion : rayon, durée de la panne. */
export const PULSE = { r: 7.5, ticks: 900 } as const;
/** Le dos : angle depuis le regard de la victime au-delà duquel un coup porte davantage (`RYTHME.dos`), et la matraque assomme. */
export const BACK = -0.25;

export const classesOf = (team: number): readonly ClassDef[] => CLASSES.filter((c) => c.team === team);
/** Dégâts d'un tir à cette distance. */
export function damageAt(w: Weapon, d: number): number {
  if (d <= w.near || w.range <= w.near) return w.damage;
  return w.damage + (w.far - w.damage) * Math.min(1, (d - w.near) / (w.range - w.near));
}

/** Coups à placer pour mettre à terre, et temps du premier au dernier (s), rechargements compris. `gain` : ce que vaut chaque coup, dans le dos ou non. */
export function toFell(w: Weapon, hp: number, d: number, gain = 1): { hits: number; sec: number } {
  if (d > w.range) return { hits: Infinity, sec: Infinity };
  const hits = Math.ceil(hp / (damageAt(w, d) * gain) - 1e-9);
  const loads = w.reload ? Math.floor((hits - 1) / w.mag) : 0;
  return { hits, sec: ((hits - 1 - loads) * w.every + loads * Math.max(w.every, w.reload + 1)) / 60 };
}
