// Les règles de La Bonne Paye en euros, une par essai.
//
// Référence : la grande boîte en euros, réf. 00032, celle des années 2000. Sa notice est datée © 2002 Hasbro : 4 pages, citées
// « p. N ». Le plateau et les cartes se lisent sur des photos, citées « plateau » et « cartes » (sources : docs/JOUR-DE-PAIE.md).
// Quand la notice se tait, on tranche par la lecture la plus proche, avec « Choix : » en commentaire. La notice de 2014, même
// jeu et même référence, sert à départager.
//
// Ces essais ont été écrits depuis la notice, avant de toucher au moteur. Ils ne changent que si la notice a été mal lue.
// Les montants sont les vrais, en euros.
import { describe, expect, it } from 'vitest';
import { nouvelleTable, type Case, type Pose, type Sorte } from './table-officielle.js';

const PAYE = 1500;
const PRET = 1500;
const INTERET_PRET = 150;
const FRAIS = 150;

const A = 0;
const B = 1;
const C = 2;

type Table = ReturnType<typeof nouvelleTable>;
const somme = (main: { montant?: number }[]) => main.reduce((s, c) => s + (c.montant ?? 0), 0);

/** `joueur` s'arrête sur `jour`, parti de la veille ; `faces` : les dés lancés ensuite. */
const arriver = (t: Table, joueur: number, jour: number, pose: Pose = {}, ...faces: number[]) => {
  t.poser(joueur, { ...pose, jour: jour - 1 });
  t.tourDe(joueur);
  t.des(1, ...faces);
  t.lancer(joueur);
};
const argents = (t: Table, n: number) => Array.from({ length: n }, (_, j) => t.joueur(j).argent);

describe('Contenu et préparation', () => {
  // Boîte : « 2 à 6 joueurs ».
  it('se joue de deux à six', () => {
    for (const joueurs of [2, 3, 4, 5, 6]) expect(nouvelleTable({ joueurs }).auTour()).not.toBeNull();
    expect(() => nouvelleTable({ joueurs: 1 })).toThrow();
    expect(() => nouvelleTable({ joueurs: 7 })).toThrow();
  });

  // p. 1 : « 23 cartes ACQUISITION, 16 cartes PRÊT, 50 cartes COURRIER, 23 cartes ÉVÉNEMENT »
  it('a 23 acquisitions, 16 prêts, 50 lettres et 23 événements', () => {
    const t = nouvelleTable();
    expect(t.paquet('acquisition')).toHaveLength(23);
    expect(t.paquet('courrier')).toHaveLength(50);
    expect(t.evenements()).toHaveLength(23);
    expect(t.pretsEnBanque()).toBe(16);
  });

  // p. 1 : « ce banquier remet à chaque joueur la somme de 1500€, un livret d'épargne et un pion. »
  // « Posez les pions sur la case DÉPART »
  it('donne 1 500 € et un livret vide à chacun, sur Départ', () => {
    const t = nouvelleTable({ joueurs: 3 });
    for (const j of [A, B, C]) expect(t.joueur(j)).toMatchObject({ argent: PAYE, epargne: 0, main: [], prets: [], jour: 0, mois: 1 });
  });

  // p. 1 : « mélange chaque pile »
  it('mélange le courrier', () => {
    const sortes = nouvelleTable()
      .paquet('courrier')
      .map((c) => c.sorte);
    expect(sortes.filter((s, i) => i > 0 && s !== sortes[i - 1]).length).toBeGreaterThan(15);
  });

  // p. 1 : « décidez du nombre de "mois" qu'elle va durer, un "mois" étant un tour complet »
  it('dure le nombre de mois choisi', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 2 });
    arriver(t, A, 31);
    t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ mois: 2, fini: false });
    arriver(t, A, 31);
    if (!t.joueur(A).fini) t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ mois: 2, fini: true });
  });
});

describe('Le tour de jeu', () => {
  // p. 1 : « Le joueur le plus jeune commence ». Choix : le jeu ne demande pas l'âge ; l'ordre est tiré au sort.
  // p. 1 : « Lancez le dé et avancez votre pion du nombre de cases correspondant au chiffre obtenu. »
  it('avance du nombre indiqué par un seul dé', () => {
    const t = nouvelleTable();
    t.poser(A, { jour: 2 });
    t.tourDe(A);
    t.des(5);
    t.lancer(A);
    expect(t.joueur(A).jour).toBe(7);
  });

  // p. 1 : « le jeu continue dans le sens des aiguilles d'une montre »
  it('passe au voisin, toujours dans le même sens', () => {
    const t = nouvelleTable({ joueurs: 3 });
    for (const j of [A, B, C]) t.poser(j, { jour: 5 });
    t.tourDe(A);
    t.des(2, 2, 2);
    for (const j of [A, B, C]) {
      expect(t.auTour()).toBe(j);
      expect(() => t.lancer((j + 1) % 3)).toThrow();
      t.lancer(j);
    }
    expect(t.auTour()).toBe(A);
  });
});

