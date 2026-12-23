# TheStick, le poids des coups

Retour des essayeurs : « échanges de coups un peu mous », « bonshommes petits ». Mesuré image par image, puis corrigé en
commençant par le plus faible. `pnpm tsx scripts/frappe.ts` donne les chiffres, avec un nom d'image en plus il dessine.

## Ce que font les bons jeux

| Principe | Ce que disent les sources | Ici, avant |
|---|---|---|
| Arrêt à l'impact | Smash Ultimate : dégâts × 0,65 + 6 images, soit 11 pour un coup de 9 %, 30 au plus ; Rivals of Aether 2 : 3 à 24 ([Hitlag][hitlag], [Dragdown][roa2]) | 4 |
| Projection | Smash Ultimate accélère les longs envols : départ très rapide, puis freiné ([Knockback][kb]) | presque constante |
| Tremblement | la victime tremble plus que l'autre, de moins en moins ; de côté au sol, de haut en bas en l'air ; le frappeur n'est jamais figé ([Sakurai, résumé][sakurai]) | faible, constant, toujours de côté |
| Pose | la victime prend sa pose de douleur au tout début de l'arrêt ([Hitlag][hitlag], [Sakurai, résumé][sakurai]) | aucune |

Je n'ai pas pu lire la vidéo de Sakurai elle-même, seulement un résumé. Les chiffres de Street Fighter et de Tekken trouvés
en ligne n'avaient pas de source : je ne m'en suis pas servi.

## Le maillon faible

La planche image par image l'a montré, pas les chiffres : **le coup portait avant que le bras soit tendu, et l'arrêt figeait
ce bras plié.** La victime, toute blanche pendant l'arrêt, cachait en plus sa propre pose.

| Avant, puis après | Poing, 0 % | Poing, 40 % | Poing, 90 % | Épée, 60 % |
|---|---:|---:|---:|---:|
| De l'appui au contact, en images | 5, puis 5 | 5, puis 5 | 5, puis 5 | 12, puis 12 |
| Arrêt du frappeur | 4, puis 7 | 8, puis 11 | 12, puis 16 | 12, puis 16 |
| Vitesse au départ, en px/s | 369, puis 593 | 803, puis 1 251 | 1 347, puis 2 056 | 1 300, puis 1 987 |
| Un quart de seconde après | 192, puis 333 | 645, puis 674 | 929, puis 884 | 877, puis 848 |
| Distance après 40 images, en px | 78, puis 128 | 252, puis 314 | 537, puis 553 | 515, puis 529 |
| Recul de la tête pendant l'arrêt, en px | 5, puis 11 | 8, puis 22 | 11, puis 32 | 15, puis 34 |

Le temps de réaction de la touche n'a pas changé. Le premier coup d'une manche repousse enfin ; un gros coup part une fois
et demie plus vite et arrive au même endroit. Au-delà de 150 %, on part un peu moins loin qu'avant (834 px au lieu de 1 076).

## Avec du lag, l'effet ne ment pas

Le contact se montre tout de suite : une petite étoile, un claquement, le corps qui commence à plier. C'est vrai de tout
coup. Le grand choc (arc, secousse, cadre qui saute, grave) n'arrive qu'à l'accord du serveur. L'arrêt couvre l'attente :

| Aller-retour | Accord après | Pendant l'arrêt | Grands coups refusés |
|---|---:|---:|---:|
| 0 ms | 2 images | 98 % | 4 % |
| 40 ms | 4 images | 99 % | 8 % |
| 80 ms, pertes 1 % | 6 images | 98 % | 5 % |
| 150 ms, pertes 2 % | 11 images | 60 % | 22 % |
| 300 ms, pertes 2 % | 21 images | 9 % | 33 % |

À 300 ms, le grand choc part donc quand l'autre s'envole. Avant, ces coups refusés avaient droit au grand effet complet.
50 à 80 coups par ligne : à prendre comme un ordre de grandeur.

## Taille à l'écran

Sur un écran de 1366 × 768, le bonhomme médian passe de 59 à 72 px, soit 22 % de plus. Le cadre serre davantage le terrain
et les terrains sont un peu moins larges. Qui sort du cadre a une pastille de sa couleur au bord, avec sa direction.

## Équilibre

Des robots, 30 manches par famille de terrain. Durée médiane d'une manche :

| Joueurs | La plus courte | La plus longue |
|---|---:|---:|
| 2 | 7 s (plateau, cage) | 21 s (cuvette) |
| 3 | 10 s (dalles) | 26 s (escalier) |
| 4 | 13 s (piliers) | 29 s (tour) |

À deux, les manches courtes ne sont pas réglées. Deux séries, de 60 puis 30 manches, donnent 9 puis 7 s au plateau, 11 puis
7 s à la cage, 8 puis 11 s aux dalles, 10 s au pont : l'écart entre séries est aussi grand que ce qu'on cherche à corriger.
Resserrer encore les terrains les raccourcissait à 6-8 s, je suis donc revenu en arrière. Les dalles ne sont toujours pas
tirées à trois : 9 puis 10 s, sans correction simple.

## Comparé à l'aveugle

Un agent neuf a vu cinq coups dans les deux versions, mélangées et sans étiquette, en images fixes.

- Il préfère la nouvelle cinq fois sur cinq.
- Sans le son, il range les coups par force presque sans faute : il n'inverse que deux voisins, le coup vers le haut et l'épée.
- Il a relevé trois défauts : le corps restait droit sur le coup vers le haut, l'étoile du plus gros coup était trop grande,
  les éclairs blancs fatiguaient.

Les trois ont été corrigés ensuite, et ces corrections n'ont pas été rejugées. Il ne pouvait juger ni le rythme, ni la
secousse, ni le son. Aucun humain n'a encore joué cette version.

Le même combat écrit, [avant](2026-12-23-frappe-avant.gif) et [après](2026-12-23-frappe-apres.gif).

[hitlag]: https://www.ssbwiki.com/Hitlag
[kb]: https://www.ssbwiki.com/Knockback
[roa2]: https://dragdown.wiki/wiki/RoA2/System_Mechanics/Hitting_the_Opponent
[sakurai]: https://nintendowire.com/news/2022/12/12/this-week-in-sakurai-12-5-12-11-fine-tuning-hit-stop-and-cheating-the-system/
