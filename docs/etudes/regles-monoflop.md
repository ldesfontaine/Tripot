# MonoFlop et le vrai Monopoly : ce qui diverge

Étude du 23 décembre 2026, écrite avant tout changement. « Chez nous » décrit donc l'ancien jeu, et les lignes de code
citées sont celles du commit `1e232a9`.

**Réponse du propriétaire du projet, le même jour : « on garde tout du vrai jeu, sauf le 7, on garde la tribu ».** C'est fait : les
règles sont testées une par une dans `packages/shared/src/games/monoflop/officiel/regles.test.ts`. Mesures et ce qui
diffère encore : [`2026-12-23-monoflop-vraies-regles.md`](../playtests/2026-12-23-monoflop-vraies-regles.md).

**Comment lire.** Les écarts vont du plus sensible en jeu au moins sensible. Pour comparer les sommes, tout est ramené à
notre échelle : au Monopoly on part avec 1 500 € (150 000 F dans l'ancienne édition), chez nous avec 15 000 F. Un
montant en euros est donc multiplié par dix.

**Effort.** Petit : une valeur ou une règle à changer, avec son essai. Moyen : la règle, l'écran et les robots. Gros :
un mécanisme nouveau.

**Depuis.** Le reste de cette étude garde le texte d'avant les changements. L'état du code d'aujourd'hui est dans
[Relecture contre le code](#relecture-contre-le-code), en fin de page.

## D'un coup d'œil

| N° | Sujet | Type | Déjà réglable ? | Conseil | Effort |
|---:|---|---|---|---|---|
| 1 | Un double ne fait pas rejouer | Différent | Non | **Remettre** | Moyen |
| 2 | Loyers bâtis deux fois plus faibles, loyers nus plus forts | Différent | Non | **Remettre**, après mesure | Moyen |
| 3 | Sortir de prison | Différent | Non | **Remettre** | Moyen |
| 4 | La partie s'arrête à 40 tours | Variante maison en option | Oui | Garder | Aucun |
| 5 | Faillite : ce que touche le créancier | Différent | Non | **Remettre** | Petit |
| 6 | Gendarmerie : un dé décide | Différent | Non | **Remettre** | Petit |
| 7 | Tribus à la place des gares | Différent | Non | **Remettre** des loyers fixes | Petit |
| 8 | Bus de la Place des Cocotiers | Ajouté par nous | Non | **Enlever** | Petit |
| 9 | Cagnotte de la Place des Cocotiers | Variante maison en option | Oui | Garder | Aucun |
| 10 | Prime de passage au départ | Différent | Oui | **Remettre** 2 000 F | Petit |
| 11 | Hypothèque plus généreuse, mais plus chère à lever | Différent | Non | **Remettre** | Petit |
| 12 | Bâtiments revendus 60 % | Différent | Non | **Remettre** 50 % | Petit |
| 13 | Effets des cartes | Différent | Non | Garder | Aucun |
| 14 | Quatre taxes au lieu de deux | Différent | Non | Garder | Aucun |
| 15 | Pas de compagnies d'eau et d'électricité | Manquant | Non | Garder sans | Gros |
| 16 | Maisons et hôtels en nombre illimité | Manquant | Non | Garder | Gros |
| 17 | Faillite envers la banque : pas d'enchères | Manquant | Non | Garder | Moyen |
| 18 | Construire seulement à son tour | Différent | Non | Garder | Moyen |
| 19 | Enchères : mise minimale et chronomètre | Différent | En partie | Garder | Aucun |
| 20 | Échanger un bien hypothéqué ne coûte rien | Manquant | Non | Garder | Petit |
| 21 | Donner de l'argent à un joueur est possible | Ajouté par nous | Non | Garder | Petit |
| 22 | Plateau : 38 cases, sept régions | Différent | Non | Garder | Gros |
| 23 | Petites différences d'écran | Différent | En partie | Garder | Aucun |

**Si tu ne devais en remettre que trois :** les doubles (1), la prison (3) et les loyers bâtis (2). Ce sont elles qui
font qu'une partie « sent » le Monopoly.

## Les écarts, un par un

### 1. Un double ne fait pas rejouer (différent)

- **L'original :** un double fait avancer, puis relancer les dés ; au troisième double de suite, on va en prison [A, B,
  C].
- **Chez nous :** un double rapporte 50 F par point, soit de 100 à 600 F, et le tour s'arrête là (`engine.ts:626`,
  `board.ts:120`).
- **En jeu :** au Monopoly, un tour sur six rejoue. On avance d'environ 8 cases par tour au lieu de 7, on achète plus
  vite, et le troisième double fait peur. Chez nous, un double n'est qu'un petit bonus.
- **Conseil :** remettre. C'est la règle que tout le monde connaît, et on la cherche dès le premier double.
- **Effort :** moyen. Il faut relancer après un achat, une enchère ou une dette, compter les doubles et le montrer.

