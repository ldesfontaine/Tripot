# MonoFlop aux vraies règles : ce qui a changé, équilibre mesuré le 23 décembre 2026

Réponse du propriétaire du projet à [l'étude](../etudes/regles-monoflop.md) : « on garde tout du vrai jeu, sauf le 7, on garde la tribu ».

## Méthode

1. Les règles ont d'abord été écrites en tests, depuis trois notices d'éditeur (1936, 2001, 2022), avant de toucher au jeu :
   `packages/shared/src/games/monoflop/officiel/regles.test.ts`. Un test par règle, avec sa phrase, son édition et sa page.
2. Un agent neuf a relu ces tests avec les notices seules. Cinq oublis comblés ; aucune phrase inventée.
3. Le moteur, l'écran, les robots et le tour automatique ont été adaptés jusqu'à ce que tout passe.

## Quatre maisons, puis un hôtel

Nous avions trois bâtiments et un hôtel. Il y en a maintenant quatre et un hôtel, comme l'original : chaque terrain porte donc
un vrai titre du jeu, sans loyer sauté, et le stock de 32 maisons et 12 hôtels a un sens. Les étages s'appellent « 1 maison » à
« 4 maisons », puis « hôtel ». Sur le plateau, le bâtiment se transforme toujours : case, maison, villa, villa avec sa case, hôtel.
Un point par maison, une barre pour l'hôtel.

## Équilibre, avant et après

`pnpm balance`, robots mêlés, du casse-cou au prudent, 40 tours. Des humains négocieront autrement : ce sont des ordres de
grandeur. Avant : 100 parties par taille de table. Après : 150.

| Avant → après | 2 joueurs | 3 | 4 | 5 | 6 |
|---|---:|---:|---:|---:|---:|
| Première maison, tour médian | 18 → 15 | 15 → 14 | 13 → 12 | 11 → 10 | 10 → 10 |
| Parties sans maison | 0 → 0 % | 0 → 1 % | 1 → 0 % | 0 → 0 % | 0 → 0 % |
| Étages bâtis, moyenne | 16 → 19 | 25 → 31 | 30 → 42 | 28 → 54 | 28 → 65 |
| Plus gros loyer, médiane | 1 850 → 3 300 | 3 740 → 7 500 | 5 830 → 9 500 | 7 150 → 11 500 | 10 340 → 15 000 |
| Faillites, moyenne | 0 → 0,1 | 0,1 → 0,7 | 0,4 → 1,6 | 0,6 → 2,9 | 1,0 → 3,7 |
| Première faillite, tour médian (après) | rare | 39 | 33 | 25 | 24 |
| Finies au dernier debout | 0 → 9 % | 1 → 15 % | 0 → 25 % | 1 → 43 % | 0 → 39 % |
| Premier sur deuxième, médiane | ×1,4 → ×1,5 | ×1,3 → ×1,7 | ×1,4 → ×2,9 | ×1,7 → ×6,6 | ×2,0 → ×5,0 |
| Le premier à mi-partie gagne | 78 → 68 % | 53 → 50 % | 47 → 57 % | 60 → 65 % | 59 → 69 % |
| Durée, à 25 s par tour de joueur (hypothèse) | 33 → 33 min | 50 → 49 min | 66 → 62 min | 83 → 70 min | 99 → 83 min |

Les doubles rejoués ne sont pas comptés dans la durée : un tour sur six est un peu plus long. Aucune des 750 parties ne s'est
bloquée.

**Ce que ça veut dire.** Les gros loyers ruinent vraiment. À quatre, une partie sur quatre finit au dernier debout ; à cinq ou six,
quatre sur dix. En contrepartie, à cinq ou six, le premier éliminé l'est en général vers le tour 24 sur 40, et il regarde la suite.
C'est le vrai Monopoly. Une limite de 30 tours raccourcirait cette attente ; l'option existe déjà.

## Reprise d'une ancienne partie

140 parties jouées par l'ancien moteur, arrêtées à un moment quelconque, ont été reprises puis finies par le nouveau. Aucune n'a
planté. La partie reprend au même tour, avec le même argent, les mêmes biens, les mêmes gages et les réglages de la salle. Un hôtel
reste un hôtel ; case, maison et villa deviennent une, deux et trois maisons. Les offres d'échange en cours tombent, et le journal
repart de zéro.

## Ce qui diffère encore de l'original

| Sujet | Chez nous | Pourquoi |
|---|---|---|
| Gares | Quatre tribus, 4 % de l'argent du visiteur par tribu | Choix du propriétaire |
| Compagnies | Aucune | Choix du propriétaire : le plateau reste |
| Plateau, prix d'achat, noms, taxes, effets des cartes | Les nôtres | Choix du propriétaire |
| Fin | Au dernier debout ; limite de tours ou de temps en option | La vraie règle. Les mesures de cette page, à 40 tours, datent d'avant |
| Loyer | Réclamé tout seul | Un loyer oublié serait une dispute, pas un jeu |
| Bâtir hors de son tour | Pas pendant un achat, une dette ou une enchère | Le serveur doit savoir ce qui se paie |
| Dernières maisons | Aux enchères dès que ce que les joueurs peuvent poser et payer dépasse ce qu'il reste | Le jeu ne peut pas deviner qui en veut : il leur demande |
| Enchères | Chronomètre, pas de 10 F | Jouer en ligne |
| Ordre de jeu | Tiré au sort | Même effet qu'un lancer de dés |
| Dette en terrains | Par un échange avec le créancier | Même résultat, prix accepté par les deux |
| Dû à plusieurs joueurs à la fois | L'argent se partage, les biens vont aux enchères | Nos cartes seules le permettent ; les notices n'en parlent pas |

## Sans limite de tours

La limite est désormais éteinte par défaut. `pnpm balance 60 tous 0`, 300 parties de robots : toutes finissent au dernier
debout, aucune n'atteint 1 000 tours de table.

| | 2 joueurs | 3 | 4 | 5 | 6 |
|---|---:|---:|---:|---:|---:|
| Tours de table, médiane | 60 | 49 | 52 | 41 | 46 |
| 9e décile | 81 | 85 | 72 | 60 | 76 |
| La plus longue | 140 | 98 | 94 | 88 | 86 |
| Durée à 25 s par tour de joueur (hypothèse), médiane | 49 min | 58 min | 72 min | 73 min | 93 min |
| 9e décile | 67 min | 94 min | 103 min | 104 min | 120 min |

Ce sont des robots : ils échangent peu et acceptent ce qui les arrange. Des amis qui refusent tout échange joueront plus
longtemps.

## La banque « comme la boîte »

300 parties de robots par ligne, sans limite de tours. `pnpm balance 300 <joueurs> 0 <boite|illimitee|montant>`.
« Sans le sou » : part des arrêts sur un terrain libre que le joueur ne peut pas payer.

| Caisse | Joueurs | Caisse vidée | Parties avec un paiement réduit | Sans le sou | Premier tour où ça arrive (médiane) | Tout vendu au tour (médiane) |
|---|---:|---:|---:|---:|---:|---:|
| Boîte | 2 | 0 | 0 | 28 % | 11 | jamais |
| Boîte | 4 | 0 | 0 | 9 % | 13 | 29 |
| Boîte | 6 | 1 | 1 | 3 % | 20 | 20 |
| Illimitée | 2, 4, 6 | | | 28, 9, 3 % | 11, 13, 20 | jamais, 29, 20 |
| 20 000 F | 2, 4, 6 | 0, 3, 10 | 0, 3, 10 | 28, 9, 3 % | 11, 13, 20 | jamais, 29, 20 |
| 0 F | 2, 4, 6 | 297, 298, 295 | 25, 34, 59 | 28, 9, 3 % | 11, 13, 19 | jamais, 29, 20 |

**Le vrai montant ne change rien.** Les achats, les taxes et les maisons rendent l'argent à la caisse plus vite qu'elle ne
le verse. Même vide au départ, elle ne réduit un paiement que dans une partie sur dix à une sur cinq. Aucun montant de
banque ne répond à « tout le monde peut tout acheter » : ce que les joueurs ont en poche ne dépend pas d'elle.

**Ce qui se sent : l'argent de départ** (réglage déjà là, banque comme la boîte). Rien n'est changé par défaut.

| Départ | Sans le sou, à 2, 4, 6 | Premier tour | Tout vendu au tour |
|---|---|---|---|
| 15 000 F (défaut) | 28, 9, 3 % | 11, 13, 20 | jamais, 29, 20 |
| 10 000 F | 43, 23, 11 % | 6, 5, 5 | 79, 29, 20 |
| 7 000 F | 53, 41, 31 % | 4, 4, 3 | 73, 30, 19 |

Sur les 300 parties à six avec la banque illimitée, une n'était pas finie au tour 1 000. Aucune avec la boîte (la plus
longue : 454 tours de table).
