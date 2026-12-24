# La qualité automatique

Étude du 24 décembre 2026. Première mesure sur une puce graphique intégrée. Les temps de carte de cette page viennent
de ce relevé ; ce qui est calculé d'après lui, ou jugé sur une image faite sans carte graphique, est signalé.

## Ce que disait le relevé

| Limite de 60 images par seconde, 16,7 ms par image | Qualité trouvée | Pixels calculés | Temps de la carte |
|---|---|---|---|
| TheHeist, sept vues, automatique | basse | 1,30 million sur 5,18 | 3,2 à 4,6 ms |
| TheHeist, quatre vues, « haute » choisie à la main | haute | 5,18 millions | 12,7 à 15,9 ms |
| MonoFlop, Jour de paie, automatique | basse | 1,30 million | 2,2 à 2,7 ms |
| TheStick, automatique | moyenne | 2,10 millions | 0,6 ms |

Une image floue et sans finesse, sur une carte qui dort les trois quarts du temps.

## Pourquoi elle restait en bas

1. **Le départ.** Toute puce « Radeon » sans « RX » ni « Pro » dans son nom partait de « basse ». C'est la bonne prudence pour une vieille puce, pas pour
   celle-ci ; et un navigateur qui cache le nom de la carte n'aide pas.
2. **La montée, presque impossible.** Il fallait vingt-cinq secondes de jeu fluide par pas, et quatre pas par cran dans TheHeist : deux minutes au moins pour
   gagner un cran, et le compte repartait de zéro à chaque réglage touché. Un plateau, lui, ne comptait que les images d'action.
3. **Le plafond.** Même arrivée en haut, l'automatique s'arrêtait à 2,6 millions de pixels, quelle que soit la carte ; et « moyenne » à un pixel sur deux
   d'une dalle dense.

Le premier chargement n'y est pour rien : les images d'un lieu qui arrive n'étaient pas comptées.

Le fond du problème : on regardait si les images arrivaient **à l'heure**, ce qui ne dit rien de la marge. Le temps de la carte, lui, le dit.

## Ce qu'elle fait maintenant

- Elle vise **la moitié du temps d'une image** à la limite choisie. Deux fois plus d'images demandées, deux fois moins de temps, donc moins de pixels.
- Elle part d'une taille modeste, mesure huit images, et **saute** à la bonne taille : une ou deux secondes. Elle retient le résultat, et repart de là.
- Ensuite **rien ne bouge** tant que la carte reste entre 38 et 66 % du temps. Au-dessus, deux mesures de suite avant d'alléger. En dessous, cinq secondes
  avant de monter ; une montée qu'il faut défaire dans la minute et demie triple l'attente suivante.
- Un changement qui se verrait attend un moment calme et passe sous un court fondu.
- La carte ne dit pas son temps, ou annonce peu alors que l'image rame : on revient à la cadence des images, un cran à la fois, avec moins de pixels.
- Pas de carte graphique du tout : le plus léger, sans essayer mieux.

### La limite d'images

Autre relevé, sur un écran à 144 Hz : limité à 60, le jeu sortait une image toutes les 20,8 ms, 48 par seconde, pour 4 ms de carte. L'ancienne
règle prenait le rythme juste en dessous dès qu'il tenait 70 % de la limite.

Alterner deux et trois rafraîchissements donnerait 60 en moyenne, mais des images de 13,9 et de 20,8 ms : quand la caméra tourne, le décor avance par pas
inégaux. On prend le rythme **régulier** le plus proche, d'un quart au plus au-dessus :

| Écran | 60 Hz | 75 Hz | 120 Hz | 144 Hz | 165 Hz | 240 Hz |
|---|---|---|---|---|---|---|
| Images par seconde, limite à 60 | 60 | 75 | 60 | **72** (48 avant) | 55 | 60 |

La carte ne travaille pas plus : la qualité vise la moitié du temps du rythme suivi, 6,9 ms à 72 images par seconde. Le navigateur ne prévient pas quand la
fenêtre change d'écran : on regarde sa place sur le bureau tous les douze rafraîchissements, et on réapprend. Une page qui rame n'est pas prise pour un écran lent.

### Résultat attendu

Calculé avec le régulateur, sur une fausse carte réglée d'après le relevé (TheHeist, départ en « basse »). **À vérifier sur une vraie carte.**

| Carte, écran à 120 Hz | 60 images par seconde | 120, ou sans limite | 30 |
|---|---|---|---|
| Quatre fois plus rapide | haute, pleine finesse, 3,6 ms | haute, pleine finesse, 3,6 ms | haute, pleine finesse |
| **Celle du relevé** | **haute, 2,5 millions, 7,9 ms** | basse, 1,3 million, 3,9 ms | haute, 5,1 millions, 14,4 ms |
| Deux fois plus lente | basse, 1,3 million, 7,7 ms | basse allégée, 0,9 million | haute, 2,5 millions |
| Quatre fois plus lente | basse allégée, 0,9 million | la même : il n'y a pas plus léger | basse, 1,3 million |

`governor.test.ts` fait jouer devant elle des cartes rapides, faibles, irrégulières, qui chauffent et ralentissent, qui règlent leur vitesse sur le travail,
muettes ou menteuses, et cent soixante tirées au hasard. `auto.test.ts` essaie la chaîne entière, `pnpm e2e:qualite` une vraie page.

## Agrandir proprement

À nombre de pixels égal, la scène est dessinée sur une image à part, puis agrandie à la pleine finesse de la dalle par une interpolation cubique qui garde les
bords raides, sans dépasser les couleurs voisines : pas de liseré. Le grain de l'étalonnage se pose après, au pixel de l'écran.

![Un volet du casino, agrandi : image entière, étirée par le navigateur, agrandie proprement](qualite/agrandissement.jpg)

*De gauche à droite : tous les pixels ; 42 % des pixels étirés par le navigateur ; les mêmes agrandis proprement. Image faite sans carte graphique.*

Ressemblance avec l'image entière, en décibels (plus, c'est mieux) :

| Pixels calculés | Étirés | Agrandis proprement |
|---|---|---|
| 55 % | 36,2 | 39,9 |
| 42 % | 35,5 | 38,6 |

Neuf lectures par pixel d'écran, sans géométrie. Son coût réel n'est pas mesuré à part : il est compris dans le temps de carte, donc dans la moitié visée. Une
carte réduite au cran bas n'y a pas droit, cette passe lui coûterait trop par rapport à la scène. Textes et menus sont en HTML : toujours à la pleine finesse.

Idées écartées : garder les images précédentes pour affiner la suivante (traînées derrière un joueur qui court, et un tampon de mouvement à tenir partout) ;
accentuer après coup (fait briller les arêtes, sans rendre un détail perdu).

## Mesurer

Navigateur au profil neuf : la première image part de « basse », c'est voulu ; attendre quatre secondes de jeu avant de relever. Le panneau (F2) donne les
pixels, la part de la finesse de l'écran et le temps de la carte ; Réglages, Vidéo, « Qualité » dit la même chose en un mot : « Automatique (haute, 70 %) ».
Effacer `tripot.auto.*` du navigateur fait repartir de zéro.
