# Déplacements, gestes et vue

Demande du propriétaire : des déplacements et une caméra plus fluides, des gestes plus doux et plus courts, et une première personne à essayer.

## Ce qui n'allait pas, en chiffres

Mesuré avant de changer quoi que ce soit, avec `scripts/theheist/mouvement.ts`, `cadence.ts` et `retouches.ts`.

| Cause | Avant | Maintenant |
|---|---|---|
| **L'image tremblait.** Ma place venait d'une minuterie à part, le regard de la souris venait de l'image : l'écart changeait à chaque image | 1,2 ms en moyenne, 7,3 ms une image sur vingt, soit 4 cm en course (2 cm avant la minuterie à 8 ms) | 0 : tout se lit à l'heure de l'image |
| **Les pieds glissaient.** Un vigile n'avait que la course vers l'avant : de côté et en reculant, il patinait | 7,0 m/s de côté, 9,8 m/s en reculant, 3,9 m/s en biais | 0,4 m/s dans tous les sens |
| **Un voleur qui s'arrêtait pivotait d'un coup** vers l'avant de la caméra | 90° en 167 ms, sans l'avoir demandé | il reste comme il était |
| **Les gestes se figeaient en se mêlant.** Un fondu gardait la dernière pose, jambes comprises | jambes arrêtées 70 à 160 ms à chaque changement | l'écart se résorbe pendant que le nouveau geste avance déjà |
| **Une réception en course** jouait l'atterrissage sur place | tout le corps, puis coupé | les jambes encaissent, la course continue |
| **La caméra d'épaule** suivait le corps au millimètre, donc aussi ses à-coups | rigide | 45 ms de souplesse, un quart de mètre en pleine course |
| **Les autres joueurs** sautaient quand leur réseau perdait un paquet (150 ms, perte 2 %) | jusqu'à 19 cm d'une image à l'autre | 14 cm : ils ne filent plus jamais à plus de 9 m/s |

Ce qui allait déjà bien, et n'a pas bougé : une touche agit au même instant quel que soit le retard, départ en 100 à 117 ms, arrêt pareil en 17 à 26 cm, demi-tour en
200 à 233 ms. À 300 ms d'aller-retour, le serveur corrige ma place de 0,1 cm en médiane. La lourdeur ressentie n'était donc ni dans les règles ni dans le réseau.

## Les gestes

Attente, marche, trot, course, accroupi, saut, chute, réception, glissade, coup de matraque, tomber en arrière et se relever viennent maintenant de la
bibliothèque libre de Quaternius, CC0 ([CREDITS.md](../CREDITS.md)). `scripts/art/mouvements.ts` les pose sur nos deux squelettes :

- quatre allures, chacune dans **huit directions**. De côté, les hanches tournent vers la course et le buste reste sur sa cible ;
- la foulée est refaite à la vitesse du jeu, et le pied posé recule exactement à cette vitesse ;
- **saut en trois temps** : l'appel, le genou qui monte (en course, la foulée s'ouvre), le corps qui retombe, puis la réception : 0,31 s à l'arrêt,
  aucun arrêt en course ;
- sur place, le buste vise seul jusqu'à 49° ; au-delà, un petit pas ramène les pieds dessous ;
- le corps se penche un peu dans les départs, freinages et virages. Avec « réduire les animations », il reste droit.

Échelle, conduit, grille, vitrine, franchissements, tirs et chute avant gardent nos gestes : leurs mains tombent déjà juste sur le décor. Leurs passages sont fondus de la même façon.
Aucun geste ne retient le joueur : tous se coupent dès qu'il bouge, sauf ce que la règle impose (voler, être assommé).

Coût : 70 µs de processeur par image pour dix personnages, contre 75 avant. Aucun dessin ni triangle de plus. Le fichier de gestes passe de 490 à 813 Ko, 234 Ko une fois compressé.

Mêmes gestes, mêmes règles, avant à gauche et maintenant à droite :

![Départ, demi-tour, arrêt, puis accroupi](captures/mouvement-course.gif)
![Un vigile court de côté puis recule, sans quitter sa cible](captures/mouvement-cote.gif)
![Saut sur place, puis en pleine course](captures/mouvement-saut.gif)

## Épaule ou yeux

Touche V, ou « Vue » dans le menu. Le serveur le sait, et ne montre alors que ce que voient les yeux du personnage. Déguisé, assommé ou sonné, l'épaule revient : il faut se voir.

Mesuré sur 6 000 places par lieu (`scripts/theheist/deux-vues.ts`), un adversaire éclairé à moins de 14 m :

| | Rue | Casino | Métro |
|---|---:|---:|---:|
| Vu des yeux | 43 % | 49 % | 52 % |
| Vu de l'épaule | 50 % | 53 % | 56 % |
| Parmi ceux que seule l'épaule voit, ceux qui ne me voient pas | 84 % | 91 % | 81 % |
| Caméra d'épaule à moins de 0,9 m du dos | 14 % | 10 % | 9 % |

- **L'épaule voit plus**, par-dessus un comptoir ou au coin d'un mur, et presque toujours sans être vue. C'est un vrai avantage en équipe mélangée.
- **Les yeux sont plus confortables contre les murs** : la caméra n'a rien à éviter, ni recul, ni saut.
- **L'épaule convient mieux aux voleurs** : on voit si l'on dépasse, si l'on est dans l'ombre, et son déguisement.

## Repris de l'étude des joueurs

- **Ctrl marche** comme touche : l'éditeur l'acceptait, puis le jeu écartait tout appui où Ctrl était tenu, relâchements compris. S'il ne sert à rien
  dans le jeu, Ctrl et C ou Ctrl et F restent au navigateur.
- **Fermer l'onglet en pleine partie** demande confirmation : aucune page ne peut empêcher Ctrl et W.
- **Assommé pour de bon, on suit un équipier.** La caméra part après 1,4 s, un clic passe au suivant. Le serveur ne le sait pas et n'envoie rien de
  plus : on ne voit toujours que les adversaires vus de sa propre place.
- **Souris sans l'accélération du système**, là où le navigateur sait le faire ; sinon comme avant. La vitesse peut sembler différente : elle se règle dans le menu.
- **Aucun shader ne se compile plus en pleine partie.** `scripts/theheist/programmes.ts` en comptait cinq au casino, au premier tir et au premier vol, donc
  autant de risques de figer l'image. Tous sont prêts avant la manche, dans les trois lieux.

## Contre un mur

Quand un mur ou une palissade ramène la caméra à moins de 1,15 m du dos, mon corps s'efface peu à peu ; à 0,6 m, il a disparu. Une distance qui hésite de
quelques centimètres ne le fait pas clignoter. Pour moi seulement : les autres me voient toujours, et un adversaire proche reste entier.