### 2. Loyers et coût des bâtiments (différent)

- **L'original :** un terrain nu rapporte peu, puis le loyer explose : Rue de la Paix passe de 500 F nue à 14 000 F avec
  trois maisons et 20 000 F avec un hôtel. Quatre maisons puis un hôtel, toujours au même prix dans un groupe [B, C ;
  loyers : G, source secondaire].
- **Chez nous :** la courbe est plus douce : la Baie des Citrons passe de 470 F nue à 10 340 F avec un hôtel. Trois
  bâtiments puis l'hôtel, de plus en plus chers (`board.ts:35-48`).
- **En jeu :** notre hôtel moyen rapporte 5 470 F contre 9 930 F au Monopoly, et notre terrain nu 305 F contre 178 F. Un
  gros loyer fait mal, mais il ruine rarement. Au Monopoly, trois maisons suffisent à renverser la partie.
- **Conseil :** remettre la courbe d'origine, puis rejouer nos 750 parties de robots avant de valider. Aujourd'hui, il
  n'y a que 0 à 1 faillite par partie. Sans vraie menace, réunir une région compte moins. Garder nos quatre bâtiments :
  cela demande de choisir quels loyers sauter.
- **Effort :** moyen. Les valeurs tiennent dans un tableau, mais il faut tout remesurer.

### 3. Sortir de prison (différent)

- **L'original :** payer 500 F au début de son tour, donner une carte « libéré de prison », ou faire un double. Après
  trois essais ratés, on paie 500 F et on avance [B, C]. La règle de 1936 est un peu différente : elle ne prévoit
  l'amende qu'après le troisième essai [A].
- **Chez nous :** on sort si le total des dés atteint 9 la première fois, 7 la deuxième, et toujours la troisième, sans
  rien payer. La caution baisse : 900, 600, puis 300 F (`board.ts:111-113`, `engine.ts:620-626`).
- **En jeu :** on a 28 % de chances de sortir dès le premier essai, contre 17 % avec un double. Chez nous, attendre
  finit toujours par être gratuit. Au Monopoly, un peu plus d'une fois sur deux, les trois essais échouent et on paie
  500 F.
- **Conseil :** remettre. « Il me faut un double » se comprend sans explication, un total qui change selon la nuit, non.
- **Effort :** moyen, avec les textes de l'écran. À faire avec le n° 1.

### 4. La partie s'arrête à 40 tours (variante maison en option)

- **L'original :** le dernier joueur qui n'a pas fait faillite gagne. La notice propose aussi une partie limitée dans le
  temps, gagnée par le plus riche [A, B].
- **Chez nous :** au bout de 40 tours, le plus riche gagne : argent, biens et bâtiments. S'il ne reste qu'un joueur
  avant, il gagne tout de suite (`settings.ts:21`, `engine.ts:641-656`).
- **En jeu :** une partie dure environ 35 minutes à deux et 100 minutes à six (estimation avec des robots, à 25 secondes
  par tour). Sans limite, elle peut prendre la nuit.
- **Réglable :** oui. « Limite de tours » sur « aucune » donne la vraie fin. « Limite de temps » existe aussi.
- **Conseil :** garder 40 tours par défaut. L'esprit de la partie limitée est déjà dans la notice.
- **Effort :** aucun.

### 5. Faillite envers un joueur (différent)

- **L'original :** celui qui te ruine prend tout : ton argent, tous tes terrains et tes cartes de prison [A, B, C].
- **Chez nous :** il est seulement remboursé. Il prend l'argent, puis des biens du plus cher au moins cher jusqu'à
  couvrir la dette. Le reste redevient libre (`engine.ts:658-688`).
- **En jeu :** ruiner quelqu'un pour une petite somme rapporte peu chez nous. Au Monopoly, c'est le grand coup de la
  partie.
- **Conseil :** remettre, surtout si on remet les loyers du n° 2. À deux joueurs, cela ne change rien : la partie est
  finie.
- **Effort :** petit.

### 6. Gendarmerie (différent)

- **L'original :** la case « Allez en prison » envoie toujours en prison [A, B, C].
- **Chez nous :** on lance un dé. 1 ou 2 : Camp Est. 3 ou 4 : 600 F d'amende. 5 ou 6 : rien (`engine.ts:477-481`).
- **En jeu :** cette case n'envoie en prison qu'une fois sur trois.
- **Conseil :** remettre. Ce dé est un petit jeu ajouté, et tu n'en veux pas dans le Monopoly. Le nom de la case reste.
- **Effort :** petit.

### 7. Tribus à la place des gares (différent)

- **L'original :** quatre gares à 2 000 F. Le loyer est fixe : 250, 500, 1 000 ou 2 000 F selon le nombre de gares du
  propriétaire [C].
- **Chez nous :** quatre tribus à 2 100 F. Le visiteur donne 4 % de son argent liquide par tribu du propriétaire, 100 F
  au moins (`board.ts:54` et `121-123`, `engine.ts:230`).
