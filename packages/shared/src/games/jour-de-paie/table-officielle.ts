// La table vue par les essais « règles officielles » : on y parle comme la notice, jamais comme le moteur.
// Les essais n'utilisent que cette table. Seule sa réalisation connaît le moteur.

/** Les sortes de cartes que la notice nomme. « lettre » : carte postale ou publicité. */
export type Sorte = 'lettre' | 'facture' | 'medecin' | 'garage' | 'assurance-maladie' | 'assurance-auto' | 'besoin' | 'acquisition';

export type Case =
  | 'depart'
  | 'courrier'
  | 'acquisition'
  | 'vendez'
  | 'quoi-de-neuf'
  | 'dimanche'
  | 'concours'
  | 'sortie'
  | 'caisse-electorale'
  | 'anniversaire'
  | 'bricolage'
  | 'shopping'
  | 'changement-heure'
  | 'loterie'
  | 'jour-de-paye';

export interface Carte {
  sorte: Sorte;
  /** Acquisition : prix d'achat, valeur réelle, commission. */
  achat?: number;
  valeur?: number;
  commission?: number;
  /** Facture ou prime d'assurance. */
  montant?: number;
}

/** Une carte Événement : on reçoit, ou on cotise pour la cagnotte. */
export interface Evenement {
  recevez?: number;
  cotisez?: number;
}

export interface Joueur {
  argent: number;
  epargne: number;
  /** 0 = Départ. */
  jour: number;
  /** Mois en cours, à partir de 1. */
  mois: number;
  main: Carte[];
  /** Un élément par carte de prêt : le mois où il a été obtenu. */
  prets: number[];
  fini: boolean;
}

export interface Pose {
  argent?: number;
  epargne?: number;
  jour?: number;
  mois?: number;
  main?: Sorte[];
  prets?: number[];
}

export interface TableOfficielle {
  // --- Mettre en place
  /** Place un joueur dans une situation donnée. Ce qui n'est pas dit ne change pas. */
  poser(joueur: number, pose: Pose): void;
  poserCagnotte(somme: number): void;
  /** Met ces cartes sur le dessus de leur pile, la première étant tout au-dessus. */
  dessus(...cartes: Sorte[]): void;
  /** Met sur le dessus de la pile un Événement qui fait recevoir, ou qui fait cotiser. */
  prochainEvenement(effet: 'recevez' | 'cotisez'): Evenement;
  /** Donne le tour à ce joueur, qui n'a pas encore lancé. */
  tourDe(joueur: number): void;
  /** Les prochains résultats du dé, dans l'ordre, quel que soit celui qui lance et pourquoi. */
  des(...faces: number[]): void;

  // --- Regarder
  joueur(joueur: number): Joueur;
  cagnotte(): number;
  /** Celui dont c'est le tour, ou null si la partie est finie. */
  auTour(): number | null;
  /** Ceux dont on attend une décision autre que lancer le dé. */
  decident(): number[];
  plateau(): Case[];
  /** Nombre de cartes à piocher sur une case courrier. */
  lettres(jour: number): number;
  /** Toutes les cartes d'une sorte, où qu'elles soient. */
  paquet(pile: 'acquisition' | 'courrier'): Carte[];
  evenements(): Evenement[];
  pretsEnBanque(): number;
  finie(): boolean;
  /** Joueurs du premier au dernier. */
  classement(): number[];
  /** Le capital de chacun au compte final. */
  capital(joueur: number): number;

  // --- Jouer. Une action interdite lève une erreur et ne change rien.
  lancer(joueur: number): void;
  acheter(joueur: number): void;
  refuser(joueur: number): void;
  vendre(joueur: number, rangDansLaMain: number): void;
  /** Ne rien vendre. */
  passer(joueur: number): void;
  assurer(joueur: number, oui: boolean): void;
  /** Loterie : miser sur ce chiffre, ou ne pas jouer (null). */
  parier(joueur: number, chiffre: number | null): void;
  epargner(joueur: number, somme: number): void;
  retirer(joueur: number, somme: number): void;
  emprunter(joueur: number): void;
  /** Rend ce nombre de cartes de prêt. */
  rembourser(joueur: number, nombre: number): void;
  /** « Besoin d'argent ? » */
  miser(joueur: number, mise: number): void;
  mettreAuxEncheres(joueur: number, rangDansLaMain: number): void;
  encherir(joueur: number, somme: number): void;
  /** Plus personne ne monte : l'enchère se conclut. */
  conclureEnchere(): void;
  /** Le 31 : fini avec les prêts, on règle ses factures et on ramène son pion au Départ. */
  finirLeMois(joueur: number): void;
}

export function nouvelleTable(_reglage: { joueurs?: number; mois?: number } = {}): TableOfficielle {
  throw new Error('La table officielle n’est pas encore branchée sur le moteur.');
}
