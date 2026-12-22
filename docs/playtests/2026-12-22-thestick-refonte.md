# TheStick, refonte de la 0.8.0

Retours du 22 décembre : « c'est pas des stickman », « pas assez dynamique », « les coups font pas assez
wow », « les armes laguent dans leur chute », « j'ai pas compris les touches ».

## Ce qui a changé

- **Stickmen** : une tête ronde et des traits. Le corps est un pantin physique, calculé chez chaque joueur.
- **Manches éclair** : une vie, une autre arène à chaque fois, premier à cinq, reprise 1,7 s après le KO.
- **Onze lieux** redessinés en aplats, une couleur vive et un élément physique chacun.
- **Neuf événements** au hasard, annoncés par le décor et par un bruit. Aucun texte pendant l'action.
- **Quatorze objets**, solides : ils tournent, cognent, se couchent, et une arme lancée se ramasse encore.
- **Se rattraper** : rebords, chaînes, résistance pendant une projection, intouchable en se relevant.
- **Commandes** : Frapper ramasse aussi, la touche du haut saute, la souris marche ; chaque touche se rappelle
  au-dessus du personnage quand elle sert ; entraînement dans la salle d'attente.

## Objets fluides

Ils étaient dessinés au dernier état reçu, à 30 images par seconde quel que soit le réseau. Ils sont maintenant
calculés à chaque image, avec la physique du serveur.

![Hauteur affichée d'une arme qui tombe, avant et après](2026-12-22-thestick-chute.png)

| Aller-retour, écran | Images figées pendant la chute | Pire à-coup de vitesse | De la touche à l'objet en l'air |
|---|---:|---:|---:|
| 0 ms, 60 Hz | 50 %, puis 0 % | 1 245 puis 46 px/s | 44 puis 11 ms (à 25 ms) |
| 0 ms, 144 Hz | 80 %, puis 0 % | 2 988 puis 39 px/s | 39 puis 4 ms (à 25 ms) |
| 300 ms, 60 Hz | 54 %, puis 0 % | 2 430 puis 119 px/s | 341 puis 11 ms |
| 300 ms, 144 Hz | 81 %, puis 0 % | 5 832 puis 65 px/s | 333 puis 4 ms |

Mon propre bonhomme avait un défaut voisin : 58 % d'images figées à 144 Hz, maintenant aucune.
`pnpm objets:stick`

## Ce qu'on voit et ce qui touche

Écart entre la tête ou le tronc affichés et la zone de coup, sur 17 500 corps en combat : 0 px dans 95 % des
cas, 3,6 px à 99 %, 18 px au pire (`body.test.ts`).

## Équilibre

EQUILIBRE

## Réseau

RESEAU

## Coût par image

COUT

## Essayeurs

ESSAIS
