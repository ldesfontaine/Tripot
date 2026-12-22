# TheStick 0.7.1 : ce qui est mesuré, ce qui reste à ressentir

## Bilan de l'existant (0.7.0)

Ce qui allait : pleine vitesse vite atteinte, double saut, chute rapide, prédiction immédiate de son
propre bonhomme. Ce qui manquait ou clochait :

- saut à hauteur fixe ; rien de rattrapé après un bord ; saut et coup trop tôt perdus ;
- un appui bref sur Bas ne faisait pas descendre d'une plateforme ;
- se retourner et frapper au même instant frappait du mauvais côté ;
- deux coups portés au même tick : seul le joueur de la première place touchait ;
- un coup sur un joueur protégé ne montrait rien ;
- réseau : au premier paquet perdu, le serveur devinait, puis jetait les vraies commandes.

Tout cela est corrigé, avec un test chacun.

## Équilibre, mesuré par des combats de robots

`pnpm balance:stick`, 60 combats par arène à 2 joueurs, 40 à 3 et à 4, sur la version finale.

| Arène | Durée médiane à 2, 3 et 4 | KO dus aux événements | KO sans personne |
|---|---:|---:|---:|
| Les Toits | 112, 88 et 88 s | 5 à 10 % | 3 à 8 % |
| L'Usine | 177, 171 et 169 s | 13 à 19 % | 4 à 8 % |
| Le Volcan | 44, 43 et 46 s | 3 à 7 % | 17 à 37 % |
| La Grande Roue | 27, 29 et 35 s | 9 à 12 % | 30 à 58 % |
| La Cave | 71, 68 et 70 s | 5 à 11 % | 22 à 34 % |
| Le Cirque | 119, 87 et 86 s | 11 à 19 % | 31 à 51 % |

- **Objets** : victoires de qui a tenu l'objet au moins une fois, 45 à 58 % à deux (hasard 50 %), 27 à 41 %
  à quatre (hasard 25 %, mais 31 % en moyenne, car qui vit longtemps ramasse plus). En tête : épée,
  échasse, banane. Aucun objet ne fait plus de 9 % des KO.
- **Événements** : aucun ne dépasse 3 % des KO.
- **Poings** : 28 % des KO à deux, 54 % à quatre.
- **Séries** : cinq coups et plus sans reprendre la main, 1 % des cas (3 % avant la limite ajoutée).
- **Places de départ** : aucun avantage mesurable, sauf sur la Grande Roue, qui tourne toujours dans le même
  sens ; le côté de départ est donc tiré au sort.

Les « KO sans personne » sont surtout des chutes de robots : ils visent mal les nacelles. Un humain
tombera moins, ou autrement. Les manches de l'Usine vont souvent jusqu'au bout du temps (35 à 48 %).

## Réseau

`pnpm netcode:stick`, une minute de combat par arène, gigue et pertes comprises (tableau dans
`ARCHITECTURE.md`). Jusqu'à 150 ms : rien ne saute, ni chez soi ni chez l'autre. À 250 ms avec 2 % de pertes :
deux reculs par minute au pire chez soi, 1 à 6 sauts chez l'autre.

## À ressentir par un humain

Aucune mesure ne remplace ces essais :

- le saut : hauteur minimale, poids en l'air, vitesse de chute ;
- la force de l'arrêt à l'impact et des secousses d'écran ;
- les touches d'origine (I et O, ou X et C) et la manette, essayée ici seulement en simulation ;
- la Grande Roue : amusante ou frustrante ?
- quels objets et quels événements font rire, et lesquels agacent.
