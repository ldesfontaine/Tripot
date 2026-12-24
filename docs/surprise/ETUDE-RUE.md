# TheHeist, la rue : étude courte et image d'essai

24 décembre 2026. Rien de ceci n'est dans le jeu : à regarder avant de continuer.

![Essai : la façade de l'HÔTEL et son hall, aux dimensions du plan](captures/essai-rue.jpg)

L'image vient de Blender (`sh art/blender/rue.sh vue`). Le jeu l'approchera comme il approche la salle du casino : même méthode, mêmes feuilles, lumière du jeu.

## Ce qui ne va pas aujourd'hui

- Le hall de l'HÔTEL a des murs jaunes unis et un bloc de bois pour comptoir.
- Les façades sont des aplats : les fenêtres et les devantures n'ont pas d'épaisseur.
- Des volumes entiers n'ont qu'une couleur : la cloison du BAR, les bacs de fleurs et leurs boules, les palissades vues de dos.
- La nuit, tout vire au même bleu.

## Parti pris

Une rue de quartier, vers 1910, un soir où il a plu. Le casino est noir, rouge et or ; la rue sera **pierre blonde, bois peint et pavé mouillé**. Une
couleur de devanture par commerce, pour se repérer : lie-de-vin à l'HÔTEL, ardoise au BAR, havane aux BIJOUX, crème aux DISQUES. Ni vert, ni turquoise, ni
néon. Les seules taches vives restent les lampes et les enseignes, là où le jeu en a déjà.

## Méthode

Celle de la salle : un modèle unique bâti sur les volumes de `maps.ts`, douze feuilles peintes, les creux cuits, et un tri par carreaux. Cinq feuilles existent déjà pour
l'essai : pavé, pierre de taille, bois peint, carreaux de ciment, papier peint. Trois viennent du casino : noyer, moulures, marbre noir. Il en reste quatre à faire :
brique, enduit, zinc des toits, planches.

| | Aujourd'hui | Prévu |
|---|---|---|
| Vues mesurées au cran haut | 55 000 à 131 000 triangles | 250 000 au plus lourd |
| Cran bas | plafond de 200 000 triangles, 100 dessins | le même plafond |
| À télécharger, en entrant dans la rue seulement | | 5 à 6 Mo au cran haut, 3 au cran bas |
| Mémoire vidéo | | comme la salle : 49 Mo au cran haut, 18 au cran bas ; celle du casino est rendue en quittant le lieu |

L'essai compte 23 000 triangles pour le hall et une façade de treize mètres. Les chiffres « prévu » sont des estimations.

## Ordre proposé

1. Le sol : pavés, trottoirs, caniveaux. On l'a sous les yeux partout.
2. L'HÔTEL, dedans et dehors, comme sur l'image.
3. Le BAR, puis BIJOUX et DISQUES.
4. Les façades du fond, les toits et les palissades.

## Ce qui demande de l'attention

- Le pavé mouillé brille. Un reflet ne doit pas faire croire qu'un endroit est éclairé : la règle déjà en place pour les flaques s'appliquera.
- Les vitrines voilées luisent à peine sur l'essai. Dans le jeu, elles ne luiront que si la lampe du commerce est allumée.
- `ldesfontaine/heist-equilibre` a déplacé quatre volumes de la rue : je partirai d'une base qui les contient.
