# TheHeist : la grande salle du casino, refaite

Faite le 23 décembre 2026 sur `ldesfontaine/heist-art`, partie de `559ac35`. La recherche qui l'a guidée : [`ETUDE-RENDU.md`](../ETUDE-RENDU.md). La fabrique : [`MODELES.md`](../MODELES.md#la-grande-salle-du-casino).

**Ce qui change** : sol, murs, paravents, meubles, scène, colonnes, escaliers, tables, plafond et lustres forment un seul modèle, avec douze matières peintes. Les six lustres sont une pièce à part : le grand peut tomber.
**Ce qui ne change pas** : collisions, passages, règles, lampes, et qui se voit.

## Avant et après

Mêmes places, lampes et torche allumées, cran haut. À gauche `559ac35`, à droite maintenant.

![Derrière l'épaule, avant et après](captures/salle-epaule.jpg)

![Par les yeux, avant et après](captures/salle-yeux.jpg)

Au cran bas, celui du portable, l'essentiel reste : mêmes matières, moins fines, sans halo ni petits objets.

![Au cran bas, avant et après](captures/salle-bas.jpg)

Le grand lustre : accroché, en chute, par terre, puis courant coupé. Essayé dans une fusion avec `heist-lieux`, avec le vrai geste au treuil.

![Le grand lustre tombe](captures/salle-lustre.jpg)

La première personne n'existe pas encore sur cette branche : ces images-là sont prises par une caméra posée à hauteur d'yeux, sans l'arme ni les mains.

## Ce que la salle raconte

Une partie interrompue. Les cartes et les jetons sont encore sur les draps ; chaque table a son histoire : un verre renversé, un seau à champagne, un cigare,
un loup de velours. Un haut-de-forme est resté sur le meuble de change, où des registres et des flacons dorment derrière une grille de laiton. L'horloge
s'est arrêtée à dix heures dix.

## Ce qui est cuit reste juste

- **Les creux** ne font qu'assombrir. Aucun objet mobile n'y entre : rien ne trahit un joueur déguisé.
- **La lumière des lustres** ne se pose qu'au-dessus de 2,2 m, plus haut qu'un joueur debout au sol, et s'éteint avec la lampe de la salle.
  Limite assumée : un joueur monté sur un meuble de change passe devant une partie de ces murs.
- **Le grand lustre peut tomber.** Sa lumière est cuite à part de celle des cinq autres et des appliques. Par terre, il n'emporte que la sienne ; le
  courant coupé éteint tout. Une fois au sol, il ne reçoit plus que la lumière des règles.
- **Les cônes de poussière** sous les suspensions ont, à hauteur de buste, la largeur de l'endroit où les règles vous voient. Un test le vérifie.
- **La pénombre** garde la couleur des matières de près ; un marbre clair n'y est pas beaucoup plus clair qu'un velours.

## Mesures

Pires vues du casino, six joueurs et trois torches (`charge.ts` ; « avant » : relevé du 23 décembre au matin, sur une version un peu plus ancienne) :

| | Avant | Maintenant | Plafond |
|---|---:|---:|---:|
| Cran bas, triangles | 167 374 | 256 928 | 260 000 |
| Cran bas, dessins | 99 | 94 | 100 |
| Cran haut, triangles | 252 741 | 372 805 | **400 000, proposé** |
| Cran haut, dessins | 126 | 122 | 130, inchangé |

Le cran haut a été relevé juste avant la séparation des lustres, qui ajoute un dessin et presque aucun triangle : 121 mesurés, 122 comptés.

**Pourquoi 400 000 au cran haut.** Ce qui coûte à l'ordinateur, ce sont surtout les dessins : ils baissent. Les triangles, eux, vont à la carte graphique, et ce
cran vise un PC qui en a une vraie. Au cran bas il ne reste que 1 % de marge : la prochaine pièce ajoutée au casino devra en remplacer une autre.

| La salle, en plus de l'existant | Cran haut | Cran bas |
|---|---:|---:|
| À télécharger | 5,1 Mo | 2,4 Mo |
| Images en mémoire vidéo, calculé | 42 Mo | 10,5 Mo |
| Formes en mémoire vidéo, calculé | 7,2 Mo | 7,2 Mo |

**La lumière**, ancienne salle puis nouvelle :

| | Avant | Maintenant |
|---|---:|---:|
| Écran et règles en désaccord, 16 384 points | 0,04 % | 0,04 % |
| Sols à l'ombre pour les règles, clairs à l'œil | 1 sur 181 | 3 sur 181 |
| Sols éclairés, sombres à l'œil | 3 sur 35 | 3 sur 35 |

Les deux sols de plus sont à la table de cartes est, à 0,20 et 0,22 de lumière pour un seuil de 0,25.

## Jugé durement

- **Mieux, sans discussion** : la verrière, le capiton, la colonne-horloge, le meuble de change, les tables. Sous la torche, chaque matière se reconnaît.
- **Encore faible** : hors de la torche et des lampes, le bas de la salle reste sombre et brun. C'est le noir voulu, mais une capture prise là impressionne peu.
- **Le contraste avec le reste** : le bar, les machines et l'entrée gardent leur ancien décor. On le voit en passant une porte.
- **Les objets du jeu** (statue, chaise, chariot) paraissent maintenant plus simples que la salle.
- **La peinture prune des portes** est une règle du jeu, pas un choix de cette salle : elle montre ce qui s'ouvre.

## Pas vérifié

- La fluidité et le bruit du ventilateur : aucune carte graphique ici. À lire avec F2 sur une machine qui en a une.
- La clarté des alentours (`lumiere.ts --alentours`) : trop lente ici, et le petit tirage qui a abouti ne contenait aucune place éclairée.
- La vraie première personne, qui vit sur une autre branche.
