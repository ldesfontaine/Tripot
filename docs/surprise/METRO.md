# TheHeist : le métro

Fait le 24 décembre 2026 sur `ldesfontaine/heist-rue`, à la suite de la rue. L'étude : [`ETUDE-METRO.md`](ETUDE-METRO.md).

**Ce qui change** : la rame, les quais, la voûte, la salle des billets, les escaliers, la passerelle, les couloirs, les locaux, les galeries sous les quais, et les meubles pleins.
**Ce qui ne change pas** : collisions, passages, règles, lampes, distributeurs, objets, tunnels des deux bouts.

## Avant et après

À gauche avant, à droite maintenant. Mêmes places, lampes allumées, cran haut.

![La rame](captures/metro-rame.jpg)

![Les quais et la voie](captures/metro-quais.jpg)

![La salle des billets, la passerelle, le couloir](captures/metro-salles.jpg)

Au cran bas, celui du portable :

![Au cran bas](captures/metro-bas.jpg)

## La station

Une station des années 1930 : faïence biseautée, grès flammé brun, granito, tôle rouge et crème, noyer verni, laiton. Rouge pour le quai A, ocre pour le quai B. Huit affiches
peintes, sans un mot. Les parapluies suspendus, la montgolfière, le manège d'oiseaux et l'escalier arc-en-ciel sont partis ; pour se repérer, une mosaïque à chaque bout : la voile et la
montagne au quai A, la lune et l'arbre au quai B. Le soleil et les poissons de la salle des billets restent.

## Les cinq portes neuves

Deux dans le mur des guichets, trois entre le quai B et le couloir. Elles ont le même encadrement que les anciennes, et affiches, plaques, vélos et boîtiers s'en écartent. À deux et trois joueurs,
celles du couloir sont fermées par un rideau de fer ; celles des guichets restent ouvertes. Chacune a été regardée des deux côtés, dans les deux zones.

## Ce qui éclaire vraiment

L'étude disait que seuls les phares de la rame éclairaient. C'était faux : six lampes des règles brillent dans la rame quand elle est à quai. Ses globes suivent donc ces lampes, allumés à quai,
éteints sinon.

Le granito poli ne trompe pas : sur 62 endroits à l'ombre, aucun ne passe pour éclairé (`lumiere.ts --sols`).

## Ce que cela coûte

| Métro | Avant | Maintenant | Plafond |
|---|---|---|---|
| Cran bas, vue médiane | 81 446 triangles | 70 410 | |
| Cran bas, la plus lourde | 138 416 triangles, 88 dessins | 112 551, 79 | 200 000, 100 |
| Cran haut, vue médiane | 145 762 triangles | 130 522 | |
| Cran haut, la plus lourde | 259 850 triangles, 118 dessins | 188 450, 110 | 280 000, 130 |

La station entière compte 21 900 triangles, une voiture 6 500 (3 900 au cran bas). Le gain vient surtout des conduits sous les quais : 51 000 triangles, le plus souvent invisibles.

**À télécharger**, en entrant dans le métro seulement : 0,3 Mo compressé pour les modèles, 0,9 Mo d'images au cran bas ; au cran haut, 2,5 de plus. **Mémoire vidéo**, d'après la taille des images :
18 Mo au cran bas, 49 au cran haut, rendus en quittant le lieu.

## Vérifié

- Mêmes épreuves que la rue, dans les deux zones (`lieux.test.ts`), et la nouvelle rame arrête un tir là où elle est dessinée (`furnish.test.ts`).
- Aucun shader compilé en pleine partie (`programmes.ts`). La rame en demandait un à sa première arrivée : la préparation se refait maintenant quand le nouveau lieu est là.
- Sur 1 800 images, 4 où un morceau de décor arrive une image trop tard, contre aucune avant.
- Dans l'ombre, un corps se détache un peu plus qu'avant : un à deux points sur 255.
- La vitesse sur une vraie carte graphique n'a pas été mesurée : il n'y en a pas sur cette machine.

## Si la station s'agrandit

Murs, sols, plafonds, bandes et encadrements de portes viennent des volumes de `maps.ts` : un mur percé, une pièce ou un renfoncement s'habille en relançant `sh art/blender/metro.sh kit`,
une minute. Restent posés à la main : les affiches, les cadres des mosaïques, les tuyaux du couloir et la voûte, qui couvre la station actuelle seulement. Le casino et la rue suivent
la même règle depuis (`docs/MODELES.md`, « Agrandir un lieu »).
