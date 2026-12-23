import { SPECIALS, type SpecialDay } from "./cards.js";
import { NAMES as N } from "./names.js";

/*
 * Le plateau est un calendrier : case 0 « Départ », puis les jours 1 à 31. Le 1er est un lundi.
 * La notice de 1996 ne donne que quelques jours : le 8, le 10, le 30, le 31, les dimanches, et une case Transactions juste avant
 * le changement d'heure (le 26 d'après les éditions en euros). Les autres sont à nous, avec les seules cases de l'original.
 * Pour coller à un vrai plateau, il suffit de corriger OFFICIAL : une ligne par semaine, une case par jour.
 */

export type DayKind =
  | "start"
  | "courrier"
  | "affaire"
  | "acheteur"
  | "dimanche"
  | "apero"
  | "pari"
  | "heure"
  | "loterie"
  | "paie"
  // Règles maison
  | "malus"
  | "bonus"
  | "mini"
  | "soldes"
  | "fisc"
  | "cafe"
  | "empoisonne"
  | "banque";

export interface Day {
  d: number;
  kind: DayKind;
  name: string;
  /** Nombre de lettres pour une case courrier. */
  letters?: number;
  rule: string;
}

/** 1, 2, 3 : courrier, avec son nombre de lettres. T : transactions. V : ventes. */
type Cell = 1 | 2 | 3 | "T" | "V" | Exclude<DayKind, "start" | "courrier" | "affaire" | "acheteur">;

// prettier-ignore
const OFFICIAL: Cell[] = [
  // lundi  mardi  mercredi  jeudi  vendredi  samedi  dimanche
  1,        "T",   3,        "V",   2,        "T",    "dimanche",
  "apero",  2,     "pari",   "T",   1,        "V",    "dimanche",
  3,        "T",   "V",      1,     "T",      2,      "dimanche",
  "V",      1,     3,        "T",   "heure",  "V",    "dimanche",
  2,        "loterie", "paie",
];

/** Avec les règles maison, nos cases prennent la place de courriers, de transactions ou de ventes. */
const HOUSE: Record<number, Cell> = { 3: "malus", 5: "banque", 6: "bonus", 12: "soldes", 17: "fisc", 18: "malus", 20: "bonus", 23: "cafe", 27: "empoisonne", 29: "mini" };

const special = (kind: DayKind): SpecialDay | undefined => SPECIALS.find((s) => s.kind === kind);

function day(d: number, cell: Cell): Day {
  switch (cell) {
    case 1:
    case 2:
    case 3:
      return { d, kind: "courrier", name: N.mail, letters: cell, rule: `Tu reçois ${["une lettre", "deux lettres", "trois lettres"][cell - 1]}.` };
    case "T":
      return { d, kind: "affaire", name: N.deal, rule: `Pioche une carte ${N.dealDeck} : achète-la, ou laisse-la.` };
    case "V":
      return { d, kind: "acheteur", name: N.sell, rule: `En t'arrêtant ici, vends une de tes ${N.deals}. Puis chacun lance le dé : le plus haut touche la commission.` };
    case "malus":
    case "bonus":
      return { d, kind: cell, name: N.news, rule: `Pioche un ${N.anEvent}. Ici, il est ${cell === "malus" ? "mauvais" : "bon"}.` };
    case "mini":
      return { d, kind: cell, name: "Mini-jeu", rule: "Un mini-jeu entre joueurs." };
    default:
      return { d, kind: cell, name: special(cell)!.nom, rule: special(cell)!.regle };
  }
}

const start: Day = { d: 0, kind: "start", name: N.start, rule: "On repart d'ici chaque nouveau mois." };

/** Le plateau des vraies règles. */
export const DAYS: Day[] = [start, ...OFFICIAL.map((c, k) => day(k + 1, c))];
/** Le même, avec nos cases. */
export const HOUSE_DAYS: Day[] = DAYS.map((x) => {
  const cell = HOUSE[x.d];
  if (cell !== undefined) return day(x.d, cell);
  return x.kind === "apero" ? { ...x, rule: "Chacun verse 300 dans la cagnotte. Raconte une histoire dans le chat, puis tout le monde vote : le plus drôle rafle tout." } : x;
});
export const daysOf = (house: boolean): Day[] => (house ? HOUSE_DAYS : DAYS);

/** Jour de la semaine (le 1er du mois est un lundi), pour l'affichage du calendrier. */
export const WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
