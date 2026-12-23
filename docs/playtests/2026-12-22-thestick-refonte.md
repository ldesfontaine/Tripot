# TheStick, refonte de la 0.8.0

Retours du 22 décembre : « c'est pas des stickman », « pas assez dynamique », « les coups font pas assez
wow », « les armes laguent dans leur chute », « j'ai pas compris les touches ».

## Ce qui a changé

- **Stickmen** : une tête ronde et des traits. Le corps est un pantin physique, calculé chez chaque joueur.
- **Manches éclair** : une vie, une autre arène à chaque fois, premier à cinq, reprise 1,7 s après le KO.
- **Un terrain neuf à chaque manche**, en aplats, une seule couleur vive.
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

## Terrains à la graine

Retour du propriétaire : « trois plateformes et c'est tout ». Les onze lieux laissent la place à treize familles de terrains,
tirées d'une graine et contrôlées par de vrais sauts avant d'être jouées. Robots, un terrain neuf à chaque manche, 30
manches par case :

| Famille | À deux | À trois | À quatre |
|---|---:|---:|---:|
| La tour | 10 s | 16 s | 15 s |
| Le couloir | 15 s | 14 s | 32 s |
| Le pont | 9 s | 10 s | 18 s |
| La cuvette | 10 s | 18 s | 26 s |
| La colline | 9 s | 13 s | 16 s |
| Les dalles | 10 s | 9 s | 11 s |
| L'escalier | 12 s | 26 s | 20 s |
| Le bloc | 14 s | 15 s | 19 s |
| Le plateau | 11 s | 14 s | 12 s |
| La balance | 13 s | 12 s | 13 s |
| La cage | 7 s | 15 s | 16 s |
| Les piliers | 13 s | 9 s | 17 s |
| Moitié-moitié | 15 s | 16 s | 19 s |

Durée médiane d'une manche, objectif 10 à 30 s. Trente manches : un écart de deux ou trois secondes ne veut rien dire.

- **Trop courts à deux** : la cage (7 s), le pont et la colline (9 s). Le hasard ne tire pas les dalles à trois (9 s).
- **Départs à quatre** : chaque place gagne entre 7 et 40 % des manches selon la famille, pour 25 % au hasard.
- **Contrôle** : de 69 à 100 % des graines passent du premier coup, le reste est retiré. 3 ms par tick entre deux manches.
- **Même terrain partout** : le serveur envoie l'empreinte et le plan de chaque terrain. Au moindre écart, la page prend
  celui du serveur et le signale. Aucun écart sur 30 manches simulées, ni dans Chromium.
- **Trois juges neufs**, chacun sur 24 terrains tirés sans tri. Le premier confondait deux collines et ne lisait pas les
  dalles, le deuxième confondait deux balances, le troisième prenait les toiles pour des pièges. Tout cela a été refait.
  Ils trouvent encore le plateau pauvre, et les bonshommes petits.
- **Un joueur neuf en jeu**, trois terrains : « lisible en une seconde », combats différents sur chacun, aucun coup sans
  effet vu. Il prenait encore la toile pour des piques : c'est maintenant un trampoline dessiné comme tel, et le cadre ne
  bouge plus. Il trouve les échanges de coups un peu mous et les bonshommes petits.
- **Caméra** : un quatrième juge a comparé à l'aveugle un plan qui suit l'action et le plan fixe. Il a choisi le fixe.
- Les robots tombent souvent seuls : un humain ne jouera pas au même rythme.

## Équilibre des onze lieux et des objets

Mesures prises avant les terrains à la graine. Des robots, avec la vraie simulation, à la fin des réglages : 120 manches par lieu à deux, 80 à trois et à quatre.

| Lieu | À deux | À trois | À quatre |
|---|---:|---:|---:|
| Le Chantier | 10 s | 13 s | 17 s |
| Les Toits | 14 s | 17 s | 21 s |
| L'Usine | 12 s | 12 s | 15 s |
| Le Volcan | 11 s | 11 s | 17 s |
| La Grande Roue | 10 s | 9 s | 15 s |
| La Cave | 11 s | 21 s | 31 s |
| Le Cirque | 11 s | 15 s | 15 s |
| Le Train | 28 s | 24 s | 29 s |
| Les Pistes | 14 s | 12 s | 16 s |
| L'Hôtel | 14 s | 23 s | 27 s |
| Les Nuages | 12 s | 12 s | 15 s |

Durée médiane d'une manche. L'objectif était de 10 à 30 s : la Grande Roue est à 9 s à trois, la Cave à 31 s à
quatre. À quatre, la Cave et l'Hôtel vont au bout des 60 s dans 8 et 6 % des manches.

