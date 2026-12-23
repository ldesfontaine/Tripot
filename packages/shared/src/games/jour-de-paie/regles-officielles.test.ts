// Les règles de La Bonne Paye, une par essai.
//
// Référence : la notice de l'édition en francs, © 1996 Tonka Corporation, 8 pages, citée « 1996, p. N ».
// Quand elle se tait ou se contredit, on tranche par la lecture la plus proche, avec « Choix : » en commentaire.
// Les éditions de 2005 et 2014 ne servent qu'à départager.
//
// Ces essais ont été écrits depuis la notice, avant de toucher au moteur. Ils ne changent que si la notice a été mal lue.
//
// Nos montants : la paye de 6 500 F devient 2 000 ¤, et le reste suit à 1 000 F = 300 ¤.
import { describe, expect, it } from 'vitest';
import { nouvelleTable, type Sorte } from './table-officielle.js';

const PAYE = 2000; // 6 500 F
const CAISSE = 300; // 1 000 F
const FRAIS_DE_RETRAIT = 300; // 1 000 F
const PARTIE_DE_DE = 600; // 2 000 F
const PRET = 3000; // 10 000 F
const INTERET_PRET = 300; // 10 % (voir « Taux du prêt »)
const MISE_LIMITE = 600; // « inférieure à 2 000 F »

const A = 0;
const B = 1;
const C = 2;
const D = 3;

const somme = (main: { montant?: number }[]) => main.reduce((s, c) => s + (c.montant ?? 0), 0);

describe('Matériel et préparation', () => {
  // 1996, p. 1 : « De 2 à 6 joueurs »
  it('se joue de deux à six', () => {
    for (const joueurs of [2, 3, 4, 5, 6]) expect(nouvelleTable({ joueurs }).auTour()).not.toBeNull();
    expect(() => nouvelleTable({ joueurs: 1 })).toThrow();
    expect(() => nouvelleTable({ joueurs: 7 })).toThrow();
  });

  // 1996, p. 1 : « 1 plateau de jeu dont les 31 cases correspondent aux 31 jours du mois. »
  it('a un plateau de 31 jours, après Départ', () => {
    const cases = nouvelleTable().plateau();
    expect(cases).toHaveLength(32);
    expect(cases[0]).toBe('depart');
  });

  // 1996, p. 1 : « 16 cartes "TRANSACTIONS". 16 cartes "PRÊT". 80 cartes "COURRIER". »
  it('a 16 transactions, 16 prêts et 80 cartes de courrier', () => {
    const t = nouvelleTable();
    expect(t.paquet('transactions')).toHaveLength(16);
    expect(t.paquet('courrier')).toHaveLength(80);
    expect(t.pretsEnBanque()).toBe(16);
  });

  // 1996, p. 1 : « mélange les 80 cartes "COURRIER" »
  it('mélange le courrier', () => {
    const sortes = nouvelleTable().paquet('courrier').map((c) => c.sorte);
    expect(sortes.filter((s, i) => i > 0 && s !== sortes[i - 1]).length).toBeGreaterThan(30);
  });

  // 1996, p. 1 : « Il distribue à chacun des joueurs 6500 francs, un pion et un livret d'épargne. »
  it('donne à chacun une paye et un livret vide', () => {
    const t = nouvelleTable({ joueurs: 3 });
    for (const j of [A, B, C]) expect(t.joueur(j)).toMatchObject({ argent: PAYE, epargne: 0, main: [], prets: [] });
  });

  // 1996, p. 2 : « Chaque joueur pose son pion sur la case Départ. »
  it('met tout le monde sur Départ, au premier mois', () => {
    const t = nouvelleTable({ joueurs: 2 });
    for (const j of [A, B]) expect(t.joueur(j)).toMatchObject({ jour: 0, mois: 1 });
  });

  // 1996, p. 2 : « les joueurs décident du nombre de mois […] un mois, un trimestre voire même une année entière. »
  it('dure le nombre de mois choisi, de un à douze', () => {
    for (const mois of [1, 3, 12]) expect(nouvelleTable({ mois }).finie()).toBe(false);
    const t = nouvelleTable({ joueurs: 2, mois: 2 });
    t.poser(A, { jour: 30, mois: 1 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ mois: 2, fini: false });
    t.poser(A, { jour: 30 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    expect(t.joueur(A)).toMatchObject({ mois: 2, fini: true });
  });
});

describe('Le tour de jeu', () => {
  // 1996, p. 2 : « chaque joueur lance le dé et avance du nombre de cases correspondant au chiffre indiqué »
  it('avance du nombre indiqué par un seul dé', () => {
    const t = nouvelleTable();
    t.poser(A, { jour: 2 });
    t.tourDe(A);
    t.des(5);
    t.lancer(A);
    expect(t.joueur(A).jour).toBe(7);
  });

  // 1996, p. 2 : « Le jeu se déroule dans le sens des aiguilles d'une montre. »
  it('passe au voisin, toujours dans le même sens', () => {
    const t = nouvelleTable({ joueurs: 3 });
    for (const j of [A, B, C]) t.poser(j, { jour: 5 });
    t.tourDe(A);
    t.des(2, 2, 2);
    for (const j of [A, B, C]) {
      expect(t.auTour()).toBe(j);
      t.lancer(j);
    }
    expect(t.auTour()).toBe(A);
  });

  // 1996, p. 2 : « A son tour de jeu, chaque joueur lance le dé » : personne d'autre.
  it('ne laisse pas jouer hors de son tour', () => {
    const t = nouvelleTable();
    t.tourDe(A);
    expect(() => t.lancer(B)).toThrow();
  });
});

describe('Les cases', () => {
  // 1996, p. 3 : « le mardi 30 », « mercredi 31 » : le 1er est donc un lundi et les dimanches tombent les 7, 14, 21 et 28.
  // 1996, p. 2 : « Seule la case "Dimanche" permet de se détendre »
  it('met les dimanches aux jours du calendrier', () => {
    const cases = nouvelleTable().plateau();
    expect(cases.flatMap((c, i) => (c === 'dimanche' ? [i] : []))).toEqual([7, 14, 21, 28]);
  });

  // 1996, p. 3 : « Caisse électorale […] (le 8) », « le 10 du mois, une partie de dé », « le mardi 30 (jour de validation
  // des billets) » ; p. 3 et 4 : le 31 est le Jour de Paye.
  it('place les jours donnés par la notice', () => {
    const cases = nouvelleTable().plateau();
    expect(cases[8]).toBe('caisse-electorale');
    expect(cases[10]).toBe('partie-de-de');
    expect(cases[30]).toBe('loterie');
    expect(cases[31]).toBe('jour-de-paye');
  });

  // 1996, p. 4 : « il saute cette case et tombe alors sur une case "TRANSACTIONS" »
  // Choix : 1996 ne donne pas la date. 2005 et 2014, « revenez alors à la case Acquisition du 25 » : il est donc le 26.
  it('met une case Transactions juste avant le changement d’heure', () => {
    const cases = nouvelleTable().plateau();
    expect(cases.indexOf('changement-heure')).toBe(26);
    expect(cases[25]).toBe('transactions');
  });

  // 1996, p. 2 et 3 : la notice ne connaît pas d'autre case. Choix : les jours qu'elle ne donne pas sont du courrier, des
  // transactions ou des ventes, et les cases uniques le restent.
  it('n’a que des cases de la notice', () => {
    const cases = nouvelleTable().plateau().slice(1);
    const connues = ['courrier', 'transactions', 'ventes', 'dimanche', 'caisse-electorale', 'partie-de-de', 'changement-heure', 'loterie', 'jour-de-paye'];
    for (const c of cases) expect(connues).toContain(c);
    for (const unique of ['caisse-electorale', 'partie-de-de', 'changement-heure', 'loterie', 'jour-de-paye'] as const)
      expect(cases.filter((c) => c === unique)).toHaveLength(1);
    for (const plusieurs of ['courrier', 'transactions', 'ventes'] as const)
      expect(cases.filter((c) => c === plusieurs).length).toBeGreaterThan(1);
  });

  // 1996, p. 2 : « permet de se détendre et d'attendre tranquillement son prochain tour de jeu. »
  it('le dimanche, il ne se passe rien et on rejoue au tour suivant', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 5 });
    t.poser(B, { jour: 5 });
    t.tourDe(A);
    t.des(2, 2);
    t.lancer(A);
    expect(t.joueur(A)).toMatchObject({ argent: PAYE, main: [], jour: 7 });
    t.lancer(B);
    expect(t.auTour()).toBe(A);
  });
});

