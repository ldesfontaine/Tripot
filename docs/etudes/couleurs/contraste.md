# TheStick : joueurs et décors

Mesure faite sur le décor réellement dessiné (mêmes triangles et même vignettage que la carte graphique), à chaque place où un bonhomme peut se tenir.
Écart en OKLab × 100, la teinte comptée pour moitié (un trait fin se lit d'abord à sa clarté) ; la valeur est celle qu'atteignent 95 places sur 100.
**Seuil : 16**, en vision normale et en deutéranopie. Sous ce chiffre le trait se perd (vu à l'écran : bleu des Pistes à 5, orange du Train à 6).
Liste complète : `pnpm exec tsx scripts/thestick-contraste.ts`.

## Couples trop proches sur `78cf657`

Pire décor de chaque lieu (lieu fait à la main et ses cinq heures), en vision normale / deutéranopie. « · » : au-dessus du seuil.

| Lieu | orange | bleu | lilas | violet | corail | ciel |
|---|---:|---:|---:|---:|---:|---:|
| chantier | · | 9 / 9 | · | · / 15 | · | · |
| toits | · | 6 / 6 | · | 13 / 12 | · | · |
| usine | 14 / 15 | 9 / 9 | · | 13 / 12 | · | · |
| volcan | · | 10 / 10 | · | · / 15 | · | · |
| roue | 5 / 5 | 9 / 9 | 9 / 8 | 10 / 10 | 7 / 6 | · / 15 |
| cave | · | 10 / 10 | · | · | · | · |
| cirque | · | 7 / 7 | · | 14 / 13 | · | · |
| train | 4 / 4 | 9 / 10 | 10 / 9 | 11 / 10 | 8 / 7 | · |
| pistes | 9 / 10 | 5 / 6 | 6 / 5 | 6 / 5 | 8 / 7 | 13 / 13 |
| hotel | 10 / 11 | 9 / 7 | 15 / 14 | 11 / 10 | 14 / 14 | · |
| nuages | 7 / 8 | 8 / 8 | 11 / 10 | 9 / 9 | 10 / 10 | · |

149 couples couleur et décor sous le seuil, sur 60 des 66 décors. Paille et crème : aucun. **Après correction : aucun couple, pour les huit couleurs.**

## Deux leviers

**Les couleurs, dans TheStick seulement** (`colors.ts`) : même teinte que dans le salon, plus claires et aussi vives.

| | orange | bleu | paille | lilas | violet | corail | ciel | crème |
|---|---|---|---|---|---|---|---|---|
| salon | `#ef9614` | `#4e71d9` | `#f9e58c` | `#d4ade9` | `#a58cfb` | `#f8a49a` | `#b4e2fc` | `#fcf5e4` |
| TheStick | `#fba204` | `#6781f6` | `#fff49d` | `#e2c0fe` | `#b091fb` | `#fca29a` | `#bae9ff` | `#fcf5e4` |

Les quatre premières restent aussi séparées que sur `78cf657` (19,8 / 17,2 / 21,0 en vision normale, deutéranopie, protanopie).

**Les fonds** : teintes gardées, lumière centrale rétablie, saturation poussée aux lieux chauds (elle les écarte du bleu), teintes d'heure claires retenues.
Clarté du centre par rapport à `78cf657` : cave 92 %, volcan 87 %, cirque 85 %, chantier 81 %, toits 80 %, usine 79 %, hôtel 76 %,
train 71 %, nuages 70 %, roue 70 %, pistes 67 %. Rideaux de l'Hôtel et montgolfières des Nuages à peine assourdis. Objets d'un noir plus franc.

## Seuil des quatre couleurs suivantes

Un seuil plus bas était permis pour elles : **il n'a pas servi**. Elles sont plus claires que le bleu et atteignent au moins 20 sur tous les décors,
donc le test applique 16 aux huit.

## Garde-fous contre le noir

Le test refuse un décor dont le centre descend sous les deux tiers de sa clarté de `78cf657`, ou dont une plateforme se détache de moins de
10 points de clarté de ce qui l'entoure (le décor le plus faible d'alors était à 9,7). Les fonds de `462b866` échouent aux deux.

## Ce qui reste

- **Pistes, Train, Nuages et Roue restent plus sombres que les autres** : le bleu, le plus foncé des joueurs, les limite. Aux Pistes, le halo
  est aussi plus faible qu'avant. Un bleu encore plus clair les éclaircirait, mais confondrait les quatre couleurs suivantes entre elles.
- **Les couleurs 5 à 8 sont moins séparées entre elles dans TheStick** : au pire 5,5 en deutéranopie (lilas et ciel), contre 8,6 dans le salon.
  Elles ne servent que si on les choisit ; la marque « moi » aide à se retrouver.
- Un joueur devant un gros objet vif de sa couleur (panneau du Chantier, cloche de l'Usine, drapeau du Train, bonhomme de neige) s'y confond.

`planche.jpg` : chaque lieu sur `78cf657`, sur `462b866` et maintenant.
