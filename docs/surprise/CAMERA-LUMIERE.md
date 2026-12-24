# TheHeist : caméra, apparitions, lumière

Étude pour coder, faite le 23 décembre 2026 sur `ldesfontaine/heist-objets` (`d23f369`). Les défauts des parties 1 et 2 sont aussi dans la version
jouée par le propriétaire (`9b0bdd1`). Elle prolonge [`ogat-lumiere.md`](../etudes/ogat-lumiere.md), sur la branche `ldesfontaine/tripot-lumiere`.

**Codé depuis, sauf l'étape 7 : voir la partie 7, avec les mesures avant et après.** Les parties 1 à 3 décrivent la version d'avant.

**[L]** lu dans le code. **[C]** calculé à la main d'après le code. **[D]** déduit, à confirmer. **[A]** mon avis.
Les parties 1 à 5 ont été écrites sans rien lancer.

## En bref

1. **Les gens surgissent pour quatre raisons cumulées** : le serveur les annonce tard, l'écran attend encore avant de les montrer, le fondu ne
   dure que 0,11 s, et la caméra de l'écran ne voit pas la même chose que celle du serveur.
2. **On peut corriger l'essentiel sans rien révéler de plus** qu'aujourd'hui (étapes 1 et 2).
3. **La caméra bouge toute seule** près des murs et des piliers : recul, hauteur et côté changent ensemble. Premier suspect.
4. **La lumière** manque surtout de fonds clairs : on voit mal une silhouette sombre devant une brume presque noire.

## 1. Caméra

Aujourd'hui [L] (`stage.ts`, `moveCamera`) : épaule droite à 0,52 m, hauteur 1,62 m, recul 2,7 m pour un vigile et 3,1 m pour un voleur, champ
horizontal de 92°. Elle suit le corps sans retard, avance vite devant un mur (14/s), recule à 7/s. Aucun zoom, aucune avance vers la visée.
Seule la vitesse de la souris se règle.

Causes probables, de la plus à la moins probable [A]. Le propriétaire a répondu depuis : « Ça gêne près des murs quand je bouge, elle monte, descend. » C'est la cause 1, avec la 2.