describe('Passer sans s’arrêter', () => {
  // 1996, p. 3 : « dès qu'un joueur s'arrête sur cette case (le 8) », « si vous vous arrêtez sur le 10 », « quand un joueur
  // tombe sur cette case ».
  it('ne déclenche ni la caisse électorale, ni la partie de dé, ni le changement d’heure', () => {
    const cases = nouvelleTable().plateau();
    for (const jour of [8, 10, 26]) {
      const t = nouvelleTable({ joueurs: 2 });
      const arrivee = cases[jour + 1] === 'courrier' ? jour + 1 : jour + 2;
      t.dessus('postale', 'postale', 'postale');
      t.poser(A, { jour: jour - 1 });
      t.poser(B, { jour: 5 });
      t.tourDe(A);
      t.des(arrivee - jour + 1);
      t.lancer(A);
      expect(t.joueur(A)).toMatchObject({ jour: arrivee, argent: PAYE });
      expect(t.joueur(B)).toMatchObject({ jour: 5, argent: PAYE });
      expect(t.pot()).toBe(0);
    }
  });
});

describe('Courrier', () => {
  // 1996, p. 2 : « piochez sur la pile des cartes "COURRIER" le nombre de cartes indiqué […] Si, par exemple, il y a un 3,
  // prenez 3 cartes (les trois du dessus). »
  it('fait piocher le nombre de cartes indiqué, sur le dessus', () => {
    const jours = nouvelleTable()
      .plateau()
      .flatMap((c, i) => (c === 'courrier' ? [i] : []));
    expect(jours.some((j) => nouvelleTable().lettres(j) === 3)).toBe(true);
    for (const jour of jours) {
      const t = nouvelleTable();
      const n = t.lettres(jour);
      expect([1, 2, 3]).toContain(n);
      const attendues = (['postale', 'facture', 'publicite'] as Sorte[]).slice(0, n);
      t.dessus(...attendues, 'loterie');
      t.poser(A, { jour: jour - 1 });
      t.tourDe(A);
      t.des(1);
      t.lancer(A);
      expect(t.joueur(A).main.map((c) => c.sorte)).toEqual(attendues);
    }
  });

  const recevoir = (carte: Sorte, pose: Parameters<ReturnType<typeof nouvelleTable>['poser']>[1] = {}) => {
    const t = nouvelleTable({ joueurs: 2 });
    const jour = t.plateau().findIndex((c, i) => c === 'courrier' && t.lettres(i) === 1);
    t.dessus(carte);
    t.poser(A, { jour: jour - 1, ...pose });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    return t;
  };

  // 1996, p. 5 : « les cartes postales et les annonces publicitaires : elles n'ont d'autre but que de vous divertir, et ne
  // mentionnent d'ailleurs aucune somme d'argent. »
  it('les cartes postales et les publicités ne coûtent et ne rapportent rien', () => {
    for (const sorte of ['postale', 'publicite'] as const) {
      const t = recevoir(sorte);
      expect(t.joueur(A)).toMatchObject({ argent: PAYE, epargne: 0, prets: [] });
      expect(t.decide()).toBeNull();
      expect(t.auTour()).toBe(B);
      const pareilles = t.paquet('courrier').filter((c) => c.sorte === sorte);
      expect(pareilles.length).toBeGreaterThan(0);
      for (const c of pareilles) expect(c.montant).toBeUndefined();
    }
  });

  // 1996, p. 5 : « les factures, les frais d'entretien, les honoraires de médecin, les primes d'assurance […] A la fin du
  // mois, il faudra les régler à la Banque. »
  it('les factures attendent la fin du mois', () => {
    for (const sorte of ['facture', 'medecin', 'garage'] as const) {
      const t = recevoir(sorte);
      expect(t.joueur(A).argent).toBe(PAYE);
      expect(t.joueur(A).main).toHaveLength(1);
      expect(t.joueur(A).main[0]!.montant).toBeGreaterThan(0);
    }
  });

  // 1996, p. 6 : « elles sont optionnelles. Si elles vous intéressent, conservez-les […] ; sinon remettez-les au talon, face
  // cachée. »
  it('une assurance se prend ou se refuse', () => {
    for (const sorte of ['assurance-medecin', 'assurance-garage'] as const) {
      const oui = recevoir(sorte);
      expect(oui.decide()).toBe(A);
      oui.assurer(A, true);
      expect(oui.joueur(A).main.map((c) => c.sorte)).toEqual([sorte]);
      const non = recevoir(sorte);
      non.assurer(A, false);
      expect(non.joueur(A).main).toEqual([]);
      expect(non.joueur(A).argent).toBe(PAYE);
    }
  });

  // 1996, p. 5 : « les primes d'assurance […] A la fin du mois, il faudra les régler à la Banque » ; p. 6 : « payez la prime
  // indiquée ». Choix : la prime se règle avec les factures, le 31, une seule fois.
  it('la prime d’assurance se paye le 31, une seule fois', () => {
    const t = recevoir('assurance-medecin');
    const prime = t.joueur(A).main[0]?.montant ?? t.paquet('courrier').find((c) => c.sorte === 'assurance-medecin')!.montant!;
    t.assurer(A, true);
    expect(t.joueur(A).argent).toBe(PAYE);
    for (const [mois, attendu] of [
      [1, 2 * PAYE - prime],
      [2, 3 * PAYE - prime],
    ] as const) {
      expect(t.joueur(A).mois).toBe(mois);
      t.poser(A, { jour: 30 });
      t.tourDe(A);
      t.des(1);
      t.lancer(A);
      expect(t.joueur(A).argent).toBe(attendu);
      t.finirLeMois(A);
    }
  });

  // 1996, p. 6 : « les unes annulent les honoraires des médecins et les autres, les factures de réparation de voitures. »
  it('chaque assurance annule ses factures, et seulement les siennes', () => {
    for (const [assurance, couverte, autre] of [
      ['assurance-medecin', 'medecin', 'garage'],
      ['assurance-garage', 'garage', 'medecin'],
    ] as const) {
      const t = nouvelleTable({ joueurs: 2 });
      t.poser(A, { jour: 30, mois: 2, main: [assurance, couverte, couverte, autre, 'facture'] });
      const dues = somme(t.joueur(A).main.filter((c) => c.sorte === autre || c.sorte === 'facture'));
      t.tourDe(A);
      t.des(1);
      t.lancer(A);
      expect(t.joueur(A).argent).toBe(2 * PAYE - dues);
      // Choix : la p. 6 dit aussi que les cartes « doivent être remises au banquier dès qu'elles ont été utilisées ». Mais
      // elle parle des honoraires au pluriel et fait des assurances un bien qui se revend : la carte reste en main et sert
      // encore. 2005 : « annule tous vos honoraires de médecin ».
      expect(t.joueur(A).main.map((c) => c.sorte)).toEqual([assurance]);
      t.finirLeMois(A);
      t.poser(A, { jour: 30, argent: PAYE, main: [assurance, couverte] });
      t.tourDe(A);
      t.des(1);
      t.lancer(A);
      expect(t.joueur(A).argent).toBe(2 * PAYE);
    }
  });

  // 1996 n'en dit rien. Choix : 2005 et 2014, « annule tous vos honoraires » : ceux déjà reçus ce mois-ci comptent aussi.
  it('une assurance prise après la facture l’annule aussi', () => {
    const t = recevoir('assurance-garage', { main: ['garage'] });
    t.assurer(A, true);
    const prime = t.joueur(A).main.find((c) => c.sorte === 'assurance-garage')!.montant!;
    t.poser(A, { jour: 30 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    expect(t.joueur(A).argent).toBe(2 * PAYE - prime);
  });
});

describe('En cas de besoin', () => {
  const table = (pose = {}) => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 3, main: ['besoin', 'facture'], ...pose });
    t.tourDe(A);
    return t;
  };

  // 1996, p. 6 : « si vous obtenez un 5 ou un 6, la Banque vous paye 10 fois votre mise. »
  it('rapporte dix fois la mise sur un 5 ou un 6', () => {
    for (const face of [5, 6]) {
      const t = table();
      t.des(face);
      t.miser(A, 500);
      expect(t.joueur(A).argent).toBe(PAYE + 5000);
      expect(t.pot()).toBe(0);
    }
  });

  // 1996, p. 6 : « Mais si vous obtenez un point inférieur, vous devez verser votre mise à la Caisse de Secours. »
  it('verse la mise au pot sur un point inférieur', () => {
    for (const face of [1, 2, 3, 4]) {
      const t = table();
      t.poserPot(300);
      t.des(face);
      t.miser(A, 500);
      expect(t.joueur(A).argent).toBe(PAYE - 500);
      expect(t.pot()).toBe(800);
    }
  });

  // 1996, p. 6 : « misez une somme inférieure à 2000 francs ». Choix : on ne mise que l'argent qu'on a en main.
  it('limite la mise', () => {
    const t = table();
    expect(() => t.miser(A, MISE_LIMITE)).toThrow();
    expect(() => t.miser(A, 0)).toThrow();
    t.des(1);
    t.miser(A, MISE_LIMITE - 10);
    expect(t.joueur(A).argent).toBe(PAYE - MISE_LIMITE + 10);
    const pauvre = table({ argent: 100 });
    expect(() => pauvre.miser(A, 200)).toThrow();
  });

  // 1996, p. 6 : « quand vous avez des dettes ». Choix : des dettes, ce sont des factures en attente ou un prêt.
  it('demande d’avoir des dettes', () => {
    expect(() => table({ main: ['besoin'] }).miser(A, 100)).toThrow();
    const t = table({ main: ['besoin'], prets: [1] });
    t.des(1);
    t.miser(A, 100);
    expect(t.pot()).toBe(100);
  });

  // 1996, p. 6 : « vous ne pouvez vous en servir qu'une seule fois. »
  it('ne sert qu’une fois', () => {
    const t = table();
    t.des(2, 5);
    t.miser(A, 100);
    expect(t.joueur(A).main.map((c) => c.sorte)).toEqual(['facture']);
    expect(() => t.miser(A, 100)).toThrow();
  });

  // 1996, p. 6 : « Cette carte peut être utilisée à n'importe quel tour de jeu » ; p. 4, étape 7 : elle n'est pas parmi les
  // cartes à rendre le 31.
  it('se garde d’un mois à l’autre, et ne remplace pas le lancer du tour', () => {
    const t = table({ jour: 30, main: ['besoin'] });
    t.des(1);
    t.lancer(A);
    t.finirLeMois(A);
    expect(t.joueur(A).main.map((c) => c.sorte)).toEqual(['besoin']);
    t.poser(A, { jour: 5, main: ['besoin', 'facture'] });
    t.tourDe(A);
    t.des(2, 2);
    t.miser(A, 100);
    expect(t.auTour()).toBe(A);
    t.lancer(A);
    expect(t.joueur(A).jour).toBe(7);
  });

  // 1996, p. 6 : « quand vous avez des dettes », « à n'importe quel tour de jeu » : le 31 aussi, avant de déclarer forfait.
  it('peut sauver celui qui ne peut pas payer le 31', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 30, mois: 3, argent: 0, main: ['besoin'], prets: [1] });
    t.tourDe(A);
    t.des(1, 5);
    t.lancer(A);
    expect(t.decide()).toBe(A);
    t.miser(A, 200);
    expect(t.joueur(A).retire).toBe(false);
    expect(t.joueur(A).prets).toEqual([]);
    expect(t.joueur(A).argent).toBe(PAYE - INTERET_PRET + 2000 - PRET);
  });
});

