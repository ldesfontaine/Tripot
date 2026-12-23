// La table vue par les essais « règles officielles » : on y parle comme la notice, jamais comme le moteur.
// Les essais n'utilisent que cette table. Seule sa réalisation connaît le moteur.

import { seeded } from '../test-utils.js';
import { DAYS, type DayKind } from './board.js';
import { DEALS, MAIL, NEWS, type MailType } from './cards.js';
import { jourDePaieGame } from './definition.js';
import { applyMove, covers, createGame, loansLeft, score, tick, waitingFor } from './engine.js';
import { JourDePaieMoveSchema, type JourDePaieMove } from './moves.js';
import { JourDePaieSettingsSchema } from './settings.js';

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
  /** Place un joueur dans une situation donnée. Ce qui n'est pas dit ne change pas. Une assurance posée ainsi est déjà payée. */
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
  /** Tenter de ne rien vendre. */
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

// --- Réalisation -----------------------------------------------------------------------------------

const CASES: Record<DayKind, Case> = {
  start: 'depart',
  courrier: 'courrier',
  affaire: 'acquisition',
  acheteur: 'vendez',
  nouvelle: 'quoi-de-neuf',
  dimanche: 'dimanche',
  concours: 'concours',
  sortie: 'sortie',
  caisse: 'caisse-electorale',
  anniversaire: 'anniversaire',
  bricolage: 'bricolage',
  shopping: 'shopping',
  heure: 'changement-heure',
  loterie: 'loterie',
  paie: 'jour-de-paye',
};
const SORTES: Record<MailType, Sorte> = {
  postale: 'lettre',
  publicite: 'lettre',
  facture: 'facture',
  medecin: 'medecin',
  garage: 'garage',
  'assurance-medecin': 'assurance-maladie',
  'assurance-garage': 'assurance-auto',
  besoin: 'besoin',
};

const lettre = (i: number): Carte => ({ sorte: SORTES[MAIL[i]!.type], ...(MAIL[i]!.montant === undefined ? {} : { montant: MAIL[i]!.montant! }) });
const affaire = (i: number): Carte => ({ sorte: 'acquisition', achat: DEALS[i]!.prix_achat, valeur: DEALS[i]!.prix_revente, commission: DEALS[i]!.commission });
const nouvelle = (i: number): Evenement => (NEWS[i]!.montant > 0 ? { recevez: NEWS[i]!.montant } : { cotisez: -NEWS[i]!.montant });

