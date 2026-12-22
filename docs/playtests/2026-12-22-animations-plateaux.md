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

## Ce qui ne doit jamais gêner

`pnpm e2e:animations`, à 300 ms du serveur, gigue 20 ms, perte 2 % :

- une décision possible est offerte pendant l'animation d'un autre, et agir solde le retard aussitôt ;
- mes propres dés, un trajet ou une carte se passent d'un geste (« Passer », ou Espace) ;
- onglet caché puis repris, rafale de vingt coups : tout est à sa place, sans vieux effet ;
- « réduire les animations » : caméra immobile, le résultat est montré ;
- plus rien ne bouge : plus une image dessinée.
