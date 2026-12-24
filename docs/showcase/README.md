# Tripot en images

Les images du README sont dans [`accueil/`](accueil) : `pnpm showcase accueil-lieux accueil-plateaux accueil-combat`, après `pnpm build`. Aucune
vidéo dans le dépôt, et les GIF neufs tiennent en 2 Mo.

## 0.8.0 : TheStick, redessiné

De vrais stickmen : une tête ronde et des traits, sur un corps physique qui bascule, s'enroule et retombe.
Un terrain neuf à chaque manche, tiré d'une graine et contrôlé avant d'être joué. La vraie simulation, jouée par
des robots.

![Douze terrains tirés à la suite](thestick-terrains.gif)

| La tour | Le couloir | Le pont |
|---|---|---|
| ![La tour](thestick-tour.gif) | ![Le couloir](thestick-couloir.gif) | ![Le pont](thestick-pont.gif) |
| **La colline** | **La balance** | **Moitié-moitié** |
| ![La colline](thestick-colline.gif) | ![La balance](thestick-balance.gif) | ![Moitié-moitié](thestick-moitie.gif) |

| Les objets | Les événements : poutre géante, panne de lumière, sol qui rebondit, pluie d'objets |
|---|---|
| ![Les objets](thestick-objets.gif) | ![Les événements](thestick-evenements.gif) |

## 0.8.0-beta.3 : MonoFlop et Jour de paie bougent mieux

Toutes les animations refaites, les pièces modelées à l'atelier, une lumière propre à chaque lieu : fin d'après-midi au
bord du lagon, matin dans la cuisine. Chaque animation notée, avant et après :
[`2026-12-22-animations-plateaux.md`](../playtests/2026-12-22-animations-plateaux.md).

| MonoFlop : on achète | On bâtit | On gagne |
|---|---|---|
| ![Achat](monoflop-achat.gif) | ![Construction](monoflop-hotel.gif) | ![Victoire](monoflop-victoire.gif) |

| Jour de paie : nouveau mois | Du courrier | On gagne |
|---|---|---|
| ![Nouveau mois](jour-de-paie-mois.gif) | ![Courrier](jour-de-paie-courrier.gif) | ![Victoire](jour-de-paie-victoire.gif) |

Jour de paie suit désormais les vraies règles de La Bonne Paye en euros, case par case
([`JOUR-DE-PAIE.md`](../JOUR-DE-PAIE.md)) : la loterie se joue tous ensemble, et un changement d'heure fait reculer tout le monde.

