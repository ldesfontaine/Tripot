// La table vue par les essais « règles officielles » : on y parle comme la notice, jamais comme le moteur.
// Les essais n'utilisent que cette table. Seule sa réalisation connaît le moteur.

/** Les sortes de cartes que la notice nomme. */
export type Sorte =
  | 'postale'
  | 'publicite'
  | 'facture'
  | 'medecin'
  | 'garage'
  | 'assurance-medecin'
  | 'assurance-garage'
  | 'loterie'
  | 'besoin'
  | 'transaction';

export type Case =
  | 'depart'
  | 'courrier'
  | 'transactions'
  | 'ventes'
  | 'dimanche'
  | 'caisse-electorale'
  | 'partie-de-de'
  | 'changement-heure'
  | 'loterie'
  | 'jour-de-paye';

export interface Carte {
  sorte: Sorte;
  /** Transaction : prix d'achat, valeur réelle, commission. */
  achat?: number;
  valeur?: number;
  commission?: number;
  /** Facture, prime d'assurance ou gain d'un billet de loterie. */
  montant?: number;
}

export interface Joueur {
  argent: number;
  epargne: number;
  /** 0 = Départ. */
  jour: number;
  /** Mois en cours, à partir de 1. */
  mois: number;
  main: Carte[];
  /** Un élément par carte de prêt : le mois où il a été contracté. */
  prets: number[];
  /** Il a bouclé son dernier mois. */
  fini: boolean;
  /** Il s'est retiré, insolvable. */
  retire: boolean;
}

export interface Reglage {
  joueurs?: number;
  mois?: number;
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
  poserPot(somme: number): void;
  /** Met ces cartes sur le dessus de leur pile, la première étant tout au-dessus. */
  dessus(...cartes: Sorte[]): void;
  /** Donne le tour à ce joueur, qui n'a pas encore lancé. */
  tourDe(joueur: number): void;
  /** Les prochains résultats du dé, dans l'ordre, quel que soit celui qui lance et pourquoi. */
  des(...faces: number[]): void;

  // --- Regarder
  joueur(joueur: number): Joueur;
  pot(): number;
  /** Celui dont c'est le tour, ou null si la partie est finie. */
  auTour(): number | null;
  /** Celui dont on attend une décision (achat, vente, règlement du 31...), ou null. */
  decide(): number | null;
  plateau(): Case[];
  /** Nombre de cartes à piocher sur une case courrier. */
  lettres(jour: number): number;
  /** Toutes les cartes du jeu, d'une pile. */
  paquet(pile: 'transactions' | 'courrier'): Carte[];
  /** La dernière carte de la pile, tout en dessous. */
  dessous(pile: 'transactions' | 'courrier'): Carte;
  /** La transaction proposée à l'instant. */
  proposee(): Carte;
  pretsEnBanque(): number;
  finie(): boolean;
  /** Joueurs du premier au dernier. */
  classement(): number[];
  /** Ce que vaut chacun au compte final. */
  bilan(joueur: number): number;

  // --- Jouer. Une action interdite lève une erreur et ne change rien.
  lancer(joueur: number): void;
  acheter(joueur: number): void;
  refuser(joueur: number): void;
  vendre(joueur: number, rangDansLaMain: number): void;
  /** Ne rien vendre. */
  passer(joueur: number): void;
  assurer(joueur: number, oui: boolean): void;
  epargner(joueur: number, somme: number): void;
  retirer(joueur: number, somme: number): void;
  emprunter(joueur: number): void;
  /** Rend ce nombre de prêts, au jour de paye. */
  rembourser(joueur: number, nombre: number): void;
  /** « En cas de besoin ». */
  miser(joueur: number, mise: number): void;
  /** Le 31, un joueur à court met une de ses cartes aux enchères. */
  mettreAuxEncheres(joueur: number, rangDansLaMain: number): void;
  encherir(joueur: number, somme: number): void;
  /** Plus personne ne monte : l'enchère se conclut. */
  conclureEnchere(): void;
  /** Le 31, il ne lui reste qu'un coup de dé pour payer : il préfère se retirer. */
  abandonner(joueur: number): void;
  /** Étape 8 du jour de paye. */
  finirLeMois(joueur: number): void;
}

export function nouvelleTable(_reglage: Reglage = {}): TableOfficielle {
  throw new Error('La table officielle n’est pas encore branchée sur le moteur.');
}