- **En jeu :** face à un joueur qui a 15 000 F, une tribu rapporte 600 F et quatre en rapportent 2 400. Face à un joueur
  qui n'a plus que 3 000 F, c'est 120 et 480 F. On ne sait donc jamais ce que vaut une tribu.
- **Conseil :** remettre les loyers fixes des gares, en gardant les noms et le mot « coutume ». C'est clair et ça
  récompense celui qui réunit les quatre.
- **Effort :** petit.

### 8. Le bus de la Place des Cocotiers (ajouté par nous)

- **L'original :** le Parc gratuit ne fait rien [B, C].
- **Chez nous :** en s'arrêtant sur la place, on peut prendre un bus vers un de ses propres biens (`engine.ts:491-501`).
- **En jeu :** la place est juste avant les Baies, la région la plus chère. Le bus permet de les sauter sans risque.
- **Conseil :** enlever. C'est un pouvoir que personne n'attend, et il protège du moment le plus tendu du tour.
- **Effort :** petit.

### 9. La cagnotte (variante maison en option)

- **L'original :** rien au milieu du plateau. La notice récente le dit en toutes lettres : ne jamais y laisser d'argent
  [C]. Une règle en francs trouvée en ligne, sans date ni éditeur, la prévoit pourtant [D]. C'est peut-être celle que tu
  as connue.
- **Chez nous :** taxes et amendes, et rien d'autre, remplissent une cagnotte. Qui s'arrête sur la place la prend
  (`settings.ts:16-17`, `engine.ts:395-401` et `491-498`).
- **En jeu :** un coup de chance qui peut relancer un joueur en retard, et qui allonge un peu la partie.
- **Réglable :** oui, « Cagnotte de la Place des Cocotiers ».
- **Conseil :** garder active. Beaucoup de familles jouent ainsi, et un clic suffit pour l'enlever.
- **Effort :** aucun.

### 10. Prime de passage au départ (différent)

- **L'original :** 2 000 F à chaque passage ou arrêt sur Départ [A, B, C].
- **Chez nous :** 1 500 F à Tontouta (`settings.ts:14`).
- **En jeu :** sur 40 tours, on fait environ 7 tours de plateau : cela fait 3 500 F de moins par joueur.
- **Réglable :** oui, « Prime de retour à Tontouta », de 0 à 5 000 F.
- **Conseil :** remettre 2 000 F par défaut. Cet argent aide à bâtir plus tôt.
- **Effort :** petit.

### 11. Hypothèque (différent)

- **L'original :** la banque prête la moitié du prix. Pour récupérer le bien, on rend cette somme plus 10 % [A, B, C].
- **Chez nous :** la mise en gage donne 60 % du prix, et il faut rendre 75 % du prix (`board.ts:145-147`).
- **En jeu :** sur un terrain à 2 000 F, on reçoit 1 200 F et on rend 1 500 F. Au Monopoly : 1 000 F, puis 1 100 F. Chez
  nous, on se dépanne mieux, mais récupérer un bien coûte trois fois plus d'intérêts.
- **Conseil :** remettre. On hésitera moins à hypothéquer pour bâtir, un vrai coup du Monopoly.
- **Effort :** petit.

### 12. Revente des bâtiments (différent)

- **L'original :** la banque les reprend à moitié prix [A, B, C].
- **Chez nous :** à 60 % (`board.ts:141-142`).
- **En jeu :** se tromper de chantier coûte un peu moins cher.
- **Conseil :** remettre 50 %, avec le n° 11 : tout ce que rend la banque vaut alors la moitié, facile à retenir.
- **Effort :** petit.

### 13. Effets des cartes (différent)

- **L'original :** 16 cartes Chance et 16 cartes Caisse de communauté [B, C]. D'après une liste en francs [H, source
  secondaire] : avancer jusqu'à Départ, à une rue ou à une gare, reculer de trois cases, aller en prison, en sortir,
  payer des réparations par maison et par hôtel, et recevoir ou payer des sommes fixes, de 100 à 2 000 F à notre
  échelle.
- **Chez nous :** 15 « Événement de la vie » et 15 « Coutume » (`cards.ts:51-86`). Chaque paquet a sa carte « Camp Est »
  et son bon de sortie, comme l'original.
- **Ce qui manque :** aucune carte n'envoie directement à Tontouta. Une seule fait payer les bâtiments (250 F par
  terrain bâti, 300 F au moins), sans compter les étages.
- **Ce qu'on a ajouté :** un loyer offert, un chantier offert, des gains tirés aux dés, et des sommes qui dépendent du
  plus riche ou du plus pauvre.
- **Détail :** au Monopoly, une carte de prison gardée en main quitte le paquet. Chez nous, elle y retourne tout de
  suite (`engine.ts:534-541`) : plusieurs joueurs peuvent donc avoir un bon venu de la même carte.
