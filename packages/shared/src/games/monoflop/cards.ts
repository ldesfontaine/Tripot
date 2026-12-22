/*
 * Cartes « Événement de la vie » et « Coutume ». Les histoires viennent du projet d'origine de Lucas
 * et ses potes ; les effets sont propres à MonoFlop et s'appuient sur son plateau.
 * `rule` est la phrase affichée sous l'histoire : c'est exactement ce que fait le moteur.
 */

export type Deck = "event" | "custom";
export const DECK_NAMES: Record<Deck, string> = { event: "Événement de la vie", custom: "Coutume" };

/** Bons gardés jusqu'à leur usage : sortie du Camp Est, prochain loyer, prochain chantier. */
export type Voucher = "exit" | "rent" | "build";
export const VOUCHER_NAMES: Record<Voucher, string> = { exit: "bon de sortie", rent: "loyer offert", build: "chantier offert" };

export type CardEffect =
  | { k: "camp" }
  | { k: "voucher"; v: Voucher }
  | { k: "cash"; amount: number }
  | { k: "goto"; to: number }
  /** Recule d'une case. */
  | { k: "back" }
  /** Revient à la dernière tribu passée, ou file à la prochaine (la coutume est déjà faite). */
  | { k: "tribe"; dir: 1 | -1 }
  /** Montant par case restante jusqu'à l'aéroport. */
  | { k: "taxi"; perTile: number }
  /** Lance deux dés : gagne (ou paie) le total multiplié. */
  | { k: "dice"; mult: number }
  | { k: "perRegion"; regions: number[]; amount: number; min: number }
  | { k: "perTile"; amount: number; min: number }
  | { k: "perBuilding"; amount: number; min: number }
  | { k: "unlessRegion"; region: number; amount: number }
  /** Le joueur suivant touche la même chose. */
  | { k: "shareNext"; amount: number }
  | { k: "toNext"; amount: number }
  | { k: "toPoorest"; amount: number }
  | { k: "fromRichest"; amount: number }
  | { k: "toTribes"; amount: number }
  | { k: "all"; amount: number }
  | { k: "pity"; poorest: number; other: number }
  /** Un niveau offert tout de suite sur le moins cher des terrains où l'on peut construire. */
  | { k: "familyHouse"; amount: number };

export interface Card {
  title: string;
  text: string;
  rule: string;
  effect: CardEffect;
}

const card = (title: string, text: string, rule: string, effect: CardEffect): Card => ({ title, text, rule, effect });

