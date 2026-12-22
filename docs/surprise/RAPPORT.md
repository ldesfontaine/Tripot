# TheHeist : rapport de la bêta 3

Concept, choix de caméra et modes : [`CONCEPT.md`](CONCEPT.md). Technique : [`ARCHITECTURE.md`](../ARCHITECTURE.md), partie 10.

**À essayer : tag `v0.8.0-beta.3`**, branche `beta`, jamais `main`. En mouvement : les trois GIF du [README](../../README.md).

```sh
scripts/try-tag.sh v0.8.0-beta.3     # copie à part, http://127.0.0.1:8790, le lien pour créer son compte s'affiche
```

Joueur loin, pour essayer : `TRIPOT_LAG_MS=75 TRIPOT_JITTER_MS=15 TRIPOT_LOSS=0.02` devant la commande (300 ms affichés).

## Ce qui change

- Le quatrième jeu est refait : voleurs déguisés contre vigiles, à la troisième personne, seul ou jusqu'à six, robots compris.
- Deux modes, **Chasse** et **Casse** ; trois lieux, **rue marchande**, **casino**, **station de métro**, chacun avec son événement.
- Personnages, animations, objets et décors modelés par l'atelier ; lumière propre à chaque lieu, aucun néon.
- Plateforme : le mot de bienvenue ne s'ouvre plus par-dessus une salle rejointe ou une partie reprise. Le jeu et ses modèles se
  chargent pendant l'attente en salle.

## Équilibre, mesuré par des robots

EQUILIBRE

## Coût par image (6 joueurs, 1920 × 1080, build de production)

| Lieu, cran | Calcul par image | Appels de dessin | Triangles |
|---|---:|---:|---:|
| Rue, haute | 2,8 ms | 88 | 213 175 |
| Rue, moyenne | 1,6 ms | 69 | 165 501 |
| Rue, basse | 2,6 ms | 62 | 146 336 |
| Casino, haute | 1,6 ms | 84 | 180 355 |
| Casino, moyenne | 1,5 ms | 81 | 180 341 |
| Casino, basse | 1,6 ms | 60 | 141 090 |
| Métro, haute | 1,7 ms | 80 | 151 853 |
| Métro, moyenne | 1,6 ms | 72 | 117 687 |
| Métro, basse | 1,5 ms | 52 | 69 626 |

Entrer en partie télécharge 775 à 845 Ko, d'avance si l'on attend en salle.

Pas de carte graphique ici : le temps est celui du code, pas de l'image. Au cran bas s'ajoute ce que ce tableau ne montre pas :
1,3 million de pixels au plus, pas de post-traitement, pas de carte d'ombres. Les images par seconde se lisent avec **F2**.

## Latence

Tableau dans [`ARCHITECTURE.md`](../ARCHITECTURE.md). À 300 ms : réaction immédiate, 0 prise injuste sur 8, 10 tirs droits sur 11.

## Agents joueurs

Agents Sonnet 5.6 neufs, sans explication, dans un vrai navigateur au ralenti.

**Premier cycle**, quatre personnes : une seule en Chasse (rue), une paire dont une à 300 ms (casino), une seule au Casse (métro).
Tout le monde a compris son but à la première image. Meilleur moment, cité par les quatre : devenir un objet au milieu des mêmes.

| Ce qui n'allait pas | Ce qui a changé |
|---|---|
| Vigile : on erre, sans piste (3 sur 4) | Le scanner dit aussi de quel côté ; une vitrine qu'on force s'entend et se voit ; vitrine vidée signalée 9 s |
| Les robots finissaient la manche en 35 s, les humains regardaient | Les voleurs robots se cachent entre deux coups ; manches de 70 à 115 s |
| Un tir ne disait rien | « Un vrai », « raté » ou « trop loin », à l'endroit visé ; temps offert et temps perdu affichés à côté du chrono |
| On suit des repères à travers les murs, on se perd | Chevrons au sol vers la première vitrine, puis vers l'issue ; étage indiqué ; conseil devant un rideau baissé |
| Pris de dos sans rien voir venir | Un vigile proche et hors champ est signalé au bord de l'écran |
| Caméra collée à la nuque, personnage qui disparaît | Dos au mur, la caméra monte |
| On traversait les vitrines ; une caisse s'appelait « vitrine » | Vitrines solides, vidées par devant ; chaque point a son nom |
| Points incompréhensibles, négatifs | Jamais sous zéro, barème dans « Commandes », égalité annoncée |
| Le mot de bienvenue s'ouvrait par-dessus la partie | Il attend de savoir si l'on reste à l'accueil |

SECOND

## Ce qui reste faible

FAIBLE
