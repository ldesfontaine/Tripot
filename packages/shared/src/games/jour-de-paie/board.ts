import { NAMES as N } from "./names.js";

/*
 * Le plateau est un calendrier : case 0 « Départ », puis les jours 1 à 31. Le 1er est un lundi.
 * La notice de 1996 ne donne que quelques jours : le 8, le 10, le 30, le 31, les dimanches, et une case Transactions juste avant
 * le changement d'heure (le 26 d'après les éditions en euros). Les autres sont à nous, avec les seules cases de l'original.
 * Pour coller à un vrai plateau, il suffit de corriger MONTH : une ligne par semaine, une case par jour.
 */

export type DayKind = "start" | "courrier" | "affaire" | "acheteur" | "dimanche" | "caisse" | "partie" | "heure" | "loterie" | "paie";

export interface Day {
  d: number;
  kind: DayKind;
  name: string;
  /** Nombre de lettres pour une case courrier. */
  letters?: number;
  rule: string;
}

/** 1, 2, 3 : courrier, avec son nombre de lettres. T : transactions. V : ventes. */
type Cell = 1 | 2 | 3 | "T" | "V" | keyof typeof SPECIAL;

const SPECIAL = {
  dimanche: ["Dimanche", "Repos. Il ne se passe rien, et c'est très bien."],
  caisse: [N.ballot, "Tout le monde verse 300 dans la cagnotte. Le premier qui fait un 6 la ramasse."],
  partie: [N.dice, "Toute la table lance le dé. Le plus haut gagne 600, payés par la banque."],
  heure: [N.clock, `Tout le monde recule d'une case et joue sa nouvelle case. Qui est sur ${N.start} touche une nouvelle paye.`],
  loterie: [N.lottery, "Arrête-toi ici avec des billets de loterie : la banque les paie tous. Le 31, ils ne valent plus rien."],
  paie: [N.payday, "On s'arrête toujours ici. Paye, intérêts, factures, prêts, livret, puis un nouveau mois."],
} as const;

// prettier-ignore
const MONTH: Cell[] = [
  // lundi  mardi  mercredi  jeudi  vendredi  samedi  dimanche
  1,        "T",   3,        "V",   2,        "T",    "dimanche",
  "caisse", 2,     "partie", "T",   1,        "V",    "dimanche",
  3,        "T",   "V",      1,     "T",      2,      "dimanche",
  "V",      1,     3,        "T",   "heure",  "V",    "dimanche",
  2,        "loterie", "paie",
];

function day(d: number, cell: Cell): Day {
  if (typeof cell === "number") return { d, kind: "courrier", name: N.mail, letters: cell, rule: `Tu reçois ${["une lettre", "deux lettres", "trois lettres"][cell - 1]}.` };
  if (cell === "T") return { d, kind: "affaire", name: N.deal, rule: `Pioche une carte ${N.dealDeck} : achète-la, ou laisse-la.` };
  if (cell === "V") return { d, kind: "acheteur", name: N.sell, rule: `En t'arrêtant ici, vends une de tes ${N.deals}. Puis chacun lance le dé : le plus haut touche la commission.` };
  const [name, rule] = SPECIAL[cell];
  return { d, kind: cell, name, rule };
}

export const DAYS: Day[] = [{ d: 0, kind: "start", name: N.start, rule: "On repart d'ici chaque nouveau mois." }, ...MONTH.map((c, k) => day(k + 1, c))];

/** Jour de la semaine (le 1er du mois est un lundi), pour l'affichage du calendrier. */
export const WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