- **Conseil :** garder. Les textes sont les nôtres, et ces cartes font parler la table.
- **Effort :** aucun.

### 14. Taxes (différent)

- **L'original :** deux cases. Impôt sur le revenu : 2 000 F ; taxe de luxe : 1 000 F [C]. Dans l'ancienne édition en
  francs, l'impôt était de 10 % ou 2 000 F, au choix [F, source secondaire].
- **Chez nous :** quatre cases (`engine.ts:514-530`, `board.ts:114-117`). TGC : 22 % du plus cher de ses biens, soit 1
  030 F au plus. Cafat : 150 F par bien, 300 F au moins. Taxe sur le sucre : 650 F. Ruamm : chacun donne 250 F au plus
  pauvre.
- **En jeu :** on est taxé plus souvent. Les sommes suivent ce qu'on possède : peu pour un joueur pauvre, davantage pour
  un gros propriétaire (1 500 F de Cafat avec dix biens).
- **Conseil :** garder. Ce sont de bonnes blagues locales, et l'effet reste modéré.
- **Effort :** aucun.

### 15. Compagnies d'eau et d'électricité (manquant)

- **L'original :** deux compagnies à 1 500 F. Le loyer vaut 40 fois le total des dés, ou 100 fois si on a les deux, à
  notre échelle [B, C].
- **Chez nous :** rien d'équivalent (`board.ts:56-95`).
- **En jeu :** deux biens de moins à acheter et à échanger.
- **Conseil :** garder sans. Il faudrait deux cases de plus sur un plateau déjà dessiné.
- **Effort :** gros.

### 16. Pénurie de maisons et d'hôtels (manquant)

- **L'original :** 32 maisons et 12 hôtels. S'il n'y en a plus, on attend ; si plusieurs joueurs veulent les derniers,
  ils sont vendus aux enchères [A, B, C].
- **Chez nous :** aucune limite. `buildRefusal` ne regarde jamais un stock (`engine.ts:239-256`).
- **En jeu :** au Monopoly, un joueur malin garde ses maisons sans passer à l'hôtel, pour en priver les autres.
- **Conseil :** garder sans limite. Nos bâtiments se transforment sur place, et nos parties de robots n'atteignent
  qu'environ 28 étages bâtis à six joueurs : le stock manquerait rarement.
- **Effort :** gros, à cause des enchères sur les bâtiments.

### 17. Faillite envers la banque (manquant)

- **L'original :** la banque vend aussitôt tous les biens du joueur ruiné, un par un, aux enchères [A, B, C].
- **Chez nous :** ils redeviennent libres, et le prochain qui s'y arrête peut les acheter (`engine.ts:669-676`).
- **En jeu :** pas de grande vente, qui arrêterait la partie un moment.
- **Conseil :** garder. Le cas est rare, et une dizaine d'enchères de suite serait longue en ligne.
- **Effort :** moyen.

### 18. Construire seulement à son tour (différent)

- **L'original :** on peut acheter des maisons à tout moment, même entre les tours des autres [A, B, C]. La règle en
  francs sans date dit au contraire « durant votre tour » [D].
- **Chez nous :** seulement à son tour. On peut vendre un bâtiment ou mettre un bien en gage n'importe quand, sauf
  pendant une enchère (`engine.ts:253` et `981-995`).
- **En jeu :** on ne peut pas bâtir juste avant qu'un adversaire lance les dés près de chez soi.
- **Conseil :** garder. Avec des amis à 300 ms, ce serait une course au clic injuste.
- **Effort :** moyen.

### 19. Enchères (différent)

- **L'original :** si on n'achète pas, la vente aux enchères est obligatoire, et tout le monde y participe, même celui
  qui a refusé. Le prix de départ est libre en 1936 et 2001 [A, B] ; il est de 100 F, puis 10 F de plus au moins, en
  2022 [C].
- **Chez nous :** enchère automatique aussi, ouverte à tous. La première mise vaut 10 % du prix, chaque surenchère au
  moins 5 %, avec 20 secondes au départ et 8 secondes au moins après chaque mise (`board.ts:127-132`,
  `engine.ts:692-721`).
- **En jeu :** on ne peut pas emporter un terrain pour une bouchée de pain, et la vente reste courte.
- **Réglable :** on peut couper les enchères, ce que la vraie règle ne permet pas. Le minimum et le temps sont fixes.
- **Conseil :** garder. C'est la vraie règle, adaptée au jeu en ligne.
- **Effort :** aucun.

### 20. Échanger un bien hypothéqué (manquant)

- **L'original :** le nouveau propriétaire paie tout de suite 10 % à la banque, ou lève l'hypothèque [C]. En 1936, un
  bien hypothéqué ne pouvait pas se vendre ni s'échanger [A].