- **Objets** : à deux, qui a tenu un objet gagne entre 41 % (Poêle) et 60 % (Banane) des manches, pour 50 % au
  hasard. Le Parapluie, à 66 %, a été affaibli : 55 %.
- **Départs à quatre** : le plus souvent entre 15 et 38 % par place, pour 25 % au hasard ; 44 % pour une place de la Cave.
- Deux robots se figeaient parfois face à face, jusqu'à 39 s. C'était le robot, pas le jeu : il ne savait ni sauter
  un grand trou ni descendre de deux tonneaux. Corrigé avant ces mesures.
- Les robots se battent surtout aux poings (environ la moitié des KO). Ils ne disent rien du plaisir ni du jeu d'un humain.

`pnpm balance:stick`

## Réseau

Combats de robots à travers un réseau simulé, 60 s par lieu, onze lieux. Avant et après, même banc.

| Aller-retour, gigue, pertes | Coups vus à l'écran et comptés | Mes bonds de plus de 90 px, par minute | Reculs par minute | Sauts de l'autre par minute |
|---|---:|---:|---:|---:|
| 0 ms | 79 %, puis 95 % | 0, puis 0 | 0 à 1,5 | 0 |
| 80 ms, 8 ms, 1 % | 69 %, puis 83 % | 1,1, puis 0 | 0 à 0,5 | 0 à 0,5 |
| 150 ms, 15 ms, 2 % | 56 %, puis 71 % | 1,5, puis 0,2 | 0 à 0,5 | 0 à 1,5 |
| 250 ms, 25 ms, 2 % | 37 %, puis 65 % | 4,4, puis 0,9 | 0 à 1 | 0,5 à 3,5 |
| 300 ms, 20 ms, 2 % | 32 %, puis 53 % | 5,1, puis 0,8 | 0 à 2,5 | 1,5 à 7 |

Un essayeur à 300 ms a vu son bonhomme tomber dans le vide, puis se retrouver debout sur la plateforme. Le banc ne
le voyait pas : il laissait de côté les projections. Quatre causes, toutes corrigées :

- l'écran jugeait un coup sur le bonhomme dessiné (retenu, lissé), le serveur sur sa vraie position ;
- après un paquet perdu, le serveur jugeait plusieurs commandes au même instant ;
- son historique avait un tick de décalage avec les images envoyées ;
- il ne remontait que de 400 ms, trop peu à 300 ms d'aller-retour. C'est maintenant 530 ms : en échange, on peut
  être touché un peu plus longtemps après s'être écarté d'un joueur lointain.

À 300 ms, un coup vu sur deux ne compte toujours pas : l'autre avait frappé avant, venait de se relever, ou un paquet
s'est perdu. Hors projections, 95 % des corrections restent sous 0,3 px. `pnpm netcode:stick`

## Coût par image

Vraie page, 1920 × 1080, quatre combattants, cran haut. Temps de calcul du fil principal, sans la carte graphique.

| | Avant (trois lieux) | Maintenant (onze lieux) |
|---|---:|---:|
| Calcul par image | 2,0 à 2,3 ms | 1,1 à 1,4 ms |
| Mémoire allouée par image | 990 à 1 080 Ko | 80 à 134 Ko |
| Appels de dessin | 12 à 15 | 1 |
| Textures envoyées | 44 Mo | aucune |

Cela ne dit pas combien d'images par seconde fera une vraie carte graphique. `pnpm bench:stick`

## Essayeurs

Quatre agents sans aucune consigne, sur des images de la partie : l'entraînement, un combat à 25 ms, deux à 300 ms.

- **Compris seuls** : bouger, sauter et frapper. Premier coup porté après 2,4 s, 4,1 s, 3,4 s et 12,7 s de jeu.
- **Corrigé ensuite** : un personnage protégé disparaissait un instant, il pâlit ; les petits coups se voyaient peu ;
  deux corps au contact se confondaient ; les caisses brillaient comme des armes ; la consigne parlait d'un chiffre
  absent ; à l'entraînement, aucune arme ne tombait ; aux Toits et à la Cave, le décor vif avalait les joueurs.
- **Corrigé après le dernier essai** : le bond et les coups sans effet (voir Réseau) ; le mot de la fin arrivait avant
  l'image du KO ; les touches déjà essayées semblaient désactivées, elles sont cochées.
- **Reste** : ils trouvent les bonshommes petits et se perdent encore parfois au corps à corps ; le dernier n'a jamais
  compris comment ramasser et lancer, faute d'arme à portée.

Les dernières corrections n'ont pas été rejouées par un agent neuf. Aucun humain n'a encore joué cette version.

## Endurance

22 matchs d'affilée sans recharger la page : mémoire, nœuds de page et écouteurs stables. `pnpm soak --jeux=thestick`