| Loterie | Changement d'heure |
|---|---|
| ![Loterie](jour-de-paie-loterie.gif) | ![Changement d'heure](jour-de-paie-heure.gif) |

La mer vit : l'écume respire sur les côtes, des reflets glissent au large, trois voiliers naviguent, et de temps en temps
deux dauphins sautent. D'abord la vue normale, puis de plus près. Tout s'arrête en pause et quand personne ne joue.

![La mer de MonoFlop](monoflop-eau.gif)

Chaque carte a son dessin et sa somme en grand, dans les deux jeux :

![Une coutume](monoflop-coutume.gif)

MonoFlop suit les règles de construction classiques : toute la région, sans gage, et on monte les terrains ensemble. La
fiche dit ce qui manque et propose de le demander à son propriétaire.

![La fiche d'un terrain](monoflop-fiche.png)

## 0.7.3 : la porte

Chacun a son compte. On entre par la porte du Tripot : le judas s'ouvre à l'arrivée et se referme pendant
qu'on tape son mot de passe. Une invitation crée un compte, une seule fois ; ensuite, pseudo et mot de passe
suffisent, depuis n'importe quel PC, et ramènent droit à la partie en cours.

| Se connecter | Première visite, par une invitation |
|---|---|
| ![La porte](porte.png) | ![Invitation](porte-invitation.png) |
| **Mon compte** | **Inviter et gérer les comptes** |
| ![Mon compte](compte.png) | ![Administration des comptes](comptes-admin.png) |

## 0.7.2 : le plateau de MonoFlop

Les règles, les noms et les prix n'ont pas bougé. Le chemin traverse maintenant un pays : piste de la
Brousse, terre rouge et mine de VKP, îlots et pontons, pins colonnaires du Sud, rues de Nouméa, plage des
Baies, ponton sur le lagon. Au milieu, la vraie Nouvelle-Calédonie, tracée d'après la carte.

| Avant (0.7.1) | Après (0.7.2) |
|---|---|
| ![Avant](monoflop-plateau-avant.png) | ![Après](monoflop.png) |

La caméra suit le pion de près, puis revient à la vue d'ensemble :

![Un trajet](monoflop.gif)

Le premier quartier refait, comparé à l'ancien avant d'étendre au reste :

![La Brousse avant et après](monoflop-quartier.png)

L'île à côté de la carte réelle. Elle est tournée d'une vingtaine de degrés pour tenir en largeur et un peu
élargie ; les Bélep sont rapprochées, leur vraie place étant sous le chemin.

![Comparaison avec la carte](monoflop-carte.png)

Le plateau entier vu de dessus : [`monoflop-dessus.png`](monoflop-dessus.png).

Six joueurs, presque tout construit, 1366 × 768 : la couleur et le signe disent à qui est chaque terrain,
les points et le bâtiment disent son niveau, le panneau dit s'il est en gage. Rien à survoler.

![Plateau très construit](monoflop-construit.png)

Le même plateau au cran de qualité bas, pour un laptop : 317 000 triangles et 148 appels de dessin par
image, contre 670 000 et 293 en 0.7.1. Il se règle seul, ou à la main dans Affichage.

![Cran bas](monoflop-cran-bas.png)

## 0.7.0 : le plateau d'abord

Le panneau de droite a disparu. Le plateau occupe tout l'écran ; on ne voit en permanence que le tour,
l'argent de chacun et l'action du moment. Le reste vient quand il sert (achat, enchère, dette, vote, offre
reçue) ou à la demande (dossier d'un joueur, journal, règles). La caméra se recadre à chaque fois.

| Avant (0.6) | Après (0.7.0) |
|---|---|
| ![Avant](monoflop-panneau-avant.png) | ![Après](monoflop-plateau-avant.png) |
| ![Avant](jour-de-paie-panneau-avant.png) | ![Après](jour-de-paie.png) |

| Le dossier d'un joueur, au survol | La fiche d'un terrain |
|---|---|
| ![Dossier, MonoFlop](monoflop-dossier.png) | ![Fiche](monoflop-fiche.png) |
| ![Dossier, Jour de paie](jour-de-paie-dossier.png) | |

## 0.6.0 : les trois jeux refaits

- **MonoFlop est un jeu à part entière** : une île sculptée, 38 galets, ses règles, ses prix, ses pions. Plus rien du plateau carré d'avant.
- **Jour de paie** se joue sur un bloc-calendrier, à la table de la cuisine ; **TheStick** dans un théâtre de papier.
- **Le lobby** est devenu l'arrière-salle du Tripot ; les affiches sont de vraies images des jeux.
- **Corrigé** : cagnotte (taxes et amendes seulement), reconnexion après coupure, dés qui mentaient, administration qui annonçait un refus à tort, joueur inactif qui bloquait la table.
- **Endurance** : l'équivalent de trois heures de jeu sans recharger la page, mémoire stable (tableau en bas).

## MonoFlop

Le plateau d'avant la 0.6.0 : [`monoflop-avant.png`](monoflop-avant.png).

![Les dés](monoflop-des.png)
![Le pion avance, la caméra suit](monoflop-pion.png)

## Jour de paie

![Un tour de jeu](jour-de-paie.gif)

## Le lobby, la salle, l'administration

![Lobby](lobby.png)
![Salle d'attente](salle.png)
![Administration](admin.png)

## Essayer, mettre à jour

```sh
scripts/try-tag.sh v0.7.3       # copie à part, http://127.0.0.1:8790, le lien d'hôte s'affiche
```

```sh
git switch main && git merge --ff-only v0.7.3 && pnpm install && pnpm build && pnpm start
```

Une partie de MonoFlop commencée avant la 0.6.0 ne peut pas reprendre (le plateau a changé) : sa salle
revient en attente. Jour de paie reprend là où il en était.

## Endurance

`pnpm soak` : 72 parties complètes des trois jeux, 3 h de jeu en 32 minutes (temps accéléré, TheStick
en temps réel), avec retour à la salle entre chaque, sans recharger la page.

| Mesure | Au début | À mi-parcours | À la fin |
|---|---:|---:|---:|
| Tas JavaScript après nettoyage (Mo) | 7,5 | 11,8 | 12,3 |
| Nœuds DOM | 260 | 346 | 363 |
| Écouteurs d'événements | 69 | 70 | 70 |
| Contextes WebGL dans la salle | 0 | 1 | 1 |
| Géométries en jeu (MonoFlop, Jour de paie, TheStick) | 102, 77, 24 | 102, 77, 24 | 103, 77, 24 |
| Textures en jeu | 47, 34, 25 | 47, 34, 25 | 47, 34, 25 |
| Mémoire du serveur (Mo) | 81 | 104 | 109 |

Le demi-mégaoctet gagné en seconde moitié est du code compilé par le navigateur, pas des objets
oubliés (vérifié sur neuf parties, en comparant deux photos du tas). Le contexte WebGL restant est celui, unique, que
Pixi garde pour ses tests.

`pnpm soak:server` : le serveur dans son image Docker, limité à 160 Mo (moins que les 384 Mo de `scripts/docker-run.sh`, pour qu'une mémoire qui grossit
se voie), 105 parties en 10 minutes
réelles : 34 Mo au début, 40 à mi-parcours, 41 à la fin.

En durée réelle, dans un service à part (`scripts/soak/detached.sh <version>`), la 0.6.1 a tenu 95
minutes, puis le robot du test a planté : il jouait dans l'arène un coup préparé au calendrier. Corrigé
dans la 0.6.2, qui a tenu ses 3 h : 84 parties en 186 minutes sans recharger la page, tout stable
(navigateur 7,5 puis 10,9 puis 11,4 Mo ; serveur 77, 108, 113 Mo).

Budget par image à chaque cran de qualité : [`ARCHITECTURE.md`](../ARCHITECTURE.md), partie 10.

Images prises dans Chromium sur la build de production. Cette machine n'a pas de carte graphique : les
plateaux sont filmés image par image, à leur vraie cadence, et le ping affiché est gonflé par le rendu
logiciel. Les images par seconde sont à vérifier chez toi : touche **F2** en jeu.