describe('Transactions', () => {
  const arriver = (pose = {}) => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 24, argent: 6000, ...pose });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    return t;
  };

  // 1996, p. 2 : « Si l'achat proposé vous intéresse, versez à la Banque le prix indiqué »
  it('s’achètent au prix d’achat', () => {
    const t = arriver();
    expect(t.decide()).toBe(A);
    t.acheter(A);
    const carte = t.joueur(A).main[0]!;
    expect(carte.sorte).toBe('transaction');
    expect(t.joueur(A).argent).toBe(6000 - carte.achat!);
    expect(t.auTour()).toBe(B);
  });

  // 1996, p. 2 : « Sinon remettez la carte sous le paquet. »
  it('se refusent, et la carte retourne sous le paquet', () => {
    const t = arriver();
    const carte = t.proposee();
    expect(t.dessous('transactions')).not.toEqual(carte);
    t.refuser(A);
    expect(t.joueur(A)).toMatchObject({ argent: 6000, main: [] });
    expect(t.dessous('transactions')).toEqual(carte);
    expect(t.auTour()).toBe(B);
  });

  // 1996, p. 2 : « Si vous manquez d'argent pour cet achat, retirez-en de votre livret d'EPARGNE, demandez un "PRÊT" ou
  // encore combinez ces deux opérations. »
  it('ne s’achètent pas sans argent, mais avec l’épargne et un prêt', () => {
    const t = arriver({ argent: 0, epargne: 1500 });
    expect(() => t.acheter(A)).toThrow();
    t.retirer(A, 1500);
    t.emprunter(A);
    expect(t.joueur(A)).toMatchObject({ argent: 1500 - FRAIS_DE_RETRAIT + PRET, epargne: 0, prets: [1] });
    expect(t.decide()).toBe(A);
    t.acheter(A);
    const carte = t.joueur(A).main[0]!;
    expect(t.joueur(A).argent).toBe(1500 - FRAIS_DE_RETRAIT + PRET - carte.achat!);
  });

  // 1996, p. 5 : « un "cheval de course" que vous avez payé 14000 francs, la Banque vous en donnera 28000 francs. Quant à la
  // commission (1400 francs) »
  // Choix : la notice ne donne que cet exemple. On le généralise : la commission est 10 % du prix d'achat.
  it('sont de grosses affaires, avec 10 % de commission', () => {
    const cartes = nouvelleTable().paquet('transactions');
    expect(cartes).toContainEqual({ sorte: 'transaction', achat: 4200, valeur: 8400, commission: 420 });
    for (const c of cartes) {
      expect(c.valeur!).toBeGreaterThan(c.achat!); // p. 5 : « vendre avec bénéfice »
      expect(c.commission!).toBe(c.achat! / 10);
    }
  });
});

describe('Faites vos ventes', () => {
  const table = (joueurs = 3, main: Sorte[] = ['transaction', 'transaction']) => {
    const t = nouvelleTable({ joueurs });
    const jour = t.plateau().indexOf('ventes');
    t.poser(A, { jour: jour - 1, main });
    t.tourDe(A);
    return { t, jour };
  };

  // 1996, p. 3 : « vendre à la Banque l'une de vos cartes "TRANSACTIONS" au prix indiqué […] (VALEUR RÉELLE). […] vous
  // remettez la carte sous le paquet »
  it('on vend une seule transaction, à sa valeur réelle', () => {
    const { t } = table();
    t.des(1, 1, 2, 3);
    t.lancer(A);
    const [vendue, gardee] = t.joueur(A).main;
    t.vendre(A, 0);
    expect(t.joueur(A).main).toEqual([gardee]);
    expect(t.joueur(A).argent).toBe(PAYE + vendue!.valeur!);
    expect(t.dessous('transactions')).toEqual(vendue);
    expect(() => t.vendre(A, 0)).toThrow();
    expect(t.auTour()).toBe(B);
  });

  // 1996, p. 5 : « quand vous tombez sur "Faites vos ventes", vous pourrez vendre »
  it('on peut ne pas vendre', () => {
    const { t } = table();
    t.des(1);
    t.lancer(A);
    t.passer(A);
    expect(t.joueur(A)).toMatchObject({ argent: PAYE });
    expect(t.joueur(A).main).toHaveLength(2);
    expect(t.auTour()).toBe(B);
  });

  // 1996, p. 5 : « quand vous tombez sur » : il faut s'y arrêter.
  it('passer devant la case ne permet pas de vendre', () => {
    const { t, jour } = table();
    const cases = t.plateau();
    let apres = jour + 1;
    while (cases[apres] === 'ventes') apres++;
    t.des(apres - jour + 1);
    t.lancer(A);
    expect(() => t.vendre(A, 0)).toThrow();
  });

  // 1996, p. 3 : « l'une de vos cartes "TRANSACTIONS" » : sans carte, rien à faire.
  it('sans transaction, le tour continue tout seul', () => {
    const { t } = table(2, []);
    t.des(1);
    t.lancer(A);
    expect(t.decide()).toBeNull();
    expect(t.auTour()).toBe(B);
  });

  // 1996, p. 5 : « [la commission] sera versée à l'un des joueurs […] : chacun lance le dé. Celui qui obtient le plus haut
  // point l'emporte. C'est également la Banque qui paye la commission. »
  it('la commission va au plus haut dé, vendeur compris, payée par la banque', () => {
    for (const [faces, gagnant] of [
      [[2, 5, 3], B],
      [[5, 1, 2], A],
    ] as const) {
      const { t } = table();
      t.des(1, ...faces);
      t.lancer(A);
      const carte = t.joueur(A).main[0]!;
      t.vendre(A, 0);
      for (const j of [A, B, C])
        expect(t.joueur(j).argent).toBe(PAYE + (j === A ? carte.valeur! : 0) + (j === gagnant ? carte.commission! : 0));
    }
  });

  // La notice ne dit rien d'une égalité. Choix : « celui qui obtient le plus haut point », donc un seul gagnant : les ex
  // æquo relancent.
  it('à égalité, les premiers relancent', () => {
    const { t } = table();
    t.des(1, 5, 5, 3, 2, 4);
    t.lancer(A);
    const carte = t.joueur(A).main[0]!;
    t.vendre(A, 0);
    expect(t.joueur(B).argent).toBe(PAYE + carte.commission!);
    expect(t.joueur(A).argent).toBe(PAYE + carte.valeur!);
    expect(t.joueur(C).argent).toBe(PAYE);
  });
});