describe('Le plateau', () => {
  // Plateau, photos : les 31 jours. Le 10 est caché sur celles de 2002 ; il se lit sur le plateau de 2014, dont toutes les autres
  // cases sauf le 8 sont les mêmes, et la notice de 2002 (p. 2) décrit bien la case « Bon anniversaire ! ».
  it('a les cases du vrai plateau, à leur jour', () => {
    const attendu: Case[] = [
      'depart',
      ...(['courrier', 'concours', 'courrier', 'acquisition', 'courrier', 'sortie', 'dimanche'] as const),
      ...(['caisse-electorale', 'vendez', 'anniversaire', 'courrier', 'acquisition', 'quoi-de-neuf', 'dimanche'] as const),
      ...(['bricolage', 'courrier', 'acquisition', 'courrier', 'shopping', 'vendez', 'dimanche'] as const),
      ...(['quoi-de-neuf', 'vendez', 'courrier', 'acquisition', 'changement-heure', 'courrier', 'dimanche'] as const),
      ...(['vendez', 'loterie', 'jour-de-paye'] as const),
    ];
    expect(nouvelleTable().plateau()).toEqual(attendu);
  });

  // Plateau : le nombre écrit sur chaque case Courrier.
  it('donne le vrai nombre de lettres', () => {
    const t = nouvelleTable();
    expect(Object.fromEntries([1, 3, 5, 11, 16, 18, 24, 27].map((j) => [j, t.lettres(j)]))).toEqual({ 1: 1, 3: 3, 5: 2, 11: 1, 16: 3, 18: 1, 24: 1, 27: 2 });
  });

  // p. 1 : « Seule la case Dimanche vous permet de vous reposer en attendant que ce soit à nouveau votre tour de jouer. »
  it('le dimanche, il ne se passe rien et on rejoue au tour suivant', () => {
    for (const jour of [7, 14, 21, 28]) {
      const t = nouvelleTable({ joueurs: 2 });
      arriver(t, A, jour);
      expect(t.joueur(A)).toMatchObject({ argent: PAYE, main: [], jour });
      arriver(t, B, 7);
      expect(t.auTour()).toBe(A);
    }
  });

  // Plateau, le 2 : on gagne 1 500 € à un concours.
  it('le 2, le concours rapporte 1 500 €', () => {
    const t = nouvelleTable({ joueurs: 2 });
    arriver(t, A, 2);
    expect(argents(t, 2)).toEqual([PAYE + 1500, PAYE]);
  });

  // Plateau, le 6 : « Payez 150€ ». Le 19 : « Dépensez 250€ ». Choix : à la banque, puisque la case ne parle pas de cagnotte.
  it('le 6 et le 19, on dépense 150 € puis 250 €, pour la banque', () => {
    for (const [jour, prix] of [
      [6, 150],
      [19, 250],
    ] as const) {
      const t = nouvelleTable({ joueurs: 2 });
      arriver(t, A, jour);
      expect(argents(t, 2)).toEqual([PAYE - prix, PAYE]);
      expect(t.cagnotte()).toBe(0);
    }
  });

  // Plateau, le 15 : « Versez 150€ à la cagnotte ».
  it('le 15, le bricolage coûte 150 €, pour la cagnotte', () => {
    const t = nouvelleTable({ joueurs: 2 });
    arriver(t, A, 15);
    expect(argents(t, 2)).toEqual([PAYE - 150, PAYE]);
    expect(t.cagnotte()).toBe(150);
  });

  // p. 2 : « Si vous arrivez sur cette case, vous recevez un cadeau en espèces : 150€ de la part de chaque joueur ! »
  it('le 10, chaque joueur offre 150 € pour l’anniversaire', () => {
    const t = nouvelleTable({ joueurs: 4 });
    arriver(t, B, 10);
    expect(argents(t, 4)).toEqual([PAYE - 150, PAYE + 450, PAYE - 150, PAYE - 150]);
  });

  // p. 1 : « Suivez les instructions figurant sur la case sur laquelle vous vous arrêtez »
  it('une case franchie sans s’arrêter ne fait rien', () => {
    for (const [de, vers] of [
      [1, 7],
      [9, 14],
      [18, 21],
      [25, 28],
    ] as const) {
      const t = nouvelleTable({ joueurs: 2 });
      t.poser(A, { jour: de });
      t.tourDe(A);
      t.des(vers - de);
      t.lancer(A);
      expect(t.joueur(A)).toMatchObject({ argent: PAYE, main: [] });
      expect(t.joueur(B)).toMatchObject({ argent: PAYE, jour: 0 });
      expect(t.cagnotte()).toBe(0);
    }
  });
});

describe('Quoi de neuf ?', () => {
  // p. 2 : « piochez la première carte de la pile Événement et suivez ses instructions. »
  // p. 4 : « GARDEZ LES SOUS : Touchez la somme indiquée auprès de la banque et gardez-la. »
  it('un bon événement rapporte la somme indiquée', () => {
    for (const jour of [13, 22]) {
      const t = nouvelleTable({ joueurs: 2 });
      const { recevez } = t.prochainEvenement('recevez');
      arriver(t, A, jour);
      expect(argents(t, 2)).toEqual([PAYE + recevez!, PAYE]);
    }
  });

  // p. 4 : « COTISEZ POUR LA CAGNOTTE : Mettez la somme que vous devez sur la case Cagnotte de La Bonne Paye. »
  it('un mauvais événement remplit la cagnotte', () => {
    const t = nouvelleTable({ joueurs: 2 });
    const { cotisez } = t.prochainEvenement('cotisez');
    arriver(t, A, 13);
    expect(argents(t, 2)).toEqual([PAYE - cotisez!, PAYE]);
    expect(t.cagnotte()).toBe(cotisez);
  });

  // 2014, p. 2 : « Vous recevez de l'argent ou vous en donnez à la cagnotte. » Rien d'autre.
  it('un événement fait recevoir ou cotiser, jamais autre chose', () => {
    for (const e of nouvelleTable().evenements()) {
      expect([e.recevez, e.cotisez].filter((n) => n !== undefined && n > 0)).toHaveLength(1);
      expect(Object.keys(e)).toHaveLength(1);
    }
  });
});

describe('Courrier', () => {
  const recevoir = (carte: Sorte, pose: Pose = {}) => {
    const t = nouvelleTable({ joueurs: 2 });
    t.dessus(carte);
    arriver(t, A, 1, pose);
    return t;
  };

  // p. 1 : « piochez le nombre de cartes COURRIER qui y est indiqué et gardez-les jusqu'à ce que vous arriviez sur la case Jour
  // de Paye »
  it('fait piocher le nombre de cartes indiqué, à garder jusqu’au 31', () => {
    for (const jour of [1, 3, 5]) {
      const t = nouvelleTable({ joueurs: 2 });
      const attendues = (['lettre', 'facture', 'medecin'] as Sorte[]).slice(0, t.lettres(jour));
      t.dessus(...attendues, 'garage');
      arriver(t, A, jour);
      expect(t.joueur(A)).toMatchObject({ argent: PAYE });
      expect(t.joueur(A).main.map((c) => c.sorte)).toEqual(attendues);
      expect(t.auTour()).toBe(B);
    }
  });

  // p. 3 : « Ces cartes ne font qu'apporter des nouvelles et des informations pour votre plaisir »
  it('les cartes postales et les publicités ne coûtent et ne rapportent rien', () => {
    const t = nouvelleTable({ joueurs: 2 });
    const lettres = t.paquet('courrier').filter((c) => c.sorte === 'lettre');
    expect(lettres.length).toBeGreaterThan(0);
    for (const c of lettres) expect(c.montant).toBeUndefined();
    arriver(t, A, 31, { main: ['lettre', 'lettre'] });
    t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ argent: 2 * PAYE, main: [] });
  });

  // p. 3 : « les factures, les dépenses, les honoraires de médecin et les primes d'assurance. À la fin du mois, il faudra régler
  // tout cela auprès de la banque. »
  it('les factures se règlent le 31, à la banque', () => {
    const t = nouvelleTable({ joueurs: 2 });
    arriver(t, A, 31, { argent: 1000, main: ['facture', 'medecin', 'garage'] });
    const dues = somme(t.joueur(A).main);
    expect(dues).toBeGreaterThan(0);
    t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ argent: 1000 + PAYE - dues, main: [] });
    expect(t.cagnotte()).toBe(0);
  });

  // p. 3 : « Ce sont des options, non obligatoires. Si vous êtes intéressé, gardez la carte […]. Si vous n'êtes pas intéressé,
  // posez la carte sur le talon. »
  // « Payez à la banque la prime indiquée » et, plus haut, « à la fin du mois, il faudra régler tout cela ». Choix : la prime se
  // paye le 31 avec les factures, une seule fois.
  it('une assurance se prend ou se refuse, et sa prime se paye une fois, le 31', () => {
    const non = recevoir('assurance-maladie');
    non.assurer(A, false);
    expect(non.joueur(A)).toMatchObject({ argent: PAYE, main: [] });

    const oui = recevoir('assurance-maladie');
    expect(oui.decident()).toEqual([A]);
    oui.assurer(A, true);
    expect(oui.joueur(A).argent).toBe(PAYE);
    const prime = oui.joueur(A).main[0]!.montant!;
    for (const attendu of [2 * PAYE - prime, 3 * PAYE - prime]) {
      arriver(oui, A, 31);
      oui.finirLeMois(A);
      expect(oui.joueur(A).argent).toBe(attendu);
      expect(oui.joueur(A).main.map((c) => c.sorte)).toEqual(['assurance-maladie']);
    }
  });

  // Cartes : 450 € pour la maladie, 600 € pour l'auto.
  it('les primes sont les vraies', () => {
    const cartes = nouvelleTable().paquet('courrier');
    for (const [sorte, prime] of [
      ['assurance-maladie', 450],
      ['assurance-auto', 600],
    ] as const) {
      const primes = cartes.filter((c) => c.sorte === sorte).map((c) => c.montant);
      expect(primes.length).toBeGreaterThan(0);
      expect(new Set(primes)).toEqual(new Set([prime]));
    }
  });

  // p. 3 : « elles annulent, respectivement, les honoraires de médecin et les factures des garagistes. »
  // Cartes : « Cette carte annule tous vos honoraires de médecin. » Tous : ceux déjà reçus aussi.
  it('chaque assurance annule toutes ses factures, et seulement les siennes', () => {
    for (const [assurance, couverte, autre] of [
      ['assurance-maladie', 'medecin', 'garage'],
      ['assurance-auto', 'garage', 'medecin'],
    ] as const) {
      const t = recevoir(assurance, { main: [couverte, autre, 'facture'] });
      t.assurer(A, true);
      const prime = t.joueur(A).main.find((c) => c.sorte === assurance)!.montant!;
      const due = somme(t.joueur(A).main.filter((c) => c.sorte === autre || c.sorte === 'facture'));
      t.poser(A, { argent: 2000 });
      arriver(t, A, 31);
      t.finirLeMois(A);
      expect(t.joueur(A).argent).toBe(2000 + PAYE - prime - due);
      // Le mois suivant, la prime est payée et la carte sert encore.
      arriver(t, A, 31, { argent: 0, main: [assurance, couverte, couverte] });
      t.finirLeMois(A);
      expect(t.joueur(A).argent).toBe(PAYE);
    }
  });
});

