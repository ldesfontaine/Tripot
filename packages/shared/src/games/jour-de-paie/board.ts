import { NAMES as N, money } from "./names.js";

/*
 * Le plateau est un calendrier : case 0 « Départ », puis les jours 1 à 31. Le 1er est un lundi.
 * Chaque case est à son vrai jour, d'après des photos du plateau de la grande boîte en euros (docs/JOUR-DE-PAIE.md). Une seule est
 * déduite : l'anniversaire du 10. Le dessin et les phrases sont les nôtres.
 */

export type DayKind = "start" | "courrier" | "affaire" | "acheteur" | "nouvelle" | "dimanche" | "concours" | "sortie" | "caisse" | "anniversaire" | "bricolage" | "shopping" | "heure" | "loterie" | "paie";

export interface Day {
  d: number;
  kind: DayKind;
  name: string;
  /** Nombre de lettres pour une case courrier. */
  letters?: number;
  rule: string;
}

/** Ce que coûtent ou rapportent les cases. */
export const CONTEST = 1500;
export const OUTING = 150;
/** Caisse électorale, par joueur. */
export const BALLOT = 150;
/** Anniversaire, de la part de chaque joueur. */
export const BIRTHDAY = 150;
export const DIY = 150;
export const SHOPPING = 250;
/** Loterie : ce que met la banque, et la mise de chacun. */
export const LOTTERY_BANK = 1000;
export const LOTTERY_STAKE = 100;

/** 1, 2, 3 : courrier, avec son nombre de lettres. A : acquisition. V : vendez. N : quoi de neuf. */
type Cell = 1 | 2 | 3 | "A" | "V" | "N" | keyof typeof SPECIAL;

const SPECIAL = {
  dimanche: ["Dimanche", "Repos. Il ne se passe rien, et c'est très bien."],
  concours: [N.contest, `Ton chien est le plus beau de la ville, le jury est formel. Reçois ${money(CONTEST)}.`],
  sortie: [N.outing, `Manège, barbe à papa, et re-manège. Paye ${money(OUTING)}.`],
  caisse: [N.ballot, `Tout le monde verse ${money(BALLOT)} dans la cagnotte. Le premier qui fait un 6 la rafle.`],
  anniversaire: [N.birthday, `C'est ta fête : chaque joueur t'offre ${money(BIRTHDAY)}.`],
  bricolage: [N.diy, `Le mur penchait. Maintenant il penche de l'autre côté. Verse ${money(DIY)} dans la cagnotte.`],
  shopping: [N.shopping, `Tu étais entré pour des chaussettes. Dépense ${money(SHOPPING)}.`],
  heure: [N.clock, `Tout le monde recule d'une case et joue sa nouvelle case. Qui se retrouve sur ${N.start} touche une paye de plus.`],
  loterie: [N.lottery, `La banque met ${money(LOTTERY_BANK)}. Qui veut mise ${money(LOTTERY_STAKE)} sur un chiffre. On lance jusqu'à ce qu'un chiffre joué sorte : il rafle tout.`],
  paie: [N.payday, "On s'arrête toujours ici : paye, intérêts, prêts, factures, puis un nouveau mois."],
} as const;

// prettier-ignore
const MONTH: Cell[] = [
  // lundi   mardi       mercredi        jeudi  vendredi    samedi    dimanche
  1,         "concours", 3,              "A",   2,          "sortie", "dimanche",
  "caisse",  "V",        "anniversaire", 1,     "A",        "N",      "dimanche",
  "bricolage", 3,        "A",            1,     "shopping", "V",      "dimanche",
  "N",       "V",        1,              "A",   "heure",    2,        "dimanche",
  "V",       "loterie",  "paie",
];

function day(d: number, cell: Cell): Day {
  if (typeof cell === "number") return { d, kind: "courrier", name: N.mail, letters: cell, rule: `Tu reçois ${["une lettre", "deux lettres", "trois lettres"][cell - 1]}.` };
  if (cell === "A") return { d, kind: "affaire", name: N.deal, rule: `Pioche une carte ${N.deal} : achète-la, ou laisse-la.` };
  if (cell === "V") return { d, kind: "acheteur", name: N.sell, rule: `En t'arrêtant ici, vends une de tes ${N.deals}. Puis chacun lance le dé : le plus haut touche la commission.` };
  if (cell === "N") return { d, kind: "nouvelle", name: N.news, rule: `Pioche une carte ${N.event} : une bonne nouvelle pour toi, ou une bonne nouvelle pour la cagnotte.` };
  const [name, rule] = SPECIAL[cell];
  return { d, kind: cell, name, rule };
}

export const DAYS: Day[] = [{ d: 0, kind: "start", name: N.start, rule: "On repart d'ici chaque nouveau mois." }, ...MONTH.map((c, k) => day(k + 1, c))];

/** Jour de la semaine (le 1er du mois est un lundi), pour l'affichage du calendrier. */
export const WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