describe('Billets de loterie', () => {
  // 1996, p. 3 : « si vous tombez sur le mardi 30 […] et si vous détenez un ou plusieurs billets de Loterie, vous avez gagné !
  // La Banque vous règle sans discussion le montant gagné et vous remettez vos billets sous le paquet »
  it('le 30, la banque paye tous les billets', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 29, main: ['loterie', 'facture', 'loterie'] });
    const gains = somme(t.joueur(A).main.filter((c) => c.sorte === 'loterie'));
    expect(gains).toBeGreaterThan(0);
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    expect(t.joueur(A).argent).toBe(PAYE + gains);
    expect(t.joueur(A).main.map((c) => c.sorte)).toEqual(['facture']);
    expect(t.dessous('courrier').sorte).toBe('loterie');
  });

  // 1996, p. 3 : « si vous tombez sur le mardi 30 » : passer devant ne suffit pas.
  // « Lorsque vous arrivez au 31 du mois, s'il vous reste des billets de Loterie, remettez-les sous le paquet »
  it('le 31, les billets restants sont perdus', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 29, main: ['loterie', 'loterie'] });
    t.tourDe(A);
    t.des(2);
    t.lancer(A);
    t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ argent: 2 * PAYE, main: [] });
  });

  // 1996, p. 3 : « et si vous détenez un ou plusieurs billets » : sinon, rien.
  it('le 30 sans billet, il ne se passe rien', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 29 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    expect(t.joueur(A).argent).toBe(PAYE);
    expect(t.auTour()).toBe(B);
  });
});

describe('Partie de dé', () => {
  // 1996, p. 3 : « Tous les joueurs, chacun à leur tour, lancent le dé. Celui qui obtient le meilleur score gagne 2000 francs
  // payés par la Banque. »
  it('le 10, toute la table lance et la banque paye le meilleur', () => {
    const t = nouvelleTable({ joueurs: 3 });
    t.poser(A, { jour: 9 });
    t.tourDe(A);
    t.des(1, 2, 3, 5);
    t.lancer(A);
    expect([A, B, C].map((j) => t.joueur(j).argent)).toEqual([PAYE, PAYE, PAYE + PARTIE_DE_DE]);
    expect(t.auTour()).toBe(B);
  });

  // 1996, p. 3 : « chacun à leur tour ». Choix : à partir de celui qui est tombé sur la case, dans le sens du jeu.
  it('commence par celui qui s’est arrêté sur la case', () => {
    const t = nouvelleTable({ joueurs: 3 });
    t.poser(B, { jour: 9 });
    t.tourDe(B);
    t.des(1, 5, 2, 3);
    t.lancer(B);
    expect(t.joueur(B).argent).toBe(PAYE + PARTIE_DE_DE);
  });

  // Égalité : même choix que pour la commission.
  it('à égalité, les premiers relancent', () => {
    const t = nouvelleTable({ joueurs: 3 });
    t.poser(A, { jour: 9 });
    t.tourDe(A);
    t.des(1, 4, 4, 1, 3, 3, 2, 5);
    t.lancer(A);
    expect([A, B, C].map((j) => t.joueur(j).argent)).toEqual([PAYE, PAYE + PARTIE_DE_DE, PAYE]);
  });
});

