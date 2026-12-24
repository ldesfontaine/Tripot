import { describe, expect, it } from "vitest";
import { TILES } from "../board.js";
import { CARDS } from "../cards.js";
import { MonoFlopSettingsSchema } from "../settings.js";
import { Table, offer } from "./table.js";

/*
 * Les règles officielles du Monopoly, une par test. Écrites depuis les notices, avant d'adapter le jeu.
 *
 *   [A] règle d'origine en francs, modèle déposé en 1936, rééditée par Megableu (© 1935, 2025)
 *       https://www.megableu.com/regles-jeu/monopoly-regles-fr.pdf
 *   [B] Hasbro, 2001, en euros : https://www.ludism.fr/regles_files/fr/upload/monopoly_-_HASBRO_2001.pdf
 *   [C] Hasbro, Monopoly classique C1009, notice de 2022 (lien dans docs/etudes/regles-monoflop.md)
 *   « p. » est la page du PDF.
 *
 * Montants : 150 000 F en 1936, 1 500 € ensuite, 15 000 F chez nous. Un montant en euros est multiplié par dix.
 * Noms : prison = Camp Est, « Allez en prison » = Gendarmerie Nationale, Départ = Aéroport Tontouta, Parc gratuit = Place des
 * Cocotiers. Deux terrains forment le groupe « Les Baies », comme les Champs-Élysées et la Rue de la Paix.
 *
 * Quand les éditions se contredisent :
 *   - loyer doublé malgré une hypothèque dans le groupe, échanges à tout moment, bien hypothéqué échangeable, hôtel vendu seul :
 *     on suit [C], la plus récente ; [A] ou [B] disaient non.
 *   - mise à prix des enchères : libre, comme [A] et [B], choix du propriétaire du projet ; [C] part de 10 €.
 *   - dernière maison comme dernier hôtel aux enchères, en partant du prix du titre : [A] et [B] ; [C] ne parle que de l'hôtel.
 *
 * Absents exprès, choix du propriétaire du projet : gares et compagnies (nos tribus), prix d'achat, montants des impôts, textes des cartes.
 * Variantes des notices non reprises : deux titres distribués au départ, partie rapide à trois maisons.
 */

const START = 15_000;
const SALARY = 2_000;
const FINE = 500;
const BAIES = ["Anse Vata", "Baie des Citrons"];
const VKP = ["Pouembout", "Koné", "Voh"];
const BROUSSE = ["Tomo", "Boulouparis", "Poya Sud", "Poya Nord"];
const LAGON = ["Îlot Canard", "Îlot Maître", "Îlot Amédée", "Port Ouenghi"];
const ILES = ["Ouvéa", "Lifou", "Maré"];
/** La seconde case « Événement de la vie » : de là, Yaté et le Camp Est sont derrière Départ. */
const LATE_CARD = TILES.map((x) => x.name).lastIndexOf("Événement de la vie");
const price = (name: string) => TILES[Table.i(name)]!.price!;

describe("préparation", () => {
  // [A] p. 1 « Chacun reçoit aussi Fr. 150.000. » ; [B] p. 2 « Le banquier donne à chaque joueur E 1500 » ; [C] p. 2 « Total = 1 500 ».
  it("chacun reçoit l'équivalent de 1 500 €", () => {
    const t = new Table(4);
    for (const p of t.s.players) expect(p.cash).toBe(START);
  });

  // [A] p. 1 « De 2 à 6 joueurs » ; [C] p. 1 « 2-6 ».
  it("on joue de deux à six", () => {
    expect(MonoFlopSettingsSchema.safeParse({ maxPlayers: 6 }).success).toBe(true);
    expect(MonoFlopSettingsSchema.safeParse({ maxPlayers: 7 }).success).toBe(false);
    expect(MonoFlopSettingsSchema.safeParse({ maxPlayers: 1 }).success).toBe(false);
  });
});

describe("Départ", () => {
  // [B] p. 2 « Chaque fois que vous passez par ou vous vous arrêtez sur la case départ, vous recevez E 200 de la banque. »
  it("passer rapporte 200 €", () => {
    const t = new Table();
    t.p("a").pos = TILES.length - 1;
    t.play("a", { k: "roll" }, 1, 2);
    expect(t.cash("a")).toBe(START + SALARY);
  });

  // [C] p. 2 « À chaque fois que vous vous arrêtez ou que vous passez par la case DÉPART, recevez 200 de la banque. »
  it("s'y arrêter rapporte 200 €, une seule fois", () => {
    const t = new Table().land("a", "Aéroport Tontouta");
    expect(t.cash("a")).toBe(START + SALARY);
  });

  // [A] p. 2 « que ce soit en jetant les dés ou en tirant une carte » ; [B] p. 2 « Si vous passez par la case départ, recevez E 200. »
  it("une carte qui fait passer par Départ rapporte aussi 200 €", () => {
    const t = new Table();
    t.stack("event", "Balade dans le Sud");
    t.land("a", "Événement de la vie", 1, 2);
    const first = t.cash("a");
    expect(t.at("a")).toBe("Yaté");
    const u = new Table();
    u.stack("event", "Balade dans le Sud");
    u.p("a").pos = LATE_CARD - 3;
    u.play("a", { k: "roll" }, 1, 2);
    expect(u.at("a")).toBe("Yaté");
    expect(u.cash("a") - first).toBe(SALARY);
  });
});

describe("doubles", () => {
  // [B] p. 2 « Si vous faites un double, effectuez les opérations habituelles sur la case où vous vous arrêtez, puis relancez les dés. »
  it("un double fait jouer la case, puis relancer", () => {
    const t = new Table().land("a", "Voh", 2, 2);
    expect(t.stage).toBe("buy");
    t.play("a", { k: "buy" });
    expect([t.turn, t.stage]).toEqual(["a", "roll"]);
    expect(t.cash("a")).toBe(START - price("Voh"));
  });

  // [C] p. 2 « Votre tour se termine. C'est au tour du joueur situé à votre gauche. »
  it("sans double, on ne relance pas", () => {
    const t = new Table().land("a", "Camp Est", 1, 2);
    expect(t.try("a", { k: "roll" }, 1, 2)).not.toBeNull();
    t.play("a", { k: "end" });
    expect(t.turn).toBe("b");
  });

  // [C] p. 2 « Si vous faites un double 3 fois de suite, vous devez immédiatement aller en prison ! Ne terminez pas votre troisième tour. »
  it("le troisième double de suite envoie en prison, sans avancer", () => {
    const t = new Table();
    t.land("a", "Camp Est", 1, 1).land("a", "Camp Est", 2, 2);
    t.p("a").pos = TILES.length - 2;
    const before = t.cash("a");
    t.play("a", { k: "roll" }, 3, 3);
    expect(t.p("a").held).toBe(true);
    expect(t.at("a")).toBe("Camp Est");
    expect(t.cash("a")).toBe(before);
    expect(t.try("a", { k: "roll" }, 1, 2)).not.toBeNull();
  });

  // [A] p. 2 « il garde néanmoins tous les biens ou salaires qu'il a pu acquérir en faisant un double les deux premières fois ».
  it("les deux premiers doubles restent acquis", () => {
    const t = new Table().land("a", "Voh", 1, 1);
    t.play("a", { k: "buy" }).land("a", "Aéroport Tontouta", 2, 2).play("a", { k: "roll" }, 3, 3);
    expect(t.p("a").held).toBe(true);
    expect(t.owner("Voh")).toBe("a");
    expect(t.cash("a")).toBe(START - price("Voh") + SALARY);
  });

  // [A] p. 2 « trois fois de suite » : la suite s'arrête avec le tour.
  it("le compte repart à zéro au tour suivant", () => {
    const t = new Table(2);
    t.land("a", "Camp Est", 1, 1).land("a", "Camp Est", 2, 2).land("a", "Camp Est", 1, 2).play("a", { k: "end" });
    t.until("a").land("a", "Camp Est", 3, 3);
    expect(t.p("a").held).toBe(false);
  });

  // [B] p. 2 « Votre tour s'arrête quand vous êtes envoyé en prison. »
  it("un double qui mène en prison ne fait pas relancer", () => {
    const t = new Table().land("a", "Gendarmerie Nationale", 2, 2);
    expect(t.p("a").held).toBe(true);
    expect(t.stage).not.toBe("roll");
  });
});