describe('Besoin d’argent ?', () => {
  const table = (pose: Pose = {}) => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 1, main: ['besoin'], ...pose });
    t.tourDe(A);
    return t;
  };

  // p. 3 : « Si vous obtenez un 5 ou un 6, la banque vous verse 10 fois votre mise. Mais si vous obtenez n'importe quel autre
  // chiffre, vous devez verser votre mise à la cagnotte »
  it('rapporte dix fois la mise sur un 5 ou un 6, sinon la verse à la cagnotte', () => {
    for (const face of [1, 2, 3, 4, 5, 6]) {
      const t = table();
      t.des(face);
      t.miser(A, 250);
      expect(t.joueur(A).argent).toBe(face >= 5 ? PAYE + 2500 : PAYE - 250);
      expect(t.cagnotte()).toBe(face >= 5 ? 0 : 250);
      expect(t.joueur(A).main).toEqual([]);
      expect(() => t.miser(A, 100)).toThrow();
    }
  });

  // p. 3 : « Pariez un montant inférieur à 300€ ». Choix : on ne mise que l'argent qu'on a en main.
  it('limite la mise', () => {
    const t = table();
    expect(() => t.miser(A, 300)).toThrow();
    expect(() => t.miser(A, 0)).toThrow();
    expect(() => table({ argent: 100 }).miser(A, 150)).toThrow();
    t.des(1);
    t.miser(A, 299);
    expect(t.cagnotte()).toBe(299);
  });

  // p. 3 : « Vous pouvez utiliser cette carte à n'importe quel moment de la partie. »
  // Choix : à n'importe lequel de ses tours, dettes ou pas, et le 31 aussi ; pendant le tour d'un autre, l'écran s'y perdrait. Le coup
  // de dé ne remplace pas celui du tour, et la carte part au talon : elle ne sert qu'une fois.
  it('se garde d’un mois à l’autre et se joue quand on veut', () => {
    const t = table();
    arriver(t, A, 31);
    t.finirLeMois(A);
    expect(t.joueur(A).main.map((c) => c.sorte)).toEqual(['besoin']);
    t.poser(A, { jour: 5 });
    t.tourDe(A);
    t.des(2, 2);
    t.miser(A, 100);
    expect(t.auTour()).toBe(A);
    t.lancer(A);
    expect(t.joueur(A).jour).toBe(7);

    const le31 = nouvelleTable({ joueurs: 2 });
    arriver(le31, A, 31, { main: ['besoin'] }, 5);
    le31.miser(A, 200);
    expect(le31.joueur(A).argent).toBe(2 * PAYE + 2000);
  });
});

describe('Acquisitions', () => {
  // p. 1 : « Si l'affaire proposée sur la carte vous intéresse, payez à la banque le montant indiqué et gardez la carte. »
  it('s’achètent au prix d’achat', () => {
    const t = nouvelleTable({ joueurs: 2 });
    arriver(t, A, 4, { argent: 9000 });
    expect(t.decident()).toEqual([A]);
    t.acheter(A);
    const carte = t.joueur(A).main[0]!;
    expect(carte.sorte).toBe('acquisition');
    expect(t.joueur(A).argent).toBe(9000 - carte.achat!);
    expect(t.auTour()).toBe(B);
  });

  // p. 1 : « Si vous n'êtes pas intéressé, reposez la carte sur le talon. »
  it('se refusent', () => {
    const t = nouvelleTable({ joueurs: 2 });
    arriver(t, A, 4);
    t.refuser(A);
    expect(t.joueur(A)).toMatchObject({ argent: PAYE, main: [] });
    expect(t.paquet('acquisition')).toHaveLength(23);
  });

  // p. 1 : « Si vous n'avez pas assez d'argent pour réaliser l'acquisition, prélevez-en sur votre épargne, demandez un prêt ou
  // combinez les deux ! »
  it('peuvent se payer avec l’épargne et un prêt', () => {
    const t = nouvelleTable({ joueurs: 2 });
    arriver(t, A, 4, { argent: 0, epargne: 2000 });
    expect(() => t.acheter(A)).toThrow();
    t.retirer(A, 2000);
    t.emprunter(A);
    t.emprunter(A);
    t.acheter(A);
    const { argent, main, prets } = t.joueur(A);
    expect(argent).toBe(2000 - FRAIS + 2 * PRET - main[0]!.achat!);
    expect(prets).toEqual([1, 1]);
  });

  // p. 3 : « 1 Collier de chien […] va vous coûter 1000€. Vous pouvez le vendre 1800€ » ; la carte montre 100 € de commission.
  // Cartes de 2014 : 3 000, 7 500 et 300 ; 2 400, 3 600 et 150 ; 1 050, 1 800 et 150. Choix : on reprend ces trois-là, faute de voir celles de
  // 2002, et les nôtres rapportent toutes, comme les quatre connues.
  it('ont les vrais prix quand on les connaît, et rapportent toujours', () => {
    const cartes = nouvelleTable().paquet('acquisition');
    for (const [achat, valeur, commission] of [
      [1000, 1800, 100],
      [3000, 7500, 300],
      [2400, 3600, 150],
      [1050, 1800, 150],
    ])
      expect(cartes).toContainEqual({ sorte: 'acquisition', achat, valeur, commission });
    for (const c of cartes) {
      expect(c.valeur!).toBeGreaterThan(c.achat!);
      expect(c.commission!).toBeGreaterThan(0);
    }
  });
});