export function nouvelleTable(reglage: { joueurs?: number; mois?: number } = {}): TableOfficielle {
  const n = reglage.joueurs ?? 2;
  const settings = JourDePaieSettingsSchema.parse({ months: reglage.mois ?? 3 });
  if (n < jourDePaieGame.meta.minPlayers || n > settings.maxPlayers) throw new Error('de deux à six joueurs');
  const rng = seeded(7);
  const faces: number[] = [];
  const ctx = { now: 0, rng: (k: number) => (k === 6 && faces.length ? faces.shift()! - 1 : rng(k)) };
  const noms = ['A', 'B', 'C', 'D', 'E', 'F'].slice(0, n);
  let s = createGame(noms.map((name, color) => ({ id: name, name, color })), settings, ctx);

  const j = (k: number) => s.players[k]!;
  const rang = (id: string) => s.players.findIndex((p) => p.id === id);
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
    const pile = sorte === 'acquisition' ? s.decks.affaires : s.decks.courrier;
    const bonnes = sorte === 'acquisition' ? pile : pile.filter((i) => SORTES[MAIL[i]!.type] === sorte).sort((a, b) => (MAIL[b]!.montant ?? 0) - (MAIL[a]!.montant ?? 0));
    if (!bonnes.length) throw new Error(`plus de carte ${sorte}`);
    return pile.splice(pile.indexOf(bonnes[0]!), 1)[0]!;
  };
  /** Le courrier dans l'ordre reçu, puis les acquisitions. */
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
        for (const sorte of pose.main) (sorte === 'acquisition' ? p.deals : p.mail).push(prendre(sorte));
      }
    },
    poserCagnotte: (somme) => void (s.pot = somme),
    dessus(...cartes) {
      const prises = cartes.map((c) => [c, prendre(c)] as const);
      s.decks.courrier.unshift(...prises.filter(([c]) => c !== 'acquisition').map(([, i]) => i));
      s.decks.affaires.unshift(...prises.filter(([c]) => c === 'acquisition').map(([, i]) => i));
    },
    prochainEvenement(effet) {
      const pile = s.decks.nouvelles;
      const i = pile.find((x) => effet in nouvelle(x))!;
      pile.unshift(...pile.splice(pile.indexOf(i), 1));
      return nouvelle(i);
    },
    tourDe(k) {
      s.turn = k;
      s.stage = { k: 'roll' };
      s.queue = [];
    },
    des: (...f) => void faces.push(...f),

    joueur(k) {
      const p = j(k);
      return { argent: p.cash, epargne: p.savings, jour: p.pos, mois: p.month, main: main(k).map((x) => x.carte), prets: [...p.loans], fini: p.finished };
    },
    cagnotte: () => s.pot,
    auTour: () => (s.ended ? null : s.turn),
    decident: () => (s.stage.k === 'roll' ? [] : waitingFor(s).map(rang)),
    plateau: () => DAYS.map((d) => CASES[d.kind]),
    lettres: (jour) => DAYS[jour]!.letters ?? 0,
    paquet: (pile) => {
      const partout = (deck: 'affaires' | 'courrier', enMain: 'deals' | 'mail') => [...s.decks[deck], ...s.used[deck], ...s.players.flatMap((p) => p[enMain])];
      return pile === 'acquisition' ? partout('affaires', 'deals').map(affaire) : partout('courrier', 'mail').map(lettre);
    },
    evenements: () => [...s.decks.nouvelles, ...s.used.nouvelles].map(nouvelle),
    pretsEnBanque: () => loansLeft(s),
    finie: () => s.ended !== null,
    classement: () => s.ended!.ranking.map(rang),
    capital: (k) => score(j(k)),

    lancer: (k) => jouer(k, { k: 'roll' }),
    acheter(k) {
      choix('buy');
      jouer(k, { k: 'choose', option: 'acheter' });
    },
    refuser(k) {
      choix('buy');
      jouer(k, { k: 'choose', option: 'refuser' });
    },
    vendre(k, rangDansLaMain) {
      choix('sell');
      const carte = main(k)[rangDansLaMain]!;
      if (!('affaire' in carte)) throw new Error('ce n’est pas une acquisition');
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
    parier(k, chiffre) {
      if (chiffre === 0) throw new Error('un chiffre entre 1 et 6');
      jouer(k, { k: 'pick', n: chiffre ?? 0 });
    },
    epargner: (k, amount) => jouer(k, { k: 'save', amount }),
    retirer: (k, amount) => jouer(k, { k: 'withdraw', amount }),
    emprunter: (k) => jouer(k, { k: 'borrow' }),
    rembourser: (k, loans) => jouer(k, { k: 'repay', loans }),
    miser: (k, amount) => jouer(k, { k: 'gamble', amount }),
    mettreAuxEncheres(k, rangDansLaMain) {
      const carte = main(k)[rangDansLaMain]!;
      if ('affaire' in carte) return jouer(k, { k: 'auction', item: 'deal', index: j(k).deals.indexOf(carte.affaire!) });
      jouer(k, { k: 'auction', item: 'cover', index: covers(j(k)).indexOf(carte.courrier!) });
    },
    encherir: (k, amount) => jouer(k, { k: 'bid', amount }),
    conclureEnchere() {
      if (s.stage.k !== 'auction') return;
      s = tick(s, { ...ctx, now: s.stage.deadline })!.state;
    },
    finirLeMois: (k) => jouer(k, { k: 'end' }),
  };
}