describe('Caisse électorale et pot', () => {
  // 1996, p. 3 : « dès qu'un joueur s'arrête sur cette case (le 8) tout le monde verse 1000 francs à la caisse. »
  // p. 4 : « Les sommes versées constituent un pot situé au centre du plateau de jeu. »
  it('le 8, tout le monde verse au pot, qui reste au centre', () => {
    const t = nouvelleTable({ joueurs: 3 });
    t.poser(A, { jour: 7 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    expect([A, B, C].map((j) => t.joueur(j).argent)).toEqual([PAYE - CAISSE, PAYE - CAISSE, PAYE - CAISSE]);
    expect(t.pot()).toBe(3 * CAISSE);
    expect(t.auTour()).toBe(B);
  });

  // 1996, p. 3 : « Cette contribution... forcée ne peut être évitée. »
  // Choix : qui n'a pas la somme la prend sur son livret (avec les frais) ou, à défaut, emprunte (p. 6 : pas de prêt pour qui
  // a une épargne suffisante).
  it('ne peut être évitée, même sans argent', () => {
    const t = nouvelleTable({ joueurs: 3 });
    t.poser(A, { jour: 7 });
    t.poser(B, { argent: 0, epargne: 1000 });
    t.poser(C, { argent: 100 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    expect(t.pot()).toBe(3 * CAISSE);
    expect(t.joueur(B)).toMatchObject({ argent: 0, epargne: 1000 - CAISSE - FRAIS_DE_RETRAIT, prets: [] });
    expect(t.joueur(C)).toMatchObject({ argent: 100 + PRET - CAISSE, prets: [1] });
  });

  // 1996, p. 4 : « Ce pot va au premier joueur qui, avec le dé, fait un 6. »
  it('le premier 6 emporte le pot', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poserPot(900);
    t.poser(A, { jour: 2 });
    t.poser(B, { jour: 1 });
    t.tourDe(A);
    t.des(5, 6);
    t.lancer(A);
    expect(t.pot()).toBe(900);
    t.lancer(B);
    expect(t.joueur(B).argent).toBe(PAYE + 900);
    expect(t.pot()).toBe(0);
  });

  // 1996, p. 4 : même phrase. Choix : « avec le dé », sans autre condition : tout lancer compte, y compris hors de son tour.
  // 2005 et 2014 vont dans ce sens : seul le dé de leur loterie, absente en 1996, est exclu.
  it('un 6 à la partie de dé, à la commission ou en cas de besoin emporte aussi le pot', () => {
    const de = nouvelleTable({ joueurs: 3 });
    de.poserPot(900);
    de.poser(A, { jour: 9 });
    de.tourDe(A);
    de.des(1, 2, 6, 3);
    de.lancer(A);
    expect(de.joueur(B).argent).toBe(PAYE + PARTIE_DE_DE + 900);

    const vente = nouvelleTable({ joueurs: 2 });
    vente.poserPot(900);
    vente.poser(A, { jour: vente.plateau().indexOf('ventes') - 1, main: ['transaction'] });
    vente.tourDe(A);
    vente.des(1, 3, 6);
    vente.lancer(A);
    const commission = vente.joueur(A).main[0]!.commission!;
    vente.vendre(A, 0);
    expect(vente.joueur(B).argent).toBe(PAYE + commission + 900);

    const besoin = nouvelleTable({ joueurs: 2 });
    besoin.poserPot(900);
    besoin.poser(A, { jour: 3, main: ['besoin', 'facture'] });
    besoin.tourDe(A);
    besoin.des(6);
    besoin.miser(A, 100);
    expect(besoin.joueur(A).argent).toBe(PAYE + 1000 + 900);
    expect(besoin.pot()).toBe(0);
  });

  // « Au premier joueur » : si deux 6 sortent dans la même partie de dé, le premier lancé suffit.
  it('entre deux 6, c’est le premier lancé qui compte', () => {
    const t = nouvelleTable({ joueurs: 3 });
    t.poserPot(900);
    t.poser(A, { jour: 9 });
    t.tourDe(A);
    t.des(1, 2, 6, 6, 1, 4);
    t.lancer(A);
    expect([A, B, C].map((j) => t.joueur(j).argent)).toEqual([PAYE, PAYE + 900, PAYE + PARTIE_DE_DE]);
  });

  // La notice ne donne pas l'ordre. Choix : on fait 6, on ramasse, puis on avance sur la case.
  it('le 6 qui mène à la caisse ramasse l’ancien pot, pas le nouveau', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poserPot(900);
    t.poser(A, { jour: 2 });
    t.tourDe(A);
    t.des(6);
    t.lancer(A);
    expect(t.joueur(A).argent).toBe(PAYE + 900 - CAISSE);
    expect(t.pot()).toBe(2 * CAISSE);
  });
});

describe('Changement d’heure', () => {
  // 1996, p. 3 : « tout le monde recule d'une case et suit les indications de la nouvelle case où il se trouve alors. »
  it('tout le monde recule d’une case et la joue', () => {
    const t = nouvelleTable({ joueurs: 4 });
    t.poser(A, { jour: 25, argent: 0 });
    t.poser(B, { jour: 9 }); // recule sur la caisse électorale
    t.poser(C, { jour: 31 - 1, main: ['loterie'] }); // recule du 30 au 29 : son billet n'est pas payé
    t.poser(D, { jour: 8 }); // recule sur dimanche
    expect(t.plateau()[29]).toBe('courrier');
    const lettres = t.lettres(29);
    t.dessus('postale', 'postale', 'postale');
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    // A est revenu sur la case Transactions du 25.
    expect(t.joueur(A).jour).toBe(25);
    expect(t.decide()).toBe(A);
    t.refuser(A);
    expect([B, C, D].map((j) => t.joueur(j).jour)).toEqual([8, 29, 7]);
    expect(t.pot()).toBe(4 * CAISSE);
    expect(t.joueur(C).argent).toBe(PAYE - CAISSE);
    expect(t.joueur(C).main.map((c) => c.sorte)).toEqual(['loterie', ...Array<Sorte>(lettres).fill('postale')]);
    expect(t.joueur(D).argent).toBe(PAYE - CAISSE);
    expect(t.auTour()).toBe(B);
  });

  // 1996, p. 3 : « Celui qui a la chance inespérée d'être sur la case DÉPART à ce moment, retourne au mercredi 31 et encaisse
  // de nouveau 6500 francs de la Banque. »
  // Choix : il touche la paye, et rien d'autre : ses comptes du mois sont déjà faits. L'étape 8 du jour de paye le remet
  // aussitôt sur Départ, sans compter un mois de plus.
  it('celui qui est sur Départ touche une nouvelle paye', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 25 });
    t.poser(B, { jour: 0, mois: 2, epargne: 1000, prets: [1], main: ['besoin'] });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    t.refuser(A);
    expect(t.joueur(B)).toMatchObject({ argent: 2 * PAYE, epargne: 1000, prets: [1], jour: 0, mois: 2, fini: false });
  });

  // 1996, p. 3 et 4 : « si sa position l'oblige à reculer sur le "Changement d'heure", il saute cette case et tombe alors sur
  // une case "TRANSACTIONS". »
  it('celui qui reculerait sur le changement d’heure le saute', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 25 });
    t.poser(B, { jour: 27 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    t.refuser(A);
    expect(t.joueur(B).jour).toBe(25);
    expect(t.decide()).toBe(B);
    t.refuser(B);
    expect(t.auTour()).toBe(B);
  });

  // 1996, p. 3 : « Celui qui a la chance inespérée d'être sur la case DÉPART à ce moment ». Choix : il faut y être déjà ; celui
  // qui y revient depuis le 1er ne touche rien.
  it('du 1er, on revient sur Départ sans paye', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 25 });
    t.poser(B, { jour: 1 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    t.refuser(A);
    expect(t.joueur(B)).toMatchObject({ jour: 0, argent: PAYE, mois: 1 });
  });

  // « suit les indications de la nouvelle case » : une vente, ou une partie de dé pour toute la table, se jouent aussi.
  it('les cases qui concernent toute la table se jouent aussi', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 25 });
    t.poser(B, { jour: 11 });
    t.tourDe(A);
    t.des(1, 5, 2); // B a la main au 10 : il lance le premier
    t.lancer(A);
    t.refuser(A);
    expect(t.joueur(B)).toMatchObject({ jour: 10, argent: PAYE + PARTIE_DE_DE });
  });
});

describe('Livret d’épargne', () => {
  const table = (pose = {}) => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 5, ...pose });
    t.tourDe(A);
    return t;
  };

  // 1996, p. 7 : « L'épargnant met l'argent dans son livret. »
  it('on y met de l’argent à son tour', () => {
    const t = table();
    t.epargner(A, 500);
    expect(t.joueur(A)).toMatchObject({ argent: PAYE - 500, epargne: 500 });
    expect(() => t.epargner(A, PAYE)).toThrow();
    expect(() => t.epargner(A, -100)).toThrow();
    expect(() => t.epargner(B, 100)).toThrow();
  });

  // 1996, p. 7 : « à la fin du mois il a épargné 25000 francs, il touchera 2500 francs d'intérêts. »
  it('rapporte 10 % le jour de paye', () => {
    const t = table({ jour: 30, epargne: 2500 });
    t.des(1);
    t.lancer(A);
    const { argent, epargne } = t.joueur(A);
    expect(argent + epargne).toBe(PAYE + PAYE + 2500 + 250);
  });

  // 1996, p. 7 : « ne peut toucher ses intérêts à la fin du mois, que s'il a versé les sommes dans son livret avant le 23 du
  // mois (avant la case 23). »
  it('ne rapporte rien ce mois-ci pour l’argent mis sur la case 23', () => {
    for (const [jour, interets] of [
      [22, 100],
      [23, 0],
    ] as const) {
      const t = table({ jour });
      t.epargner(A, 1000);
      t.poser(A, { jour: 30 });
      t.des(1);
      t.lancer(A);
      const { argent, epargne } = t.joueur(A);
      expect(argent + epargne).toBe(2 * PAYE + interets);
      // Le mois suivant, toute l'épargne compte.
      t.finirLeMois(A);
      t.poser(A, { jour: 30, argent: 0, epargne: 1000 });
      t.tourDe(A);
      t.des(1);
      t.lancer(A);
      expect(t.joueur(A).argent + t.joueur(A).epargne).toBe(PAYE + 1000 + 100);
    }
  });

  // Même phrase : l'argent placé avant garde ses intérêts.
  it('distingue l’épargne d’avant le 23 de celle du 23', () => {
    const t = table({ jour: 23, epargne: 1000 });
    t.epargner(A, 500);
    t.poser(A, { jour: 30 });
    t.des(1);
    t.lancer(A);
    const { argent, epargne } = t.joueur(A);
    expect(argent + epargne).toBe(2 * PAYE + 1000 + 100);
  });

  // 1996, p. 7 : « Après le 23 du mois, il est en effet interdit de mettre de l'argent dans son livret. »
  it('n’accepte plus de dépôt après le 23', () => {
    for (const jour of [24, 27, 30]) expect(() => table({ jour }).epargner(A, 100)).toThrow();
  });

  // 1996, p. 7 : « il doit verser immédiatement 1000 francs à la Banque, quel que soit le montant de son retrait. »
  it('coûte des frais fixes à chaque retrait', () => {
    for (const montant of [400, 1000]) {
      const t = table({ epargne: 1000 });
      t.retirer(A, montant);
      expect(t.joueur(A)).toMatchObject({ argent: PAYE + montant - FRAIS_DE_RETRAIT, epargne: 1000 - montant });
    }
    expect(() => table({ epargne: 1000 }).retirer(A, 1100)).toThrow();
  });

  // La notice ne dit pas d'où viennent les frais. Choix : ils peuvent se prendre sur l'argent retiré, mais il faut de quoi les
  // payer.
  it('un retrait qui ne couvre pas ses frais est refusé à qui n’a rien', () => {
    expect(() => table({ argent: 0, epargne: 1000 }).retirer(A, 200)).toThrow();
    const t = table({ argent: 0, epargne: 1000 });
    t.retirer(A, 400);
    expect(t.joueur(A).argent).toBe(100);
  });
});