describe('Vendez !', () => {
  const table = (main: Sorte[], ...faces: number[]) => {
    const t = nouvelleTable({ joueurs: 3 });
    arriver(t, A, 9, { main }, ...faces);
    return t;
  };

  // p. 2 : « C'est le moment de vendre une de vos acquisitions (si vous en avez). […] la banque vous l'achète à sa "Valeur
  // réelle" » ; p. 3 : « vous n'avez le droit de vendre qu'une acquisition à la fois. »
  it('on en vend une seule, à sa valeur réelle', () => {
    const t = table(['acquisition', 'acquisition'], 1, 2, 3);
    const [vendue, gardee] = t.joueur(A).main;
    t.vendre(A, 0);
    expect(t.joueur(A)).toMatchObject({ main: [gardee], argent: PAYE + vendue!.valeur! });
    expect(() => t.vendre(A, 0)).toThrow();
    expect(t.auTour()).toBe(B);
  });

  // p. 2 : « C'est le moment de vendre une de vos acquisitions (si vous en avez). Choisissez parmi celles dont vous disposez » ;
  // p. 3 : « Gardez chaque carte […] jusqu'à ce que vous arriviez sur une case VENDEZ ! et échangez-la alors ».
  // Choix : c'est une instruction de la case, pas une offre : on choisit laquelle, pas si on vend.
  it('avec une acquisition en main, on doit en vendre une', () => {
    const t = table(['acquisition', 'acquisition'], 1, 2, 3);
    expect(t.decident()).toEqual([A]);
    expect(() => t.passer(A)).toThrow();
    t.vendre(A, 1);
    expect(t.joueur(A).main).toHaveLength(1);
  });

  // Même phrase : « si vous en avez ».
  it('sans acquisition, il n’y a rien à décider', () => {
    const t = table([]);
    expect(t.decident()).toEqual([]);
    expect(t.auTour()).toBe(B);
  });

  // p. 3 : « Après la vente de chaque acquisition, tous les joueurs lancent le dé. La commission sera versée par la banque au
  // joueur ayant obtenu le chiffre le plus élevé. »
  it('la commission va au plus haut dé, vendeur compris, payée par la banque', () => {
    for (const [faces, gagnant] of [
      [[2, 5, 3], B],
      [[5, 1, 2], A],
    ] as const) {
      const t = table(['acquisition'], ...faces);
      const { valeur, commission } = t.joueur(A).main[0]!;
      t.vendre(A, 0);
      expect(argents(t, 3)).toEqual([A, B, C].map((j) => PAYE + (j === A ? valeur! : 0) + (j === gagnant ? commission! : 0)));
    }
  });

  // La notice ne dit rien d'une égalité. Choix : « au joueur » : il n'y en a qu'un, les premiers relancent.
  it('à égalité, les premiers relancent', () => {
    const t = table(['acquisition'], 5, 5, 3, 2, 4);
    const { valeur, commission } = t.joueur(A).main[0]!;
    t.vendre(A, 0);
    expect(argents(t, 3)).toEqual([PAYE + valeur!, PAYE + commission!, PAYE]);
  });
});

describe('Caisse électorale et cagnotte', () => {
  // p. 2 : « Tout le monde doit payer 150€ à la caisse électorale. Mettez tous les billets sur la case Cagnotte »
  it('le 8, tout le monde verse 150 € à la cagnotte', () => {
    const t = nouvelleTable({ joueurs: 3 });
    arriver(t, A, 8);
    expect(argents(t, 3)).toEqual([PAYE - 150, PAYE - 150, PAYE - 150]);
    expect(t.cagnotte()).toBe(450);
  });

  // « Tout le monde doit payer ». La notice ne dit pas comment fait celui qui n'a rien. Choix : il puise dans son livret s'il
  // suffit, frais compris ; sinon il emprunte (p. 2 : « Si vous n'avez pas assez d'argent, demandez un prêt »).
  it('qui n’a pas de quoi payer puise dans son livret, sinon emprunte', () => {
    const t = nouvelleTable({ joueurs: 3 });
    t.poser(B, { argent: 0, epargne: 1000 });
    t.poser(C, { argent: 100 });
    arriver(t, A, 8);
    expect(t.cagnotte()).toBe(450);
    expect(t.joueur(B)).toMatchObject({ argent: 0, epargne: 1000 - 150 - FRAIS, prets: [] });
    expect(t.joueur(C)).toMatchObject({ argent: 100 + PRET - 150, prets: [1] });
  });

  // p. 2 : « Tout joueur qui obtient un 6 quand c'est son tour de lancer le dé rafle la Cagnotte ! »
  it('un 6 rafle la cagnotte', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poserCagnotte(900);
    t.poser(A, { jour: 2 });
    t.poser(B, { jour: 1 });
    t.tourDe(A);
    t.des(5, 6);
    t.lancer(A);
    expect(t.cagnotte()).toBe(900);
    t.lancer(B);
    expect(t.joueur(B).argent).toBe(PAYE + 900);
    expect(t.cagnotte()).toBe(0);
  });

  // Même phrase : « quand c'est son tour de lancer le dé ». Choix : la phrase suivante n'exclut que la loterie ; le 6 d'une
  // commission ou de « Besoin d'argent ? » compte donc aussi.
  it('un 6 pour la commission ou « Besoin d’argent ? » compte aussi', () => {
    const vente = nouvelleTable({ joueurs: 2 });
    vente.poserCagnotte(900);
    arriver(vente, A, 9, { main: ['acquisition'] }, 3, 6);
    const { commission } = vente.joueur(A).main[0]!;
    vente.vendre(A, 0);
    expect(vente.joueur(B).argent).toBe(PAYE + commission! + 900);

    const besoin = nouvelleTable({ joueurs: 2 });
    besoin.poserCagnotte(900);
    besoin.poser(A, { jour: 1, main: ['besoin'] });
    besoin.tourDe(A);
    besoin.des(6);
    besoin.miser(A, 100);
    expect(besoin.joueur(A).argent).toBe(PAYE + 1000 + 900);
  });

  // L'ordre des gestes n'est pas dit. Choix : on fait 6, on rafle, puis on avance et on joue sa case.
  it('le 6 qui mène à la caisse rafle l’ancienne cagnotte, pas la nouvelle', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poserCagnotte(900);
    t.poser(A, { jour: 2 });
    t.tourDe(A);
    t.des(6);
    t.lancer(A);
    expect(t.joueur(A).argent).toBe(PAYE + 900 - 150);
    expect(t.cagnotte()).toBe(300);
  });
});

