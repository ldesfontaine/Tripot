// La table vue par les essais « règles officielles » : on y parle comme la notice, jamais comme le moteur.
// Les essais n'utilisent que cette table. Seule sa réalisation connaît le moteur.

import { seeded } from '../test-utils.js';
import { DAYS, type DayKind } from './board.js';
import { DEALS, MAIL, commission } from './cards.js';
import { jourDePaieGame } from './definition.js';
import { applyMove, covers, createGame, loansLeft, score, tick } from './engine.js';
import { JourDePaieMoveSchema, type JourDePaieMove } from './moves.js';
import { JourDePaieSettingsSchema } from './settings.js';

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

// --- Réalisation -----------------------------------------------------------------------------------

const CASES: Partial<Record<DayKind, Case>> = {
  start: 'depart',
  courrier: 'courrier',
  affaire: 'transactions',
  acheteur: 'ventes',
  dimanche: 'dimanche',
  caisse: 'caisse-electorale',
  partie: 'partie-de-de',
  heure: 'changement-heure',
  loterie: 'loterie',
  paie: 'jour-de-paye',
};

const lettre = (i: number): Carte => ({ sorte: MAIL[i]!.type, ...(MAIL[i]!.montant === undefined ? {} : { montant: MAIL[i]!.montant! }) });
const affaire = (i: number): Carte => ({ sorte: 'transaction', achat: DEALS[i]!.prix_achat, valeur: DEALS[i]!.prix_revente, commission: commission(i) });

