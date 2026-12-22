# Jour de paie : d'où viennent les noms

Les cases et les cartes portent les noms du jeu de société d'époque chaque fois que l'effet s'y prête. Les règles, les
textes des cartes et les dessins sont les nôtres ; le nom du jeu reste « Jour de paie ».

Deux listes complètes vivent dans `packages/shared/src/games/jour-de-paie/names.ts`. Changer sa dernière ligne
(`NAMES = FRANCS` ou `NOTICE_2014`) change tout d'un coup : plateau, paquets, cartes, règles, journal.

**F, édition en francs, celle qui sert.** Pas de notice d'éditeur retrouvée ; trois sites donnent les mêmes noms :
[regledujeu.fr](https://www.regledujeu.fr/la-bonne-paye/),
[regles-de-jeux.com](https://www.regles-de-jeux.com/regle-la-bonne-paye/),
[fetedujeu.org](https://www.fetedujeu.org/jeux-societe/la-bonne-paye/).

**N, notice officielle de l'édition Hasbro de 2014** ([PDF](https://i6.cdscdn.com/imagesOK/notice/la-bonne-paye-5010994858735.pdf)).
Elle comble les trous de F.

| Avant | Liste F, en service | Liste N | D'où vient le nom en service |
|---|---|---|---|
| Cartes Courrier | Courrier | Courrier | F |
| Cartes Affaire | Transaction | Acquisition | F |
| Cartes Malus (Tuiles) et Bonus (Chance) | Évènement, un paquet rouge et un bleu | Évènement | N : F n'a pas de cartes de ce genre |
| Prêt | Prêt | Prêt | F |
| Début du mois | Départ | Départ | F |
| Courrier (1, 3, 8, 16, 22, 29) | Jour de courrier | Courrier | F |
| Bonne affaire (2, 10, 19, 25) | Transactions | Acquisition | F |
| Tuile (5, 18, 27), Coup de chance (11, 21) | Quoi de neuf ? | Quoi de neuf ? | N : absent de F |
| Petites annonces (6, 13, 24) | Faites vos ventes | Vendez ! | F |
| Loterie de quartier (4) | Loterie | Loterie | N : dans F, on y encaisse des billets, un autre principe |
| Dimanche (7) | Dimanche | Dimanche | F |
| Pari sportif (9) | Partie de dé | Partie de dé | F |
| Vide-grenier (15) | Vendez ! | Faites vos ventes | N : F n'a qu'une sorte de case de vente |
| Apéro chez les voisins (20) | Caisse électorale : chacun cotise, puis on vote | Caisse électorale | F |
| Jour de paie (31) | Jour de paye | Jour de paye | F |

Sans équivalent dans aucune des deux éditions, gardés tels quels : Soldes (12), Mini-jeu (14, 30), Contrôle fiscal (17),
Pause café (23), Cadeau empoisonné (26), Journée de la banque (28).

Noms d'époque non repris, faute d'effet comparable : Changement d'heure, Billets gagnants à la loterie (F), Joyeux
anniversaire, Course de vélo (N).
