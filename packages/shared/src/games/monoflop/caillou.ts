import { T, type Tile } from "./board.js";
import type { Card, Deck } from "./cards.js";

/*
 * Plateau « Le Caillou » : la Nouvelle-Calédonie du projet d'origine de Lucas et ses potes
 * (lieux réels, tribus en guise de gares, cartes Coutume et Événement de la vie).
 * Les prix et loyers suivent notre formule ; les textes de cartes sont réécrits là où ils
 * reprenaient des tournures du jeu commercial.
 */

/** Valeurs de jeu du projet d'origine (properties.json) : prix, coût de chaque niveau, loyers. */
function lstreet(i: number, group: number, name: string, cost: number[], rent: number[]): Tile {
  return { i, kind: "street", name, group, price: cost[0]!, rents: rent, houseCost: cost[1]!, levelCosts: [0, ...cost.slice(1)] };
}

export const CAILLOU_CABLE_PRICE = 200;
export const CAILLOU_CABLE_RENTS = [25, 50, 100, 200];

export const CAILLOU_TILES: Tile[] = [
  T(0, "start", "Aéroport Tontouta"),
  lstreet(1, 0, "Poya Nord", [60, 110, 160, 210, 260], [2, 10, 30, 90, 160]),
  T(2, "arrete", "Coutume"),
  lstreet(3, 0, "Poya Sud", [60, 110, 160, 210, 260], [4, 20, 60, 180, 320]),
  T(4, "tax", "Cotisation Cafat", { tax: 200 }),
  T(5, "cable", "Tribu de St-Laurent", { price: CAILLOU_CABLE_PRICE }),
  lstreet(6, 1, "Maré", [100, 150, 200, 250, 300], [6, 30, 90, 270, 400]),
  T(7, "rumeur", "Evenement de la vie"),
  lstreet(8, 1, "Lifou", [100, 150, 200, 250, 300], [6, 30, 90, 270, 400]),
  lstreet(9, 1, "Ouvéa", [120, 170, 220, 270, 320], [8, 40, 100, 300, 450]),
  T(10, "jail", "Camp Est"),
  lstreet(11, 2, "Yaté", [140, 240, 340, 440, 540], [10, 50, 150, 450, 625]),
  T(12, "tax", "TGC 22%", { tax: 150 }),
  lstreet(13, 2, "Goro", [140, 240, 340, 440, 540], [10, 50, 150, 450, 625]),
  lstreet(14, 2, "Prony", [160, 260, 360, 460, 560], [12, 60, 180, 500, 700]),
  T(15, "cable", "Tribu de St-Louis", { price: CAILLOU_CABLE_PRICE }),
  lstreet(16, 3, "Voh", [180, 280, 380, 480, 580], [14, 70, 200, 550, 750]),
  T(17, "arrete", "Coutume"),
  lstreet(18, 3, "Koné", [180, 280, 380, 480, 580], [14, 70, 200, 550, 750]),
  lstreet(19, 3, "Pouembout", [200, 300, 400, 500, 600], [16, 80, 220, 600, 800]),
  T(20, "square", "Place des cocotiers"),
  lstreet(21, 4, "Tomo", [220, 370, 520, 670, 820], [18, 90, 250, 700, 875]),
  T(22, "rumeur", "Evenement de la vie"),
  lstreet(23, 4, "Boulouparis", [220, 370, 520, 670, 820], [18, 90, 250, 700, 875]),
  lstreet(24, 4, "Port Ouenghi", [240, 390, 540, 690, 840], [20, 100, 300, 750, 925]),
  T(25, "cable", "Tribu de St-Paul", { price: CAILLOU_CABLE_PRICE }),
  lstreet(26, 5, "Auteuil", [260, 410, 560, 710, 860], [22, 110, 330, 800, 975]),
  lstreet(27, 5, "Koutio", [260, 410, 560, 710, 860], [22, 110, 330, 800, 975]),
  T(28, "tax", "Taxe sur le sucre", { tax: 150 }),
  lstreet(29, 5, "Dumbéa sur Mer", [280, 430, 580, 730, 880], [24, 120, 360, 850, 1025]),
  T(30, "gotojail", "Gendarmerie Nationale"),
  lstreet(31, 6, "Ilot Canard", [300, 500, 700, 900, 1100], [26, 130, 390, 900, 1100]),
  lstreet(32, 6, "Ilot Maitre", [300, 500, 700, 900, 1100], [26, 130, 390, 900, 1100]),
  T(33, "arrete", "Coutume"),
  lstreet(34, 6, "Ilot Amédée", [320, 520, 720, 920, 1120], [28, 150, 450, 1000, 1200]),
  T(35, "cable", "Tribu de St-Joseph", { price: CAILLOU_CABLE_PRICE }),
  T(36, "rumeur", "Evenement de la vie"),
  lstreet(37, 7, "Anse Vata", [350, 550, 750, 950, 1150], [35, 175, 500, 1100, 1300]),
  T(38, "tax", "Ruamm", { tax: 200 }),
  lstreet(39, 7, "Baie des Citrons", [400, 600, 800, 1000, 1200], [50, 200, 600, 1400, 1700]),
];