describe("acheter, ou vendre aux enchères", () => {
  // [B] p. 2 « Si vous décidez de l'acheter, payez à la banque le prix indiqué sur la case. »
  it("un terrain libre s'achète au prix affiché", () => {
    const t = new Table().land("a", "Voh").play("a", { k: "buy" });
    expect(t.owner("Voh")).toBe("a");
    expect(t.cash("a")).toBe(START - price("Voh"));
  });

  // [A] p. 2 « Si le joueur décline l'offre d'achat, le Banquier doit immédiatement la mettre aux enchères ».
  it("refusé, il part aussitôt aux enchères", () => {
    expect(new Table().land("a", "Voh").play("a", { k: "decline" }).stage).toBe("auction");
  });

  // [B] p. 2 « Même si vous avez refusé de l'acheter au prix initial, vous pouvez participer à la vente aux enchères. »
  it("tout le monde peut enchérir, même celui qui a refusé", () => {
    const t = new Table().land("a", "Voh").play("a", { k: "decline" });
    t.play("c", { k: "bid", amount: 100 }).play("b", { k: "bid", amount: 200 }).play("a", { k: "bid", amount: 300 });
    expect(t.owner("Voh")).toBeNull();
    t.passAll("a");
    expect(t.owner("Voh")).toBe("a");
  });

  // [A] p. 2 « La mise à prix est quelconque. » ; [B] p. 2 « en commençant à n'importe quel prix fixé par un joueur désireux d'acheter ».
  it("la première mise est libre : une toute petite somme suffit", () => {
    const t = new Table().land("a", "Baie des Citrons").play("a", { k: "decline" }).play("b", { k: "bid", amount: 10 });
    t.passAll("b");
    expect(t.owner("Baie des Citrons")).toBe("b");
    expect(t.cash("b")).toBe(START - 10);
  });

  // [C] p. 2 « Le joueur avec l'offre la plus élevée paie la banque. »
  it("le plus offrant paie sa mise à la banque, les autres rien", () => {
    const t = new Table().land("a", "Voh").play("a", { k: "decline" }).play("b", { k: "bid", amount: 700 }).play("c", { k: "bid", amount: 1200 }).expire();
    expect(t.owner("Voh")).toBe("c");
    expect([t.cash("a"), t.cash("b"), t.cash("c")]).toEqual([START, START, START - 1200]);
  });

  // [C] p. 2 « Si personne ne veut enchérir […] Personne ne paie, et le titre de propriété reste à la banque. »
  it("sans offre, le titre reste à la banque", () => {
    const t = new Table().land("a", "Voh").play("a", { k: "decline" }).passAll();
    expect(t.owner("Voh")).toBeNull();
    expect(t.stage).toBe("done");
  });
});

describe("loyers", () => {
  /** Les titres du vrai jeu, du moins cher au plus cher : nu, 1 à 4 maisons, hôtel, en euros. */
  const DEEDS = [
    [2, 10, 30, 90, 160, 250], [4, 20, 60, 180, 320, 450], [6, 30, 90, 270, 400, 550], [6, 30, 90, 270, 400, 550], [8, 40, 100, 300, 450, 600],
    [10, 50, 150, 450, 625, 750], [10, 50, 150, 450, 625, 750], [12, 60, 180, 500, 700, 900], [14, 70, 200, 550, 750, 950], [14, 70, 200, 550, 750, 950],
    [16, 80, 220, 600, 800, 1000], [18, 90, 250, 700, 875, 1050], [18, 90, 250, 700, 875, 1050], [20, 100, 300, 750, 925, 1100], [22, 110, 330, 800, 975, 1150],
    [22, 110, 330, 800, 975, 1150], [24, 120, 360, 850, 1025, 1200], [26, 130, 390, 900, 1100, 1275], [26, 130, 390, 900, 1100, 1275], [28, 150, 450, 1000, 1200, 1400],
    [35, 175, 500, 1100, 1300, 1500], [50, 200, 600, 1400, 1700, 2000],
  ];

  // [B] p. 2 « Le montant du loyer est indiqué sur la carte de propriété et varie selon le nombre de bâtiments ». [C] p. 2 montre trois titres
  // (Vaugirard, Courcelles, République) ; les dix-neuf autres viennent d'une source secondaire, https://www.falstad.com/monopoly.html.
  it("les 22 terrains portent les 22 loyers du vrai jeu, du moins cher au plus cher", () => {
    const lands = TILES.filter((x) => x.kind === "land").sort((a, b) => a.price! - b.price!);
    expect(lands.map((x) => x.rents)).toEqual(DEEDS.map((d) => d.map((r) => r * 10)));
  });

  // [A] p. 2 « le propriétaire reçoit un loyer, conformément aux prix indiqués sur la carte de Titre de Propriété ».
  it("le visiteur paie le loyer au propriétaire", () => {
    const t = new Table().give("b", "Baie des Citrons").land("a", "Baie des Citrons");
    expect([t.cash("a"), t.cash("b")]).toEqual([START - 500, START + 500]);
  });

  // [B] p. 2 « Si toutes les propriétés d'un même groupe appartiennent au même joueur, le loyer est doublé pour chaque propriété de ce
  // groupe où il n'y a pas encore de construction. » ; [A] p. 2 « que les autres terrains du même groupe soient bâtis ou non ».
  it("groupe complet : loyer doublé sur un terrain nu, même si l'autre est bâti", () => {
    const t = new Table().give("b", ...BAIES).land("a", "Baie des Citrons");
    expect(t.cash("a")).toBe(START - 1000);
    const u = new Table().give("b", ...BAIES).put("Anse Vata", { houses: 1 }).land("a", "Baie des Citrons");
    expect(u.cash("a")).toBe(START - 1000);
  });

  // [B] p. 2 « Sur les terrains où des maisons et des hôtels ont été construits, le loyer à payer est indiqué sur la carte ».
  it("un terrain bâti suit son titre, sans doublement", () => {
    const t = new Table().give("b", ...BAIES).put("Baie des Citrons", { houses: 1 }).land("a", "Baie des Citrons");
    expect(t.cash("a")).toBe(START - 2000);
  });

  // [C] p. 1 « On ne peut pas recevoir de loyer sur des propriétés hypothéquées. »
  it("un terrain hypothéqué ne rapporte rien", () => {
    const t = new Table().put("Baie des Citrons", { owner: "b", mortgaged: true }).land("a", "Baie des Citrons");
    expect(t.cash("a")).toBe(START);
  });

  // [C] p. 1 « Cependant, le loyer augmenté des propriétés non hypothéquées d'un groupe de couleur peut être reçu. »
  // [A] p. 3 et [B] p. 2 disaient l'inverse : on suit la notice la plus récente.
  it("les autres terrains du groupe gardent leur loyer doublé", () => {
    const t = new Table().give("b", ...BAIES).put("Anse Vata", { owner: "b", mortgaged: true }).land("a", "Baie des Citrons");
    expect(t.cash("a")).toBe(START - 1000);
  });
});

