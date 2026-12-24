# TheHeist : le reste du casino

Fait le 24 décembre 2026 sur `ldesfontaine/heist-persos`, à partir de `27de4d7`. La grande salle elle-même : [`ART.md`](ART.md).

**Ce qui change** : l'entrée, les machines, le bar, le couloir de service, le coffre, les réserves, les écrans et balustrades de la mezzanine, et quatre objets.
**Ce qui ne change pas** : collisions, passages, règles, lampes, tailles des objets.

## Avant et après

À gauche `27de4d7`, à droite maintenant. Mêmes places, lampes allumées, cran haut.

![L'entrée](captures/casino-entree.jpg)

![Les machines et le bar](captures/casino-ailes.jpg)

![Statue, chaise, chariot et vase](captures/casino-objets.jpg)

Au cran bas, celui du portable :

![Au cran bas](captures/casino-bas.jpg)

## Ce que l'entrée raconte

L'établissement a fermé dans la minute. Les portes sur la rue sont enchaînées. Les clés pendent encore au tableau, le registre est ouvert, et des
manteaux, un haut-de-forme et un canotier attendent au vestiaire. Le présentoir aux boules est devenu une vasque de marbre, avec un vrai massif et des arums.

## Ajouté depuis

- Les gaines d'aération étaient des blocs de tôle nue contre la soie. Elles passent dans un coffrage de boiserie, dedans comme dehors.
- Au-dessus des bouches basses, l'ancien mur ressortait en bandes pâles : la soie le couvre.
- L'entrée de la grande salle est ouverte à toutes les tailles de partie. À deux et trois joueurs, les coulisses sont fermées par des rideaux.

## Regagner avant de dépenser

Les nouvelles pièces ne demandent aucune image de plus : elles sont bâties dans les douze feuilles de la grande salle.

La salle partait entière à la carte graphique dès qu'on en voyait un coin. Elle est maintenant découpée en carreaux de quatre mètres, et seuls partent ceux que l'on
voit ; de loin, les filets plus fins qu'un pixel restent aussi derrière.

| Casino | `27de4d7` | Maintenant | Plafond |
|---|---|---|---|
| Cran bas, vue médiane | 180 228 triangles | 101 260 | |
| Cran bas, la plus lourde | **268 626** triangles, 98 dessins | 244 533, 96 | 260 000, 100 |
| Cran haut, vue médiane | 266 326 triangles | 161 828 | |
| Cran haut, la plus lourde | 397 458 triangles, 127 dessins | 353 384, 126 | 400 000, 130 |
| La sonde des reflets, une fois au chargement | 1 852 807 triangles | 716 118 | |
| Pic au chargement, dans le parcours « qualité » | 2 120 425 triangles | 497 121 | |
| À télécharger | | + 1,0 Mo compressé | |
| Mémoire vidéo des images | | inchangée | |

La base dépassait donc déjà le plafond du cran bas. Les vues sont cherchées partout, tous les 2 à 3 m, dans huit directions (`charge.ts`). Le tri coûte 0,3 ms par image au cran
bas et 0,6 ms au cran haut, mesurées ici sur une machine chargée. Rien n'apparaît en retard (`retard.ts`) et aucun shader ne se compile en pleine partie (`programmes.ts`).
Ôter les filets trop fins change 1,1 % des points de l'image au pire, sur seize vues comparées.

La vitesse sur une vraie carte graphique n'a pas été mesurée : il n'y en a pas sur cette machine.
