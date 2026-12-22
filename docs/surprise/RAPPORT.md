# TheHeist : rapport de la bêta 3

Concept, choix de caméra et modes : [`CONCEPT.md`](CONCEPT.md). Technique : [`ARCHITECTURE.md`](../ARCHITECTURE.md), partie 10.

**À essayer : tag `v0.8.0-beta.3`**, branche `beta`, jamais `main`. En mouvement : les trois GIF du [README](../../README.md).

```sh
scripts/try-tag.sh v0.8.0-beta.3     # copie à part, http://127.0.0.1:8790, le lien pour créer son compte s'affiche
```

Joueur loin, pour essayer : `TRIPOT_LAG_MS=75 TRIPOT_JITTER_MS=15 TRIPOT_LOSS=0.02` devant la commande (300 ms affichés).

## Ce qui change

- Le quatrième jeu est refait : deux équipes, **une** cible à voler puis à sortir par la seule issue ouverte, à la troisième personne.
- **La lumière décide de qui se voit** : lampes torches, interrupteurs, disjoncteur, lampes qu'on casse. Le serveur n'envoie jamais la place
  d'un joueur qu'on ne voit pas.
- Deux classes par camp ; la métamorphose est devenue un pouvoir de dix secondes. Personne n'attend plus de quinze secondes.
- Trois lieux, casino, rue marchande et station de métro, chacun en deux tailles selon le nombre de joueurs.
- Aucun robot ne prend la place d'un joueur ; une ronde lente dans les grandes zones, réglable.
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

La version précédente avait eu un premier cycle de quatre personnes ; ses règles ont disparu, il ne compte plus ici.

SECOND

## Ce qui reste faible

FAIBLE
