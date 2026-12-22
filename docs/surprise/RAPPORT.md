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

COUT

Pas de carte graphique ici : le temps est celui du code, pas de l'image. Au cran bas s'ajoute ce que ce tableau ne montre pas :
1,3 million de pixels au plus, pas de post-traitement, pas de carte d'ombres. Les images par seconde se lisent avec **F2**.

## Latence

Tableau dans [`ARCHITECTURE.md`](../ARCHITECTURE.md). À 300 ms : réaction immédiate, 0 prise injuste sur 8, 10 tirs droits sur 11.

## Agents joueurs

AGENTS

## Ce qui reste faible

FAIBLE