- **Chez nous :** il change de main sans frais et reste en gage (`engine.ts:855-869`).
- **En jeu :** quelques centaines de francs, rarement.
- **Conseil :** garder. Un frais surprise au moment d'accepter une offre serait mal compris.
- **Effort :** petit.

### 21. Donner de l'argent (ajouté par nous)

- **L'original :** les joueurs ne se prêtent jamais d'argent [A, B, C].
- **Chez nous :** aucun prêt n'existe, mais une offre peut donner de l'argent sans rien demander (`engine.ts:840-846`).
- **En jeu :** on peut sauver un ami de la faillite, ou s'arranger à deux contre un troisième.
- **Conseil :** garder. Entre amis, c'est un sujet de dispute amusant. Si ça gêne, on peut exiger une contrepartie.
- **Effort :** petit.

### 22. Le plateau (différent)

- **L'original :** 40 cases, 22 terrains en huit groupes de deux ou trois, quatre gares, deux compagnies, trois cases
  Chance et trois Caisse de communauté [B, C, F].
- **Chez nous :** 38 cases, 22 terrains en sept régions de deux, trois ou quatre, quatre tribus, deux cases de chaque
  paquet (`board.ts:32-104`).
- **En jeu :** La Brousse et Le Lagon demandent quatre terrains, donc plus d'échanges. Seules Les Baies n'en demandent
  que deux. Tout acheter coûte 63 500 F contre 56 900 F.
- **Conseil :** garder. C'est la carte du Caillou, et tu veux garder les noms.
- **Effort :** gros.

### 23. Petites différences d'écran (différent)

Toutes à garder, sans effort.

- **Réclamer son loyer :** au Monopoly, un loyer oublié est perdu [A, B, C]. Chez nous, il est pris tout seul
  (`engine.ts:503-512`).
- **Qui commence :** au Monopoly, le plus haut lancer. Chez nous, l'ordre complet est tiré au sort
  (`engine.ts:159-160`).
- **Joueur absent :** son tour se joue tout seul, prudemment. C'est ajouté par nous et réglable (`settings.ts:19-26`).
- **Compte final :** un bien en gage compte pour un quart de son prix chez nous (`engine.ts:342-346`), pour la moitié
  dans la partie courte du Monopoly [A, B].
- **Abandonner :** face à une dette, on peut se déclarer en faillite même si on pourrait payer (`engine.ts:966-969`).

## Ce qui est identique

- **Argent de départ :** 15 000 F, l'équivalent exact des 1 500 € (`settings.ts:12`).
- **Joueurs :** de deux à six (`settings.ts:11`, `definition.ts`).
- **Départ :** la prime tombe en passant comme en s'arrêtant, mais jamais en allant en prison.
- **Achat :** au prix affiché, à la banque ; sinon, enchère ouverte à tous.
- **Groupe complet :** obligatoire pour bâtir, et il double le loyer des terrains nus.
- **Construction et vente :** uniformes, jamais plus d'un étage d'écart ; aucun chantier si un terrain du groupe est en
  gage.
- **Hypothèque :** il faut d'abord vendre les bâtiments du groupe ; un bien en gage ne rapporte rien. Les autres
  terrains du groupe gardent leur loyer doublé, comme en 2022 [C] ; les règles de 1936 et 2001 disaient non [A, B].
- **En prison :** on touche ses loyers, on construit, on échange et on enchérit ; la carte de sortie peut se vendre.
- **Simple visite :** s'arrêter sur la case prison ne coûte rien.
- **Échanges :** terrains sans bâtiment dans leur groupe, argent et cartes de prison, à tout moment comme en 2022 [C].
  En 1936, il fallait attendre que la banque ait tout vendu [A].
- **Dettes :** on vend et on hypothèque pour payer, et la faillite élimine.

## Prix et loyers de chaque case

Les loyers du Monopoly viennent d'une table de l'édition américaine [G], dans l'ordre des cases. Les prix français [F]
sont les mêmes. La notice de 2022 confirme trois rues sur 22 : Vaugirard, Courcelles et République. Pour les autres,
c'est donc une source secondaire. Le loyer nu double si on a tout le groupe, dans les deux jeux.

**Le Monopoly, montants multipliés par dix**

