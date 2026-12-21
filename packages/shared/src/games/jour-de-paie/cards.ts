import cartes from "./cartes.json";

/*
 * Pack de cartes original fourni par Lucas (cartes.json), intégré tel quel. Les règles qui
 * demandaient une action « en vrai » (chanter, raconter une blague, négocier…) sont jouées
 * ici par des dés ou des votes : voir ADAPTATIONS et le moteur.
 */

export interface MailCard {
  type: "facture" | "pub" | "amende" | "cadeau" | "demande_argent" | "deplacement";
  titre: string;
  texte: string;
  effet: { montant: number; notes?: string };
}
export interface DealCard {
  titre: string;
  texte: string;
  prix_achat: number;
  prix_revente: number;
  notes?: string;
}
export interface LuckEffect {
  montant?: number;
  passer_tour?: number;
  reculer?: number;
  avancer?: number;
  donner_aux_autres?: number;
  prendre_aux_autres?: number;
  annuler_facture?: number;
  pret_banque?: number;
  taux?: number;
  rejouer?: number;
}
export interface LuckCard {
  titre: string;
  texte: string;
  effet: LuckEffect;
}
export interface SpecialDay {
  jour_suggere: number;
  nom: string;
  regle: string;
}
export interface MiniGame {
  nom: string;
  regle: string;
}

export const MAIL: MailCard[] = cartes.courrier as MailCard[];
export const DEALS: DealCard[] = cartes.affaires as DealCard[];
export const MALUS: LuckCard[] = cartes.malus as LuckCard[];
export const BONUS: LuckCard[] = cartes.bonus as LuckCard[];
export const SPECIALS: SpecialDay[] = cartes.cases_speciales as SpecialDay[];
export const MINI_GAMES: MiniGame[] = cartes.mini_jeux as MiniGame[];

/** Règles telles qu'elles s'appliquent en ligne quand le pack demandait une action en vrai. */
export const ADAPTATIONS: Record<string, string> = {
  "Tapage nocturne": "Payez 70 (la sérénade des autres joueurs est offerte).",
  "Vieux vinyles de disco": "À la revente, lancez un dé : sur 5 ou 6, le refrain est repris en chœur et vous gagnez 50 de plus.",
  "Guitare de collection": "À la revente, lancez un dé : sur 5 ou 6, votre air a plu, +30.",
  "Costume de mascotte": "À la revente, lancez un dé : sur 6 vous l'avez porté avec panache, revente doublée.",
  "Pause café": "Piochez un bonus, puis lancez un dé : sur 1 ou 2, votre blague tombe à plat, reculez de 2 cases.",
  "Apéro chez les voisins": "Tous les joueurs paient 15 à la cagnotte. Vote : le plus drôle (racontez dans le chat) rafle toute la cagnotte.",
  "Le marchandage express": "Duel de dés avec un joueur choisi : le gagnant repart avec une affaire gratuite.",
  "Le concours de mauvaise foi": "Chacun raconte son excuse dans le chat, puis tout le monde vote : le gagnant reçoit 20 de chaque autre joueur.",
  "Pierre-feuille-facture": "Pierre-feuille-ciseaux contre un joueur choisi (choix secrets) : le perdant paie 25 au gagnant.",
  "La dictée du banquier": "Chaque joueur lance un dé : le plus haut reçoit 30 de la banque.",
  "Le tribunal des voisins": "Vous accusez un joueur, les autres votent pour l'un de vous deux (dés s'il n'y a pas de jurés) : le perdant paie 40.",
  "La tombola du frigo": "Chacun met 10 : un ticket gagnant est tiré au sort et rafle la cagnotte.",
  "Vide-grenier": "Vous pouvez vendre une de vos affaires à la banque, au prix de revente.",
  "Dernier jour du mois": "Jour de paie : salaire, factures en attente, intérêts des prêts. Puis on repart au début du mois suivant.",
};
