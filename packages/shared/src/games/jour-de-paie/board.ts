import { SPECIALS } from "./cards.js";

/*
 * Le plateau est un calendrier : case 0 « Début du mois », puis les jours 1 à 31.
 * Les cases spéciales du pack sont posées sur leur jour suggéré ; le salaire est versé le
 * dernier jour (Jour de paie), comme demandé. Les autres jours alternent courrier, affaires,
 * petites annonces, malus, bonus et mini-jeux.
 */

export type DayKind =
  | "start"
  | "courrier"
  | "affaire"
  | "acheteur"
  | "malus"
  | "bonus"
  | "mini"
  | "loterie"
  | "dimanche"
  | "pari"
  | "soldes"
  | "vide-grenier"
  | "fisc"
  | "apero"
  | "cafe"
  | "empoisonne"
  | "banque"
  | "paie";

export interface Day {
  d: number;
  kind: DayKind;
  name: string;
  /** Nombre de lettres pour une case courrier. */
  letters?: number;
  rule: string;
}

const SPECIAL_KIND: Record<number, DayKind> = {
  4: "loterie",
  7: "dimanche",
  9: "pari",
  12: "soldes",
  15: "vide-grenier",
  17: "fisc",
  20: "apero",
  23: "cafe",
  26: "empoisonne",
  28: "banque",
  31: "paie",
};

const BASIC: Record<number, [DayKind, string, string, number?]> = {
  1: ["courrier", "Courrier", "Une lettre arrive.", 1],
  2: ["affaire", "Bonne affaire", "Une affaire vous est proposée."],
  3: ["courrier", "Courrier", "Deux lettres arrivent.", 2],
  5: ["malus", "Tuile", "Piochez un malus."],
  6: ["acheteur", "Petites annonces", "Vendez une de vos affaires, même en passant. Rien à vendre ? On vous en propose une à 10 % de moins."],
  8: ["courrier", "Courrier", "Une lettre arrive.", 1],
  10: ["affaire", "Bonne affaire", "Une affaire vous est proposée."],
  11: ["bonus", "Coup de chance", "Piochez un bonus."],
  13: ["acheteur", "Petites annonces", "Vendez une de vos affaires, même en passant. Rien à vendre ? On vous en propose une à 10 % de moins."],
  14: ["mini", "Mini-jeu", "Un mini-jeu entre joueurs."],
  16: ["courrier", "Courrier", "Deux lettres arrivent.", 2],
  18: ["malus", "Tuile", "Piochez un malus."],
  19: ["affaire", "Bonne affaire", "Une affaire vous est proposée."],
  21: ["bonus", "Coup de chance", "Piochez un bonus."],
  22: ["courrier", "Courrier", "Une lettre arrive.", 1],
  24: ["acheteur", "Petites annonces", "Vendez une de vos affaires, même en passant. Rien à vendre ? On vous en propose une à 10 % de moins."],
  25: ["affaire", "Bonne affaire", "Une affaire vous est proposée."],
  27: ["malus", "Tuile", "Piochez un malus."],
  29: ["courrier", "Courrier", "Deux lettres arrivent.", 2],
  30: ["mini", "Mini-jeu", "Un mini-jeu entre joueurs."],
};

export const DAYS: Day[] = [
  { d: 0, kind: "start", name: "Début du mois", rule: "On repart d'ici chaque nouveau mois." },
  ...Array.from({ length: 31 }, (_, k): Day => {
    const d = k + 1;
    const special = SPECIAL_KIND[d];
    if (special) {
      const card = SPECIALS.find((s) => s.jour_suggere === d);
      return { d, kind: special, name: special === "paie" ? "Jour de paie" : (card?.nom ?? special), rule: card?.regle ?? "" };
    }
    const [kind, name, rule, letters] = BASIC[d]!;
    return { d, kind, name, rule, ...(letters ? { letters } : {}) };
  }),
];

/** Jour de la semaine (le 1er du mois est un lundi), pour l'affichage du calendrier. */
export const WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