describe('Loterie', () => {
  // p. 2 : « La banque donne 1000€ à la loterie […]. Ensuite, chaque joueur qui décide de jouer (ce n'est pas obligatoire) doit
  // ajouter une mise de 100€. […] Le joueur dont le nombre sort au lancer de dé rafle tout l'argent misé. »
  it('qui a misé sur le chiffre sorti rafle les mises et les 1 000 € de la banque', () => {
    const t = nouvelleTable({ joueurs: 3 });
    arriver(t, A, 30, {}, 5);
    expect(t.decident()).toEqual([A, B, C]);
    t.parier(A, 3);
    t.parier(B, null);
    t.parier(C, 5);
    expect(argents(t, 3)).toEqual([PAYE - 100, PAYE, PAYE - 100 + 1200]);
    expect(t.auTour()).toBe(B);
  });

  // p. 2 : « Chaque joueur ayant misé choisit un chiffre différent, entre un et six. »
  it('chaque chiffre ne se choisit qu’une fois, entre 1 et 6', () => {
    const t = nouvelleTable({ joueurs: 2 });
    arriver(t, A, 30);
    t.parier(A, 3);
    expect(() => t.parier(B, 3)).toThrow();
    expect(() => t.parier(B, 0)).toThrow();
    expect(() => t.parier(B, 7)).toThrow();
    expect(() => t.parier(A, 4)).toThrow();
  });

  // p. 2 : « Si personne n'a choisi un chiffre correspondant à celui du dé, continuez à lancer le dé jusqu'à ce que quelqu'un
  // gagne ! »
  it('on relance jusqu’à ce que quelqu’un gagne', () => {
    const t = nouvelleTable({ joueurs: 2 });
    arriver(t, A, 30, {}, 1, 4, 1, 2);
    t.parier(A, 3);
    t.parier(B, 2);
    expect(argents(t, 2)).toEqual([PAYE - 100, PAYE - 100 + 1200]);
  });

  // p. 2 : « La Cagnotte ne peut pas être réclamée si le 6 a été obtenu en jouant à la Loterie. »
  it('un 6 à la loterie ne donne pas la cagnotte', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poserCagnotte(900);
    arriver(t, A, 30, {}, 6);
    t.parier(A, 6);
    t.parier(B, null);
    expect(t.joueur(A).argent).toBe(PAYE - 100 + 1100);
    expect(t.cagnotte()).toBe(900);
  });

  // « Ce n'est pas obligatoire ». Choix : si personne ne mise, la banque reprend ses 1 000 €. On ne mise que l'argent qu'on a.
  it('si personne ne joue, il ne se passe rien', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(B, { argent: 50 });
    arriver(t, A, 30);
    expect(() => t.parier(B, 2)).toThrow();
    t.parier(A, null);
    if (t.decident().includes(B)) t.parier(B, null);
    expect(argents(t, 2)).toEqual([PAYE, 50]);
    expect(t.auTour()).toBe(B);
  });
});

describe('Changement d’heure', () => {
  // p. 2 : « tout le monde recule d'une case et suit les instructions de celle-ci. »
  it('tout le monde recule d’une case et la joue', () => {
    const t = nouvelleTable({ joueurs: 4 });
    t.poser(B, { jour: 9 }); // recule sur la caisse électorale
    t.poser(C, { jour: 16 }); // recule sur le bricolage
    t.poser(3, { jour: 22 }); // recule sur dimanche
    arriver(t, A, 26);
    expect(t.joueur(A).jour).toBe(25);
    expect(t.decident()).toEqual([A]);
    t.refuser(A);
    expect([B, C, 3].map((j) => t.joueur(j).jour)).toEqual([8, 15, 21]);
    expect(t.cagnotte()).toBe(4 * 150 + 150);
    expect(argents(t, 4)).toEqual([PAYE - 150, PAYE - 150, PAYE - 300, PAYE - 150]);
    expect(t.auTour()).toBe(B);
  });

  // p. 2 : « Tout joueur ayant la chance de se retrouver sur la case DÉPART après le changement d'heure va directement au 31 et
  // touche 1500€ de la banque ! »
  // Choix : cela vaut pour qui recule du 1er, et pour qui était déjà sur Départ, d'où l'on ne recule pas. C'est une chance : il
  // touche une paye de plus, sans refaire ses comptes ni perdre son mois, puis repart de Départ. La notice de 1996, dont cette phrase
  // descend, le dit mieux : il « retourne au mercredi 31 et encaisse de nouveau » sa paye.
  it('qui se retrouve sur Départ touche 1 500 € de plus', () => {
    const t = nouvelleTable({ joueurs: 3 });
    t.poser(B, { jour: 1, mois: 2, epargne: 1000, prets: [1], main: ['facture'] });
    t.poser(C, { jour: 0 });
    arriver(t, A, 26);
    t.refuser(A);
    expect(t.joueur(B)).toMatchObject({ argent: 2 * PAYE, epargne: 1000, prets: [1], jour: 0, mois: 2, fini: false });
    expect(t.joueur(B).main).toHaveLength(1);
    expect(t.joueur(C)).toMatchObject({ argent: 2 * PAYE, jour: 0, mois: 1 });
  });

  // p. 2 : « Si reculer d'une case vous ramène à la case "Changement d'heure", revenez alors à la case Acquisition du 25. »
  it('du 27, on revient au 25', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(B, { jour: 27 });
    arriver(t, A, 26);
    t.refuser(A);
    expect(t.joueur(B).jour).toBe(25);
    expect(t.decident()).toEqual([B]);
    t.refuser(B);
    expect(t.auTour()).toBe(B);
  });
});