| Terrain | Prix | Une maison coûte | Nu | 1 maison | 2 | 3 | 4 | Hôtel |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Bd de Belleville | 600 | 500 | 20 | 100 | 300 | 900 | 1 600 | 2 500 |
| Rue Lecourbe | 600 | 500 | 40 | 200 | 600 | 1 800 | 3 200 | 4 500 |
| Rue de Vaugirard | 1 000 | 500 | 60 | 300 | 900 | 2 700 | 4 000 | 5 500 |
| Rue de Courcelles | 1 000 | 500 | 60 | 300 | 900 | 2 700 | 4 000 | 5 500 |
| Av. de la République | 1 200 | 500 | 80 | 400 | 1 000 | 3 000 | 4 500 | 6 000 |
| Bd de la Villette | 1 400 | 1 000 | 100 | 500 | 1 500 | 4 500 | 6 250 | 7 500 |
| Av. de Neuilly | 1 400 | 1 000 | 100 | 500 | 1 500 | 4 500 | 6 250 | 7 500 |
| Rue de Paradis | 1 600 | 1 000 | 120 | 600 | 1 800 | 5 000 | 7 000 | 9 000 |
| Av. Mozart | 1 800 | 1 000 | 140 | 700 | 2 000 | 5 500 | 7 500 | 9 500 |
| Bd Saint-Michel | 1 800 | 1 000 | 140 | 700 | 2 000 | 5 500 | 7 500 | 9 500 |
| Place Pigalle | 2 000 | 1 000 | 160 | 800 | 2 200 | 6 000 | 8 000 | 10 000 |
| Av. Matignon | 2 200 | 1 500 | 180 | 900 | 2 500 | 7 000 | 8 750 | 10 500 |
| Bd Malesherbes | 2 200 | 1 500 | 180 | 900 | 2 500 | 7 000 | 8 750 | 10 500 |
| Av. Henri-Martin | 2 400 | 1 500 | 200 | 1 000 | 3 000 | 7 500 | 9 250 | 11 000 |
| Fg Saint-Honoré | 2 600 | 1 500 | 220 | 1 100 | 3 300 | 8 000 | 9 750 | 11 500 |
| Place de la Bourse | 2 600 | 1 500 | 220 | 1 100 | 3 300 | 8 000 | 9 750 | 11 500 |
| Rue La Fayette | 2 800 | 1 500 | 240 | 1 200 | 3 600 | 8 500 | 10 250 | 12 000 |
| Av. de Breteuil | 3 000 | 2 000 | 260 | 1 300 | 3 900 | 9 000 | 11 000 | 12 750 |
| Av. Foch | 3 000 | 2 000 | 260 | 1 300 | 3 900 | 9 000 | 11 000 | 12 750 |
| Bd des Capucines | 3 200 | 2 000 | 280 | 1 500 | 4 500 | 10 000 | 12 000 | 14 000 |
| Champs-Élysées | 3 500 | 2 000 | 350 | 1 750 | 5 000 | 11 000 | 13 000 | 15 000 |
| Rue de la Paix | 4 000 | 2 000 | 500 | 2 000 | 6 000 | 14 000 | 17 000 | 20 000 |

**MonoFlop**

| Terrain | Région | Prix | Case, maison, villa, hôtel : coût | Nu | Case | Maison | Villa | Hôtel |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Tomo | La Brousse | 950 | 400, 500, 600, 800 | 150 | 480 | 900 | 1 380 | 1 900 |
| Boulouparis | La Brousse | 1 100 | 450, 550, 700, 950 | 180 | 550 | 1 050 | 1 600 | 2 200 |
| Poya Sud | La Brousse | 1 150 | 450, 600, 750, 1 000 | 180 | 580 | 1 090 | 1 670 | 2 300 |
| Poya Nord | La Brousse | 1 250 | 500, 650, 800, 1 050 | 200 | 630 | 1 190 | 1 810 | 2 500 |
| Pouembout | VKP | 1 500 | 600, 750, 1 000, 1 300 | 210 | 690 | 1 430 | 2 330 | 3 300 |
| Voh | VKP | 1 550 | 600, 800, 1 000, 1 300 | 220 | 710 | 1 470 | 2 400 | 3 410 |
| Koné | VKP | 1 700 | 700, 850, 1 100, 1 450 | 240 | 780 | 1 620 | 2 640 | 3 740 |
| Maré | Les Îles | 1 850 | 750, 950, 1 200, 1 550 | 240 | 780 | 1 670 | 2 870 | 4 070 |
| Lifou | Les Îles | 1 950 | 800, 1 000, 1 250, 1 650 | 250 | 820 | 1 760 | 3 020 | 4 290 |
| Ouvéa | Les Îles | 2 050 | 800, 1 050, 1 350, 1 750 | 270 | 860 | 1 850 | 3 180 | 4 510 |
| Yaté | Le Grand Sud | 2 300 | 900, 1 150, 1 500, 1 950 | 300 | 920 | 2 020 | 3 570 | 5 060 |
| Goro | Le Grand Sud | 2 450 | 1 000, 1 250, 1 600, 2 100 | 320 | 980 | 2 160 | 3 800 | 5 390 |
| Prony | Le Grand Sud | 2 650 | 1 050, 1 350, 1 700, 2 250 | 340 | 1 060 | 2 330 | 4 110 | 5 830 |
| Dumbéa sur Mer | Grand Nouméa | 2 900 | 1 150, 1 450, 1 900, 2 450 | 350 | 1 100 | 2 470 | 4 350 | 6 380 |
| Koutio | Grand Nouméa | 3 050 | 1 200, 1 550, 2 000, 2 600 | 370 | 1 160 | 2 590 | 4 580 | 6 710 |
| Auteuil | Grand Nouméa | 3 250 | 1 300, 1 650, 2 100, 2 750 | 390 | 1 240 | 2 760 | 4 880 | 7 150 |
| Îlot Canard | Le Lagon | 3 400 | 1 350, 1 700, 2 200, 2 900 | 370 | 1 160 | 2 720 | 5 100 | 7 480 |
| Port Ouenghi | Le Lagon | 3 500 | 1 400, 1 750, 2 300, 3 000 | 390 | 1 190 | 2 800 | 5 250 | 7 700 |
| Îlot Maître | Le Lagon | 3 700 | 1 500, 1 850, 2 400, 3 150 | 410 | 1 260 | 2 960 | 5 550 | 8 140 |
| Îlot Amédée | Le Lagon | 3 850 | 1 550, 1 950, 2 500, 3 250 | 420 | 1 310 | 3 080 | 5 780 | 8 470 |
| Anse Vata | Les Baies | 4 300 | 1 700, 2 150, 2 800, 3 650 | 430 | 1 290 | 3 230 | 6 450 | 9 460 |
| Baie des Citrons | Les Baies | 4 700 | 1 900, 2 350, 3 050, 4 000 | 470 | 1 410 | 3 530 | 7 050 | 10 340 |