describe("cases et cartes", () => {
  // [C] p. 2 « Remettez-la au-dessous de la pile quand vous avez terminé. »
  it("la carte tirée retourne sous le paquet", () => {
    const t = new Table();
    const c = t.stack("event", "Récolte de taros");
    t.land("a", "Événement de la vie");
    expect(t.s.decks.event.at(-1)).toBe(c);
    expect(t.s.decks.event).toHaveLength(CARDS.event.length);
  });

  // [A] p. 2 « La carte “ Sortez de Prison ” est toutefois conservée jusqu'à ce qu'elle devienne nécessaire. Après usage, elle doit être
  // retournée au paquet. » ; [B] p. 2 « vous pouvez la garder jusqu'à ce que vous décidiez de l'utiliser ».
  it("la carte de prison gardée quitte le paquet, et y revient après usage", () => {
    const t = new Table();
    const c = t.stack("event", "Le bon cousin");
    t.land("a", "Événement de la vie");
    expect(t.exitCards("a")).toBe(1);
    expect(t.s.decks.event).not.toContain(c);
    t.jail("a").until("a").play("a", { k: "exit" });
    expect(t.exitCards("a")).toBe(0);
    expect(t.s.decks.event.at(-1)).toBe(c);
  });

  // [A] p. 2 « Elle peut être vendue par un joueur à un autre, à un prix convenu entre eux. »
  it("la carte de prison se vend à un autre joueur", () => {
    const t = new Table();
    t.stack("event", "Le bon cousin");
    t.land("a", "Événement de la vie").play("a", { k: "propose", to: "b", give: offer({ exits: 1 }), get: offer({ cash: 300 }) });
    t.play("b", { k: "accept", trade: t.s.trades[0]!.id });
    expect([t.exitCards("a"), t.exitCards("b"), t.cash("a"), t.cash("b")]).toEqual([0, 1, START + 300, START - 300]);
  });

  // [C] p. 2 « Parc gratuit. Détendez-vous ! Il ne se passe rien. » ; p. 1 « Ne jamais laisser d'argent au centre du plateau de jeu ».
  it("le Parc gratuit ne donne rien et ne déplace pas", () => {
    const t = new Table(2).give("a", "Tomo").land("a", "Taxe sur le sucre").play("a", { k: "end" }).until("a");
    const before = t.cash("a");
    t.land("a", "Place des Cocotiers");
    expect([t.cash("a"), t.at("a"), t.stage]).toEqual([before, "Place des Cocotiers", "done"]);
  });
});

describe("case atteinte par une carte", () => {
  // [A] p. 2 « Lorsqu'un joueur est amené (aussi bien en jetant les dés qu'en tirant une carte) sur une propriété n'appartenant à personne, il a
  // l'option d'acheter » ; « Quand un joueur arrive sur une propriété appartenant à un autre joueur (que ce soit en jetant les dés ou en tirant une
  // carte), le propriétaire reçoit un loyer ».
  it("on y achète, ou on y paie, comme avec les dés", () => {
    const free = new Table();
    free.stack("event", "Balade dans le Sud");
    expect(free.land("a", "Événement de la vie").stage).toBe("buy");
    const taken = new Table().give("b", "Yaté");
    taken.stack("event", "Balade dans le Sud");
    taken.land("a", "Événement de la vie");
    expect([taken.at("a"), taken.cash("a"), taken.cash("b")]).toEqual(["Yaté", START - 160, START + 160]);
  });
});

