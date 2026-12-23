# Jour de paie : les règles et leurs sources

Jour de paie suit les règles de La Bonne Paye, **édition en francs**, d'après la notice d'éditeur de 1996 (8 pages,
[PDF](https://ludosierre.ch/zwook/liens/catalogue/1656/texte_fck/image/labonnepaye.pdf)). Les textes des cartes, les
dessins et le nom du jeu sont les nôtres.

La comparaison faite avant ce changement est dans [`etudes/regles-jour-de-paie.md`](etudes/regles-jour-de-paie.md).

## Où sont les règles

- **Les essais** : `packages/shared/src/games/jour-de-paie/regles-officielles.test.ts`. Un essai par règle, avec la phrase
  de la notice et sa page. Ils parlent à une table (`table-officielle.ts`) qui a le vocabulaire de la notice, pas celui du
  moteur. **Ils ne changent que si la notice a été mal lue.**
- **Le moteur** : `engine.ts`. **Les cartes** : `cartes.json`. **Le plateau** : `board.ts`.

## Nos montants

La paye de 6 500 F devient 2 000 ¤. Tout le reste suit à 1 000 F = 300 ¤.

| Dans la notice | Chez nous |
|---|---:|
| Paye, et argent de départ : 6 500 F | 2 000 ¤ |
| Caisse électorale : 1 000 F par joueur | 300 ¤ |
| Partie de dé : 2 000 F | 600 ¤ |
| Frais d'un retrait du livret : 1 000 F | 300 ¤ |
| « En cas de besoin » : mise inférieure à 2 000 F | moins de 600 ¤ |
| Prêt : 10 000 F | 3 000 ¤ |
| Cheval de course : 14 000 F, 28 000 F, commission 1 400 F | 4 200 ¤, 8 400 ¤, 420 ¤ |

## Ce que la notice ne dit pas, et ce qu'on a choisi

Chaque choix est aussi écrit « Choix : » à côté de son essai.

| Point | Choix | Pourquoi |
|---|---|---|
| Un 6 lancé pour autre chose que son déplacement | Il gagne la cagnotte | « Au premier joueur qui, avec le dé, fait un 6 », sans autre condition. 2005 et 2014 n'excluent que leur loterie |
| Égalité à la partie de dé ou à la commission | Les premiers relancent | « Celui qui obtient le meilleur score » : un seul gagnant |
| Taux des prêts | 10 % (réglable) | Donné en 2005 et 2014 |
| Intérêts le premier mois d'un prêt | Dus | 1996 : « à la fin du mois ». Seules les éditions suivantes en dispensent |
| Échéance d'un prêt | Le 31 du deuxième mois après celui de l'emprunt | « Pendant le mois […] et durant les 2 mois suivants » |
| Emprunter le jour d'une échéance | Interdit, même pour ses factures | Sinon un prêt « pour les factures » rembourserait l'ancien |
| « Épargnes suffisantes pour payer ses dettes » | Dettes : factures en main, prêts, et prix de la transaction proposée | Permet de « combiner » livret et prêt pour acheter |
| Rembourser une partie | Par prêt entier, le 31 | Un prêt est une carte. 2005 et 2014 : « par tranche » |
| Verser le 23 même | Permis, sans intérêts ce mois-ci | Intérêts « avant la case 23 », interdit « après le 23 » |
| Frais d'un retrait le 31 | Dus | « Pour tout retrait » |
| Prime d'assurance | Payée le 31, une seule fois, la carte se garde | Page 5 : les primes se règlent « à la fin du mois » |
| Qui n'a pas de quoi payer avant le 31 | Son livret s'il suffit, sinon un prêt, d'office | La contribution « ne peut être évitée » |
| Sur Départ au changement d'heure | Une paye, et rien d'autre ; le pion reste au Départ | Les comptes du mois sont déjà faits |
| « Juste valeur » d'une carte sans acheteur | Valeur réelle, ou prime pour une assurance | |
| Celui qui a fini ses mois | Il verse encore à la caisse et lance encore avec la table, mais ne recule plus | « Tout le monde », « tous les joueurs » |
| Transactions gardées à la fin | Ne valent rien | Absentes du bilan ; à rendre en 2005 et 2014 |
| Un seul joueur encore en jeu | Il a gagné, la partie s'arrête | |

## Le plateau

La notice ne donne que quelques jours. Le 1er est un lundi, puisque le 30 est un mardi et le 31 un mercredi.

- **Donnés par la notice de 1996 :** caisse électorale le 8, partie de dé le 10, billets de loterie le 30, paye le 31, les
  quatre dimanches, une case Transactions juste avant le changement d'heure.
- **D'après 2005 et 2014 :** changement d'heure le 26, Transactions le 25.
- **À nous :** les 21 autres jours, avec les seules cases de l'original : 11 jours de courrier (21 lettres en tout), 5
  transactions, 5 ventes.

Pour coller à une vraie photo du plateau, il suffit de corriger le tableau `OFFICIAL` de `board.ts` : une ligne par semaine,
une case par jour.

## Règles maison

Nos ajouts ne sont pas dans l'original. Une option de la salle, « Règles maison », coupée par défaut, les rallume d'un bloc :
évènements, mini-jeux, Soldes, Contrôle fiscal, Pause café, Cadeau empoisonné, Journée de la banque, vote à la caisse
électorale, le plus endetté qui ouvre chaque mois, et fin raccourcie (trois tours une fois qu'un joueur a fini). Leurs cases
prennent la place de courriers, de transactions et de ventes ; les jours de la notice ne bougent pas.

## Les noms

Cases et cartes portent les noms de l'édition en francs. Les marques des assurances ne sont pas reprises : « Assurance
maladie » et « Assurance auto ». « Quoi de neuf ? » et « Évènement », qui ne servent qu'aux règles maison, viennent de
[la notice de 2014](https://i6.cdscdn.com/imagesOK/notice/la-bonne-paye-5010994858735.pdf).

Deux listes complètes vivent dans `names.ts`. Changer sa dernière ligne (`NAMES = FRANCS` ou `NOTICE_2014`) change tout d'un
coup : plateau, paquets, cartes, règles, journal.

## Une partie enregistrée avant ce changement

Elle n'a ni livret, ni prêts datés, ni les mêmes cartes : elle ne peut pas continuer. Au redémarrage, la salle et ses joueurs
sont gardés, et reviennent au salon, prêts à relancer.
