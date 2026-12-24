# Regard neuf sur la version 49329f0 : MonoFlop, Jour de paie, TheStick (24 décembre 2026)

Joué comme quelqu'un qui n'a pas lu les règles, puis vérifié dans le code. Serveur à part (port 8871), comptes d'essai,
Chromium sans carte graphique, machine très chargée par d'autres travaux. Les pings et « Connexion instable » des images
viennent de là et ne sont pas comptés. TheHeist n'est pas couvert.

| Jeu | Partie menée au bout | 1366 x 768 | 1920 x 1080 |
|---|---|---|---|
| MonoFlop, 3 navigateurs | 25 tours, jusqu'au classement et au retour à la salle | toute la partie | plateau au début et écran de fin seulement |
| Jour de paie, 3 navigateurs | 2 mois, jusqu'au classement | achats, assurance, paye, mise | début, prêt, cases, classement |
| TheStick, 2 et 3 navigateurs | trois matchs | combats, menu, chat, fin | début de manche, combat, fin |

Les coups répétitifs ont été joués par les robots de `scripts/lib/bots.mjs` ; les moments importants à la main.

## Les cinq points les plus importants

1. TheStick : la carte des touches cache le bas de l'arène et les bonshommes en début de partie (G1).
2. « Qui je suis » : mon nom est toujours en orange, même quand je suis bleu et qu'un autre est orange (G2).
3. MonoFlop en 1366 : la fiche d'un terrain est coupée au ras de « Mettre en gage », au moment d'une dette (G3).
4. TheStick, fin de match : un mot géant reste derrière le classement, et une page rechargée là est noire (G4, G5).
5. Jour de paie : à égalité parfaite, le jeu annonce « Tu es en tête » ou « Tu es 2e » selon l'ordre de la table (G6).

## Bloque

Rien trouvé qui bloque une partie. Aucun code n'a été touché.

## Gêne

### G1. TheStick : la carte des touches couvre le sol et les joueurs
- **Refaire :** en 1366 x 768, lancer un match à 3, regarder les premières secondes. Elle reste jusqu'à 22 s la première
  fois, 6 s ensuite, moins si l'on essaie toutes les touches ; elle revient après un rechargement.
- **Capture :** [01](regard-neuf-49329f0/01-thestick-carte-touches.jpg) : les deux joueurs du bas ont les pieds et la
  plateforme cachés. En 1920, sur le terrain essayé, rien n'était caché.
- **Correction :** la mettre en haut, sous le chrono (`styles/stick.css`, `.stick-keys`), ou cadrer l'arène au-dessus tant
  qu'elle est là.

### G2. On ne sait pas sûrement qui l'on est
- **Refaire :** MonoFlop, hôte orange, invité bleu ; regarder la colonne de gauche chez l'invité.
- **Capture :** [02](regard-neuf-49329f0/02-qui-suis-je.jpg) : « Bob » est écrit en orange, sa pièce est bleue, et le
  joueur orange est Léa, écrite en blanc. Même chose dans la salle ([14](regard-neuf-49329f0/14-salle-couleurs.jpg)).
- **Correction :** un petit « toi » à côté de mon nom (comme au classement de MonoFlop), et plus de couleur d'accent sur ce
  nom (`table.css`, `.seat.me .pname` ; `platform.css`, `.players .me .pname`).

### G3. MonoFlop, 1366 x 768 : la fiche d'un terrain est coupée
- **Refaire :** avoir une dette, cliquer un de ses terrains sur le plateau pour le gager soi-même.
- **Capture :** [03](regard-neuf-49329f0/03-fiche-coupee.jpg) : « Mettre en gage » est au ras du bord, le bas de la fiche est
  sous un défilement que rien ne signale, et la fiche recouvre « À toi de jouer ». 736 px de contenu pour 608 visibles,
  alors qu'il reste 144 px d'écran en dessous.
- **Correction :** laisser `.sheet` descendre jusqu'en bas, ou placer les boutons au-dessus du titre de propriété.