describe("prison", () => {
  // [A] p. 2 « S'il arrive sur la case marquée “ Allez en Prison ” » ; [C] p. 2 « Ne recevez pas 200 pour être passé par la case DÉPART. Votre tour est ensuite terminé. »
  it("« Allez en prison » y envoie toujours, sans salaire, et finit le tour", () => {
    for (let die = 1; die <= 6; die++) {
      const t = new Table().land("a", "Gendarmerie Nationale", 1, 2, die);
      expect(t.p("a").held, `dé ${die}`).toBe(true);
      expect([t.at("a"), t.cash("a")]).toEqual(["Camp Est", START]);
      expect(t.try("a", { k: "roll" }, 1, 2)).not.toBeNull();
    }
  });

  // [A] p. 2 « S'il tire une carte “ Allez en Prison ” » ; [B] p. 2 « Vous ne passez pas par la case départ quand vous êtes envoyé en prison. »
  it("une carte peut y envoyer, sans salaire", () => {
    const t = new Table();
    t.stack("event", "Pied au plancher");
    t.p("a").pos = LATE_CARD - 3;
    t.play("a", { k: "roll" }, 1, 2);
    expect([t.p("a").held, t.cash("a")]).toEqual([true, START]);
  });

  // [B] p. 2 « Si vous n'êtes pas envoyé en prison, mais que vous vous arrêtez sur la case prison, vous êtes un simple visiteur ».
  it("s'y arrêter est une simple visite", () => {
    const t = new Table().land("a", "Camp Est");
    expect([t.p("a").held, t.cash("a")]).toEqual([false, START]);
  });

  // [A] p. 3 « il doit obligatoirement attendre son prochain tour de jouer, avant d'user des moyens pour en sortir ».
  it("on attend son prochain tour pour en sortir", () => {
    const t = new Table();
    t.p("a").vouchers.exit = 1;
    t.land("a", "Gendarmerie Nationale");
    expect(t.try("a", { k: "exit" })).not.toBeNull();
    expect(t.try("a", { k: "bail" })).not.toBeNull();
  });

  // [C] p. 2 « Payez 50 au début de votre prochain tour, puis lancez les dés et avancez normalement. »
  it("sortie 1 : payer 50 €, puis lancer et avancer", () => {
    const t = new Table().jail("a").play("a", { k: "bail" });
    expect(t.cash("a")).toBe(START - FINE);
    t.play("a", { k: "roll" }, 1, 4);
    expect([t.p("a").held, t.at("a")]).toEqual([false, "Place des Cocotiers"]);
  });

  // [C] p. 2 « Utilisez une carte Vous êtes libéré de prison ! au début de votre prochain tour […] puis lancez les dés et avancez. »
  it("sortie 2 : rendre une carte, puis lancer et avancer", () => {
    const t = new Table().jail("a");
    t.p("a").vouchers.exit = 1;
    t.play("a", { k: "exit" }).play("a", { k: "roll" }, 1, 4);
    expect([t.p("a").held, t.at("a"), t.cash("a"), t.exitCards("a")]).toEqual([false, "Place des Cocotiers", START, 0]);
  });

  // [C] p. 2 « Lancez les dés pour faire un double […] vous êtes libre ! Avancez du nombre de cases indiqué par les dés et votre tour est terminé. »
  it("sortie 3 : un double libère gratuitement, fait avancer, et ne fait pas relancer", () => {
    const t = new Table().jail("a").play("a", { k: "roll" }, 1, 1);
    expect([t.p("a").held, t.at("a"), t.cash("a")]).toEqual([false, "Koutio", START]);
    t.play("a", { k: "buy" });
    expect(t.stage).toBe("done");
  });

  // [B] p. 2 « attendre en prison pendant trois tours, en lançant les dés à chaque tour pour essayer de faire un double ».
  it("sans double, on reste, quel que soit le total", () => {
    const t = new Table(2).jail("a").play("a", { k: "roll" }, 6, 5);
    expect([t.p("a").held, t.at("a"), t.stage]).toEqual([true, "Camp Est", "done"]);
    t.play("a", { k: "end" }).until("a").play("a", { k: "roll" }, 6, 5);
    expect(t.p("a").held).toBe(true);
  });

  // [A] p. 3 « Tout de suite après avoir jeté les dés du 3° tour, il doit (s'il n'a pas fait un double) payer une amende de 5.000 et avancer
  // son pion du nombre de points obtenus par les dés. »
  it("au troisième échec, on paie 50 € et on avance de ce lancer", () => {
    const t = new Table(2).jail("a");
    for (let k = 0; k < 2; k++) t.play("a", { k: "roll" }, 1, 2).play("a", { k: "end" }).until("a");
    t.play("a", { k: "roll" }, 1, 4);
    expect([t.p("a").held, t.at("a"), t.cash("a")]).toEqual([false, "Place des Cocotiers", START - FINE]);
  });

  // [A] p. 3, même règle, et [C] p. 1 « Essayez de récupérer des fonds » : on hypothèque d'abord, on avance ensuite.
  it("au troisième échec sans argent, on trouve la somme avant d'avancer", () => {
    const t = new Table(2).jail("a").give("a", "Koné");
    for (let k = 0; k < 2; k++) t.play("a", { k: "roll" }, 1, 2).play("a", { k: "end" }).until("a");
    t.cash("a", 0);
    t.play("a", { k: "roll" }, 1, 4);
    expect([t.stage, t.at("a")]).toEqual(["debt", "Camp Est"]);
    t.play("a", { k: "pledge", tile: Table.i("Koné") }).play("a", { k: "pay" });
    expect([t.p("a").held, t.at("a"), t.cash("a")]).toEqual([false, "Place des Cocotiers", 850 - FINE]);
  });

  // [C] p. 2 « Vous pouvez encore recevoir vos loyers, participer aux enchères, acheter des maisons et des hôtels, hypothéquer et échanger ».
  it("en prison, on touche ses loyers, on enchérit, on bâtit, on hypothèque et on échange", () => {
    const t = new Table().give("b", ...BAIES, "Koné").jail("b").land("a", "Baie des Citrons");
    expect(t.cash("b")).toBe(START + 1000);
    t.play("b", { k: "build", tile: Table.i("Anse Vata") }).play("b", { k: "pledge", tile: Table.i("Koné") });
    t.play("b", { k: "propose", to: "a", give: offer({ tiles: ["Koné"] }), get: offer({ cash: 900 }) }).play("a", { k: "accept", trade: t.s.trades[0]!.id });
    expect(t.owner("Koné")).toBe("a");
    t.play("a", { k: "end" }).until("c").land("c", "Tomo").play("c", { k: "decline" }).play("b", { k: "bid", amount: 50 });
  });
});