export const CARDS: Record<Deck, readonly Card[]> = {
  event: [
    card("Pied au plancher", "La gendarmerie vous a flashé à 270 km/h sur la SavExpress. Même eux étaient impressionnés.", "Vous dormez au Camp Est.", { k: "camp" }),
    card("Le bon cousin", "Vous êtes de la famille du directeur du Camp Est.", "Gardez ce bon : il vous fera sortir du Camp Est.", { k: "voucher", v: "exit" }),
    card("Taxi familial", "Toute la famille atterrit à Tontouta, et c'est vous qui avez la benne.", "Recevez 50 par case qui vous sépare de l'aéroport.", { k: "taxi", perTile: 50 }),
    card("Un verre à la Barca", "Un ami vous attend à la Baie des Citrons. Il a déjà commandé.", "Allez à la Baie des Citrons.", { k: "goto", to: 31 }),
    card("Détente à la marina", "Un transat vous attend à Port Ouenghi.", "Allez à Port Ouenghi.", { k: "goto", to: 37 }),
    card("Balade dans le Sud", "La moto est prête, la route est rouge, direction Yaté.", "Allez à Yaté.", { k: "goto", to: 20 }),
    card("Clés perdues", "Vous les aviez en faisant la coutume. Demi-tour.", "Revenez à la dernière tribu. La coutume y est déjà faite.", { k: "tribe", dir: -1 }),
    card("Arrêt photo", "La vue était plus belle au virage d'avant. Votre famille voudra voir ça.", "Reculez d'une case.", { k: "back" }),
    card("Pause en tribu", "On vous fait signe depuis le bord de la route. Le bougna est chaud.", "Allez à la prochaine tribu. La coutume est offerte.", { k: "tribe", dir: 1 }),
    card("Élevage de cerfs", "Votre élevage en Province Nord tourne tout seul. Les cerfs aussi.", "Recevez 350 par terrain en Brousse ou à VKP (400 au minimum).", { k: "perRegion", regions: [0, 1], amount: 350, min: 400 }),
    card("Marché de Bourail", "Votre manioc part comme des petits pains.", "Lancez les dés : recevez 80 par point.", { k: "dice", mult: 80 }),
    card("Récolte de taros", "Bonne récolte. Le voisin a prêté la benne, il a droit à sa part.", "Recevez 600, et le joueur suivant aussi.", { k: "shareNext", amount: 600 }),
    card("Radar du Médipôle", "110 km/h devant le Médipôle. Au moins, vous étiez au bon endroit.", "Lancez les dés : payez 80 par point.", { k: "dice", mult: -80 }),
    card("Inondation", "Grosses pluies, petite toiture.", "Payez 250 par bâtiment (300 au minimum).", { k: "perBuilding", amount: -250, min: -300 }),
    card("Moteur en panne", "Parti à la pêche, revenu à la rame.", "Payez 700 de remorquage, sauf si vous avez un terrain dans le Lagon.", { k: "unlessRegion", region: 5, amount: -700 }),
  ],
  custom: [
    card("Soirée barbecue", "Le barbecue a pris, puis la haie, puis celle du voisin.", "Vous dormez au Camp Est.", { k: "camp" }),
    card("L'ami riche", "Il paie votre prochaine caution. Il dit que ça le détend.", "Gardez ce bon : il vous fera sortir du Camp Est.", { k: "voucher", v: "exit" }),
    card("Coutume de tabac", "Vous rendez visite à des amis, du tabac sous le bras.", "Donnez 300 au joueur qui a le moins d'argent liquide.", { k: "toPoorest", amount: 300 }),
    card("Coutume de tissu", "Un beau manou, plié comme il faut.", "Donnez 200 par tribu possédée par un autre joueur.", { k: "toTribes", amount: 200 }),
    card("Pack de six", "On n'arrive jamais les mains vides chez un ami.", "Donnez 250 au joueur suivant.", { k: "toNext", amount: 250 }),
    card("Tournée générale", "Vous êtes d'humeur généreuse, et c'est la banque qui régale.", "Chaque joueur, vous compris, reçoit 300.", { k: "all", amount: 300 }),
    card("Bon anniversaire", "Le plus fortuné de la table insiste pour vous inviter.", "Le joueur qui a le plus d'argent liquide vous donne 600.", { k: "fromRichest", amount: 600 }),
    card("Coup de pouce", "Toute la table a vu votre compte en banque. Silence gêné.", "Recevez 1 200 si personne n'a moins d'argent liquide que vous, 250 sinon.", { k: "pity", poorest: 1200, other: 250 }),
    card("Distributeur généreux", "Le distributeur de la rue déraille, et vous étiez devant.", "Lancez les dés : recevez 100 par point.", { k: "dice", mult: 100 }),
    card("Bonne bouteille", "Vous offrez la bouteille à votre futur propriétaire. Il s'en souviendra.", "Gardez ce bon : votre prochain loyer est offert.", { k: "voucher", v: "rent" }),
    card("Diplôme en poche", "Vos parents sont si fiers qu'ils paient les travaux.", "Gardez ce bon : votre prochaine construction est offerte.", { k: "voucher", v: "build" }),
    card("Vide-grenier", "Tout doit disparaître, y compris le canapé de tatie.", "Recevez 150 par bien possédé (300 au minimum).", { k: "perTile", amount: 150, min: 300 }),
    card("La maison de famille", "Les cousins débarquent un dimanche avec des outils et de la bière.", "Un niveau offert là où vous pouvez construire, sur le terrain le moins cher. Sinon, recevez 600.", { k: "familyHouse", amount: 600 }),
    card("Tonton est passé", "Il a laissé une enveloppe et un conseil. Gardez surtout l'enveloppe.", "Recevez 550.", { k: "cash", amount: 550 }),
    card("Miss Nouvelle-Calédonie", "L'écharpe est à vous. Le défilé commence dans dix minutes.", "Allez à l'Anse Vata.", { k: "goto", to: 30 }),
  ],
};
