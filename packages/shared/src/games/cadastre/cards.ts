/** Cartes Rumeur et Arrêté municipal : textes originaux. */

export type CardEffect =
  | { k: "move"; to: number }
  | { k: "moveBy"; n: number }
  | { k: "nearest"; kind: "cable" | "utility" }
  | { k: "jail" }
  | { k: "jailCard" }
  | { k: "cash"; amount: number }
  | { k: "each"; amount: number }
  | { k: "repairs"; house: number; hotel: number };

export interface Card {
  text: string;
  effect: CardEffect;
}

export type Deck = "rumeur" | "arrete";

export const CARDS: Record<Deck, Card[]> = {
  rumeur: [
    { text: "Un pigeon voyageur vous convoque à l'Hôtel de Ville. Avancez jusqu'au départ.", effect: { k: "move", to: 0 } },
    { text: "Vous suivez une odeur de viennoiserie jusqu'à l'Avenue du Croissant Cosmique.", effect: { k: "move", to: 26 } },
    { text: "Un téléphérique en fuite vous aspire. Allez au plus proche ; s'il a un propriétaire, payez-lui le double.", effect: { k: "nearest", kind: "cable" } },
    { text: "Deuxième téléphérique en fuite (c'est une épidémie). Allez au plus proche ; propriétaire = loyer double.", effect: { k: "nearest", kind: "cable" } },
    { text: "Votre montre fond. Allez à l'usine la plus proche ; si elle a un propriétaire, payez 12 × un nouveau lancer.", effect: { k: "nearest", kind: "utility" } },
    { text: "Vous avez oublié votre parapluie. Reculez de 3 cases.", effect: { k: "moveBy", n: -3 } },
    { text: "Un pigeon vous dénonce. Direction la Fourrière, sans passer par l'Hôtel de Ville.", effect: { k: "jail" } },
    { text: "Bon de sortie de Fourrière, signé par un hamster. Gardez-le précieusement.", effect: { k: "jailCard" } },
    { text: "Votre podcast sur les moufles cartonne. Recevez 150 ¤.", effect: { k: "cash", amount: 150 } },
    { text: "Le Conseil des Escargots vous verse un dividende de 50 ¤.", effect: { k: "cash", amount: 50 } },
    { text: "Amende pour port de chapeau trop ambitieux : 20 ¤.", effect: { k: "cash", amount: -20 } },
    { text: "Élu maire d'un jour, vous payez le banquet : 40 ¤ à chaque joueur.", effect: { k: "each", amount: -40 } },
    { text: "Ravalement de façade obligatoire : 25 ¤ par cabane, 100 ¤ par tour.", effect: { k: "repairs", house: 25, hotel: 100 } },
    { text: "Rendez-vous galant au Belvédère du Caviar Tiède. Allez-y.", effect: { k: "move", to: 37 } },
    { text: "Prenez le Téléphérique du Nord. Si vous passez par l'Hôtel de Ville, touchez la prime.", effect: { k: "move", to: 5 } },
  ],
  arrete: [
    { text: "Erreur de la banque en votre faveur (encore elle). Recevez 180 ¤.", effect: { k: "cash", amount: 180 } },
    { text: "Remboursement de la taxe sur les moustaches : 20 ¤.", effect: { k: "cash", amount: 20 } },
    { text: "Frais de vétérinaire pour votre poisson rouge : 60 ¤.", effect: { k: "cash", amount: -60 } },
    { text: "Deuxième prix au concours de grimaces : 10 ¤.", effect: { k: "cash", amount: 10 } },
    { text: "C'est votre anniversaire ! Chaque joueur vous offre 15 ¤.", effect: { k: "each", amount: 15 } },
    { text: "Héritage d'une tante excentrique : 100 ¤.", effect: { k: "cash", amount: 100 } },
    { text: "Cotisation annuelle au club des siestes : 50 ¤.", effect: { k: "cash", amount: -50 } },
    { text: "Convocation officielle : retournez à l'Hôtel de Ville.", effect: { k: "move", to: 0 } },
    { text: "Arrêté anti-bruit pour chant sous la douche : direction la Fourrière.", effect: { k: "jail" } },
    { text: "Bon de sortie de Fourrière, tamponné trois fois. Gardez-le.", effect: { k: "jailCard" } },
    { text: "Vente de votre collection de bouchons : 45 ¤.", effect: { k: "cash", amount: 45 } },
    { text: "Le fisc découvre votre élevage de tamagotchis : 30 ¤ par cabane, 110 ¤ par tour.", effect: { k: "repairs", house: 30, hotel: 110 } },
    { text: "Prime municipale de bonne humeur : 25 ¤.", effect: { k: "cash", amount: 25 } },
    { text: "Contravention pour excès de lenteur : 15 ¤.", effect: { k: "cash", amount: -15 } },
    { text: "Hôpital des peluches : payez 100 ¤.", effect: { k: "cash", amount: -100 } },
  ],
};