describe("maisons et hôtels", () => {
  // [A] p. 3 « Chaque joueur ne peut construire que sur les terrains dont il possède le groupe de couleur complet. »
  it("il faut le groupe complet", () => {
    const t = new Table().give("a", "Anse Vata");
    expect(t.try("a", { k: "build", tile: Table.i("Anse Vata") })).not.toBeNull();
    t.give("a", "Baie des Citrons").play("a", { k: "build", tile: Table.i("Anse Vata") });
    expect(t.houses("Anse Vata")).toBe(1);
  });

  // [C] p. 1 « Payez à la banque le prix indiqué sur le titre de propriété » ; p. 2, titres : maisons « 50 chacune », hôtel « 50 (plus 4 maisons) ».
  it("chaque maison, puis l'hôtel, coûte le même prix dans tout le groupe", () => {
    for (const [group, cost] of [[BROUSSE, 500], [VKP, 1000], [ILES, 1000], [["Yaté", "Goro", "Prony"], 1500], [["Dumbéa sur Mer", "Koutio", "Auteuil"], 1500], [LAGON, 2000], [BAIES, 2000]] as const) {
      const t = new Table().give("a", ...group);
      for (let n = 0; n < 5; n++)
        for (const name of group) {
          t.cash("a", 5000);
          t.play("a", { k: "build", tile: Table.i(name) });
          expect(t.cash("a"), `${name}, étage ${n + 1}`).toBe(5000 - cost);
        }
      for (const name of group) expect(t.hotel(name)).toBe(true);
    }
  });

  // [C] p. 1 « Vous ne pouvez pas construire une deuxième maison sur une rue si vous n'en avez pas construit une sur chaque rue du groupe. »
  it("on construit uniformément", () => {
    const t = new Table().give("a", ...BAIES).play("a", { k: "build", tile: Table.i("Anse Vata") });
    expect(t.try("a", { k: "build", tile: Table.i("Anse Vata") })).not.toBeNull();
    t.play("a", { k: "build", tile: Table.i("Baie des Citrons") }).play("a", { k: "build", tile: Table.i("Anse Vata") });
    expect([t.houses("Anse Vata"), t.houses("Baie des Citrons")]).toEqual([2, 1]);
  });

  // [C] p. 1 « Dès que vous avez un groupe de couleur, vous pouvez commencer à acheter des maisons (vous n'êtes pas forcé d'attendre votre tour). »
  it("on construit aussi pendant le tour d'un autre", () => {
    const t = new Table().give("b", ...BAIES);
    expect(t.turn).toBe("a");
    t.play("b", { k: "build", tile: Table.i("Anse Vata") });
    expect(t.houses("Anse Vata")).toBe(1);
  });

  // [B] p. 2 « Aucune maison ne peut être construite sur une propriété si une des propriétés du groupe est hypothéquée. »
  it("une hypothèque dans le groupe bloque les chantiers", () => {
    const t = new Table().give("a", ...BAIES).put("Anse Vata", { owner: "a", mortgaged: true });
    expect(t.try("a", { k: "build", tile: Table.i("Baie des Citrons") })).not.toBeNull();
    // [B] p. 1 « Quand il n'y a plus d'hypothèque sur aucun des terrains d'un groupe, le propriétaire peut recommencer à construire ».
    t.play("a", { k: "redeem", tile: Table.i("Anse Vata") }).play("a", { k: "build", tile: Table.i("Baie des Citrons") });
  });

  // [C] p. 1 « Une fois que vous avez 4 maisons sur toutes les rues d'un groupe de couleur, vous pouvez payer pour les transformer en hôtel. »
  it("l'hôtel demande quatre maisons sur chaque terrain du groupe, et rend ses quatre maisons", () => {
    const t = new Table().give("a", ...BAIES).put("Anse Vata", { houses: 4 }).put("Baie des Citrons", { houses: 3 });
    expect(t.try("a", { k: "build", tile: Table.i("Anse Vata") })).not.toBeNull();
    t.play("a", { k: "build", tile: Table.i("Baie des Citrons") });
    expect(t.built).toEqual({ houses: 8, hotels: 0 });
    t.play("a", { k: "build", tile: Table.i("Anse Vata") });
    expect(t.hotel("Anse Vata")).toBe(true);
    expect(t.built).toEqual({ houses: 4, hotels: 1 });
  });

  // [A] p. 3 « Un seul hôtel peut être construit sur chaque terrain. » ; [C] p. 1 « Vous ne pouvez pas y ajouter de maisons. »
  it("rien ne se construit après l'hôtel", () => {
    const t = new Table().give("a", ...BAIES).put("Anse Vata", { hotel: true }).put("Baie des Citrons", { hotel: true });
    expect(t.try("a", { k: "build", tile: Table.i("Anse Vata") })).not.toBeNull();
  });
});