describe('Épargne', () => {
  const table = (pose: Pose = {}) => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 5, ...pose });
    t.tourDe(A);
    return t;
  };

  // p. 4 : « Épargnez de l'argent durant toute la partie en le plaçant dans votre livret d'épargne. »
  // Choix : à son tour, comme tout le reste.
  it('on y met de l’argent à son tour', () => {
    const t = table();
    t.epargner(A, 500);
    expect(t.joueur(A)).toMatchObject({ argent: PAYE - 500, epargne: 500 });
    expect(() => t.epargner(A, PAYE)).toThrow();
    expect(() => t.epargner(B, 100)).toThrow();
  });

  // p. 4 : « À la fin du mois, vous percevrez des intérêts sur vos économies (selon le barème figurant au dos du livret). Par
  // exemple, si vous avez économisé 200€, vous recevrez 50€ d'intérêts. »
  // Le barème se lit au dos du livret de 2014, qui garde cet exemple : 50 € de 100 à 499, puis 50 € de plus tous les 500 €,
  // jusqu'à 950 € pour 9 000 à 9 499. Choix : la même suite au-delà, et rien en dessous de 100 €.
  it('rapporte selon le barème du livret', () => {
    for (const [epargne, interets] of [
      [0, 0],
      [99, 0],
      [100, 50],
      [200, 50],
      [499, 50],
      [500, 100],
      [999, 100],
      [1000, 150],
      [4750, 500],
      [9499, 950],
      [10_000, 1050],
    ] as const) {
      const t = nouvelleTable({ joueurs: 2 });
      arriver(t, A, 31, { epargne });
      const j = t.joueur(A);
      expect(j.argent + j.epargne, `${epargne} €`).toBe(2 * PAYE + epargne + interets);
    }
  });

  // p. 4 : « les intérêts ne seront payés que sur les sommes placées dans le livret d'épargne avant le 23 du mois (avant la case
  // 23). Une fois la case 23 passée, vous ne pouvez plus placer d'économies pour le mois en cours. »
  it('sur la case 23, l’argent versé ne rapporte rien ce mois-ci ; après, on ne verse plus', () => {
    const t = table({ jour: 23, epargne: 1000 });
    t.epargner(A, 1000);
    t.poser(A, { argent: 0 });
    arriver(t, A, 31);
    expect(t.joueur(A).argent + t.joueur(A).epargne).toBe(PAYE + 2000 + 150);
    // Le mois suivant, tout compte.
    t.finirLeMois(A);
    arriver(t, A, 31, { argent: 0 });
    expect(t.joueur(A).argent + t.joueur(A).epargne).toBe(PAYE + 2000 + 250);
    for (const jour of [24, 30]) expect(() => table({ jour }).epargner(A, 100)).toThrow();
  });

  // Même phrase : le 31 est encore « le mois en cours », et la liste du Jour de Paye (p. 2) ne propose pas d'épargner.
  it('le 31 non plus, on ne verse rien', () => {
    const t = nouvelleTable({ joueurs: 2 });
    arriver(t, A, 31);
    expect(() => t.epargner(A, 100)).toThrow();
    t.finirLeMois(A);
    t.tourDe(A);
    t.epargner(A, 100);
    expect(t.joueur(A).epargne).toBe(100);
  });

  // p. 4 : « Vous pouvez retirer de l'argent […] à n'importe quel moment du jeu, mais il faut alors payer des frais de 150€ à la
  // banque, quel que soit le montant retiré. »
  // Choix : les frais peuvent se prendre sur l'argent retiré, mais il faut de quoi les payer.
  it('chaque retrait coûte 150 €, le 31 aussi', () => {
    for (const montant of [200, 1000]) {
      const t = table({ epargne: 1000 });
      t.retirer(A, montant);
      expect(t.joueur(A)).toMatchObject({ argent: PAYE + montant - FRAIS, epargne: 1000 - montant });
    }
    expect(() => table({ epargne: 1000 }).retirer(A, 1100)).toThrow();
    expect(() => table({ argent: 0, epargne: 1000 }).retirer(A, 100)).toThrow();
    const t = nouvelleTable({ joueurs: 2 });
    arriver(t, A, 31, { epargne: 1000 });
    const avant = t.joueur(A);
    t.retirer(A, 500);
    expect(t.joueur(A)).toMatchObject({ argent: avant.argent + 500 - FRAIS, epargne: avant.epargne - 500 });
  });
});

describe('Prêts', () => {
  const table = (pose: Pose = {}) => {
    const t = nouvelleTable({ joueurs: 2, mois: 6 });
    t.poser(A, { jour: 5, ...pose });
    t.tourDe(A);
    return t;
  };

  // p. 4 : « Les prêts sont accordés par paliers de 1500€. Le banquier vous donnera l'argent et une carte PRÊT pour chaque tranche »
  it('un prêt vaut 1 500 € et une carte', () => {
    const t = table();
    t.emprunter(A);
    t.emprunter(A);
    expect(t.joueur(A)).toMatchObject({ argent: PAYE + 2 * PRET, prets: [1, 1] });
    expect(t.pretsEnBanque()).toBe(14);
  });

  // La notice de 2002 ne pose aucune condition : avoir une épargne n'empêche pas d'emprunter (1996 l'interdisait).
  it('se demande même quand on a de l’épargne', () => {
    const t = table({ epargne: 5000 });
    t.emprunter(A);
    expect(t.joueur(A)).toMatchObject({ prets: [1], epargne: 5000 });
  });

  // p. 1 : « 16 cartes PRÊT ». Choix : la banque n'en a pas d'autre. Sans cette limite, on emprunterait sans fin pour toucher les
  // intérêts du livret, puisque le premier mois d'un prêt ne coûte rien.
  it('la banque n’a que seize prêts', () => {
    expect(() => table({ prets: Array<number>(16).fill(1) }).emprunter(A)).toThrow();
  });

  // p. 4 : « Avant de commencer les remboursements, il faut d'abord payer à la banque 10% d'intérêts, calculés sur le solde
  // encore dû. » Et : « vous n'êtes pas obligé de rembourser quoi que ce soit, même les intérêts, dans le mois au cours duquel
  // vous avez obtenu votre prêt. »
  // Choix : ce premier mois, on ne paye donc rien si on ne rembourse rien, et rien n'est reporté.
  it('coûte 10 % par mois, mais rien le mois où on l’obtient si on le garde', () => {
    for (const [mois, prets, interets] of [
      [1, [1, 1], 0],
      [2, [1, 1], 2 * INTERET_PRET],
      [2, [1, 2], INTERET_PRET],
    ] as const) {
      const t = table();
      arriver(t, A, 31, { mois, prets: [...prets] });
      expect(t.joueur(A)).toMatchObject({ argent: 2 * PAYE - interets, prets });
    }
  });

  // Mêmes phrases : « Avant de commencer les remboursements, il faut d'abord payer à la banque 10% d'intérêts ». Qui rend un prêt le
  // mois même en paye donc les intérêts.
  it('rendu le mois même, coûte quand même ses intérêts', () => {
    const t = table();
    arriver(t, A, 31, { mois: 2, argent: 5000, prets: [1, 2, 2] });
    const { argent } = t.joueur(A);
    expect(argent).toBe(5000 + PAYE - INTERET_PRET);
    t.rembourser(A, 1); // le plus ancien : ses intérêts sont déjà payés
    expect(t.joueur(A)).toMatchObject({ argent: argent - PRET, prets: [2, 2] });
    t.rembourser(A, 1);
    expect(t.joueur(A)).toMatchObject({ argent: argent - 2 * PRET - INTERET_PRET, prets: [2] });
  });

  // p. 4 : « Vous pouvez alors décider de rembourser vos emprunts en totalité, de faire un remboursement partiel ou de reporter
  // le remboursement à plus tard. Si vous ne remboursez qu'une partie de ce que vous devez, il faut le faire par tranche de
  // 1500€. »
  it('se remboursent le jour de paye, en tout, en partie ou pas du tout', () => {
    const t = table({ argent: 5000, prets: [1, 1, 1] });
    expect(() => t.rembourser(A, 1)).toThrow(); // p. 4 : « Quand vous arrivez sur la case Jour de Paye »
    arriver(t, A, 31, { mois: 2 });
    const { argent } = t.joueur(A);
    t.rembourser(A, 2);
    expect(t.joueur(A)).toMatchObject({ argent: argent - 2 * PRET, prets: [1] });
    expect(() => t.rembourser(A, 2)).toThrow();
    // « Rendez les cartes à la banque au fur et à mesure de vos remboursements. »
    expect(t.pretsEnBanque()).toBe(15);
    t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ prets: [1], mois: 3 });
    const tout = table();
    arriver(tout, A, 31, { mois: 2, argent: 5000, prets: [1, 1] });
    tout.rembourser(A, 2);
    expect(tout.joueur(A).prets).toEqual([]);
  });

  // Même phrase : « reporter le remboursement à plus tard », sans limite.
  it('n’ont pas d’échéance', () => {
    const t = table();
    arriver(t, A, 31, { mois: 5, prets: [1] });
    t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ prets: [1], mois: 6 });
  });
});