describe('Prêts', () => {
  const table = (pose = {}) => {
    const t = nouvelleTable({ joueurs: 2, mois: 6 });
    t.poser(A, { jour: 5, ...pose });
    t.tourDe(A);
    return t;
  };

  // 1996, p. 7 : « Le montant d'un prêt est uniformément de 10 000 francs. Le banquier donne l'argent à l'emprunteur avec une
  // carte de "PRÊT" »
  it('un prêt vaut toujours la même somme et une carte', () => {
    const t = table({ main: ['facture'] });
    t.emprunter(A);
    t.emprunter(A);
    expect(t.joueur(A)).toMatchObject({ argent: PAYE + 2 * PRET, prets: [1, 1] });
    expect(t.pretsEnBanque()).toBe(14);
  });

  // 1996, p. 1 : « 16 cartes "PRÊT" » : la banque n'en a pas d'autre.
  it('la banque n’a que seize prêts', () => {
    const t = table({ prets: Array<number>(16).fill(1) });
    expect(() => t.emprunter(A)).toThrow();
  });

  // 1996, p. 6 et 7 : « Il ne saurait tolérer qu'un joueur, possédant des épargnes suffisantes pour payer ses dettes, se
  // permette d'emprunter. »
  // Choix : les dettes sont les factures en main, les prêts en cours et le prix de la transaction proposée. Sans dette, la
  // moindre épargne suffit : on la retire avant d'emprunter.
  it('refuse de prêter à qui a assez d’épargne pour ses dettes', () => {
    expect(() => table({ main: ['facture'], epargne: 9000 }).emprunter(A)).toThrow();
    expect(() => table({ epargne: 100 }).emprunter(A)).toThrow();
    const t = table({ prets: [1], epargne: 1000 });
    t.emprunter(A);
    expect(t.joueur(A).prets).toEqual([1, 1]);
  });

  // 1996, p. 7 : « A la fin du mois, l'emprunteur paye les intérêts qui sont dus à la Banque. »
  // Taux du prêt : la notice de 1996 ne le donne pas. Choix : 2005 et 2014 : « 10 % d'intérêts, calculés sur le solde encore dû ».
  // Elles en dispensent le premier mois ; 1996 non : on suit 1996.
  it('coûte 10 % à chaque fin de mois, dès la première', () => {
    const t = table({ jour: 30, prets: [1, 1] });
    t.des(1);
    t.lancer(A);
    expect(t.joueur(A)).toMatchObject({ argent: 2 * PAYE - 2 * INTERET_PRET, prets: [1, 1] });
  });

  // 1996, p. 4, étape 5 : « Remboursez ou non tout ou partie de vos prêts. »
  // Choix : seulement ce jour-là, puisque c'est là que la notice en parle, et par prêts entiers, avec leur carte. 2005 et 2014 : « il faut le faire par tranche ».
  it('se remboursent le jour de paye, en entier ou en partie, ou pas du tout', () => {
    const t = table({ jour: 30, argent: 8000, prets: [1, 1, 1] });
    expect(() => t.rembourser(A, 1)).toThrow(); // pas avant le 31
    t.des(1);
    t.lancer(A);
    const avant = t.joueur(A).argent;
    t.rembourser(A, 2);
    expect(t.joueur(A)).toMatchObject({ argent: avant - 2 * PRET, prets: [1] });
    expect(() => t.rembourser(A, 2)).toThrow();
    t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ prets: [1], mois: 2 });
    expect(t.pretsEnBanque()).toBe(15);
  });

  // 1996, p. 7 : « peuvent être conservées […] pendant le mois durant lequel l'emprunt a été contracté et durant les 2 mois
  // suivants. Mais le joueur endetté doit obligatoirement rembourser son emprunt le 31 du deuxième mois »
  it('se remboursent d’office le 31 du deuxième mois suivant', () => {
    const t = table({ jour: 30, mois: 2, argent: 5000, prets: [1] });
    t.des(1);
    t.lancer(A);
    t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ mois: 3, prets: [1] });
    t.poser(A, { jour: 30, argent: 5000 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    expect(t.joueur(A)).toMatchObject({ argent: 5000 + PAYE - INTERET_PRET - PRET, prets: [] });
  });

  // Même phrase : seul le prêt échu est repris d'office.
  it('ne sont pas repris avant leur échéance', () => {
    const t = table({ jour: 30, mois: 3, argent: 5000, prets: [1, 2, 3] });
    t.des(1);
    t.lancer(A);
    expect(t.joueur(A)).toMatchObject({ argent: 5000 + PAYE - 3 * INTERET_PRET - PRET, prets: [2, 3] });
  });

  // 1996, p. 7 : « sans recourir évidemment à un autre emprunt à la Banque à ce moment-là ! »
  it('n’autorisent pas un nouveau prêt pour rembourser l’ancien', () => {
    const t = table({ jour: 30, mois: 3, argent: 0, prets: [1], main: ['transaction'] });
    t.des(1);
    t.lancer(A);
    expect(t.decide()).toBe(A);
    expect(() => t.emprunter(A)).toThrow();
  });
});

describe('Jour de Paye', () => {
  // 1996, p. 4 : « arrêtez-vous y, coûte que coûte, même si les points de dé sont supérieurs au nombre de cases »
  it('arrête tout le monde, même avec trop de points', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 28 });
    t.tourDe(A);
    t.des(5);
    t.lancer(A);
    expect(t.joueur(A).jour).toBe(31);
    expect(t.joueur(A).argent).toBe(2 * PAYE);
  });

  // 1996, p. 4, étapes 1 à 4 : « Recevez 6500 francs », « Encaissez les intérêts de vos Epargnes », « Payez les intérêts de
  // l'argent emprunté », « Réglez toutes les factures accumulées »
  it('paye, intérêts de l’épargne, intérêts des prêts, puis factures', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 30, argent: 1000, epargne: 1000, prets: [1], main: ['facture', 'medecin', 'garage'] });
    const factures = somme(t.joueur(A).main);
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    const { argent, epargne, main } = t.joueur(A);
    expect(argent + epargne).toBe(1000 + PAYE + 100 - INTERET_PRET - factures + 1000);
    expect(main).toEqual([]);
  });

  // L'ordre compte : la paye et les intérêts de l'épargne (étapes 1 et 2) servent à payer les étapes 3 et 4.
  it('la paye du jour sert à régler les factures du jour', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 30, argent: 0, prets: [1], main: ['facture'] });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    expect(t.joueur(A).main).toEqual([]);
    expect(t.joueur(A).prets).toEqual([1]);
  });

  // L'ordre compte : on règle les factures (étape 4) avant de rembourser (étape 5) et d'épargner (étape 6).
  it('on ne rembourse et n’épargne qu’après avoir réglé ses factures', () => {
    const t = nouvelleTable({ joueurs: 2 });
    const factures = Array<Sorte>(20).fill('facture');
    t.poser(A, { jour: 30, argent: 3000, prets: [1], main: factures });
    expect(somme(t.joueur(A).main)).toBeGreaterThan(3000 + PAYE);
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    expect(t.decide()).toBe(A);
    expect(() => t.rembourser(A, 1)).toThrow();
    expect(() => t.epargner(A, 100)).toThrow();
    expect(() => t.finirLeMois(A)).toThrow();
  });

  // 1996, p. 4, étape 6 : « Retirez de l'argent de votre livret d'EPARGNE ou, au contraire, ajoutez-en... (ces opérations sont
  // facultatives). » Page 7, au contraire : « Après le 23 du mois, il est en effet interdit ». Choix : l'étape 6 est la règle
  // propre au 31, elle l'emporte.
  it('permet d’ajouter à son livret, qui comptera pour le mois suivant', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 30, argent: 0 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    t.epargner(A, 1000);
    expect(t.joueur(A)).toMatchObject({ argent: PAYE - 1000, epargne: 1000 });
    t.finirLeMois(A);
    t.poser(A, { jour: 30 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    expect(t.joueur(A).argent + t.joueur(A).epargne).toBe(2 * PAYE + 100);
  });

  // 1996, p. 3 : « pour tout retrait d'argent de votre livret d'épargne, vous devrez verser à la Banque une somme forfaitaire » ;
  // p. 7 : « si au cours du mois ». Choix : « tout retrait » : le 31 aussi. 2005 et 2014 : « à n'importe quel moment du jeu,
  // mais il faut alors payer des frais ».
  it('un retrait le 31 paye aussi les frais', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 30, argent: 0, epargne: 1000 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    const avant = t.joueur(A);
    t.retirer(A, 600);
    expect(t.joueur(A)).toMatchObject({ argent: avant.argent + 600 - FRAIS_DE_RETRAIT, epargne: avant.epargne - 600 });
  });

  // 1996, p. 4, étape 7 : « Remettez au banquier les cartes "Billets de Loterie" qui n'ont pas été validés le 30 du mois ainsi
  // que les cartes postales ou publicitaires. »
  it('on rend billets, cartes postales et publicités, mais pas ses transactions', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 30, main: ['loterie', 'postale', 'publicite', 'transaction'] });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    t.finirLeMois(A);
    expect(t.joueur(A).main.map((c) => c.sorte)).toEqual(['transaction']);
  });

  // 1996, p. 4, étape 8 : « Faites noter par le banquier le mois que vous allez commencer et placez votre pion au Départ »
  it('ramène au Départ, un mois plus loin', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 30 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ jour: 0, mois: 2, fini: false });
    expect(t.auTour()).toBe(B);
  });
});