describe("pénurie", () => {
  /** Trente et une maisons posées chez c, qui n'a plus un sou ; a et b ont chacun un groupe prêt à bâtir. */
  const lastHouse = () => {
    const t = new Table().give("c", ...BROUSSE, ...LAGON).give("a", ...BAIES).give("b", ...VKP);
    for (const n of [...BROUSSE, ...LAGON]) t.put(n, { houses: 4 });
    t.put("Port Ouenghi", { houses: 3 });
    t.cash("c", 0);
    expect(t.built).toEqual({ houses: 31, hotels: 0 });
    return t;
  };

  // [B] p. 1 « S'il ne reste plus de maisons à vendre, vous devez attendre que les autres joueurs en retournent à la banque ». Contenu, [A] p. 1,
  // [B] p. 1, [C] p. 1 : « 32 maisons, 12 hôtels ».
  it("la banque a 32 maisons, pas une de plus", () => {
    const t = lastHouse().put("Port Ouenghi", { houses: 4 });
    expect(t.try("a", { k: "build", tile: Table.i("Anse Vata") })).not.toBeNull();
    // c rend une maison : elle redevient achetable.
    t.play("c", { k: "sell", tile: Table.i("Port Ouenghi") });
    t.cash("c", 0);
    t.cash("b", 0);
    t.play("a", { k: "build", tile: Table.i("Anse Vata") });
    expect(t.built.houses).toBe(32);
  });

  // [C] p. 1 « 12 hôtels » ; « Il n'y a plus de bâtiments ? Vous ne pouvez pas en acheter tant que personne n'en revend. »
  it("la banque a 12 hôtels, pas un de plus", () => {
    const t = new Table().give("c", ...BROUSSE, ...LAGON, ...ILES, "Yaté").give("a", ...BAIES);
    for (const n of [...BROUSSE, ...LAGON, ...ILES, "Yaté"]) t.put(n, { hotel: true });
    for (const n of BAIES) t.put(n, { houses: 4 });
    expect(t.built.hotels).toBe(12);
    expect(t.try("a", { k: "build", tile: Table.i("Anse Vata") })).not.toBeNull();
  });

  // [A] p. 3 « si deux ou plusieurs joueurs veulent acheter plus de maisons que la Banque n'en possède, elle doit vendre les hôtels et les
  // maisons aux enchères, au plus offrant » ; [B] p. 1 « L'enchère commence au prix le plus bas indiqué sur la carte de propriété. »
  it("la dernière maison, voulue par deux joueurs, va au plus offrant", () => {
    const t = lastHouse().play("a", { k: "build", tile: Table.i("Anse Vata") });
    expect(t.stage).toBe("auction");
    t.play("b", { k: "bid", amount: 2500, tile: Table.i("Koné") }).passAll("b");
    expect([t.houses("Koné"), t.houses("Anse Vata")]).toEqual([1, 0]);
    expect([t.cash("a"), t.cash("b")]).toEqual([START, START - 2500]);
    expect([t.turn, t.stage]).toEqual(["a", "roll"]);
  });

  // [A] p. 3, la même phrase : « plus de maisons que la Banque n'en possède ». Ce qu'un joueur « veut » : ce qu'il peut poser et
  // payer tout de suite, un bâtiment par terrain. a en placerait deux, b trois : la vente vaut dès qu'il en reste moins de cinq.
  const left = (n: number) => {
    const t = lastHouse().put("Port Ouenghi", { houses: 4 });
    // 32 posées ; c en rend n, en partant de ses terrains les plus hauts.
    const owned = [...BROUSSE, ...LAGON];
    for (let k = 0; k < n; k++) t.put(owned[k]!, { houses: 3 });
    expect(t.built.houses).toBe(32 - n);
    return t;
  };

  it("les dernières maisons, plus demandées qu'il n'en reste, partent une à une aux enchères", () => {
    for (const n of [2, 3, 4]) expect(left(n).play("a", { k: "build", tile: Table.i("Anse Vata") }).stage).toBe("auction");
    const t = left(2).play("a", { k: "build", tile: Table.i("Anse Vata") });
    t.play("b", { k: "bid", amount: 2500, tile: Table.i("Koné") }).passAll("b");
    expect([t.houses("Koné"), t.houses("Anse Vata"), t.cash("b")]).toEqual([1, 0, START - 2500]);
    // Il en reste une, toujours disputée : la suivante se vend aussi.
    expect(t.play("a", { k: "build", tile: Table.i("Anse Vata") }).stage).toBe("auction");
  });

  it("assez de maisons pour toute la demande : on achète au prix du titre, sans vente", () => {
    const t = left(5).play("a", { k: "build", tile: Table.i("Anse Vata") });
    expect([t.stage, t.houses("Anse Vata"), t.cash("a")]).toEqual(["roll", 1, START - 2000]);
  });

  it("un seul joueur en veut plus qu'il n'en reste : pas de vente", () => {
    const t = left(1);
    t.cash("b", 0);
    expect(t.play("a", { k: "build", tile: Table.i("Anse Vata") }).stage).toBe("roll");
  });

  it("la demande se compte à ce que chacun peut payer", () => {
    const t = left(3);
    // b n'a de quoi poser qu'une maison, a aussi : deux demandes pour trois maisons.
    t.cash("a", 2000);
    t.cash("b", 2100);
    expect(t.play("a", { k: "build", tile: Table.i("Anse Vata") }).stage).toBe("roll");
  });

  it("les derniers hôtels, de même", () => {
    const t = new Table().give("c", ...BROUSSE, ...ILES, "Îlot Canard", "Îlot Maître", "Îlot Amédée").give("a", ...BAIES).give("b", ...VKP);
    for (const n of [...BROUSSE, ...ILES]) t.put(n, { hotel: true });
    for (const n of ["Îlot Canard", "Îlot Maître", "Îlot Amédée"]) t.put(n, { hotel: true });
    for (const n of [...BAIES, ...VKP]) t.put(n, { houses: 4 });
    // Deux hôtels à la banque, cinq demandés.
    expect(t.built.hotels).toBe(10);
    expect(t.play("a", { k: "build", tile: Table.i("Anse Vata") }).stage).toBe("auction");
  });

  // Même règle : si l'autre n'en veut pas, il n'y a pas « deux ou plusieurs joueurs », et le prix est celui du titre.
  it("la dernière maison, voulue par un seul, se paie au prix du titre", () => {
    const t = lastHouse().play("a", { k: "build", tile: Table.i("Anse Vata") }).passAll("a");
    expect(t.houses("Anse Vata")).toBe(1);
    expect(t.cash("a")).toBe(START - 2000);
  });

  // [C] p. 1 « Si plusieurs joueurs veulent le dernier hôtel, le banquier doit le mettre aux enchères. […] Le paiement va à la banque. »
  it("le dernier hôtel, voulu par deux joueurs, va au plus offrant", () => {
    const t = new Table().give("c", ...BROUSSE, ...LAGON, ...ILES).give("a", ...BAIES).give("b", ...VKP);
    for (const n of [...BROUSSE, ...LAGON, ...ILES]) t.put(n, { hotel: true });
    for (const n of [...BAIES, ...VKP]) t.put(n, { houses: 4 });
    expect(t.built.hotels).toBe(11);
    t.play("a", { k: "build", tile: Table.i("Anse Vata") });
    expect(t.stage).toBe("auction");
    t.play("b", { k: "bid", amount: 3000 }).passAll("b");
    expect([t.built.hotels, t.hotel("Anse Vata"), t.cash("a"), t.cash("b")]).toEqual([12, false, START, START - 3000]);
  });

  // [B] p. 1 « quand vous vendez des hôtels, vous ne pouvez pas les remplacer par des maisons dans le cas où il n'en resterait plus » ;
  // [A] p. 3 « à moins de revendre toutes les constructions à la fois ».
  it("sans maisons à la banque, un hôtel ne redevient pas quatre maisons : tout le groupe se vend", () => {
    const t = lastHouse().put("Anse Vata", { hotel: true }).put("Baie des Citrons", { hotel: true });
    expect(t.try("a", { k: "sell", tile: Table.i("Anse Vata") })).not.toBeNull();
    t.play("a", { k: "raze", tile: Table.i("Anse Vata") });
    expect([t.hotel("Anse Vata"), t.houses("Anse Vata"), t.houses("Baie des Citrons")]).toEqual([false, 0, 0]);
    // Cinq étages à 2 000 F sur deux terrains, rendus à moitié prix.
    expect(t.cash("a")).toBe(START + 10_000);
  });
});

describe("revendre des bâtiments", () => {
  // [C] p. 1 « Vendez les maisons à la banque pour la moitié de leur coût d'achat. »
  it("une maison se revend la moitié de son prix", () => {
    const t = new Table().give("a", ...BAIES).put("Anse Vata", { houses: 1 }).play("a", { k: "sell", tile: Table.i("Anse Vata") });
    expect([t.houses("Anse Vata"), t.cash("a")]).toEqual([0, START + 1000]);
  });

  // [C] p. 1 « Les maisons doivent être vendues uniformément dans le groupe de couleur. »
  it("on revend uniformément", () => {
    const t = new Table().give("a", ...BAIES).put("Anse Vata", { houses: 2 }).put("Baie des Citrons", { houses: 1 });
    expect(t.try("a", { k: "sell", tile: Table.i("Baie des Citrons") })).not.toBeNull();
    t.play("a", { k: "sell", tile: Table.i("Anse Vata") });
  });

  // [C] p. 1 « Vendez les hôtels à la banque pour la moitié de leur coût d'achat et échangez-les immédiatement contre 4 maisons. »
  it("un hôtel rend la moitié de son prix et redevient quatre maisons", () => {
    const t = new Table().give("a", ...BAIES).put("Anse Vata", { hotel: true }).put("Baie des Citrons", { hotel: true }).play("a", { k: "sell", tile: Table.i("Anse Vata") });
    expect([t.houses("Anse Vata"), t.cash("a")]).toEqual([4, START + 1000]);
  });

  // [A] p. 3 « Les maisons et les hôtels ne peuvent être revendus qu'à la Banque, mais cela à n'importe quel moment ».
  it("on revend aussi pendant le tour d'un autre", () => {
    const t = new Table().give("b", ...BAIES).put("Anse Vata", { houses: 1 }).play("b", { k: "sell", tile: Table.i("Anse Vata") });
    expect(t.cash("b")).toBe(START + 1000);
  });
});

