# Garder le décor en image

Étude du 23 décembre 2026, à la demande du propriétaire : « un cache des animations […] parce que c'est toujours les mêmes ». Pas de carte graphique sur la
machine d'essai : on donne des images dessinées, des appels de dessin, des triangles, et le temps d'un **calcul des pixels par le processeur**, qui ne vaut
que pour comparer deux façons de faire. Aucun chiffre ici ne dit combien d'images par seconde fait une vraie machine.

## Ce qui bouge tout seul

| Jeu | Décor vivant | Au repos, avant ce travail |
|---|---|---|
| MonoFlop | la mer, 3 voiliers et leur sillage, bateaux et bouées au mouillage, dauphins, poissons, tortue, cercle du tour ; et, sur toute l'image, un balancement de caméra de moins d'un degré, la lanterne, l'ombre des palmes | s'arrête six secondes après la dernière action |
| Jour de paie | rien | s'arrête en une seconde |
| TheStick, TheHeist | tout bouge, c'est l'action | sans objet : pause ou fin, ils cessent de dessiner |

**La mer s'arrête donc déjà.** Le travail se fait juste avant. Après un trajet de neuf cases, MonoFlop dessinait encore **506 images entières** : deux fois
plus que pendant le trajet (258). La caméra rentre, puis la mer vit seule, et chaque image recalculait la table, l'île, les 38 cases et les maisons pour
quelques bateaux qui avancent d'un pixel.

## Les trois idées

| | Ce que ça donne | Verdict |
|---|---|---|
| **Décor fixe en image, seul le vivant se redessine** | Une image coûte 14 appels au lieu de 65, 6 700 triangles au lieu de 326 000, un cinquième du calcul des pixels. Mémoire : 12 octets par pixel | **Fait** |
| **Mer en boucle précalculée** | Huit secondes à 15 images par seconde, dans le seul rectangle de la mer (un quart de l'image) : environ 155 Mo à 1440 × 900. La filmer coûte autant que la jouer, il faut la refaire dès que la caméra bouge, et on s'arrête après six secondes : elle ne serait jamais rentabilisée. En plus, les vagues ne bouclent pas | Non |
| **Cadence plus basse** | 15 images par seconde au lieu de 24, une fois le décor gardé : 3 % de moins après un coup. Les dauphins sautent alors de dix pixels d'une image à l'autre | Non pour la mer. Oui là où l'œil ne perd rien, voir plus bas |

## Ce qui est en place

1. **Le décor gardé** (`common/three/backdrop.ts`). Une fois l'action finie et la caméra posée, tout ce qui est immobile est photographié, couleur et
   profondeur. Chaque image ne redessine que l'eau et ce qu'elle porte. La photo retient, pixel par pixel, la part prise par le décor : l'eau se glisse
   dessous, et le rivage garde son lissage. Un geste, une case survolée, un réglage : la photo est jetée. Un autre plateau s'en sert en disant ce qui vit
   chez lui (`living`).
2. **Le flou de profondeur ne se calcule plus en vue d'ensemble.** Il ne dépassait pas un quart de pixel et demandait 60 lectures d'image par pixel ; il
   reste en gros plan. Sans lui, 0,35 % des couleurs changent de plus de 4 sur 255, sur des arêtes. Il vaut pour les deux plateaux.
3. **La fin du retour de caméra à 24 images par seconde.** Tant que l'image glisse de moins d'un pixel d'une fois sur l'autre, en faire soixante ne se
   voit pas (`CameraRig.glide`, vérifié par un test). Il vaut pour les deux plateaux.
4. **La cadence pleine s'arrête 0,4 s après l'action**, au lieu de 1,2 s ; une souris qui passe sur un plateau endormi réveille la mer, pas la cadence pleine.

## Mesures

MonoFlop, qualité haute, 1440 × 900 (`scripts/mesures-decor.ts`) :

| Moment | Avant : images entières | Après : entières | Après : à décor gardé | Triangles |
|---|---:|---:|---:|---:|
| Un trajet de neuf cases | 258 | 250 | 0 | 80 → 77 M |
| Ensuite, jusqu'au silence | 506 | 266 | 111 | 164 → 87 M |
| Une souris qui flâne quatre secondes | 457 | 210 | 121 | 149 → 70 M |

En qualité basse, le compte est le même : 268 entières et 110 gardées après le trajet.

Jour de paie n'a rien à garder en image, mais profite du reste : 376 → 264 images après un trajet (30 % de moins), 374 → 286 quand la souris flâne.

Une image à décor gardé compte pour un cinquième d'une image entière : après un coup, c'est donc environ **43 % de calcul en moins**, et **49 %** quand la
souris flâne, avant même le gain du flou.

Même instant, dessiné des deux façons, à 1000 × 640 (`pnpm e2e:decor` le revérifie) : en qualité haute, l'écart moyen est de 0,05 sur 255, et 121 pixels sur
640 000 s'écartent de plus de 12 ; en basse, 67. Ce sont des points isolés, sur des arêtes. Calcul des pixels par le processeur, décor gardé contre image
entière : 445 ms contre 2 183 en haute (un cinquième), 177 contre 1 740 en basse (un dixième).

Mémoire de la carte graphique, à 1440 × 900 : 78 Mo de cibles de rendu, plus **15 Mo** pour la photo. En qualité basse, sans post-traitement, la photo porte son propre
lissage : 40 octets par pixel, soit 50 Mo au plafond de 1,3 million de pixels. Elle n'existe que chez MonoFlop, et part avec le plateau.

## Et une mer qui ne s'arrêterait jamais, à 15 images par seconde ?

Ce serait peu, mais pas rien : l'équivalent de **trois images entières par seconde**, contre zéro aujourd'hui et soixante quand on joue. Surtout, la carte
graphique ne se rendormirait plus. Pour un portable qu'on ne doit pas entendre, la mer continue de s'arrêter au bout de six secondes, et reprend au premier
geste. Si le propriétaire la préfère vivante en permanence, c'est une ligne à changer (`ALIVE_REST`, `stage3d.ts`).

## À vérifier sur une vraie carte graphique

F2 en partie, « Copier le relevé » : le temps de la carte graphique par image, quand le navigateur le donne, juste après un coup puis trois secondes plus
tard. Le second doit être nettement plus petit.