### G4. TheStick : le mot de fin de manche reste derrière le classement
- **Refaire :** finir un match et ne rien toucher.
- **Capture :** [04](regard-neuf-49329f0/04-thestick-mot-derriere.jpg) : « TOUT SEUL » (ou « OUPS ») dépasse de la carte du
  classement. L'arène continue en plus d'être redessinée derrière (voir « Au repos »).
- **Correction :** dans `games/thestick/screen.ts`, `showPodium` masque `this.word`, et `frame` passe à quelques images par
  seconde tant que le classement est affiché (comme en pause).

### G5. TheStick : page rechargée après la fin, l'arène est noire
- **Refaire :** finir un match, recharger la page sur le classement.
- **Capture :** [05](regard-neuf-49329f0/05-thestick-fin-noire.jpg) : fond noir, mot géant, et la carte des touches qui ne
  part plus. Aucune image n'est dessinée : il n'arrive plus d'instantané après la fin.
- **Correction :** dessiner le lieu une fois quand la vue est déjà terminée, et ne pas montrer la carte des touches.

### G6. Jour de paie : le rang à égalité est faux
- **Refaire :** lancer une partie ; tout le monde a 1 500 €.
- **Capture :** [06](regard-neuf-49329f0/06-egalite.jpg) : Léa lit « Tu es 2e ».
- **Correction :** `games/jour-de-paie/screen.ts`, ligne 206 : rang = 1 + nombre de joueurs qui ont strictement plus, et
  « ex æquo » quand c'est le cas. Test à ajouter avec deux scores égaux.

### G7. Salle : changer une règle retire le « prêt » sans le dire
- **Refaire :** les invités cliquent « Je suis prêt », l'hôte change la limite de tours.
- **Capture :** [avant](regard-neuf-49329f0/07a-pret.jpg), [après](regard-neuf-49329f0/07b-plus-pret.jpg) : ils repassent
  « pas encore prêt », aucun message, le réglage changé n'est pas signalé. Ils peuvent attendre longtemps.
- **Correction :** un message « L'hôte a changé une règle, confirme que tu es prêt » et le réglage mis en évidence.

### G8. Plateaux : quand la caméra s'approche, la colonne de gauche s'écrit sur les cases
- **Refaire :** regarder un lancer de dés ou un pion qui avance (caméra « Cinéma », réglage par défaut).
- **Capture :** [08](regard-neuf-49329f0/08-texte-sur-plateau.jpg) : « Mois 1 sur 2 », « À toi de jouer » et les noms se
  mêlent aux chiffres et aux titres des cases. Pareil dans MonoFlop.
- **Correction :** un fond plus dense derrière la colonne, au moins pendant le zoom.

## Détails