describe("hypothèques", () => {
  // [A] p. 2 « prête de l'argent en hypothèques, au taux de la moitié du prix de vente ». Koné vaut 1 700.
  it("la banque prête la moitié du prix, et le bien reste au joueur", () => {
    const t = new Table().give("a", "Koné").play("a", { k: "pledge", tile: Table.i("Koné") });
    expect([t.cash("a"), t.mortgaged("Koné"), t.owner("Koné")]).toEqual([START + 850, true, "a"]);
  });

  // [A] p. 4 « 3.000 (le principal) + 300 (10 % d'intérêt) = 3.300 francs » ; [C] p. 1 « la valeur de l'hypothèque +10 % ».
  it("la lever coûte cette somme plus 10 %", () => {
    const t = new Table().put("Koné", { owner: "a", mortgaged: true }).play("a", { k: "redeem", tile: Table.i("Koné") });
    expect([t.cash("a"), t.mortgaged("Koné")]).toEqual([START - 935, false]);
  });

  // [C] p. 1 « Pour hypothéquer une propriété, vous devez d'abord vendre tous les bâtiments de son groupe de couleur à la banque ».
  it("il faut d'abord vendre les bâtiments du groupe", () => {
    const t = new Table().give("a", ...BAIES).put("Anse Vata", { houses: 1 });
    expect(t.try("a", { k: "pledge", tile: Table.i("Baie des Citrons") })).not.toBeNull();
    t.play("a", { k: "sell", tile: Table.i("Anse Vata") }).play("a", { k: "pledge", tile: Table.i("Baie des Citrons") });
  });
});

describe("échanges", () => {
  // [C] p. 1 « Vous pouvez acheter, vendre ou échanger vos propriétés avec les autres joueurs à tout moment. » ; « Le montant est décidé entre
  // les joueurs ».
  it("à tout moment, au prix convenu, même entre deux joueurs qui n'ont pas la main", () => {
    const t = new Table().give("b", "Koné").give("c", "Tomo").play("b", { k: "propose", to: "c", give: offer({ tiles: ["Koné"] }), get: offer({ tiles: ["Tomo"], cash: 40 }) });
    t.play("c", { k: "accept", trade: t.s.trades[0]!.id });
    expect([t.owner("Koné"), t.owner("Tomo"), t.cash("b"), t.cash("c")]).toEqual(["c", "b", START + 40, START - 40]);
  });

  // [B] p. 1 « aucun terrain ne peut être vendu à un autre joueur s'il y a des bâtiments construits sur un des terrains du même groupe ».
  it("pas un terrain dont le groupe est bâti", () => {
    const t = new Table().give("a", ...BAIES).put("Anse Vata", { houses: 1 });
    expect(t.try("a", { k: "propose", to: "b", give: offer({ tiles: ["Baie des Citrons"] }), get: offer({ cash: 9000 }) })).not.toBeNull();
  });

  // [C] p. 1 « Le nouveau propriétaire doit immédiatement […] maintenir l'hypothèque (payer uniquement 10 % de la valeur de l'hypothèque à la banque) ».
  it("un bien hypothéqué : 10 % tout de suite à la banque", () => {
    const t = new Table().put("Koné", { owner: "a", mortgaged: true }).play("a", { k: "propose", to: "b", give: offer({ tiles: ["Koné"] }), get: offer({ cash: 500 }) });
    t.play("b", { k: "accept", trade: t.s.trades[0]!.id });
    expect([t.owner("Koné"), t.mortgaged("Koné"), t.cash("a"), t.cash("b")]).toEqual(["b", true, START + 500, START - 500 - 85]);
  });

  // [C] p. 1 « rembourser l'hypothèque (payer le coût de libération de l'hypothèque à la banque) » : 850 + 10 % = 935 en tout.
  it("ou la lever tout de suite, sans payer les 10 % deux fois", () => {
    const t = new Table().put("Koné", { owner: "a", mortgaged: true }).play("a", { k: "propose", to: "b", give: offer({ tiles: ["Koné"] }), get: offer({ cash: 500 }) });
    t.play("b", { k: "accept", trade: t.s.trades[0]!.id }).play("b", { k: "redeem", tile: Table.i("Koné") });
    expect([t.mortgaged("Koné"), t.cash("b")]).toEqual([false, START - 500 - 935]);
  });

  // [A] p. 4 « si, par la suite, il lève l'hypothèque, il paye de nouveau les 10 %, aussi bien que le principal ».
  it("la lever plus tard coûte de nouveau 10 %", () => {
    const t = new Table(2).put("Koné", { owner: "a", mortgaged: true }).play("a", { k: "propose", to: "b", give: offer({ tiles: ["Koné"] }), get: offer({ cash: 500 }) });
    t.play("b", { k: "accept", trade: t.s.trades[0]!.id }).until("b");
    const before = t.cash("b");
    t.play("b", { k: "redeem", tile: Table.i("Koné") });
    expect(before - t.cash("b")).toBe(935);
  });

  // Aucune notice n'interdit le don mot pour mot : c'est la lecture retenue pour le projet, une offre doit avoir une contrepartie.
  // [B] p. 1 « Aucun joueur ne peut prêter de l'argent ni emprunter à un autre joueur. » ; [C] p. 1 « Ne prêtez pas d'argent aux autres joueurs ».
  it("ni prêt ni don : chaque côté apporte quelque chose, et pas seulement de l'argent contre de l'argent", () => {
    const t = new Table().give("a", "Koné");
    expect(t.try("a", { k: "propose", to: "b", give: offer({ cash: 500 }), get: offer() })).not.toBeNull();
    expect(t.try("a", { k: "propose", to: "b", give: offer(), get: offer({ cash: 500 }) })).not.toBeNull();
    expect(t.try("a", { k: "propose", to: "b", give: offer({ tiles: ["Koné"] }), get: offer() })).not.toBeNull();
    expect(t.try("a", { k: "propose", to: "b", give: offer({ cash: 500 }), get: offer({ cash: 100 }) })).not.toBeNull();
  });
});