export function nouvelleTable(reglage: Reglage = {}): TableOfficielle {
  const n = reglage.joueurs ?? 2;
  const settings = JourDePaieSettingsSchema.parse({ months: reglage.mois ?? 3 });
  if (n < jourDePaieGame.meta.minPlayers || n > settings.maxPlayers) throw new Error('de deux à six joueurs');
  const rng = seeded(7);
  const faces: number[] = [];
  const ctx = { now: 0, rng: (k: number) => (k === 6 && faces.length ? faces.shift()! - 1 : rng(k)) };
  const noms = ['A', 'B', 'C', 'D', 'E', 'F'].slice(0, n);
  let s = createGame(noms.map((name, color) => ({ id: name, name, color })), settings, ctx);

  const j = (k: number) => s.players[k]!;
  const jouer = (k: number, move: JourDePaieMove) => {
    const r = applyMove(s, j(k).id, JourDePaieMoveSchema.parse(move), ctx);
    if (!r.ok) throw new Error(r.error);
    s = r.state;
  };
  const choix = (sorte: string) => {
    if (s.stage.k !== 'choice' || s.stage.ctx.c !== sorte) throw new Error('ce n’est pas le moment');
  };
  /** Prend dans sa pile une carte de cette sorte ; les plus grosses factures d'abord, pour que les essais tiennent. */
  const prendre = (sorte: Sorte): number => {
    const pile = sorte === 'transaction' ? s.decks.affaires : s.decks.courrier;
    const bonnes = sorte === 'transaction' ? pile : pile.filter((i) => MAIL[i]!.type === sorte).sort((a, b) => (MAIL[b]!.montant ?? 0) - (MAIL[a]!.montant ?? 0));
    if (!bonnes.length) throw new Error(`plus de carte ${sorte}`);
    return pile.splice(pile.indexOf(bonnes[0]!), 1)[0]!;
  };
  /** La main dans l'ordre reçu pour le courrier, puis les transactions. */
  const main = (k: number) => [...j(k).mail.map((i) => ({ courrier: i, carte: lettre(i) })), ...j(k).deals.map((i) => ({ affaire: i, carte: affaire(i) }))];

  return {
    poser(k, pose) {
      const p = j(k);
      if (pose.argent !== undefined) p.cash = pose.argent;
      if (pose.epargne !== undefined) [p.savings, p.lateSavings] = [pose.epargne, 0];
      if (pose.jour !== undefined) p.pos = pose.jour;
      if (pose.mois !== undefined) p.month = pose.mois;
      if (pose.prets) p.loans = [...pose.prets];
      if (pose.main) {
        s.decks.courrier.push(...p.mail.splice(0));
        s.decks.affaires.push(...p.deals.splice(0));
        for (const sorte of pose.main) (sorte === 'transaction' ? p.deals : p.mail).push(prendre(sorte));
      }
    },
    poserPot: (somme) => void (s.pot = somme),
    dessus(...cartes) {
      const prises = cartes.map((c) => [c, prendre(c)] as const);
      s.decks.courrier.unshift(...prises.filter(([c]) => c !== 'transaction').map(([, i]) => i));
      s.decks.affaires.unshift(...prises.filter(([c]) => c === 'transaction').map(([, i]) => i));
    },
    tourDe(k) {
      s.turn = k;
      s.stage = { k: 'roll' };
      s.queue = [];
    },
    des: (...f) => void faces.push(...f),

    joueur(k) {
      const p = j(k);
      return { argent: p.cash, epargne: p.savings, jour: p.pos, mois: p.month, main: main(k).map((x) => x.carte), prets: [...p.loans], fini: p.finished, retire: p.broke };
    },
    pot: () => s.pot,
    auTour: () => (s.ended ? null : s.turn),
    decide: () => {
      const st = s.stage;
      return st.k === 'choice' || st.k === 'need' || st.k === 'payday' ? s.players.findIndex((p) => p.id === st.who) : null;
    },
    plateau: () => DAYS.map((d) => CASES[d.kind]!),
    lettres: (jour) => DAYS[jour]!.letters ?? 0,
    paquet: (pile) => {
      const enMain = (x: 'deals' | 'mail') => s.players.flatMap((p) => p[x]);
      return pile === 'transactions' ? [...s.decks.affaires, ...enMain('deals')].map(affaire) : [...s.decks.courrier, ...s.used, ...enMain('mail')].map(lettre);
    },
    dessous: (pile) => (pile === 'transactions' ? affaire(s.decks.affaires.at(-1)!) : lettre(s.decks.courrier.at(-1)!)),
    proposee() {
      if (s.stage.k !== 'choice' || s.stage.ctx.c !== 'buy') throw new Error('rien de proposé');
      return affaire(s.stage.ctx.card);
    },
    pretsEnBanque: () => loansLeft(s),
    finie: () => s.ended !== null,
    classement: () => {
      // Partie en cours : ceux qui se sont retirés sont déjà derniers.
      const rangs = s.ended?.ranking ?? [...s.players].sort((a, b) => Number(a.left) - Number(b.left) || score(b) - score(a)).map((p) => p.id);
      return rangs.map((id) => s.players.findIndex((p) => p.id === id));
    },
    bilan: (k) => score(j(k)),

    lancer: (k) => jouer(k, { k: 'roll' }),
    acheter(k) {
      choix('buy');
      jouer(k, { k: 'choose', option: 'acheter' });
    },
    refuser(k) {
      choix('buy');
      jouer(k, { k: 'choose', option: 'refuser' });
    },
    vendre(k, rang) {
      choix('sell');
      const carte = main(k)[rang]!;
      if (!('affaire' in carte)) throw new Error('ce n’est pas une transaction');
      jouer(k, { k: 'choose', option: String(j(k).deals.indexOf(carte.affaire!)) });
    },
    passer(k) {
      choix('sell');
      jouer(k, { k: 'choose', option: 'rien' });
    },
    assurer(k, oui) {
      choix('cover');
      jouer(k, { k: 'choose', option: oui ? 'prendre' : 'refuser' });
    },
    epargner: (k, amount) => jouer(k, { k: 'save', amount }),
    retirer: (k, amount) => jouer(k, { k: 'withdraw', amount }),
    emprunter: (k) => jouer(k, { k: 'borrow' }),
    rembourser: (k, loans) => jouer(k, { k: 'repay', loans }),
    miser: (k, amount) => jouer(k, { k: 'gamble', amount }),
    mettreAuxEncheres(k, rang) {
      const carte = main(k)[rang]!;
      if ('affaire' in carte) return jouer(k, { k: 'auction', item: 'deal', index: j(k).deals.indexOf(carte.affaire!) });
      jouer(k, { k: 'auction', item: 'cover', index: covers(j(k)).indexOf(carte.courrier!) });
    },
    encherir: (k, amount) => jouer(k, { k: 'bid', amount }),
    conclureEnchere() {
      if (s.stage.k !== 'auction') return;
      s = tick(s, { ...ctx, now: s.stage.deadline })!.state;
    },
    abandonner: (k) => jouer(k, { k: 'giveup' }),
    finirLeMois: (k) => jouer(k, { k: 'end' }),
  };
}