describe('Jour de Paye', () => {
  // p. 2 : « STOP ! vous devez vous arrêter ici, même si le nombre de votre lancer de dé devait vous amener plus loin »
  it('arrête tout le monde, même avec trop de points', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 28 });
    t.tourDe(A);
    t.des(5);
    t.lancer(A);
    expect(t.joueur(A)).toMatchObject({ jour: 31, argent: 2 * PAYE });
  });

  // p. 2 : « Procédez alors dans l'ordre suivant » : salaire, intérêts de l'épargne, intérêts des prêts, remboursements, puis
  // seulement les factures.
  it('on peut rembourser un prêt avant de régler ses factures', () => {
    const t = nouvelleTable({ joueurs: 2 });
    arriver(t, A, 31, { argent: 150, mois: 2, epargne: 1000, prets: [1], main: ['facture'] });
    const facture = somme(t.joueur(A).main);
    expect(t.joueur(A)).toMatchObject({ argent: 150 + PAYE + 150 - INTERET_PRET, prets: [1] });
    expect(t.joueur(A).main).toHaveLength(1);
    t.rembourser(A, 1);
    // Il ne reste que 150 € : la facture attend qu'il trouve l'argent.
    expect(facture).toBeGreaterThan(150);
    t.emprunter(A);
    t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ argent: 150 + PRET - facture, prets: [2], main: [], mois: 3 });
  });

  // p. 2 : « Si vous n'avez pas assez d'argent, demandez un prêt ou un supplément de prêt. »
  it('des factures trop lourdes se payent avec un prêt', () => {
    const t = nouvelleTable({ joueurs: 2 });
    arriver(t, A, 31, { argent: 0, main: Array<Sorte>(10).fill('facture') });
    const factures = somme(t.joueur(A).main);
    expect(factures).toBeGreaterThan(PAYE);
    t.finirLeMois(A);
    expect(t.decident()).toEqual([A]);
    expect(t.joueur(A)).toMatchObject({ jour: 31, mois: 1 });
    let prets = 0;
    while (t.decident().includes(A)) {
      t.emprunter(A);
      prets++;
    }
    expect(t.joueur(A)).toMatchObject({ argent: PAYE + prets * PRET - factures, main: [], mois: 2, jour: 0 });
  });

  // p. 2 : « Posez toutes vos cartes COURRIER (y compris celles qui n'ont rien à voir avec les factures) sur le talon. »
  // Choix : sauf l'assurance qu'on a payée (p. 3 : « gardez la carte ») et « Besoin d'argent ? » (p. 3 : « à n'importe quel moment
  // de la partie »). Les acquisitions ne sont pas du courrier.
  it('on rend son courrier, on garde ses acquisitions, assurances et « Besoin d’argent ? »', () => {
    const t = nouvelleTable({ joueurs: 2 });
    arriver(t, A, 31, { argent: 5000, main: ['lettre', 'facture', 'assurance-auto', 'besoin', 'acquisition'] });
    t.finirLeMois(A);
    expect(t.joueur(A).main.map((c) => c.sorte)).toEqual(['assurance-auto', 'besoin', 'acquisition']);
  });

  // p. 2 : « Ramenez votre pion à la case DÉPART. Quand ce sera à nouveau votre tour de jouer, repartez pour un autre mois. »
  it('ramène au Départ, un mois plus loin', () => {
    const t = nouvelleTable({ joueurs: 2 });
    arriver(t, A, 31);
    t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ jour: 0, mois: 2, fini: false });
    expect(t.auTour()).toBe(B);
  });
});

describe('Trop de dettes, le 31', () => {
  /** Deux prêts à 1 500 €, et pas de quoi les rendre. */
  const endetter = (main: Sorte[], pose: Pose = {}) => {
    const t = nouvelleTable({ joueurs: 3, mois: 6 });
    for (const j of [B, C]) t.poser(j, { argent: 9000 });
    arriver(t, A, 31, { mois: 2, argent: 0, prets: [2, 2], main, ...pose });
    return t;
  };

  // p. 4 : « Si un joueur ne parvient pas à rembourser toutes ses dettes au 31 du mois, il peut mettre en vente aux enchères ses
  // cartes Acquisition et Assurance. Les cartes iront au plus offrant. »
  it('on peut mettre ses cartes aux enchères, au plus offrant', () => {
    const t = endetter(['acquisition', 'assurance-auto', 'besoin']);
    const carte = t.joueur(A).main.find((c) => c.sorte === 'acquisition')!;
    const rang = t.joueur(A).main.findIndex((c) => c.sorte === 'acquisition');
    // « Ses cartes Acquisition et Assurance » : pas les autres.
    const besoin = t.joueur(A).main.findIndex((c) => c.sorte === 'besoin');
    expect(() => t.mettreAuxEncheres(A, besoin)).toThrow();
    t.mettreAuxEncheres(A, rang);
    t.encherir(B, 1000);
    expect(() => t.encherir(C, 900)).toThrow();
    expect(() => t.encherir(C, 20_000)).toThrow();
    t.encherir(C, 1500);
    t.conclureEnchere();
    expect(t.joueur(B)).toMatchObject({ argent: 9000, main: [] });
    expect(t.joueur(C)).toMatchObject({ argent: 7500, main: [carte] });
    expect(t.joueur(A).argent).toBe(PAYE + 1500);
  });

  // p. 4 : « Si personne n'en veut, le joueur peut les vendre à la banque, mais il ne touchera alors que la moitié de leur prix
  // d'achat. » Pour une assurance, le prix payé est la prime.
  it('sinon la banque les reprend à moitié prix', () => {
    for (const sorte of ['acquisition', 'assurance-maladie'] as const) {
      const t = endetter([sorte]);
      const carte = t.joueur(A).main[0]!;
      t.mettreAuxEncheres(A, 0);
      t.conclureEnchere();
      expect(t.joueur(A)).toMatchObject({ argent: PAYE + Math.floor((carte.achat ?? carte.montant)! / 2), main: [] });
    }
  });

  // Même phrase : « un joueur [qui] ne parvient pas à rembourser toutes ses dettes », « au 31 du mois ». Choix : ses dettes sont
  // ses prêts et ses factures. Les autres n'ont pas ce recours.
  it('ce recours n’est pas pour qui peut tout payer, ni pour un autre jour', () => {
    const riche = endetter(['acquisition'], { argent: 9000 });
    expect(() => riche.mettreAuxEncheres(A, 0)).toThrow();
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(A, { jour: 12, argent: 0, prets: [1], main: ['acquisition'] });
    t.tourDe(A);
    expect(() => t.mettreAuxEncheres(A, 0)).toThrow();
  });

  // p. 4 : « il peut » : ce n'est pas une obligation, et la notice n'élimine personne (« Et ceux qui gèrent mal leur argent ? »).
  it('on peut garder ses cartes et ses dettes, et continuer', () => {
    const t = endetter(['acquisition']);
    t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ mois: 3, prets: [2, 2], fini: false });
    expect(t.joueur(A).main).toHaveLength(1);
  });

  // La notice ne dit pas quoi faire quand la banque n'a plus de cartes de prêt. Choix : ce qui manque reste dû, et se paye le 31
  // suivant. Personne n'est éliminé.
  it('sans plus aucun prêt en banque, la facture attend le mois suivant', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 6 });
    t.poser(B, { prets: Array<number>(16).fill(1) });
    arriver(t, A, 31, { argent: 0, main: Array<Sorte>(10).fill('facture') });
    const factures = somme(t.joueur(A).main);
    t.finirLeMois(A);
    expect(t.joueur(A)).toMatchObject({ argent: 0, mois: 2, main: [] });
    expect(t.capital(A)).toBe(PAYE - factures);
    arriver(t, A, 31, { argent: 9000 });
    t.finirLeMois(A);
    expect(t.joueur(A).argent).toBe(9000 + PAYE - (factures - PAYE));
  });
});