describe("dettes et faillite", () => {
  // [C] p. 1 « essayez de récupérer des fonds en vendant des bâtiments à la banque et/ou en hypothéquant des propriétés ».
  it("on vend et on hypothèque pour payer", () => {
    const t = new Table().give("a", "Koné").give("b", ...BAIES);
    t.cash("a", 200);
    t.land("a", "Baie des Citrons");
    expect(t.stage).toBe("debt");
    t.play("a", { k: "pledge", tile: Table.i("Koné") }).play("a", { k: "pay" });
    expect([t.cash("a"), t.cash("b")]).toEqual([200 + 850 - 1000, START + 1000]);
  });

  // [B] p. 1 « vous pouvez régler une partie de votre dette cash et une autre partie en propriétés dépourvues de bâtiments. Le créancier peut
  // alors accepter une ou plusieurs propriétés à une valeur supérieure à leur valeur réelle ».
  it("un terrain cédé au créancier peut payer une dette, au prix qu'il accepte", () => {
    const t = new Table().give("a", "Koné").give("b", ...BAIES);
    t.cash("a", 0);
    t.land("a", "Baie des Citrons").play("a", { k: "propose", to: "b", give: offer({ tiles: ["Koné"] }), get: offer({ cash: 1000 }) });
    t.play("b", { k: "accept", trade: t.s.trades[0]!.id }).play("a", { k: "pay" });
    expect([t.owner("Koné"), t.cash("a"), t.cash("b"), t.stage]).toEqual(["b", 0, START, "done"]);
  });

  // [B] p. 1 « Si vous êtes mis en faillite par un autre joueur, vos maisons et hôtels sont vendus à la banque à la moitié de leur valeur
  // initiale, et ce joueur récupère votre argent, vos cartes de propriété, et vos cartes Vous êtes libéré de prison. »
  it("ruiné par un joueur : il prend tout", () => {
    const t = new Table().give("a", ...VKP, "Tomo").put("Koné", { houses: 1 }).give("b", ...BAIES).put("Baie des Citrons", { hotel: true });
    t.cash("a", 300);
    t.p("a").vouchers.exit = 1;
    t.land("a", "Baie des Citrons").play("a", { k: "bankrupt" });
    expect([...VKP, "Tomo"].map((n) => t.owner(n))).toEqual(["b", "b", "b", "b"]);
    expect(t.built).toEqual({ houses: 0, hotels: 1 });
    expect([t.cash("b"), t.exitCards("b"), t.p("a").bankrupt]).toEqual([START + 300 + 500, 1, true]);
  });

  // [B] p. 1 « Si vous avez des propriétés hypothéquées, il doit immédiatement payer 10% puis choisir de conserver les hypothèques ».
  it("ses biens hypothéqués coûtent 10 % à celui qui les reçoit", () => {
    const t = new Table().put("Koné", { owner: "a", mortgaged: true }).give("b", ...BAIES).put("Baie des Citrons", { hotel: true });
    t.cash("a", 0);
    t.land("a", "Baie des Citrons").play("a", { k: "bankrupt" });
    expect([t.owner("Koné"), t.mortgaged("Koné"), t.cash("b")]).toEqual(["b", true, START - 85]);
    const later = structuredClone(t.s);
    t.play("b", { k: "redeem", tile: Table.i("Koné") });
    expect(t.cash("b")).toBe(START - 935);
    // [A] p. 4 « si, par la suite, il lève l'hypothèque, il paye de nouveau les 10 % ».
    t.s = later;
    t.until("c").play("b", { k: "redeem", tile: Table.i("Koné") });
    expect(t.cash("b")).toBe(START - 85 - 935);
  });

  // [A] p. 4 « Le joueur qui fait faillite, c'est-à-dire celui qui doit plus qu'il ne peut payer » ; [C] p. 1 « Si vous êtes encore endetté » après
  // avoir vendu et hypothéqué.
  it("on ne fait pas faillite tant qu'on peut payer", () => {
    const t = new Table().give("a", "Koné", "Voh").give("b", ...BAIES);
    t.cash("a", 100);
    t.land("a", "Baie des Citrons");
    expect(t.try("a", { k: "bankrupt" })).not.toBeNull();
    t.play("a", { k: "pledge", tile: Table.i("Koné") }).play("a", { k: "pledge", tile: Table.i("Voh") }).play("a", { k: "pay" });
  });

  // [C] p. 1 « Donnez toutes vos propriétés à la banque. Les hypothèques sont annulées. Toutes vos propriétés doivent être immédiatement mises
  // aux enchères. » ; [B] p. 1 « Le banquier les vend ensuite une par une aux enchères ».
  it("ruiné par la banque : ses biens sont vendus un par un aux enchères, sans hypothèque", () => {
    const t = new Table().put("Koné", { owner: "a", mortgaged: true }).put("Tomo", { owner: "a", mortgaged: true });
    t.cash("a", 0);
    t.land("a", "Taxe sur le sucre").play("a", { k: "bankrupt" });
    expect(t.p("a").bankrupt).toBe(true);
    for (let k = 0; k < 2; k++) {
      expect(t.stage).toBe("auction");
      t.play("b", { k: "bid", amount: 100 }).passAll("b");
    }
    expect(["Koné", "Tomo"].map((n) => [t.owner(n), t.mortgaged(n)])).toEqual([["b", false], ["b", false]]);
    expect([t.cash("b"), t.turn, t.stage]).toEqual([START - 200, "b", "roll"]);
  });

  // [B] p. 1 « Vous devez remettre les cartes Vous êtes libéré de prison en-dessous de leurs paquets respectifs. »
  it("ruiné par la banque : sa carte de prison retourne sous son paquet", () => {
    const t = new Table();
    const c = t.stack("custom", "L'ami riche");
    t.land("a", "Coutume");
    expect(t.s.decks.custom).not.toContain(c);
    t.until("a").cash("a", 0);
    t.land("a", "Taxe sur le sucre").play("a", { k: "bankrupt" });
    expect(t.s.decks.custom.at(-1)).toBe(c);
  });

  // [C] p. 1 « Les autres joueurs continuent de jouer jusqu'à ce qu'il ne reste plus qu'une personne dans la partie. Ce joueur est le vainqueur ! »
  it("le dernier joueur gagne", () => {
    const t = new Table(2, { maxRounds: 0 }).give("b", ...BAIES).put("Baie des Citrons", { hotel: true });
    t.land("a", "Baie des Citrons").play("a", { k: "bankrupt" });
    expect(t.s.ended).toMatchObject({ winner: "b", reason: "last" });
  });
});

describe("partie limitée", () => {
  // [A] p. 4 « Argent liquide en mains ; Prix des propriétés ; La moitié du prix […] de toute propriété hypothéquée ; Le prix des maisons ; Les
  // hôtels qui ont une valeur de 5 maisons chacun. Le gagnant est celui dont la fortune est la plus grande. »
  it("à la fin convenue, la plus grande fortune gagne", () => {
    const finish = (setup: (t: Table) => void) => {
      const t = new Table(2, { maxRounds: 1 });
      setup(t);
      t.land("a", "Camp Est").play("a", { k: "end" }).land("b", "Camp Est").play("b", { k: "end" });
      expect(t.s.ended?.reason).toBe("rounds");
      return t.s.ended!.winner;
    };
    // Koné hypothéqué compte 850 : juste plus, juste moins.
    const pawned = (t: Table) => t.put("Koné", { owner: "a", mortgaged: true });
    expect(finish((t) => void pawned(t).cash("b", START + 849))).toBe("a");
    expect(finish((t) => void pawned(t).cash("b", START + 851))).toBe("b");
    // Quatre maisons d'un côté, un hôtel de l'autre : 4 + 5 maisons à 2 000 F.
    const rich = (t: Table) => t.give("a", ...BAIES).put("Anse Vata", { houses: 4 }).put("Baie des Citrons", { hotel: true });
    const worth = price("Anse Vata") + price("Baie des Citrons") + 9 * 2000;
    expect(finish((t) => void rich(t).cash("b", START + worth - 1))).toBe("a");
    expect(finish((t) => void rich(t).cash("b", START + worth + 1))).toBe("b");
  });
});
