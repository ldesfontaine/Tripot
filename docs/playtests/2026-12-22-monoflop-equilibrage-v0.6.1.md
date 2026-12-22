# MonoFlop 0.6.1 : adoucir la fin de partie

Constat du playtest 0.6.0 : un loyer d'hôtel de 12 900 F et l'héritage d'une faillite décident de la
partie. Les robots d'alors, prudents et sans échange, ne le montraient pas (plus gros loyer : 5 160 F).
Ceux de `pnpm balance` prennent maintenant des risques et s'échangent des terrains ; ils retrouvent ce
que les joueurs ont vu.

## Réglages comparés (4 joueurs, 30 tours, 300 à 400 parties chacun)

| Réglage | Plus gros loyer, médiane et 9e décile | Loyers ≥ 1/4 du départ | Faillites | Un loyer change le vainqueur |
|---|---:|---:|---:|---:|
| 0.6.0 | 6 480 et 11 610 F | 2,8 | 0,77 | 16 % |
| Hôtel à 2,2 fois le prix au plus | 5 950 et 10 340 | 2,7 | 0,67 | 17 % |
| Région : +25 % au lieu de +50 % sur l'hôtel | 6 480 et 11 480 | 2,9 | 0,73 | 16 % |
| Un niveau par terrain et par tour | 5 360 et 9 560 | 2,2 | 0,50 | 15 % |
| Créancier remboursé, sans plus | 6 480 et 11 610 | 2,8 | 0,77 | 16 % |
| Pas de chantier sur un bien hérité avant un tour | 6 480 et 11 610 | 2,8 | 0,77 | 16 % |
| Loyer plafonné au tiers du patrimoine du visiteur | 6 130 et 8 930 | 2,9 | 0,11 | 21 % |
| **Un niveau par tour, hôtel à 2,2, créancier remboursé** | 5 160 et 8 930 | 2,2 | 0,48 | 17 % |

L'héritage pèse peu sur le vainqueur : l'héritier gagne surtout parce qu'il encaissait déjà les loyers.
Limité à la dette, il n'offre toutefois plus une région entière qu'une fois sur dix, contre 44 % avant.
Le plafond au tiers du patrimoine supprime presque les faillites, mais donne plus de parties jouées sur
un seul loyer : écarté.

## Avant et après (moteur définitif, 700 parties par ligne)

| Joueurs | Version | Plus gros loyer, médiane et 9e décile | Part du patrimoine de qui paie | Il en coûte la moitié ou plus | Faillites | Premier sur deuxième | Un loyer change le vainqueur |
|---:|---|---:|---:|---:|---:|---:|---:|
| 4 | 0.6.0 | 6 480 et 11 610 F | 33 % | 22 % des parties | 0,78 | ×1,58 | 16 % |
| 4 | 0.6.1 | 5 100 et 9 570 F | 24 % | 13 % | 0,41 | ×1,47 | 13 % |
| 5 | 0.6.0 | 7 740 et 12 690 F | 39 % | 30 % | 1,51 | ×1,67 | 14 % |
| 5 | 0.6.1 | 5 780 et 10 580 F | 30 % | 20 % | 0,87 | ×1,45 | 15 % |
| 6 | 0.6.0 | 9 180 et 14 990 F | 41 % | 37 % | 2,29 | ×1,70 | 15 % |
| 6 | 0.6.1 | 6 450 et 14 190 F | 33 % | 25 % | 1,34 | ×1,45 | 12 % |

Les gros loyers restent (1,8 par partie à 4, contre 3), ils ruinent deux fois moins souvent, et les
écarts se resserrent. Limite : la part des parties où un seul loyer change le vainqueur ne bouge
presque pas (l'écart est dans le bruit), justement parce que les patrimoines finissent plus proches.