describe('Ne plus pouvoir payer, le 31', () => {
  const acculer = (main: Sorte[], argent = 0) => {
    const t = nouvelleTable({ joueurs: 3, mois: 6 });
    t.poser(A, { jour: 30, mois: 3, argent, prets: [1], main });
    t.poser(B, { argent: 9000 });
    t.poser(C, { argent: 9000 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    return t; // Il manque 3 000 + 300 - 2 000 = 1 300.
  };

  // 1996, p. 6 : « Celui qui, le 31 [du] mois, ne peut plus faire face à ses dettes [met] aux enchères ses cartes
  // "TRANSACTIONS" et "ASSURANCES". »
  it('met ses cartes aux enchères, au plus offrant', () => {
    const t = acculer(['transaction', 'transaction']);
    expect(t.decide()).toBe(A);
    const carte = t.joueur(A).main[0]!;
    t.mettreAuxEncheres(A, 0);
    t.encherir(B, 1000);
    expect(() => t.encherir(C, 900)).toThrow();
    expect(() => t.encherir(C, 20000)).toThrow();
    t.encherir(C, 1500);
    t.conclureEnchere();
    expect(t.joueur(B)).toMatchObject({ argent: 9000, main: [] });
    expect(t.joueur(C)).toMatchObject({ argent: 7500, main: [carte] });
    expect(t.joueur(A)).toMatchObject({ argent: PAYE + 1500 - INTERET_PRET - PRET, prets: [], retire: false });
    expect(t.joueur(A).main).toHaveLength(1);
  });

  // Même phrase : les assurances aussi, et elles servent à leur acheteur. Les autres cartes ne se vendent pas.
  it('une assurance se vend aussi, pas une carte « En cas de besoin »', () => {
    const t = acculer(['assurance-garage', 'besoin']);
    expect(() => t.mettreAuxEncheres(A, 1)).toThrow();
    t.mettreAuxEncheres(A, 0);
    t.encherir(B, 1300);
    t.conclureEnchere();
    expect(t.joueur(B).main.map((c) => c.sorte)).toEqual(['assurance-garage']);
    expect(t.joueur(A).retire).toBe(false);
    t.poser(B, { jour: 30, main: ['assurance-garage', 'garage'] });
    t.finirLeMois(A);
    t.des(1);
    t.lancer(B);
    expect(t.joueur(B).argent).toBe(9000 - 1300 + PAYE);
  });

  // 1996, p. 6 : « Si personne n'en veut, il s'adresse à la Banque qui les lui paye à leur juste valeur. »
  // Choix : pour une transaction, la « juste valeur » est la valeur réelle de la carte ; pour une assurance, sa prime.
  it('sinon la banque les paye à leur juste valeur', () => {
    for (const sorte of ['transaction', 'assurance-medecin'] as const) {
      const t = acculer([sorte], 1200);
      const carte = t.joueur(A).main[0]!;
      const valeur = sorte === 'transaction' ? carte.valeur! : carte.montant!;
      expect(valeur).toBeGreaterThanOrEqual(100);
      t.mettreAuxEncheres(A, 0);
      t.conclureEnchere();
      expect(t.joueur(A)).toMatchObject({ retire: false, prets: [], main: [] });
      expect(t.joueur(A).argent).toBe(1200 + PAYE + valeur - INTERET_PRET - PRET);
    }
  });

  // 1996, p. 6 : « Celui qui […] ne peut plus faire face à ses dettes » : les autres n'ont pas ce recours.
  it('ne permet pas d’enchères à qui peut payer', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 30, main: ['transaction'] });
    t.tourDe(A);
    expect(() => t.mettreAuxEncheres(A, 0)).toThrow();
    t.des(1);
    t.lancer(A);
    expect(() => t.mettreAuxEncheres(A, 0)).toThrow();
  });

  // 1996, p. 6 : « Enfin, si malgré tout, il demeure insolvable, il doit se retirer du jeu »
  it('puis se retire du jeu, et la table continue sans lui', () => {
    const t = acculer([]);
    expect(t.joueur(A).retire).toBe(true);
    expect(t.finie()).toBe(false);
    expect(t.auTour()).toBe(B);
    t.poser(B, { jour: 7 });
    t.poser(C, { jour: 5 });
    t.des(1, 2); // B fait payer la caisse électorale : A n'y verse rien
    t.lancer(B);
    expect(t.pot()).toBe(2 * CAISSE);
    expect(t.auTour()).toBe(C);
    t.lancer(C);
    expect(t.auTour()).toBe(B);
    expect(t.classement()[2]).toBe(A);
    expect(t.pretsEnBanque()).toBe(16);
  });

  // 1996, p. 6 : « Enfin, si malgré tout, il demeure insolvable » : pas avant d'avoir tout vendu.
  it('ne laisse pas se retirer celui qui peut encore vendre', () => {
    const t = acculer(['assurance-medecin', 'assurance-garage']);
    expect(() => t.abandonner(A)).toThrow();
    t.mettreAuxEncheres(A, 0);
    t.conclureEnchere();
    expect(t.joueur(A).retire).toBe(false);
    expect(() => t.abandonner(A)).toThrow();
    t.mettreAuxEncheres(A, 0);
    t.conclureEnchere();
    expect(t.joueur(A).retire).toBe(true); // Tout est vendu, et cela ne suffit pas.
    expect(t.auTour()).toBe(B);
  });

  // 1996, p. 6 : « Cette carte peut être utilisée » : ce n'est pas une obligation. Choix : s'il ne reste que ce coup de dé, on peut
  // le tenter ou se retirer.
  it('n’oblige pas à jouer « En cas de besoin »', () => {
    const t = acculer(['besoin']);
    expect(t.joueur(A).retire).toBe(false);
    t.abandonner(A);
    expect(t.joueur(A).retire).toBe(true);
  });

  // 1996, p. 6 et 7 : « Il ne saurait tolérer qu'un joueur, possédant des épargnes suffisantes pour payer ses dettes, se permette
  // d'emprunter. » : il puise d'abord dans son livret.
  it('qui a assez d’épargne paye avec son livret', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 30, argent: 0, epargne: 9000, main: [...Array<Sorte>(12).fill('facture'), 'transaction'] });
    const factures = somme(t.joueur(A).main);
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    const { argent } = t.joueur(A);
    expect(argent).toBeLessThan(factures);
    expect(() => t.emprunter(A)).toThrow();
    expect(() => t.mettreAuxEncheres(A, 12)).toThrow();
    t.retirer(A, 3000);
    expect(t.joueur(A)).toMatchObject({ retire: false, prets: [], epargne: 6000, argent: argent + 3000 - FRAIS_DE_RETRAIT - factures });
  });

  // 1996, p. 7 : « sans recourir évidemment à un autre emprunt à la Banque à ce moment-là ! »
  // Choix : le 31 où un prêt arrive à échéance, on n'emprunte pour rien du tout. Sinon, un prêt pris « pour les factures »
  // rembourserait l'ancien.
  it('à l’échéance d’un prêt, on n’emprunte pas non plus pour ses factures', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 6 });
    t.poser(A, { jour: 30, mois: 3, argent: 0, prets: [1], main: ['transaction', ...Array<Sorte>(12).fill('facture')] });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    expect(t.decide()).toBe(A);
    expect(() => t.emprunter(A)).toThrow();
  });

  // 1996, p. 6 et 7 : emprunter est interdit à qui a assez d'épargne, et à l'échéance d'un prêt. Ici, ni l'un ni l'autre.
  // 2005 et 2014 : « Si vous n'avez pas assez d'argent, demandez un prêt ».
  it('des factures trop lourdes peuvent se payer avec un prêt', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 30, argent: 0, main: Array<Sorte>(12).fill('facture') });
    const factures = somme(t.joueur(A).main);
    expect(factures).toBeGreaterThan(PAYE);
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    expect(t.decide()).toBe(A);
    let prets = 0;
    while (t.joueur(A).main.length > 0) {
      t.emprunter(A);
      prets++;
    }
    expect(t.joueur(A)).toMatchObject({ retire: false, argent: PAYE + prets * PRET - factures });
  });
});

