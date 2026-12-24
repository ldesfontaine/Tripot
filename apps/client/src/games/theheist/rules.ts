/* Les règles, telles que le menu les montre : un mot, puis une phrase ou deux. `key` : la touche de chacun pour cette action. */
export const heistRules = (key: (a: "jump" | "walk" | "use") => string): readonly (readonly [string, string])[] => [
  ["Voleurs", "L'objet est dans une des trois pièces hachurées de la carte. Trouvez-le, volez-le, disparaissez une minute, puis forcez une sortie."],
  ["Vigiles", "Vous savez où il est. Tenez jusqu'au bout : vous ne voyez un voleur que s'il est éclairé, ou tout près."],
  ["Entrées", "Les voleurs arrivent de la rue. Ces portes ne s'ouvrent que de dehors et se referment derrière eux."],
  ["Serrures", "Vitrines et sorties se forcent pareil : quatre secondes seul, deux secondes à deux. Un vigile qui reste devant en ouvre les deux tiers avec son badge ; les voyants le montrent."],
  ["Montre", "Un voleur assommé revient, mais sa chute retire du temps à la manche."],
  ["Lumière", "Lampes, interrupteurs et disjoncteur servent aux deux camps. Une balle casse une lampe."],
  ["Passages", `En courant, on enjambe tables et comptoirs ; ${key("jump")} grimpe un rebord de deux mètres. Une porte s'ouvre en la poussant : sans bruit en marchant.`],
  ["Gaines et jeton", "Voleurs : les grilles basses mènent ailleurs. Un jeton lancé attire l'oreille. Vigiles : une porte ouverte, une grille déplacée, quelqu'un est passé."],
  ["Tirer", "Les voleurs tirent loin mais font peu de mal. Un vigile qui ne bouge pas finit par tomber. Chaque coup s'entend, et son éclair montre un instant qui a tiré."],
  ["Assommer", "Un coup dans le dos fait une fois et demie plus mal. Ombre : tout près, le même clic frappe à la matraque ; dans le dos, elle assomme. Costaud : à moins de trois mètres, un coup suffit."],
  ["Bruit", `Un voleur qui court s'entend à dix-huit mètres, un vigile à treize ; marcher en tenant ${key("walk")}, non. La même touche force une serrure plus lentement, et on ne l'entend alors que de près.`],
  ["Points", "1 par adversaire assommé ou objet renvoyé, 2 pour le voler, 3 pour le sortir, 2 à tout le camp qui gagne la manche."],
  ["Classes", "1 et 2 : changer de classe, tout de suite pendant la préparation, sinon au prochain retour."],
];