describe('Les cartes utilisées', () => {
  // p. 3 : « Une fois toutes les cartes d'une pile épuisées, mélangez les cartes du talon et servez-vous en pour faire de
  // nouvelles pioches. »
  it('reviennent quand la pile est épuisée', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 12 });
    let factures = 0;
    for (let mois = 1; mois < 12; mois++) {
      for (const jour of [3, 16]) {
        const avant = t.joueur(A).main.length;
        arriver(t, A, jour, { argent: 50_000 });
        while (t.decident().includes(A)) t.assurer(A, false);
        // Les 50 premières lettres sont passées au neuvième mois.
        if (mois > 9) factures += t.joueur(A).main.slice(avant).filter((c) => c.montant !== undefined).length;
      }
      arriver(t, A, 4);
      t.refuser(A);
      arriver(t, A, 17);
      t.refuser(A);
      arriver(t, A, 25);
      t.refuser(A);
      arriver(t, A, 31);
      t.finirLeMois(A);
    }
    expect(factures).toBeGreaterThan(0);
    expect(t.paquet('courrier')).toHaveLength(50);
    expect(t.paquet('acquisition')).toHaveLength(23);
  });

  // Même phrase, pour les Événements.
  it('les événements reviennent aussi', () => {
    const t = nouvelleTable({ joueurs: 2 });
    for (let k = 0; k < 30; k++) arriver(t, A, 13, { argent: 50_000 });
    expect(t.evenements()).toHaveLength(23);
  });

  // Choix : si toutes les acquisitions sont en main, la case ne propose rien.
  it('si toutes les acquisitions sont en main, la case ne propose rien', () => {
    const t = nouvelleTable({ joueurs: 2 });
    t.poser(B, { main: Array<Sorte>(23).fill('acquisition') });
    arriver(t, A, 4);
    expect(t.decident()).toEqual([]);
    expect(t.auTour()).toBe(B);
  });
});

describe('Le vainqueur', () => {
  const boucler = (t: Table, j: number, pose: Pose = {}) => {
    arriver(t, j, 31, pose);
    if (!t.joueur(j).fini) t.finirLeMois(j);
  };

  // p. 2 : « arrêtez de jouer et attendez que tous les autres joueurs aient terminé. »
  it('la partie attend que tous aient terminé', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 1 });
    boucler(t, A);
    expect(t.joueur(A).fini).toBe(true);
    for (let i = 0; i < 4; i++) {
      expect(t.auTour()).toBe(B);
      arriver(t, B, 7);
    }
    expect(t.finie()).toBe(false);
    boucler(t, B);
    expect(t.finie()).toBe(true);
  });

  // p. 2 : « Pendant cette attente, vous avez quand même le droit de jouer à la Loterie mais aussi l'obligation de payer si
  // quelqu'un arrive sur la case "Bon anniversaire". »
  it('qui a fini joue encore à la loterie et paye encore l’anniversaire', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 1 });
    boucler(t, A);
    const avant = t.joueur(A).argent;
    arriver(t, B, 10);
    expect(t.joueur(A).argent).toBe(avant - 150);
    arriver(t, B, 30, {}, 4);
    t.parier(A, 4);
    t.parier(B, null);
    expect(t.joueur(A).argent).toBe(avant - 150 - 100 + 1100);
  });

  // Même phrase. Choix : la caisse électorale (« tout le monde doit payer ») et la commission (« tous les joueurs lancent le dé »)
  // le concernent aussi ; pas le changement d'heure, puisqu'il a « arrêté de jouer ».
  it('qui a fini verse à la caisse et lance pour la commission, mais ne recule plus', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 1 });
    boucler(t, A);
    const avant = t.joueur(A).argent;
    arriver(t, B, 8);
    expect(t.joueur(A).argent).toBe(avant - 150);
    arriver(t, B, 9, { main: ['acquisition'] }, 2, 5);
    const { commission } = t.joueur(B).main[0]!;
    t.vendre(B, 0);
    expect(t.joueur(A).argent).toBe(avant - 150 + commission!);
    arriver(t, B, 26);
    t.refuser(B);
    expect(t.joueur(A)).toMatchObject({ jour: 31, fini: true });
  });

  // p. 4 : « chacun d'entre eux calcule la somme totale dont il dispose […]. Ensuite, il faut soustraire de ce total le montant
  // des prêts non remboursés. » 2014 précise : « et additionner l'argent dans le livret d'épargne ».
  it('le capital compte l’argent et l’épargne, moins les prêts', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 1 });
    boucler(t, A, { argent: 5000, epargne: 1000, prets: [1], main: ['facture'] });
    const { argent, epargne } = t.joueur(A);
    expect(t.capital(A)).toBe(argent + epargne - PRET);
  });

  // p. 2 : « À la fin du dernier mois de jeu, mettez au talon toutes les cartes Acquisition que vous détenez encore. »
  it('les acquisitions gardées sont perdues', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 1 });
    boucler(t, A, { main: ['acquisition', 'acquisition'] });
    expect(t.capital(A)).toBe(2 * PAYE);
    expect(t.joueur(A).main).toEqual([]);
  });

  // p. 4 : « Le joueur dont le capital est le plus élevé est le vainqueur de la partie. »
  it('le plus riche gagne, même s’il a fini le dernier', () => {
    const t = nouvelleTable({ joueurs: 3, mois: 1 });
    boucler(t, A, { argent: 1000 });
    boucler(t, B, { argent: 500 });
    boucler(t, C, { argent: 3000 });
    expect(t.classement()).toEqual([C, A, B]);
  });

  // p. 4 : « Si tous les joueurs terminent la partie endettés […] c'est le joueur ayant le moins de dettes qui gagne. »
  it('si tout le monde est endetté, le moins endetté gagne', () => {
    const t = nouvelleTable({ joueurs: 2, mois: 1 });
    boucler(t, A, { argent: 0, prets: [1, 1, 1] });
    boucler(t, B, { argent: 0, prets: [1, 1] });
    expect(t.capital(B)).toBeLessThan(0);
    expect(t.classement()).toEqual([B, A]);
  });
});
