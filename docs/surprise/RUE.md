# TheHeist : la rue

Fait le 24 décembre 2026 sur `ldesfontaine/heist-rue`, à partir de `heist-reunion` (`fa471bae`), des personnages et du casino (`013bd187`) et des quatre volumes
déplacés par `heist-equilibre`. L'étude : [`ETUDE-RUE.md`](ETUDE-RUE.md).

**Ce qui change** : sols, HÔTEL et son hall, galerie, les quatre boutiques dedans et dehors, façades, toits, murs, palissades, bacs et grand if.
**Ce qui ne change pas** : collisions, passages, règles, lampes, enseignes, objets.

## Avant et après

À gauche avant, à droite maintenant. Mêmes places, lampes allumées, cran haut.

![Le hall de l'HÔTEL et sa façade](captures/rue-hotel.jpg)

![La galerie, la rue, la place](captures/rue-dehors.jpg)

![DISQUES, OCCASION, BAR](captures/rue-boutiques.jpg)

![Les kiosques, une voiture, l'horizon](captures/rue-kiosques.jpg)

Au cran bas, celui du portable :

![Au cran bas](captures/rue-bas.jpg)

## Les trois réserves

- *Le hall ressemblait au casino.* Il a sa couleur : papier peint crème et bleu ardoise, chêne clair, comptoir de marbre blanc. Les casiers à clés et les carreaux restent.
- *Les rideaux en losange.* Remplacés par des voilages droits et des stores à lames, plus ou moins baissés ; quelques fenêtres sont nues.
- *Les éclats de peinture.* Seulement aux bords et en bas des boiseries.

## La nuit dehors

La pénombre est bleue et presque sans couleur à ciel ouvert, plus chaude sous un toit. Un pavé mouillé suit la règle des flaques : dans l'ombre, il ne renvoie presque
pas les lampes. Un corps caché dans l'ombre s'y détache autant qu'avant, à deux points près sur 255 (`visibilite.ts`).

**Corrigé après la première livraison (`cd430e6f`)** : les sols éclairés étaient trois fois plus sombres qu'avant, et 5 endroits à l'ombre sur 81 passaient pour éclairés. Il n'y en a plus
aucun (`lumiere.ts --sols`) : les sols sont plus clairs sous une lampe, plus sombres ailleurs.

## Des couleurs trop vives dans le noir

La cloison du BAR virait au bleu vif et les tourniquets du métro au violet, pour la même raison. Dans l'ombre, le jeu ramène toutes les matières à la même clarté ; une ardoise ou un rouge
sombres y étaient relevés avec toute leur teinte. Leur teinte est maintenant bridée quand la lumière manque (`tameAt`). Le casino n'est pas touché.

![Avant et après : le BAR, les tourniquets](captures/rue-noir.jpg)

## Les kiosques, les véhicules, l'horizon

Le kiosque est en bois peint, avec ses revues et un bandeau d'opaline. Son globe est posé là où les règles mettent la lampe : tout ce qui luit s'éteint avec elle. Voitures et fourgon ont la
forme exacte qui arrête un tir. Sur les toits, le pigeonnier et le réservoir ne sont plus des
cabanes unies. L'horizon perd ses volets verts et bleu canard, et la brume commence plus près : il reste un fond.

## Ce que cela coûte

| Rue | Avant | Maintenant | Plafond |
|---|---|---|---|
| Cran bas, vue médiane | 91 934 triangles | 82 983 | |
| Cran bas, la plus lourde | 170 780 triangles, 97 dessins | 136 885, 89 | 200 000, 100 |
| Cran haut, vue médiane | 150 258 triangles | 143 907 | |
| Cran haut, la plus lourde | 231 100 triangles, 129 dessins | 202 578, 118 | 280 000, 130 |

La rue entière compte 52 000 triangles, 42 000 au cran bas, kiosques et véhicules compris : moins que ce qu'elle remplace. Une voiture en demande 2 100, contre 4 644. Les anciennes palissades en coûtaient 26 000 à elles seules.

**À télécharger**, une seule fois : 0,5 Mo compressé pour le modèle, 1,9 Mo d'images au cran bas ; au cran haut, 5,5 de plus. Dans la salle d'attente, seul le lieu choisi arrive ;
tiré au sort, on ne prend que les modèles. **Mémoire vidéo** : douze feuilles au même format que celles du casino, 18 Mo au cran bas et 49 au cran haut d'après leur taille. Celles d'un lieu sont rendues
quand on le quitte.

## Vérifié

- Chaque volume retiré de l'ancien décor a son habillage, dans la petite et la grande zone ; rien de dessiné ne barre un passage sans volume (`lieux.test.ts`). Ce test a trouvé un
  lambris qui traversait la porte de deux boutiques.
- Aucun shader compilé en pleine partie (`programmes.ts`).
- `retard.ts` : sur 1 800 images, 34 où un morceau de décor arrive une ou deux images trop tard, contre 17 avant.
- La vitesse sur une vraie carte graphique n'a pas été mesurée : il n'y en a pas sur cette machine.

## Reste à voir

- Les poubelles vertes, le scooter et la machine à boissons sont des objets communs à plusieurs lieux : ils gardent l'ancien style.
- `aim.test.ts` échoue depuis les quatre volumes déplacés, sans la nouvelle rue : l'écart entre la caméra de l'écran et celle du serveur atteint 0,36 m pour 0,30 permis.
