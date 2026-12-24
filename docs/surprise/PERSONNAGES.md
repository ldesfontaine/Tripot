# TheHeist : les personnages et ce qu'ils tiennent

Fait dans la nuit du 23 au 24 décembre 2026 sur `ldesfontaine/heist-persos` (la grande salle `5a3c928` et les mouvements `a8752ae`).

**Ce qui change** : la lumière des corps, le cadrage quand on joue par ses yeux, et la finesse des armes.
**Ce qui ne change pas** : squelette, gestes, caméra, règles, et qui voit qui.

## Avant et après

À gauche avant, à droite maintenant. Mêmes places, cran haut.

![Par les yeux](captures/persos-yeux.jpg)

![Derrière l'épaule, dans la lumière puis dans le noir](captures/persos-epaule.jpg)

## Ce qui les faisait passer pour des mannequins

Les vêtements étaient déjà peints : toile, cuir, laiton, peau. Mais le jeu les éclairait avec une formule plus ancienne que celle de la salle : un voile
bleu clair dans l'ombre, et un trait orange autour du corps, éclairé ou non. Les corps suivent maintenant la même lumière que les murs. Le trait a disparu :
il ne peut plus trahir personne.

## Par ses yeux

On ne voyait que le bout du canon. Le corps avance de vingt centimètres quand on regarde droit : la lunette, le bois, la main et la manche entrent dans
l'image. Son propre buste ne se dessine plus devant l'œil. Yeux baissés, sur une échelle ou en glissade, rien n'a changé, sauf la tresse et le col, qui ne
flottent plus. L'Ombre garde les mains hors de l'image : elle ne sort sa matraque que pour frapper.

## Mesures

| | Avant | Maintenant | Plafond |
|---|---|---|---|
| Casino, cran bas, vue la plus lourde | 256 928 triangles, 94 dessins | 258 226, 94 | 260 000, 100 |
| Casino, cran haut | 372 805 triangles, 122 dessins | 378 416, 122 | 400 000, 130 |
| Fusil, canon, pistolet au cran haut | 631, 604, 233 triangles | 1 558, 1 229, 530 | |
| Téléchargement, quatre personnages, tous crans | | + 57 Ko | |
| Mémoire vidéo des images | | inchangée | 8 Mo par classe au cran moyen |

Aucun shader ne se compile en pleine partie (`programmes.ts`).

Visibilité d'un corps (`visibilite.ts`, écart moyen avec ce qu'il cache, sur 255) :

| De dos, lampe éteinte, à 8 m dans l'ombre | Avant | Maintenant |
|---|---|---|
| Casino : Costaud, Ombre, Technicien, Tireur | 11,1 · 11,2 · 11,9 · 10,7 | 8,1 · 10,6 · 8,6 · 8,7 |
| Métro | 2,5 partout | 2,8 · 2,5 · 2,5 · 2,3 |
| Rue | 5,5 · 5,3 · 5,1 · 5,7 | 6,4 · 3,1 · 4,1 · 4,9 |

À l'ombre dans la rue, l'Ombre, tout en noir, ressort donc moins qu'avant (3,1 contre 5,3) : elle perd surtout son trait orange. C'est à juger en jouant.

La vitesse sur une vraie carte graphique n'a pas été mesurée : il n'y en a pas sur cette machine.