| Point | Comment le refaire | Capture | Correction |
|---|---|---|---|
| D1. « Miser 100 € » passe à la ligne avant le €, et « Besoin d'argent ?. » | Jour de paie, le 31 avec la carte en main | [09](regard-neuf-49329f0/09-miser.jpg) | `white-space: nowrap` sur `.bids .btn` ; pas de point après « ? » |
| D2. Les règles de MonoFlop sont coupées sans rien qui invite à défiler ; « Compris » est hors écran | Menu, « Règles », en 1366 | [10](regard-neuf-49329f0/10-regles-coupees.jpg) | Bouton collé en bas et fondu sur le bord |
| D3. Journal : « Léa garde un bon « bon de sortie » » | Tirer la carte de sortie du Camp Est | texte relevé dans le journal, pas d'image | `monoflop/journal.ts` ligne 88 : « un « bon de sortie » » |
| D4. Une taxe à 0 F ne dit rien : on arrive, il ne se passe rien | TGC 22 % sans aucun terrain | [11](regard-neuf-49329f0/11-taxe-sans-message.jpg) | Sous-titre « Rien à payer : tu n'as pas de terrain » |
| D5. Le même message s'affiche en haut et en bas | Laisser passer un tour automatique | [12](regard-neuf-49329f0/12-message-double.jpg) | Un seul des deux |
| D6. L'accueil promet « En jeu, « Règles » explique tout », TheStick n'a que « Commandes » | Menu pendant un match | [accueil](regard-neuf-49329f0/13a-accueil.jpg), [menu](regard-neuf-49329f0/13b-menu-thestick.jpg) | Ajouter la règle du jeu en tête de « Commandes », ou corriger la phrase |
| D7. Salle : pastilles de couleur sans titre, la première rognée ; chez l'hôte « pas encore prêt » passe sous le nom | Ouvrir une salle à 3 | [14](regard-neuf-49329f0/14-salle-couleurs.jpg) | Titre « Ta couleur », marge à gauche, « Expulser » plus discret |
| D8. « Montant libre de la banque » reste affiché avec « Comme la boîte » | Salle MonoFlop | [07b](regard-neuf-49329f0/07b-plus-pret.jpg) | Ne le montrer que si « Montant libre » est choisi |
| D9. Classement de TheStick sans « (toi) », et le premier surligné à la place de moi | Finir un match | [15](regard-neuf-49329f0/15-classement-stick.jpg) (vu par Max, deuxième) | Comme MonoFlop et Jour de paie |
| D10. Chat en partie : après 6 s, un message non lu n'est plus qu'un point orange sans texte (voulu, mais obscur) | Écrire avec T, regarder chez un autre | [06](regard-neuf-49329f0/06-egalite.jpg), en bas à gauche | Garder « T » à côté du point |
| D11. La carte des touches ne cite ni S (descendre) ni les flèches | Début d'un match | [01](regard-neuf-49329f0/01-thestick-carte-touches.jpg) | Ajouter « S descendre » et « ou les flèches » |

## Au repos

Compte des images dessinées par la page. Sans carte graphique : ce ne sont pas des images par seconde.

| Situation | Images dessinées |
|---|---|
| Salle MonoFlop, personne ne touche | 0 en 10 s |
| Salle TheStick après un match (affiche fixe) | 0 en 15 s |
| Plateau MonoFlop au repos, deux navigateurs | 0 en 20 s, aucune image demandée |
| Onglet caché (simulé en forçant `document.hidden`) pendant qu'un autre joue | 0 en 20 s |
| Plateau MonoFlop dix minutes plus tard | 3 et 2 en 37 s environ, machine chargée |
| Classement de fin de TheStick | **continue** : 73 images en 40 s, une image un appel sur deux (voir G4) |

Pendant ces dix minutes la partie a avancé seule (tour automatique après 180 s) : une table oubliée continue de jouer tant
que les pages restent ouvertes. C'est le réglage, pas un bogue.

## Ce qui marche bien

Entrée d'invité en un champ, reprise après rechargement ou onglet fermé (avec « absent » chez les autres), enchères,
échanges, aide à la dette, « Il te manque X pour construire », clic sur un joueur pour voir ses biens, T qui n'envoie rien
au bonhomme, entraînement dans la salle.

## Pas vérifié

- « Passer l'animation » : une capture prise juste après le clic montrait encore les dés ; impossible de trancher avec
  cette machine. `scripts/e2e-animations.ts` couvre le geste, non relancé ici.
- La durée des animations (« Lente » par défaut), le son, la manette, la souris dans TheStick, le 1 contre 1, le 2 contre 2
  et les matchs à 4, les cartes et les enchères de MonoFlop en 1920.
- Au repos : le plateau de Jour de paie, l'entraînement de TheStick, TheStick après dix minutes, un vrai onglet caché.

Écartés après vérification, pour ne pas les rouvrir : un pion « en l'air » au moment d'un achat (mon banc d'essai), un écran
tout noir à l'ouverture d'une manche (le fondu de 280 ms), « A D » au lieu de « Q D » (le jeu suit la disposition du clavier).
