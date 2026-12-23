# Jour de paie : les règles et leurs sources

Jour de paie suit les règles de La Bonne Paye, **grande boîte en euros**, réf. 00032 : la notice est datée de 2002, et la même
référence figure encore sur celle de 2014. L'auteur a reconnu cette boîte sur photo : c'est celle de son enfance. Les textes des cartes, les
dessins et le nom du jeu sont les nôtres.

## Sources

- **Notice de 2002**, 4 pages, dans [ce PDF](https://regle.escaleajeux.fr/bonpa_rg.pdf), pages 2 à 5. Les pages 6 et 7 sont un autre produit, le
  petit boîtier de voyage de 2005 : mêmes règles, moitié moins de cartes, et des factures de médecin et de garage tirées au dé. On
  suit la grande boîte.
- **Notice de 2014**, même jeu, pour départager : [PDF](https://i6.cdscdn.com/imagesOK/notice/la-bonne-paye-5010994858735.pdf).
- **Plateau de 2002**, photos : [vue d'ensemble](https://apprendre-par-le-jeu.com/defi-6-semaines-3e-jeu-la-bonne-paye/),
  [gros plan](https://en.1jour-1jeu.com/table-game/2002-la-bonne-paye), [autre exemplaire](https://revaltoys.fr/produit/la-bonne-paye-parker/).
- **Plateau, livret et cartes de 2014**, photos : [petit-tom-daffaires.com](https://petit-tom-daffaires.com/la-bonne-paye/).

Une version d'avant suivait l'édition en francs de 1996 ; l'étude qui y avait mené est dans
[`etudes/regles-jour-de-paie.md`](etudes/regles-jour-de-paie.md).

## Où sont les règles

- **Les essais** : `packages/shared/src/games/jour-de-paie/regles-officielles.test.ts`. Un essai par règle, avec la phrase
  de la notice et sa page. Ils parlent à une table (`table-officielle.ts`) qui a le vocabulaire de la notice, pas celui du
  moteur. **Ils ne changent que si la notice a été mal lue.**
- **Le moteur** : `engine.ts`. **Les cartes** : `cartes.json`. **Le plateau** : `board.ts`.

## La cagnotte

« Tout joueur qui obtient un 6 quand c'est son tour de lancer le dé rafle la Cagnotte ! La Cagnotte ne peut pas être réclamée si
le 6 a été obtenu en jouant à la Loterie. » (notice de 2002, p. 2)

## Les vrais montants

Paye et argent de départ : 1 500 €. Prêt : 1 500 €. Frais de retrait, caisse électorale et cadeau d'anniversaire : 150 €. Loterie :
1 000 € de la banque, mise de 100 €. « Besoin d'argent ? » : mise sous 300 €. Assurances : 450 € et 600 €. Livret : 50 € dès 100 €, puis
50 € de plus par tranche de 500 €.

**À nous, faute de les avoir vus :** la plupart des prix des cartes. Quatre acquisitions sur 23 ont un prix lu (une dans la notice,
trois sur des cartes de 2014) ; les autres, les factures et les évènements restent dans la fourchette de ce qu'on a lu.

## Le plateau

Les 31 cases sont à leur vrai jour, lues sur les photos de 2002. **Une seule est déduite** : l'anniversaire du 10, caché sur ces
photos. La notice de 2002 décrit cette case, et le plateau de 2014, identique partout sauf le 8, la met au 10. Le 19, le prix du
shopping est petit sur la photo de 2002 : on lit 250 €, comme en 2014. Le dessin est le nôtre.

## Ce que la notice ne dit pas, et ce qu'on a choisi

Chaque choix est aussi écrit « Choix : » à côté de son essai.

| Point | Choix | Pourquoi |
|---|---|---|
| Un 6 lancé pour la commission ou « Besoin d'argent ? » | Il rafle la cagnotte | « Quand c'est son tour de lancer le dé » ; seule la loterie est exclue |
| Égalité à la commission | Les premiers relancent | Un seul joueur la touche |
| Intérêts d'un prêt le mois où on l'obtient | Rien si on le garde, 10 % si on le rend tout de suite | « Pas obligé de rembourser […] même les intérêts », mais « avant de commencer les remboursements, il faut d'abord payer » |
| Nombre de prêts | Seize pour toute la table | Il y a seize cartes. Sans limite, on emprunterait sans fin pour toucher les intérêts du livret |
| Plus de carte de prêt, et pas de quoi payer | Le reste se paie le 31 suivant | Personne n'est éliminé dans cette édition |
| Verser le 23 même | Permis, sans intérêts ce mois-ci | Intérêts « avant la case 23 », plus de versement « une fois la case 23 passée » |
| Prime d'assurance | Payée le 31, une seule fois, la carte se garde | Page 3 : les primes se règlent « à la fin du mois » |
| « Vendez ! » avec une acquisition en main | On en vend une, au choix | C'est une instruction de la case |
| Qui n'a pas de quoi payer avant le 31 | Son livret s'il suffit, sinon un prêt, d'office | « Tout le monde doit payer » |
| « Se retrouver sur Départ » au changement d'heure | Une paye de plus, sans perdre son mois ; vaut depuis le 1er et pour qui y était déjà | La notice parle de chance ; celle de 1996 dit « encaisse de nouveau » |
| « Besoin d'argent ? » et retraits « à n'importe quel moment » | À n'importe lequel de ses tours | Pendant celui d'un autre, l'écran s'y perdrait |
| Loterie, choix des chiffres | Tous en même temps, 20 secondes, premier arrivé premier servi ; un absent ne mise pas | Personne n'attend son tour |
| Qui a trop de dettes le 31 | Prêts et factures dépassent son argent et son livret | « Ne parvient pas à rembourser toutes ses dettes » |
| Qui commence | Tiré au sort | La notice dit « le plus jeune » |

**Une faille de l'original, laissée telle quelle.** Un prêt ne coûte rien le premier mois, et le livret rapporte environ 10 %. Au
dernier mois, emprunter pour garnir son livret avant le 23 rapporte donc jusqu'à 150 € par prêt.

## Une partie enregistrée avant ce changement

Elle n'a ni les mêmes cartes, ni les mêmes cases, ni les mêmes prix : elle ne peut pas continuer. Au redémarrage, la salle et ses
joueurs sont gardés, reviennent au salon, et le chat s'ouvre sur un mot qui l'explique.
