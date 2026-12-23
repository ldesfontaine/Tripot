# Animations de MonoFlop et Jour de paie, revue du 22 décembre 2026

Chaque animation a été rejouée dans Chromium sur la build de production, image par image
(`pnpm planches`), avant (0.8.0-beta.2) puis après. Note sur 5 : lisible, du poids, pas de coupure.
Les durées sont à la vitesse « normale » ; la vitesse par défaut, « lente », les allonge de 40 %.

## Les deux plateaux

| Animation | Avant | Ce qui n'allait pas | Après | Ce qui change |
|---|:---:|---|:---:|---|
| Dés | 2 | Ils sautent en l'air sans être ramassés, le lancer repart d'ailleurs, un aimant les remet à plat, et tout est fini avant que la caméra arrive. | 4 | Ramassés, secoués, lancés depuis la main ; vrais chocs et frottements, ils se posent seuls à plat ; petit sursaut pour le résultat. |
| Pas du pion | 3 | Métronome : un arrêt à chaque case, aucun poids. | 4 | Un seul élan : il se tasse, s'étire, se penche, s'écrase et rebondit ; la case s'enfonce, la caméra le trouve d'abord et le précède. |
| Vol du pion | 3 | Part et arrive net. | 4 | Prise d'élan, arc, poussière à l'arrivée. |
| Pions qui se serrent | 1 | Téléportés. | 4 | Ils glissent pour faire de la place. |
| Changement de tour | 1 | Le cercle saute d'un pion à l'autre. | 4 | Il se ferme sur l'un, s'ouvre sur l'autre. |
| Billets | 3 | Un paquet en ligne droite, le compte change avant le départ. | 4 | Un par un, chacun sur sa courbe ; on paie au départ, on touche à l'arrivée ; le compte défile. |
| Cagnotte | 1 | Les pièces apparaissent. | 4 | Elles tombent une à une sur la pile, ou dans le bocal. |
| Carte tirée | 2 | La carte 3D disparaît, puis une autre apparaît. | 4 | Elle vient devant l'objectif en se retournant ; la carte lisible prend sa place. |
| Victoire | 1 | Un panneau. | 4 | Caméra sur le gagnant, trois sauts, confettis, puis le classement ligne à ligne. |
| Caméra | 3 | Départ sec. | 4 | Départ et arrivée doux ; l'action attend qu'elle soit là. |
| Panneaux | 2 | L'entrée se rejoue à chaque mise à jour, la sortie est une coupure. | 4 | Entrée une seule fois, sortie courte jouée sur une copie : rien n'attend. |

## MonoFlop

| Animation | Avant | Ce qui n'allait pas | Après | Ce qui change |
|---|:---:|---|:---:|---|
| Achat, adjudication | 2 | Anneau, médaille et drapeau apparaissent d'un coup, vus de loin. | 4 | L'anneau descend et se pose, la médaille tourne, le drapeau sort de terre. |
| Construction | 3 | Le bâtiment gonfle sur place. | 4 | L'ancien s'en va, le nouveau est posé de tout son poids, avec poussière et rebond. |
| Vente | 2 | S'aplatit. | 4 | Une main l'enlève. |
| Enchère | 1 | Une onde au début, rien pendant. | 4 | Le terrain reste soulevé ; chaque offre fait une onde à la couleur du joueur. |
| Échange | 0 | Rien. | 4 | Les terrains changent d'anneau presque ensemble. |
| Mise en gage | 2 | Le panneau apparaît. | 4 | La dalle descend, le panneau se plante. |
| Camp Est | 2 | La caméra passe. | 4 | Le pion s'écrase, la grille retombe ; à la sortie, elle se lève. |
| Faillite | 0 | Un message. | 4 | Le pion vacille et tombe ; ses terrains se libèrent un à un. |

## Jour de paie

| Animation | Avant | Ce qui n'allait pas | Après | Ce qui change |
|---|:---:|---|:---:|---|
| Jours barrés | 1 | Les croix apparaissent. | 4 | Le crayon barre chaque jour derrière le pion ; la gomme passe au retour. |
| Nouveau mois | 1 | Une carte de texte. | 4 | Les jours se retournent en vague, le titre change au passage. |
| Facture | 1 | Une lueur. | 4 | L'enveloppe quitte la pioche et rejoint le pion. |
| Paie | 2 | Aucun billet. | 4 | Les billets de la banque, puis le détail. |

## La mer

L'écume monte et se retire sur toutes les côtes, la houle passe en larges bandes, de longs reflets glissent au large.
Trois voiliers traversent les baies avec leur sillage ; toutes les demi-minutes, deux dauphins sautent trois fois. Entre
deux, un banc de poissons ou une tortue passe sous l'eau. La mer s'arrête en pause et avec « réduire les animations »,
puis d'elle-même 45, 30 ou 10 s après la dernière action selon le cran ; les dauphins restent alors sous l'eau.

