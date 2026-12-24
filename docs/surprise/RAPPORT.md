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

Des robots vifs à toutes les places : réaction de 180 ms, visée sûre. Soixante-quatre ou quatre-vingts manches par case, trente-deux pour le casino à six, part gagnée par les voleurs.

| Joueurs | Casino | Rue | Métro |
|---|---:|---:|---:|
| 2 (un contre un) | 51 % | 41 % | 48 % |
| 3 (deux contre un) | 46 % | 57 % | 44 % |
| 4 (deux contre deux) | 46 % | 55 % | 49 % |
| 5 (trois contre deux) | 53 % | 49 % | 56 % |
| 6 (quatre contre deux) | 50 % | 44 % | 48 % |

L'objectif était de 40 à 60 % : les quinze cases y sont. La rue à deux est au bord : une vie de plus aux voleurs la ferait passer à 68 %. À cinq, on joue dans la petite zone ; les lieux entiers sont réservés à six. À cet effectif de manches, une case se lit à six points près. Trois contre trois donne 13 à 16 % aux voleurs :
à six, le jeu reste à quatre contre deux.

## Peut-on se cacher ?

Un voleur simulé qui ne cherche qu'à ne pas être vu, contre des vigiles vifs. `scripts/theheist/discretion.ts`.

| Joueurs | Casino | Rue | Métro |
|---|---|---|---|
| 2 | 25 s ; 30 % | 22 s ; 5 % | 24 s ; 15 % |
| 3 | 34 s ; 8 % | 41 s ; 23 % | 37 s ; 19 % |
| 4 | 28 s ; 5 % | 31 s ; 0 % | 45 s ; 5 % |
| 5 | 34 s ; 12 % | 32 s ; 4 % | 36 s ; 4 % |
| 6 | 46 s ; 0 % | 56 s ; 12 % | 50 s ; 0 % |

Vingt à vingt-six voleurs par case : ordre de grandeur, pas plus. Un voleur sur dix se fait voir avant huit secondes au casino à deux, quatre et cinq, et dans la rue à deux. Temps médian sans être vu depuis le départ, puis part des voleurs qui prennent la cible sans l'avoir jamais été. Avant les nouveaux lieux, un
seul voleur sur plus de trois cents y arrivait, tous lieux confondus. Face à deux vigiles, cela reste rare : il faut s'y mettre à plusieurs,
ou accepter d'être vu et courir.

| Lieu | Routes vers la cible, petite et grande zone | Qu'un vigile immobile tient au plus |
|---|---:|---:|
| Casino | 5 et 4 | 3 et 3 |
| Rue | 4 et 4 | 2 et 2 |
| Métro | 4 et 3 | 3 et 2 |

Plans vus de dessus : [`plans/`](plans/).

## Coût par image (6 joueurs, 1920 × 1080, build de production)

| Lieu, cran | Calcul par image, médiane | Au mieux | Appels de dessin | Triangles |
|---|---:|---:|---:|---:|
| Rue, haute | 5,4 ms | | 85 | 103 664 |
| Rue, moyenne | 4,0 ms | | 105 | 159 819 |
| Rue, basse | 3,5 ms | | 81 | 113 712 |
| Casino, haute | 7,1 ms | 3,0 ms | 79 | 108 733 |
| Casino, moyenne | 3,6 ms | 2,8 ms | 89 | 117 580 |
| Casino, basse | 5,9 ms | 5,0 ms | 64 | 87 008 |
| Métro, haute | 7,1 ms | 3,6 ms | 73 | 103 105 |
| Métro, moyenne | 3,5 ms | 2,9 ms | 75 | 100 221 |
| Métro, basse | 3,6 ms | 2,4 ms | 84 | 137 486 |

Budgets : 6 ms, 130 appels et 280 000 triangles ; 100 appels et 200 000 triangles au cran bas. Dessins et triangles tiennent partout. **Le calcul
dépasse 6 ms en médiane au cran haut, au casino et au métro** : la machine d'essai était très chargée, et le temps mesuré
compte aussi ces autres travaux. Au mieux des six relevés, celui que le reste dérange le moins, tout tient. Mesurés dans la même place, les anciens personnages
donnent 9,2 ms au même endroit : les nouveaux ne sont pas en cause. À confirmer sur une machine calme.

Entrer en partie télécharge 1,2 à 1,4 Mo, d'avance si l'on attend en salle.