describe('Les cartes utilisées', () => {
  // 1996, p. 6 : « Lorsque les talons sont épuisés, il les mélange et les met de nouveau en paquets, face cachée. »
  it('reviennent dans la pile : elle ne s’épuise jamais', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 12 });
    for (let i = 0; i < 40; i++) {
      t.poser(A, { jour: 24, argent: PAYE });
      t.tourDe(A);
      t.des(1);
      t.lancer(A);
      t.refuser(A);
    }
    expect(t.paquet('transactions')).toHaveLength(16);
  });

  // 1996, p. 6 : « doivent être remises au banquier dès qu'elles ont été utilisées. Lorsque les talons sont épuisés, il les
  // mélange » : après bien plus de 80 lettres, il y en a toujours.
  it('le courrier utilisé revient aussi dans la pile', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 12 });
    const jour = t.plateau().findIndex((c, i) => c === 'courrier' && t.lettres(i) === 3);
    let recues = 0;
    let factures = 0;
    for (let mois = 1; mois < 12; mois++) {
      for (let k = 0; k < 4; k++) {
        t.poser(A, { jour: jour - 1, argent: 50_000 });
        t.tourDe(A);
        const avant = t.joueur(A).main.length;
        t.des(1);
        t.lancer(A);
        let refus = 0;
        for (; t.decide() === A; refus++) t.assurer(A, false);
        const nouvelles = t.joueur(A).main.slice(avant);
        recues += nouvelles.length + refus;
        // Les 80 premières lettres sont passées au septième mois : les factures doivent revenir comme les autres.
        if (mois > 7) factures += nouvelles.filter((c) => ['facture', 'medecin', 'garage'].includes(c.sorte)).length;
      }
      t.poser(A, { jour: 30 });
      t.tourDe(A);
      t.des(1);
      t.lancer(A);
      t.finirLeMois(A);
      expect(t.joueur(A).main.every((c) => c.sorte === 'besoin')).toBe(true);
    }
    expect(recues).toBe(11 * 4 * 3);
    expect(factures).toBeGreaterThan(12); // 48 lettres, dont la moitié de factures dans le paquet
  });

  // 1996, p. 2 : « piochez la carte supérieure de la pile ». Choix : si toutes les transactions sont en main, la case ne
  // propose rien.
  it('si toutes les transactions sont en main, la case ne propose rien', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(B, { main: Array<Sorte>(16).fill('transaction') });
    t.poser(A, { jour: 24 });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    expect(t.decide()).toBeNull();
    expect(t.auTour()).toBe(B);
  });
});

describe('Le vainqueur', () => {
  const boucler = (t: ReturnType<typeof nouvelleTable>, j: number) => {
    t.poser(j, { jour: 30 });
    t.tourDe(j);
    t.des(1);
    t.lancer(j);
    if (!t.joueur(j).fini) t.finirLeMois(j);
  };

  // 1996, p. 8 : « La partie est terminée lorsque tous les joueurs ont bouclé le mois »
  it('la partie attend que tous aient bouclé leur dernier mois', () => {
    const t = nouvelleTable({ joueurs: 3, mois: 1 });
    boucler(t, A);
    expect(t.joueur(A).fini).toBe(true);
    expect(t.finie()).toBe(false);
    boucler(t, B);
    for (let i = 0; i < 4; i++) {
      // C reste seul à jouer : aucune limite de tours.
      expect(t.auTour()).toBe(C);
      t.poser(C, { jour: 5 });
      t.des(2);
      t.lancer(C);
    }
    expect(t.finie()).toBe(false);
    boucler(t, C);
    expect(t.finie()).toBe(true);
  });

  // 1996, p. 3 : « tout le monde verse », « Tous les joueurs […] lancent le dé » ; p. 5 : « chacun lance le dé ».
  // Choix : celui qui a fini reste concerné par ce qui touche toute la table. 2005 et 2014 le disent de leur loterie et de
  // leur anniversaire. Mais il ne recule plus : la partie est « terminée pour [lui] » (p. 4).
  it('celui qui a fini verse encore à la caisse et lance encore le dé, sans bouger', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 1 });
    boucler(t, A);
    const avant = t.joueur(A).argent;
    t.poser(B, { jour: 7 });
    t.des(1, 2, 2, 5);
    t.lancer(B); // le 8 : caisse
    expect(t.joueur(A).argent).toBe(avant - CAISSE);
    t.lancer(B); // le 10 : partie de dé, B fait 2 et A fait 5
    expect(t.joueur(A).argent).toBe(avant - CAISSE + PARTIE_DE_DE);
    t.poser(B, { jour: 25 });
    t.des(1);
    t.lancer(B);
    t.refuser(B);
    expect(t.joueur(A)).toMatchObject({ jour: 31, fini: true, argent: avant - CAISSE + PARTIE_DE_DE });
  });

  // 1996, p. 8 : « en totalisant son argent liquide, ses épargnes et les intérêts qui lui sont encore dus. Il soustrait de ce
  // total les factures non payées, les prêts non remboursés et les intérêts qu'il doit encore »
  // Au dernier jour de paye, intérêts et factures viennent d'être réglés : restent l'argent, l'épargne et les prêts.
  it('compte l’argent et l’épargne, moins les prêts', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 1 });
    t.poser(A, { argent: 5000, epargne: 1000, prets: [1], main: ['facture'] });
    const facture = somme(t.joueur(A).main);
    boucler(t, A);
    expect(t.bilan(A)).toBe(5000 + PAYE + 1000 + 100 - INTERET_PRET - facture - PRET);
  });

  // 1996, p. 8 : les transactions ne sont pas dans la liste du bilan. 2005 et 2014 : on les remet au talon à la fin.
  it('ne compte pas les transactions gardées en main', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 1 });
    t.poser(A, { main: ['transaction', 'transaction'] });
    boucler(t, A);
    expect(t.bilan(A)).toBe(2 * PAYE);
  });

  // 1996, p. 8 : « Le joueur à qui il reste le plus d'argent est proclamé vainqueur. »
  it('le plus riche gagne, même s’il a fini le dernier', () => {
    const t = nouvelleTable({ joueurs: 3, mois: 1 });
    t.poser(A, { argent: 1000 });
    t.poser(B, { argent: 500 });
    t.poser(C, { argent: 3000 });
    for (const j of [A, B, C]) boucler(t, j);
    expect(t.classement()).toEqual([C, A, B]);
  });

  // 1996, p. 8 : « Il arrive que tout le monde ait des dettes. […] Celui qui en a le moins doit avoir alors le triomphe
  // modeste ! »
  it('si tout le monde est endetté, le moins endetté gagne', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 1 });
    t.poser(A, { argent: 0, prets: [1, 1, 1] });
    t.poser(B, { argent: 0, prets: [1, 1] });
    boucler(t, A);
    boucler(t, B);
    expect(t.bilan(B)).toBeLessThan(0);
    expect(t.classement()).toEqual([B, A]);
  });

  // La notice ne dit rien du dernier joueur en jeu. Choix : si tous les autres se sont retirés, il a gagné et la partie s'arrête.
  it('s’il ne reste qu’un joueur solvable, il a gagné', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 6 });
    t.poser(A, { jour: 30, mois: 3, argent: 0, prets: [1] });
    t.tourDe(A);
    t.des(1);
    t.lancer(A);
    expect(t.joueur(A).retire).toBe(true);
    expect(t.finie()).toBe(true);
    expect(t.classement()).toEqual([B, A]);
  });
});