## Sources

**Notices d'éditeur**

- **[A] Règle d'origine en francs, modèle déposé en 1936**, rééditée par Megableu sous licence Hasbro (© 1935, 2025) :
  <https://www.megableu.com/regles-jeu/monopoly-regles-fr.pdf>
- **[B] Hasbro, édition de 2001, en euros** : <https://www.ludism.fr/regles_files/fr/upload/monopoly_-_HASBRO_2001.pdf>
- **[C] Hasbro, Monopoly classique, référence C1009** (© 2021, notice de 2022) :
  <https://assets-us-01.kc-usercontent.com/500e0a65-283d-00ef-33b2-7f1f20488fe2/0a7661a2-c413-44b4-8cff-3fbffed9fab9/C1009596A_INST_MN_CLASSIC_F22_FAR.pdf>

**Sources secondaires**

- **[D] Règle en francs, sans date ni éditeur** : <https://cdn.1j1ju.com/medias/6a/06/1d-monopoly-regle.pdf>. Elle se
  dit officielle, mais rien ne le prouve. C'est la seule à prévoir une cagnotte au Parc gratuit.
- **[F] Plateau français, prix en francs** : <https://fr.wikipedia.org/wiki/Monopoly>
- **[G] Table des loyers, édition américaine** : <https://www.falstad.com/monopoly.html>, identique à
  <https://en.wikibooks.org/wiki/Monopoly/Properties_reference>
- **[H] Liste des cartes, en francs** : <https://www.regles-du-jeu.net/les-cartes-chance/>

**Pas trouvé :** une notice d'éditeur qui donne le texte des 32 cartes, et une qui donne tous les loyers français.

**Côté jeu :** lu dans le code au commit `1e232a9`, dossier `packages/shared/src/games/monoflop/`. Les chiffres de
parties de robots viennent de
[`2026-12-22-monoflop-regles-classiques.md`](../playtests/2026-12-22-monoflop-regles-classiques.md).

## La banque : ce que dit la règle, et l'option « Banque limitée »

**La règle.** « La banque ne fait jamais faillite : elle peut mettre en circulation autant d'argent que nécessaire sous
forme de reconnaissances de dettes écrites sur du papier ordinaire. » [B, « Préparation du jeu », point 4, page 2 du
livret]. Seuls les bâtiments sont limités : 32 maisons, 12 hôtels, et « s'il ne reste plus de maisons à vendre, vous devez
attendre » [B, « Crise du bâtiment », page 6]. Le jeu applique déjà cette pénurie.

**Chez nous, le propriétaire du projet ne veut pas de banque sans fond.** Le réglage « Argent de la banque » a trois
choix :