| | Cause | Réglage proposé |
|---|---|---|
| 1 | **Elle pompe.** Deux rayons à 0,34 m de chaque côté la rapprochent dès qu'un poteau passe. Sous 1,7 m de recul, elle monte en plus jusqu'à 0,75 m et s'écarte de côté. Longer un étal fait bouger trois choses à la fois [L] | Attendre 0,25 s avant de reculer, puis reculer à 3/s. Montée limitée à 0,35 m, écart de côté à 0,15 m. Un obstacle vu par un seul rayon latéral moins de 0,12 s ne compte pas |
| 2 | **Elle saute.** Quand un mur coupe le rayon central, le recul change en une image (`Math.min(hard, …)`) [L] | Regarder 0,15 s en avance selon la vitesse, pour commencer à avancer avant. Garder le saut en dernier recours : jamais dans un mur |
| 3 | **Trop près.** À 2,7 m, un vigile occupe environ 55 % de la hauteur de l'image [C] | Vigile 3,2 m, voleur 3,4 m, côté 0,6 m : environ 44 à 47 % |
| 4 | **En levant les yeux, elle tombe au sol** : 0,85 à 0,95 m de haut à 14° vers le haut, et le corps bouche la vue [C] | Raccourcir le recul en regardant en haut (jusqu'à −45 %), hauteur minimale 1,1 m debout |
| 5 | **Elle suit chaque saut et chaque marche** à l'identique [L] | Lisser la hauteur seule, 0,09 s ; pendant un saut, n'en suivre que 60 % |
| 6 | **Toujours l'épaule droite** : à un coin à gauche, on se découvre avant de voir [L] | Une touche pour changer d'épaule, glissement en 0,2 s. À faire en dernier : le serveur doit le savoir |
| 7 | **Aucun réglage** du champ ni de la distance [L] | Deux curseurs : champ 80 à 105°, distance 0,85 à 1,15 |
| 8 | **Coupe sèche** entre le survol des vigiles et l'épaule [L] | Glisser en 0,5 s |

Repères : « Minimize camera motion whenever possible », et éviter tout changement brusque que le joueur n'a pas demandé [1]. Rapprocher en regardant
en haut, éloigner en regardant en bas [2]. Dead by Daylight a ajouté un curseur de champ, de 87 à 103°, pour le confort de sa vue à la
première personne [3]. Les chiffres du tableau sont mes points de départ, pas des valeurs reprises d'un jeu.

## 2. Pourquoi les gens surgissent

Chaîne actuelle, sans réseau lent [L, C] : message toutes les 50 ms, puis environ 55 à 75 ms d'attente à l'écran, puis fondu de 110 ms. Il faut
donc à peu près **0,2 s** pour voir quelqu'un en entier. À la course, c'est 1,1 m. L'aller-retour du réseau s'ajoute.

| | Cause | Effet |
|---|---|---|
| A | **Deux caméras différentes.** Le serveur place la sienne à 2,05 m, quelle que soit la visée (`pointsOfView`). À l'écran, elle monte quand on regarde en bas : 2,4 m à 17°, 2,9 m à 29° pour un vigile. Les paravents font 2,1 m [L, C] | On voit le sol derrière un paravent, vide. Puis quelqu'un en sort. À 29°, avec un paravent à 4 m, cela concerne tout ce qui est à plus de 2 à 3 m derrière |
| B | **Deux points au milieu du corps** seulement (`canSee`). Le corps fait 0,32 m de rayon [L] | À un coin, il s'affiche quand sa moitié dépasse déjà |
| C | **Le fondu attend l'heure d'affichage** alors que l'information est déjà là (`net.ts`, `t < 0.5 ? ra : rb`) [L] | Environ 55 ms perdues |
| D | **Ma torche part tout de suite, la réponse non.** Le faisceau dessiné n'a que 55 ms de retard (`HAND`) [L] | En balayant vite, le faisceau est déjà passé quand le voleur apparaît : à 120° par seconde, 0,1 s font 12°, et le demi-cône du Tireur en fait 14 |
| E | **Seuils de distance nets** : 2,6 m dans le noir pour un vigile, 17 et 13 m pour la vision de nuit d'un voleur [L] | Un corps entier surgit à bout portant dans le noir |
| F | **Fondu en grains**, le même pour toutes les causes [L] | Il ressemble à un défaut, pas à quelqu'un qui sort de l'ombre |

Le bord des lumières est raide. Entre une lumière de 0,25 (le seuil) et 0,15, il n'y a que 0,4 à 0,6 m autour d'une lampe, et moins de 1° au bord
d'une torche [C]. **Un fondu réglé sur la seule lumière ne suffirait donc pas : il faut aussi du temps.**

### Solution

**Une apparition en deux temps**, avec le nombre `vis` qui existe déjà. De 0 à 0,5, une silhouette sombre se forme ; de 0,5 à 1, elle prend
sa lumière et ses couleurs. Dans la pénombre elle se détache du noir, devant un mur clair elle se lit aussitôt.

- **Départ dès la réception**, à la première position reçue, sans dépasser 0,5 avant l'heure normale. Marge : aucune.
- **Durée selon la cause**, calculée sur l'appareil avec la lumière du lieu : 70 ms pour qui sort de derrière un mur en pleine lumière, car le mur
  fait déjà le travail ; 220 ms pour qui sort du noir.
- **Paliers de distance adoucis vers l'intérieur** : silhouette à 2,6 m, entier à 1,9 m ; de même entre 17 et 14 m, et entre 13 et 11 m. Marge : aucune.
- **Une seule caméra** : une fonction pure dans `shared`, utilisée par le serveur et par l'écran.
- **Deux points de plus**, aux épaules, quand le milieu est caché, pour les joueurs seulement. Les robots gardent leur vue actuelle.

### Ce que chaque choix révèle

Règle : le serveur n'envoie jamais quelqu'un qu'on n'a pas le droit de voir. Tout élargissement est chiffré ici.

| Choix | Marge ajoutée | Avis |
|---|---|---|
| Départ à la réception, deux temps, distances adoucies | 0 | À faire |
| Points aux épaules | 0,3 m au plus, sur une partie du corps réellement à découvert | À faire |
| Même caméra que l'écran | Ce que l'écran montre déjà par-dessus un paravent. Un vigile y gagne : à mesurer | À faire |
| Silhouette dès 0,15 au lieu de 0,25 | 0,4 à 0,6 m autour des lampes ; 0,5 m au bout d'une torche, moins de 1° sur les côtés. À la marche, 0,2 s d'avance ; à la course, moins de 0,1 s | **Au choix du propriétaire** : « dans l'ombre » ne voudrait plus tout à fait dire « invisible » |
| Avance de 0,05 s même sans réseau lent (`LOCAL_LAG` de 5 à 2) | Environ 0,3 m sur l'autre, 0,3 à 0,7 m sur mes points de vue | Pas maintenant : cela change un test de sécurité |
| Élargir ma torche côté serveur de 4° | 0,7 m à 10 m ; la surface surveillée grandit de 65 % | Non |
| Envoyer l'ombre d'un joueur caché | Sa direction, et sa place à 4 m près | Non |

Riot a eu le même défaut dans Valorant : avec dix rayons par joueur, les gens surgissaient encore. Ils ont grossi la boîte selon la vitesse, pour
envoyer l'ennemi juste avant le coin, puis remplacé les rayons par des tables calculées d'avance [4]. Nous avons déjà une avance selon le
retard ; les tables seraient trop lourdes pour six joueurs [A].

## 3. Lumière

**Ce que disent les sources**

- Le directeur de *Splinter Cell: Chaos Theory* juge les jeux récents plus durs à lire : avec une lumière diffuse, « it gets very hard to tell what's
  light, what's shadow ». Il cite en modèle l'éclairage de théâtre [5].
- *Mark of the Ninja* : caché ou éclairé, rien entre les deux, et le personnage lui-même le montre, en noir ou en couleurs [6].
- *Splinter Cell Blacklist*, mode à deux camps : dans l'ombre, l'espion devient presque invisible, et la lampe est la réponse [7].
- Valve, *Left 4 Dead* : une brume **claire** dans les endroits sombres détache les silhouettes ; trop de zones contrastées embrouillent ; les
  joueurs suivent la lumière ; un sol mouillé donne du détail au noir [8].
- *Of Guards and Thieves* : je n'ai trouvé ni délai ni fondu à l'apparition d'un voleur. Rien à reprendre sur ce point.

**Ce qu'on a déjà** [L] : une règle nette, partagée par l'écran et le serveur ; l'ombre moins colorée ; des faisceaux et des ombres projetées ; des
reflets de sol mouillé ; « Lumière éteinte » annoncé au vigile et le jeton qui coupe un interrupteur.

**Ce qu'on reprend** [A]

1. **Des fonds clairs.** Nos brumes sont presque noires et commencent à 24 ou 28 m. Les essayer plus claires et plus proches : début vers 10 m, fin vers
   45 m, teinte froide, toujours moins claire qu'un sol éclairé.
2. **Des veilleuses dans la rue et le métro.** Le casino en a une quarantaine, la rue et le métro aucune (`night.ts`, `spots: []`). Une vingtaine par
   lieu, au bout des couloirs et à côté des passages. Elles n'éclairent personne pour les règles, et un test borne déjà leur force.
3. **Un îlot de lumière plus franc.** Sous le seuil, une lampe garde 30 % de sa force à l'image (38 % avec les anciennes matières). Essayer 20 à 22 % : le bord dit mieux où est le danger.
4. **Des lampes qui préviennent.** Au rallumage, l'ampoule grésille 0,25 s, puis elle compte pour les règles. Un voleur a le temps de bouger, et
   personne ne s'allume d'un coup. L'extinction reste immédiate.
5. **Des faisceaux qui naissent.** Une torche qui se découvre prend 0,12 s pour s'allumer à l'image. Aujourd'hui elle est pleine tout de suite, et son
   départ avance par pas de 1,5 m quand son porteur est caché.

**Coût sur un PC modeste.** Je ne peux pas donner d'images par seconde : il n'y a pas de carte graphique ici. Repère de conversion : à 60 images par
seconde, 1 ms de plus en fait perdre 3 à 4. Plafonds à tenir au cran bas, estimés et non mesurés :

| Changement | Pourquoi | Plafond |
|---|---|---|
| Brume, îlots, rallumage, naissance des faisceaux | Des valeurs changées, aucun dessin de plus | 0,1 ms, soit moins d'une image par seconde |
| Silhouette en deux temps | Une multiplication par pixel de personnage | 0,1 ms |
| Veilleuses | Lumière calculée une fois ; de petits boîtiers en plus | 1 dessin, 3 000 triangles, 0,2 ms |
| Lumière reçue par les adversaires, sur l'appareil | 6 corps, 2 points, 1 µs par point | 0,02 ms |
| Caméra | Une vingtaine de rayons par image, contre 5 environ | 0,1 ms |

À éviter : lumière globale en temps réel, ombres de toutes les lampes, brume en volume, flou de mouvement. Trop chers, ou moins lisibles.

## 4. Plan, par effet pour le propriétaire

Chaque étape se livre seule. Chemins : **C** = `apps/client/src/games/theheist/`, **S** = `packages/shared/src/games/theheist/`.

| | Étape | Fichiers | Vérifier |
|---|---|---|---|
| 0 | **Mesurer d'abord.** `apparitions.ts`, à temps virtuel sur le banc de `latence.ts` : à chaque apparition, le délai, la part du corps déjà à découvert, la cause | `scripts/theheist/` | Le tableau « avant », à 0, 60 et 150 ms |
| 1 | **Apparition en deux temps** : départ à la réception, durée selon la cause, distances adoucies | S`net.ts` (`scene`) ; C`place.ts` (matière `body`), contrôler `light/shadows.ts` et `light/torches.ts` | `net.test.ts` inchangé et vert ; `latence.ts` : aucun coup à l'abri de plus ; `visibilite.ts` ; film au ralenti d'un voleur qui sort de l'ombre |
| 2 | **Une seule caméra, et les épaules** | nouveau S`camera.ts` ; S`sim.ts` (`pointsOfView`, `canSee`) ; C`stage.ts` | Test neuf : 1 000 poses, l'écran et le serveur placent l'œil à moins de 5 cm hors lissage. Tests de secret inchangés. `discretion.ts` ne joue qu'avec des robots, sans caméra : c'est `apparitions.ts` qui dit ce qu'un vigile y gagne |
| 3 | **Caméra calme** : lignes 1 à 5 et 8 du tableau. Les distances vont dans S`camera.ts`, donc après l'étape 2 | S`camera.ts` ; C`stage.ts` | Trajet fixe le long des étals : compter les changements de recul de plus de 0,3 m, viser moitié moins ; jamais dans un mur. Puis l'avis du propriétaire |
| 4 | **Brume, îlots, veilleuses** | C`ambiance.ts`, C`light/shader.ts` et `light/surface.ts`, C`light/night.ts` | `night.test.ts` ; `lumiere.ts --ecart`, `--lisible`, `--alentours` ; captures avant et après des trois lieux, aux trois crans |
| 5 | **Lampes qui préviennent, faisceaux qui naissent** | S`sim.ts` (`relight`, avec `dead`), S`net.ts` ; C`light/lighting.ts` | Test neuf : 0,25 s après l'interrupteur, pas avant ; l'extinction immédiate. `equilibre.ts` |
| 6 | **Réglages** : champ et distance. Changement d'épaule si le propriétaire le veut | C`screen.ts`, C`stage.ts`, C`keys.ts` ; pour l'épaule, S`body.ts`, S`net.ts` et S`camera.ts` | Valeur trafiquée bornée ; un champ plus large ne révèle personne |
| 7 | **Silhouette dès 0,15**, seulement si le propriétaire dit oui | S`sim.ts`, S`net.ts` ; C`screen.ts` (texte du voleur) | Test neuf sur la marge exacte ; `discretion.ts` et `equilibre.ts` |

**Pièges**

- À l'étape 1, un tireur peut viser une silhouette dessinée un peu en avance. L'écart est de 0,3 à 0,4 m pendant 55 ms : d'où la limite à 0,5.
- À l'étape 2, la visée envoyée part des yeux, pas de la caméra (`aimFrom`). Les deux diffèrent quand la cible est tout près : le test doit le couvrir.
- À l'étape 2, si les paravents protègent trop mal, les monter à 2,4 m plutôt que de rendre l'image fausse.
- Un curseur de champ doit rester sous ce que le serveur admet autour du regard (75° de chaque côté).
- Le « clair veut dire éclairé » a déjà été corrigé une fois au casino : revoir ce point après chaque changement de brume.

## 5. Une question pour le propriétaire

**Dans la pénombre, veut-on deviner une silhouette ?** Sinon l'étape 7 disparaît.

## 6. Ce que ces parties n'avaient pas vérifié

- Tout effet à l'écran, et tout chiffre marqué [C] ou estimé : la partie 7 donne les mesures faites depuis.
- La fluidité réelle : à lire avec F2 sur un PC modeste.
- Sources : [1], [4], [5], [6], [7], [8] lues, dont [1] et [8] en texte seul, sans les images. [2] et [3] viennent de pages secondaires.

## 7. Codé et mesuré

Étapes 0 à 6. Pas l'étape 7, ni le changement d'épaule. Ce qui a changé en route :

- **La hauteur ne monte plus du tout** près d'un mur, au lieu d'être limitée à 0,35 m : c'est ce que le propriétaire a senti.
- **Aux portes**, l'épaule se rentre avant le montant et ressort une fois la caméra passée. Avant, le mur la collait à la nuque.
- **À l'arrêt** contre un meuble bas, elle passe lentement au-dessus. Sur une échelle, elle reste sous le plancher tant que le corps y est.
- **Les veilleuses des bouches d'aération** suivent `def.gates` : une map corrigée garde les siennes.

**La caméra le long des murs et des meubles du casino**, 117 m, toujours le même trajet (`camera.ts trajet`) :

| | Avant | Maintenant |
|---|---:|---:|
| Hauteur : montées et descentes, par 10 m | 1,13 m | 0,20 m |
| Hauteur : vitesse des plus vives | 4,5 m/s | 0,4 m/s |
| Recul : allers et retours, par 10 m | 6,70 m | 3,48 m |
| Recul : sauts de plus de 0,4 m en une image | 27 | 7 |
| Écart de côté, par 10 m | 0,94 m | 0,23 m |
| Temps à moins d'un mètre du dos | 8 % | 5 % |

![La caméra au casino, avant et maintenant](captures/camera-mur.gif)

**À l'arrêt, là où l'on ne voyait qu'un mur** (`camera.ts coins`, trois lieux) :

| | Corps caché par un mur | Mur plein écran | Caméra à un autre étage |
|---|---:|---:|---:|
| Coins et murs, 1 056 places | 15 → 6 % | 7 → 3 % | 11 → 4 % |
| Devant une ouverture, 57 places | 12 → 12 % | 2 → 0 % | 5 → 7 % |
| Accroupi devant une ouverture, 57 places | 16 → 5 % | 4 → 12 % | 14 → 5 % |
| Sur une échelle, 56 places | 11 → 5 % | 0 → 0 % | 21 → 11 % |

Accroupi dans un endroit étroit, le « mur plein écran » est le plus souvent la bouche d'aération elle-même, vue de tout près : on voit enfin ce qu'on ouvre.

![Les mêmes places, avant et maintenant](captures/camera-coins.jpg)

**Les apparitions** (`apparitions.ts`, robots, mêmes maps corrigées des deux côtés ; 40 à 90 apparitions par case, donc des ordres de grandeur) :

| Aller-retour 0 ms | Rue | Casino | Métro |
|---|---:|---:|---:|
| Lisible, médiane | 67 → 50 ms | 83 → 50 ms | 83 → 50 ms |
| Lisible, neuf fois sur dix | 217 → 83 ms | 217 → 117 ms | 200 → 100 ms |
| Endroit visible mais vide à tort, par minute | 475 → 185 ms | 425 → 145 ms | 467 → 309 ms |

À 150 ms d'aller-retour, le gain est plus petit : médiane de 100 → 117 ms dans la rue, 150 → 100 ms au casino, 117 → 100 ms au métro.
La part du corps déjà à découvert au premier pixel, elle, n'a pas baissé nettement : on apparaît plus tôt et plus doucement, mais toujours au coin.

Au ralenti, cinq fois, à la même heure du moteur : le départ est ici le même, mais une silhouette nette prend ses couleurs, au lieu d'un grain qui se remplit.

![Une apparition au ralenti, avant et maintenant](captures/apparition.gif)

**La lumière.** L'effet de la brume et des îlots est discret à l'image. Le tunnel rouge, au bout du quai, ressort un peu moins.

![Trois lieux, avant et maintenant](captures/lumiere-lieux.jpg)

**Le reste** : 1 050 tests sur 1 050, types, build et parcours complet du jeu (`e2e:theheist`). Tirs : aucun coup reçu à l'abri, de 0 à 400 ms.
Dessin au cran bas, pire vue à six joueurs : 157 278 triangles et 93 appels dans la rue, 133 073 et 86 au métro, sous les 200 000 et 100 permis.
Discrétion des robots inchangée sur 50 parties par lieu : 40 s et 25 s de médiane au casino et dans la rue, 9,3 et 9,9 s au dixième.

**Pas vérifié** : la fluidité sur une vraie carte graphique, le ressenti d'un joueur, et `lumiere.ts --sols`, trop lent ce soir sur une machine chargée.

## Sources

1. Mark Haigh-Hutchinson, *Fundamentals of Real-Time Camera Design*, GDC 2005, points 4.5 à 4.7 : <https://media.gdcvault.com/gdc05/slides/GD_Haigh-Hutchinson_FundamentalsReal-TimeCameraDesign2.pdf>
2. GameDev Pensieve, *Third-Person* : <https://www.gamedevpensieve.com/design/design_perspective/design_perspective_third-person>
3. EIP Gaming, reprise de l'annonce du studio, janvier 2024 : <https://eip.gg/dbd/news/jan-dev-update-2024/>
4. Riot Games, *Demolishing Wallhacks with VALORANT's Fog of War*, 2020 : <https://www.riotgames.com/en/news/demolishing-wallhacks-valorants-fog-war>
5. Game Developer, propos de Clint Hocking : <https://www.gamedeveloper.com/design/splinter-cell-designer-says-modern-lighting-have-made-stealth-games-harder-to-read>
6. Game Developer, *Mark of the Ninja's five stealth design rules*, 2012 : <https://www.gamedeveloper.com/design/-i-mark-of-the-ninja-i-s-five-stealth-design-rules>
7. MP1st, entretien sur *Splinter Cell Blacklist*, 2013 : <https://mp1st.com/news/splinter-cell-blacklist-to-deliver-an-intelligent-experience-with-spies-vs-mercs>
8. Jason Mitchell, *Connecting Visuals to Gameplay at Valve*, 2008 : <https://cdn.cloudflare.steamstatic.com/apps/valve/2008/MIGS08_ConnectingVisualsToGameplay.pdf>
