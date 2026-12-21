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
    { text: "Un pigeon vous dénonce. La Fourrière vient vous chercher en trottinette.", effect: { k: "jail" } },
    { text: "Bon de sortie de Fourrière, signé par un hamster. Gardez-le précieusement.", effect: { k: "jailCard" } },
    { text: "Votre podcast sur les moufles cartonne. Recevez 150 ¤.", effect: { k: "cash", amount: 150 } },
    { text: "Vous dressez un escargot de course. Il finit premier, seul en lice : 65 ¤.", effect: { k: "cash", amount: 65 } },
    { text: "Votre chapeau bloque la vue du kiosque à musique. Dédommagez la fanfare : 35 ¤.", effect: { k: "cash", amount: -35 } },
    { text: "Vous perdez un pari contre une mouette. Tournée générale : 30 ¤ à chaque joueur.", effect: { k: "each", amount: -30 } },
    { text: "Les pigeons exigent des balcons : 20 ¤ par cabane, 90 ¤ par tour.", effect: { k: "repairs", house: 20, hotel: 90 } },
    { text: "Rendez-vous galant au Belvédère du Caviar Tiède. Allez-y.", effect: { k: "move", to: 37 } },
    { text: "Le Téléphérique du Nord offre le chocolat chaud. Vous y courez.", effect: { k: "move", to: 5 } },
  ],
  arrete: [
    { text: "La mairie retrouve votre doudou et vous présente ses excuses : 170 ¤.", effect: { k: "cash", amount: 170 } },
    { text: "Votre moustache est classée monument municipal. Subvention : 35 ¤.", effect: { k: "cash", amount: 35 } },
    { text: "Votre poisson rouge réclame un psychologue : 60 ¤.", effect: { k: "cash", amount: -60 } },
    { text: "Votre grimace illustre le nouveau timbre local. Droits d'image : 30 ¤.", effect: { k: "cash", amount: 30 } },
    { text: "Vous organisez une visite guidée de votre salon. Chaque joueur paie son billet : 15 ¤.", effect: { k: "each", amount: 15 } },
    { text: "Un pigeon retraité vous confie son bas de laine : 110 ¤.", effect: { k: "cash", amount: 110 } },
    { text: "Votre hamac dépasse sur la voie publique : 55 ¤.", effect: { k: "cash", amount: -55 } },
    { text: "Convocation officielle : retournez à l'Hôtel de Ville.", effect: { k: "move", to: 0 } },
    { text: "Arrêté anti-bruit pour chant sous la douche : direction la Fourrière.", effect: { k: "jail" } },
    { text: "Bon de sortie de Fourrière, tamponné trois fois. Gardez-le.", effect: { k: "jailCard" } },
    { text: "Vente de votre collection de bouchons : 45 ¤.", effect: { k: "cash", amount: 45 } },
    { text: "Le fisc découvre votre élevage de tamagotchis : 30 ¤ par cabane, 110 ¤ par tour.", effect: { k: "repairs", house: 30, hotel: 110 } },
    { text: "Prime municipale de bonne humeur : 25 ¤.", effect: { k: "cash", amount: 25 } },
    { text: "Vous avez salué un lampadaire. Frais de dossier : 25 ¤.", effect: { k: "cash", amount: -25 } },
    { text: "La peluche du maire a perdu un œil sous votre garde : 90 ¤.", effect: { k: "cash", amount: -90 } },
  ],
};
