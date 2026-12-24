# TheHeist : le dehors

Fait le 24 décembre 2026 sur `ldesfontaine/heist-dehors`, à partir des volumes d'`outside.ts`.

![Le fourgon, la façade, le parvis, une entrée ; casino, métro, rue](captures/dehors.jpg)

Les voleurs partent d'une rue de commerces fermés, tournent au coin, et découvrent la façade : la marquise et l'enseigne du casino, la gare de brique et son horloge, le mur des cours derrière la rue.
Chaque entrée a sa lanterne et un seuil clair, pour qu'on la repère de loin.
Les boutiques sont closes, jamais vides : une glace, un store, un voilage, une grille ou un rideau de fer, et une porte. Les vitres renvoient la rue.
Devant chaque bâtiment, quelques choses posées hors des lignes de course : bancs, bornes, caisses, une colonne d'affiches, un fourgon derrière la rue.

## Comment c'est fait

`art/blender/dehors/kit.py` bâtit les trois quartiers sur les volumes de `maps.ts`, avec les façades et les douze feuilles de la rue : `sh art/blender/dehors.sh [casino|metro|rue|portes]`, une demi-minute par lieu.
Aucune règle ne lit la lumière dehors, donc elle est cuite une fois : becs de gaz, fenêtres, enseignes, lune et rebonds. Le jeu n'a plus qu'à lire une couleur par sommet (`outdoors.ts`).

| | Casino | Métro | Rue |
|---|---|---|---|
| Triangles au cran bas, tout le quartier | 40 300 | 41 700 | 40 700 |
| Modèle à télécharger, compressé | 0,5 Mo | 0,6 Mo | 0,5 Mo |

Trois appels de dessin, quatre si une entrée est condamnée : le quartier, le ciel, les vantaux, les rideaux de fer. S'y ajoutent les feuilles de la rue en petite taille, 1,9 Mo, partagées par les trois lieux. Dedans et dehors ne se dessinent ensemble que le temps
d'une porte.

Le reflet des vitres est calculé, pas filmé : des façades supposées à neuf mètres, leurs fenêtres, leurs becs de gaz et le ciel (`across`, dans `outdoors.ts`).
`portes.glb` tient le vantail des entrées, qui pivote avec la porte du jeu, et le rideau de fer de celles qui ne servent pas dans cette zone.

## À savoir

- Un mur percé dans `maps.ts` demande de relancer le modèle du lieu et celui du dehors. `lieux.test.ts` vérifie que rien de dessiné ne barre une entrée.
- La vitesse sur une vraie carte graphique n'a pas été mesurée.