- **Comme la boîte** (par défaut) : la caisse a l'argent d'une boîte, moins l'argent de départ distribué. Une boîte
  d'avant 2008 contient 15 140 $ : 20 billets de 500 et de 100, 30 de 50, 50 de 20, 40 de 10, de 5 et de 1. Depuis 2008,
  20 580 $. Sources non officielles : [monopolyland](https://www.monopolyland.com/how-much-money-in-monopoly-set/) et le
  [wiki des passionnés](https://monopoly.fandom.com/wiki/Monopoly) ; pas de notice d'éditeur trouvée.
- **Le change.** Dix francs pour un dollar, comme partout où l'argent passe par la banque : départ 15 000 F pour 1 500 $,
  prime 2 000 F, amende 500 F, loyers et maisons des titres d'origine. La boîte vaut donc **151 400 F**, et la caisse
  121 400 F à deux, 91 400 F à quatre, 61 400 F à six. (Nos terrains coûtent environ douze fois le prix d'origine, mais
  c'est le choix de notre plateau, pas notre monnaie.)
- **Montant libre**, ou **Illimitée** : la règle écrite.

Quand la caisse est limitée :

| N° | Cas | Ce qui se passe |
|---:|---|---|
| 1 | Entrées : achat, enchère, construction, taxe et amende, caution, gage levé, 10 % | La somme retourne dans la caisse. Avec la cagnotte, taxes et amendes vont dans la cagnotte, pas dans la caisse. |
| 2 | Retour à Tontouta | La banque paie la prime, ou ce qu'il lui reste, même zéro. Le journal le dit. |
| 3 | Carte qui fait gagner | Pareil. Si la carte paie plusieurs joueurs, celui qui l'a tirée est servi d'abord, puis les suivants dans l'ordre du tour. |
| 4 | Hypothèque | La banque prête la moitié du prix, ou ce qu'il lui reste ; le bien est en gage et se récupère au prix du titre. Caisse vide : refusé, on ne gage pas un bien pour rien. |
| 5 | Vente d'une maison, d'un hôtel ou d'une région | La banque paie la moitié du prix, ou ce qu'il lui reste, même zéro ; le bâtiment part quand même, ce qui libère le terrain pour un échange. |
| 6 | Faillite | Les bâtiments rendus sont payés au ruiné dans la même limite, avant que son argent passe au créancier. |
| 7 | Dette | « Couvrir ma dette » ne compte que ce que la banque peut vraiment payer. Si cela ne suffit pas, la faillite est permise. |
| 8 | Argent entre joueurs, cagnotte | La banque n'y touche pas. |
| 9 | Partie sauvegardée avant ce réglage | La banque reste sans limite. |

Les essais de ces cas sont dans `packages/shared/src/games/monoflop/banque.test.ts`.

## Relecture contre le code

Faite après les vraies règles, ligne par ligne, sur la branche `ldesfontaine/monoflop-cartes`.

| N° | Sujet | État dans le code |
|---:|---|---|
| 1 | Doubles | Fait : on relance, le troisième mène au Camp Est. |
| 2 | Loyers et bâtiments | Fait : les 22 titres d'origine, quatre maisons puis un hôtel. |
| 3 | Sortir de prison | Fait : 500 F, bon ou double ; au troisième essai raté on paie et on avance. |
| 4 | Limite de tours | Changé : « aucune » par défaut. La limite reste une option. |
| 5 | Faillite envers un joueur | Fait : il prend tout. |
| 6 | Gendarmerie | Fait : toujours en prison. |
| 7 | Tribus | Gardé : 4 % de l'argent du visiteur par tribu. |
| 8 | Bus | Fait : enlevé. |
| 9 | Cagnotte | Fait : éteinte par défaut. |
| 10 | Prime de départ | Fait : 2 000 F. |
| 11 | Hypothèque | Fait : moitié du prix, levée à 10 % de plus. |
| 12 | Revente | Fait : moitié prix. |
| 13 | Cartes | Gardé, sauf les bons « loyer offert » et « chantier offert » : ils venaient de deux cartes « Coutume » ajoutées par nous, ni du vrai jeu ni des cases Tribu. Retirées. « La maison de famille » (un étage offert tout de suite) reste, comme les autres effets à nous. |
| 14 à 15 | Taxes, compagnies | Gardé. |
| 16 | 32 maisons, 12 hôtels | Fait : dès qu'on en demande plus qu'il n'en reste, ils partent un à un aux enchères. « Demander » : ce que chacun peut poser et payer tout de suite, un bâtiment par terrain. |
| 17 | Faillite envers la banque | Fait : biens vendus aux enchères (rien si les enchères sont coupées). |
| 18 | Construire à tout moment | Fait, sauf pendant un achat, une dette ou une enchère. |
| 19 | Enchères | Fait : première mise libre. Chronomètre et pas de 10 F gardés. |
| 20 | Gage reçu | Fait : 10 % tout de suite. |
| 21 | Don d'argent | Fait : ni don ni prêt. Un bien cédé pour 10 F reste possible. |
| 22 à 23 | Plateau, écran | Gardé : loyer pris tout seul, ordre tiré au sort, gage compté pour moitié au compte final. |

### Écarts qui restent, non corrigés parce qu'ils changent le jeu

| | Règle | Chez nous |
|---|---|---|
| B | Un terrain du groupe en gage annule le loyer doublé des autres [B, 2001]. | Le double reste, comme en 2022 [C]. |
| C | Le loyer se réclame ; oublié, il est perdu [B]. | Pris tout seul. |
| D | La dernière maison s'enchérit à partir du prix le plus bas du titre [B]. | À partir du prix sur le titre de celui qui la demande. |
| E | Faillite envers la banque : enchères obligatoires [B]. | L'option « sans enchères » les supprime aussi. |