Pas de carte graphique ici : le temps est celui du code, pas de l'image. Au cran bas s'ajoute ce que ce tableau ne montre pas :
1,3 million de pixels au plus, pas de post-traitement, pas de carte d'ombres. Les images par seconde se lisent avec **F2**.

## Latence

Tableau dans [`ARCHITECTURE.md`](../ARCHITECTURE.md). La réaction est immédiate à toute distance. Un banc fait sortir un joueur de derrière un
muret ou un pilier, puis le recache : à 0, 150 et 300 ms, aucun coup ne le touche une fois caché. Avec 2 % de paquets perdus, cela arrive encore,
rarement : le serveur apprend trop tard qu'il s'est baissé.

## Agents joueurs

Agents Sonnet 5.6 neufs, sans explication, dans un vrai navigateur au ralenti.

La version précédente avait eu un premier cycle de quatre personnes ; ses règles ont disparu, il ne compte plus ici.

**Casino à deux, un joueur à 300 ms.** Le voleur a traversé 19 secondes dans l'ombre, assommé le vigile trois fois, pris la caisse et gagné la manche.
Son meilleur moment : voir le coffret dans son dos et lire « La cible te trahit ». Ce que les deux ont signalé, et ce qui a changé :

| Gêne | Correction |
|---|---|
| Caisse cherchée 15 à 40 s : « sous l'horloge » trompait | Texte « sous l'enseigne CAISSE », enseigne allumée |
| Assommé sans savoir d'où | Arc rouge du côté du coup |
| Caméra dans l'horloge ou l'enseigne | Elle passe devant |
| Grille ouverte, mais comment passer ? | « Maintiens C pour te baisser, et passe » |
| « garder : », « Retours » incompris | « Maintiens E », « Vies » |
| 40 s de garde sans rien | Lampes qui lâchent dès 35 s, passages ouverts signalés |
| Fusée sans lumière visible | Corrigée avec la nouvelle image du casino |

**Casino à cinq, une manche entière : trois agents et deux automates.** Tous ont compris but, classe et lumière dès le premier écran, et suivi leurs
équipiers à travers les murs. Meilleurs moments : se retrouver déguisé à côté de la caisse devant un vigile qui repart ; voir le vigile tomber
pendant qu'une équipière reprend la caisse. Les vigiles ont gagné en une minute, un automate faisant l'essentiel. Ce qui a changé depuis :

| Gêne | Correction |
|---|---|
| « Dans l'ombre » sur un sol presque blanc (trois joueurs) | Marbre assombri : clair veut dire éclairé |
| Assommé sans comprendre | « Assommé par Max, dans le dos », arc rouge plus long |
| Caisse mal repérée une fois devant | Lueur douce dans la vitrine et au sol |
| Déguisé, mais en quoi ? | « Déguisé : poubelle », et « tu bouges » |
| Lieu vide à cinq, porteur introuvable | Petite zone ; la cible portée tinte toutes les cinq secondes |
| Rideau de fer pris pour un mur | Vraies lames, et la consigne de se baisser |
| Sortie introuvable | Enseigne SORTIE allumée au-dessus de la bonne porte |

Le banc a ses limites : la machine donnait 0,5 à 4 secondes de latence, et les agents ne voient qu'une image après chaque geste. Un arc rouge ou un
éclair leur échappe souvent.

## Ce qui reste faible

- **Fluidité non mesurée.** Pas de carte graphique ici : temps de calcul, dessins et triangles tiennent dans les budgets, mais les images par
  seconde ne se verront que sur les vraies machines (**F2**).
- **Peu de joueurs neufs.** Des agents, sur un banc lent qui affichait 0,3 à 6 secondes de latence. Le métro n'a été joué par aucun d'eux.
- **Les robots ne sont pas des gens.** L'équilibre et la discrétion viennent de robots ; de vrais amis joueront autrement, surtout à deux.
- **Manches courtes.** Entre robots vifs, 35 à 100 secondes selon le lieu et l'effectif ; un joueur éliminé pour de bon regarde la fin.
- **Se faire voir face à deux vigiles** reste la règle : 0 à 12 % des vols passent inaperçus.
- **De dos et sans lampe, un vigile ressemble à un voleur** : un agent neuf répond juste, sûr à 65 % depuis
  qu'il porte des bandes claires, contre 55 % avant.
- **Repères demandés, refusés exprès.** Presque tous les joueurs neufs réclament des flèches ou des marqueurs vers la cible et les sorties. Le lieu
  répond par des enseignes allumées, une lueur et des bruits.