Une première version était trop discrète : à la vue normale, elle paraissait immobile. Mesuré sur le bassin, seize images
en huit secondes, 1366 × 768, cran haut :

| | Première version | Maintenant |
|---|---:|---:|
| Écart moyen entre deux images, à une demi-seconde (sur 255) | 1,7 | 5,2 |
| Points qui changent nettement en une demi-seconde | 5 % | 17 % |
| Points qui changent nettement en huit secondes | 22 % | 63 % |

## Les cartes

Chaque carte des deux jeux (129 en tout) a son dessin, sa phrase d'effet et, quand la somme est fixe, son montant en
grand. Toutes gardent la même taille ; une planche vérifie qu'aucun texte ne déborde.

## Ce qui ne doit jamais gêner

`pnpm e2e:animations`, à 300 ms du serveur, gigue 20 ms, perte 2 % :

- une décision possible est offerte pendant l'animation d'un autre, et agir solde le retard aussitôt ;
- mes propres dés, un trajet ou une carte se passent d'un geste (« Passer », ou Espace) ;
- onglet caché puis repris, rafale de vingt coups : tout est à sa place, sans vieux effet ;
- « réduire les animations » : caméra immobile, le résultat est montré ;
- plus rien ne bouge : plus une image dessinée.

## Deux joueurs neufs

Deux agents qui ne connaissaient rien aux jeux ont joué chacun une partie par le vrai écran (`scripts/playtest/ecran.ts`).
Ce qui les a fait hésiter, et ce qui a changé :

| Jeu | Hésitation | Maintenant |
|---|---|---|
| MonoFlop | L'alerte d'inactivité se cachait derrière une fenêtre. | Elle passe devant. |
| MonoFlop | La fenêtre d'échange gardait l'état du début pendant que les autres jouaient. | Elle suit la partie. |
| MonoFlop | « Lesquels sont à moi ? » | Mes terrains sont cerclés d'ivoire et se soulèvent au survol de mon nom. |
| Les deux | « Est-ce que je gagne ? » | Le rang est écrit sous le tour. |
| Jour de paie | De l'argent bouge sans raison visible. | Chaque mouvement dit pourquoi. |
| Jour de paie | Les règles parlaient de trois mois dans une partie d'un mois. | Elles suivent les réglages. |
| Jour de paie | « Passer » : passer son tour ? | « Passer l'animation ». |
| Jour de paie | Le journal et les règles s'ouvraient au milieu. | Ils s'ouvrent en haut. |
| Les deux | Un bloc noir sous les fenêtres qui défilent. | Corrigé pour tout le site. |

## Ce que ça coûte

`pnpm mesures:plateaux` sur les deux constructions, 1920 × 1080, sans carte graphique : ce sont des coûts de calcul, pas
des images par seconde. La machine était partagée : les temps de processeur varient d'un passage à l'autre et ne donnent
qu'un ordre de grandeur ; les autres colonnes sont stables.

| Pendant un trajet | Appels de dessin (pire) | Triangles (pire) | Processeur par image | Mémoire allouée par image |
|---|---:|---:|---:|---:|
| MonoFlop, haute, avant | 149 (192) | 500 000 (608 000) | 2,7 ms | 52 Ko |
| MonoFlop, haute, après, mer comprise | 37 (65) | 275 000 (332 000) | 2,5 ms | 31 Ko |
| MonoFlop, basse, avant | 100 (144) | 197 000 (313 000) | 1,8 ms | 37 Ko |
| MonoFlop, basse, après, mer comprise | 30 (58) | 171 000 (206 000) | 1,7 ms | 30 Ko |
| Jour de paie, haute, avant | 186 (198) | 101 000 (113 000) | 2,7 ms | 25 Ko |
| Jour de paie, haute, après | 34 (40) | 50 000 (62 000) | 1,9 ms | 26 Ko |
| Jour de paie, basse, avant | 181 (193) | 101 000 (113 000) | 2,5 ms | 23 Ko |
| Jour de paie, basse, après | 29 (35) | 40 000 (52 000) | 1,3 ms | 25 Ko |

| | MonoFlop avant | MonoFlop après | Jour de paie avant | Jour de paie après |
|---|---:|---:|---:|---:|
| Copies de textures gardées en mémoire | 61 Mo | 0,5 Mo | 31 Mo | 1,1 Mo |
| Textures sur la carte graphique | 81 Mo | 73 Mo | 41 Mo | 37 Mo |
| Ouverture du plateau, machine de test | 22 s | 5 à 8 s | 1,7 à 2,7 s | 1,6 à 2,6 s |
| Le dessin s'arrête après la dernière action, cran haut | 60 s | 45 s | 60 s | 1 s |

L'ouverture lente venait surtout de l'écume du lagon : un flou recalculé pour chaque goutte. Un chantier redessine toutes
les ombres au départ et à l'arrivée : c'est le pire cas de MonoFlop, 517 000 triangles sur ces images-là.