export const CAILLOU_QUARTIERS = [
  { name: "Poya", color: 0x8a5a44 },
  { name: "Îles Loyauté", color: 0xb999c7 },
  { name: "Grand Sud", color: 0xc2417a },
  { name: "VKP", color: 0xd96542 },
  { name: "Brousse", color: 0xb8323a },
  { name: "Grand Nouméa", color: 0xe8b04a },
  { name: "Lagon", color: 0x8c9cff },
  { name: "Baies de Nouméa", color: 0x6a3fa0 },
];

/** Cartes du projet d'origine (luck.json → Événement de la vie, community.json → Coutume). */
export const CAILLOU_CARDS: Record<Deck, Card[]> = {
  rumeur: [
    { text: "Direction le Camp Est — La Gendarmerie vous a attrapé à 270 km/h sur la savExpress et ils vous ont envoyés en prison. Sans passer par l'aéroport et sans toucher la prime.", effect: { k: "jail" } },
    { text: "Bon de sortie du Camp Est — Vous êtes famille avec le directeur du Camp-est et il peut vous faire sortir gratuitement. Gardez cette carte pour plus tard.", effect: { k: "jailCard" } },
    { text: "Rendez-vous à l'aéroport de Tontouta — Vous avez de la famille à récupérer à l'aéroport. Recevez 200.", effect: { k: "move", to: 0 } },
    { text: "Rendez-vous à la Baie des citrons — Un ami vous invite à boire un coup à la Barca.", effect: { k: "move", to: 39 } },
    { text: "Rendez-vous à Port Ouenghi — Un petit moment de détente à port ouenghi vous attends. Si vous passez par la case départ recevez 200.", effect: { k: "move", to: 24 } },
    { text: "Rendez-vous à Yaté — Une balade en moto dans le sud vous emmène à Yaté. Si vous passez par la case départ recevez 200.", effect: { k: "move", to: 11 } },
    { text: "Reculez de trois cases — Vous avez perdu vos clées, vous décidez de rebrousser chemin pour les retrouver.", effect: { k: "moveBy", n: -3 } },
    { text: "Reculez de une case — Vous avez vu un super paysage sur la case précédente et vous voulez faire une photo pour la montrer à votre famille.", effect: { k: "moveBy", n: -1 } },
    { text: "Rendez-vous à la Tribu de St-Laurent — Vous décidez de faire une petite pause sur la route et de vous arrêter dans cette tribu. Si vous passez par la case départ recevez 200.", effect: { k: "move", to: 5 } },
    { text: "Votre investissement rapporte ! — Vous avez investi dans l'élevage de cerf en Province Nord et cela est rentable. Recevez 150.", effect: { k: "cash", amount: 150 } },
    { text: "Votre vente vous rapporte ! — Vous avez vendu du manioc au marché de Bourail. Recevez 50.", effect: { k: "cash", amount: 50 } },
    { text: "Votre vente vous rapporte ! — Vous avez vendu du taro au marché de Bourail. Recevez 75.", effect: { k: "cash", amount: 75 } },
    { text: "Excès de vitesse — La Gendarmerie vous contrôle à 110 km/h sur la RT1 devant le médipôle. Payez 25.", effect: { k: "cash", amount: -25 } },
    { text: "Excès de vitesse — La Gendarmerie vous contrôle à 80 km/h en ville. Payez 25.", effect: { k: "cash", amount: -25 } },
    { text: "Innondation — Suite aux grosses pluies récentes et au mauvais état de votre toiture, votre maison est innondée. Payez 150 pour les réparations.", effect: { k: "cash", amount: -150 } },
    { text: "Moteur en panne — Vous êtes parti à la pêche mais le moteur de votre bateau est tombé en panne. Payez 100 pour le remorquage.", effect: { k: "cash", amount: -100 } },
  ],
  arrete: [
    { text: "Direction le Camp Est — La Gendarmerie vous a attrapé pendant que vous étiez entrain de mettre le feu à Décathlon et ils vous ont envoyés en prison. Sans passer par l'aéroport et sans toucher la prime.", effect: { k: "jail" } },
    { text: "Bon de sortie du Camp Est — Vous avez un ami riche qui paye votre prochaine caution de prison. Gardez cette carte pour plus tard.", effect: { k: "jailCard" } },
    { text: "Rendez-vous à l'aéroport de Tontouta — Vous avez de la famille à déposer à l'aéroport. Recevez 200.", effect: { k: "move", to: 0 } },
    { text: "Coutume — Vous rendez visite à des amis et vous leur offrez du tabac pour la coutume. Cela vous coute 50.", effect: { k: "cash", amount: -50 } },
    { text: "Coutume — Vous rendez visite à des amis et vous leur offrez du tissu pour la coutume. Cela vous coute 50.", effect: { k: "cash", amount: -50 } },
    { text: "Soirée chez un ami — Vous êtes invité chez un ami et vous n'arrivez pas les mains vides, vous lui offrez un pack de 6 pour la soirée. Cela vous coute 100.", effect: { k: "cash", amount: -100 } },
    { text: "Générosité — Vous êtes d'humeur généreuse et vous offrez un cadeau à tous les joueurs de la table. Cela vous coute 15 par joueur.", effect: { k: "each", amount: -15 } },
    { text: "Anniversaire — C'est votre anniversaire, chaque joueur vous offre un petit quelquechose. Cela vous rapporte 10 par joueur.", effect: { k: "each", amount: 10 } },
    { text: "Pitié — Les autres joueurs ont pitié de votre situation et décident collectivement de vous verser de l'argent. Cela vous rapporte 15 par joueur.", effect: { k: "each", amount: 15 } },
    { text: "Distributeur en panne — Vous marchez dans la rue et un distributeur disfonctionne : il vous fait gagner de l'argent. Recevez 100.", effect: { k: "cash", amount: 100 } },
    { text: "Réception d'un ami — Votre ami viens chez vous avec une bouteille de vin, après son départ vous la revendez. Recevez 20.", effect: { k: "cash", amount: 20 } },
    { text: "Réception de tous vos amis — Vous célébrer l'obtention de votre diplôme, vos parents vous offre un petit qqch. Recevez 100.", effect: { k: "cash", amount: 100 } },
    { text: "Vide grenier — Vous organisez vide grenier. Recevez 100.", effect: { k: "cash", amount: 100 } },
    { text: "Héritage — Vous venez de perdre un proche, vous héritez de sa fortune Recevez 200.", effect: { k: "cash", amount: 200 } },
    { text: "Coutume — Votre tonton viens chez vous et vous offre de l'argent pour la coutume. Recevez 50.", effect: { k: "cash", amount: 50 } },
    { text: "Miss Nouvelle Calédonie — Vous venez de remporter le prix de miss Nouvelle-Calédonie. Recevez 10.", effect: { k: "cash", amount: 10 } },
  ],
};
