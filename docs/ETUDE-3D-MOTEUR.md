# Étude 3D, volet 1 : le bon moteur

Question du propriétaire : « Three.js, c'est au top pour la perf et la qualité que je demande ? »

**Verdict : on garde Three.js, en WebGL 2, pour les jeux 3D, et PixiJS pour TheStick.** Le retard vient de nos matières, pas du moteur.
Aucun moteur essayé ne donne une meilleure image avec les mêmes matières, et tous coûtent plus cher à charger ou à migrer.
WebGPU se prépare, sans s'activer : dans Three.js, il est encore plus lent que WebGL quand les objets sont nombreux.

*[Manhattan à vélo](https://bikenyc.netlify.app), la plus belle référence du propriétaire, tourne sur Three.js 0.186 en WebGPU. Elle confirme Three.js, et ne change
rien pour WebGPU : elle en a besoin pour une ville entière, alors que nos trois lieux fermés demandent moins de cent dessins par image.*

**Comment lire les chiffres** : « mesuré ici » vient de nos scripts, sur une machine sans carte graphique, partagée avec d'autres travaux. Tout le reste porte
un lien vers sa source. Aucun chiffre d'images par seconde ne vient de nous.

![Le même coin de casino, lampes allumées puis à la torche : Three.js avec les matières actuelles, Three.js avec les nouvelles, PlayCanvas avec les nouvelles](etude-3d/moteurs.jpg)

*De gauche à droite : Three.js aujourd'hui, Three.js avec de nouvelles matières, PlayCanvas avec ces mêmes matières. Toutes au cran bas, sans retouche.*

## 1. D'où vient la limite ? De nos matières

Trois preuves, de la plus directe à la plus large.

1. **Même moteur, autre image.** Les deux premières vignettes sortent de Three.js, avec la même lumière du jeu et la même caméra. Entre les deux
   changent les matières (relief, rugosité, reflets, ombre sous les meubles) et l'habillage : moulures, lambris, décalques, un coffret.
   Aujourd'hui, le décor de TheHeist n'a **aucun reflet** : son matériau ne calcule que de la lumière diffuse.
2. **Autre moteur, même image.** La troisième vignette sort de PlayCanvas, avec le même programme GLSL et les mêmes textures. L'image suit donc
   ce programme, pas le moteur ; les matières et les ombres d'origine de PlayCanvas n'ont pas été essayées.
   Écart moyen entre les deux moteurs : **4,0 sur 255** aux lampes, 1,0 à la torche, un tiers de point sur le pixel médian. Il vient des halos et des
   décalques, que je n'ai pas portés. Entre les deux premières vignettes, dans le même moteur : **15,3 sur 255**, et 10,3 sur le pixel médian.
3. **Ailleurs, même moteur.** *Standing Rain*, le jeu de tir le plus proche du niveau que le propriétaire demande, tourne sur Three.js r188 en WebGL 2 :
   exactement notre version. *Claude of Duty* aussi est en Three.js et WebGL 2.

## 2. Mesuré ici : le même coin, trois fois

Le même coin de 6 × 6 m, cran bas, 1520 × 855. Compteurs posés à la porte de WebGL, donc identiques pour tous.

| | Three.js, matières actuelles | Three.js, matières réalistes | PlayCanvas, matières réalistes |
|---|---:|---:|---:|
| Appels de dessin, lampes / torche | 10 / 13 | 14 / 17 | 10 / 17 |
| Triangles, lampes / torche | 12 800 / 10 600 | 11 900 / 12 100 | 11 700 / 23 100 |
| Calcul par image, lampes | 0,3 à 0,5 ms | 0,3 à 0,4 ms | 0,3 ms |
| Calcul par image, torche | 0,4 à 0,7 ms | 0,4 ms | 0,3 à 0,4 ms |
| Textures en mémoire vidéo | 4,4 Mo | 13,1 Mo (18,7 avec l'image des décalques) | 20,1 Mo |
| Matières et modèles à télécharger | 1,0 Mo | 2,6 Mo | 2,6 Mo |
| Lignes propres au moteur | | 306 | 415 |

- **Calcul** : égalité, à la précision de la mesure. Notre code et celui du moteur seulement : le travail du pilote graphique n'y est pas, faute de carte. Deux passages par version ; la première colonne a été relevée à un moment plus chargé.
- **Dessins** : PlayCanvas en a quatre de moins aux lampes parce que je n'y ai porté ni les halos ni les décalques.
  À la torche, mon portage met les meubles entiers dans la carte d'ombre, d'où ses triangles en plus.
- **Mémoire** : PlayCanvas ne connaît pas le format BC5 ; il garde les textures à plat.

Un moteur se juge aussi au nombre d'objets séparés qu'il sait mener. Des boîtes qui bougent toutes, une matière de série :

| Mesuré ici, WebGL, trois tours en alternance | 1 500 objets séparés |
|---|---:|
| Three.js | 4,4 à 4,7 ms |
| PlayCanvas | 2,9 à 3,7 ms |

PlayCanvas est meilleur ici : environ un quart de calcul en moins. Nous n'en avons pas l'usage : une image de TheHeist demande
60 à 90 dessins, parce que tout y est déjà regroupé.

**Poids minimal d'un moteur**, compressé comme par notre serveur (Brotli 6) :

| Moteur | Téléchargement | Marche avec notre CSP ? |
|---|---:|---|
| Three.js, WebGL | 123 Ko | oui |
| Three.js, WebGPU | 205 Ko | oui |
| PlayCanvas 2.25 | 254 Ko | oui en WebGL ; en WebGPU, seulement avec des shaders récrits en WGSL |
| Babylon.js 9.40 | 399 Ko | oui |
| Unity 6, projet vide | 2 à 10,7 Mo ([mesure d'un ancien d'Unity](https://gist.github.com/aras-p/740c2d4f9977ce92b7de72b1394dd365), octobre 2024) | non : WebAssembly et `blob:` dans `script-src` |
| Godot 4.5, moteur seul | 7,5 Mo (mesuré sur [Breakwater](https://github.com/RezAIT00/breakwater), un jeu publié) | non : WebAssembly |

## 3. Les moteurs, notés

Note de 0 à 5, multipliée par le poids du critère. Total sur 100. Babylon.js, Godot et Unity sont notés sur documents et mesures publiées : je n'y ai pas refait le coin.

| Critère | Poids | Three.js WebGL | Three.js WebGPU | PlayCanvas | Babylon.js | Godot web | Unity web |
|---|---:|---:|---:|---:|---:|---:|---:|
| Qualité atteignable | 20 | 4 | 5 | 4 | 4 | 3 | 4 |
| Fluidité sur puce intégrée | 20 | 4 | 2 | 5 | 3 | 3 | 3 |
| Sécurité (CSP) | 15 | 5 | 5 | 5 | 5 | 0 | 0 |
| Poids au premier chargement | 10 | 5 | 4 | 4 | 3 | 1 | 1 |
| Simulation partagée avec le serveur | 10 | 5 | 5 | 5 | 5 | 1 | 1 |
| Coût de migration | 10 | 5 | 2 | 1 | 1 | 0 | 0 |
| Outillage et tests automatiques | 5 | 5 | 3 | 4 | 4 | 2 | 2 |
| Navigateurs | 4 | 5 | 4 | 5 | 5 | 4 | 4 |
| Longévité | 4 | 4 | 5 | 4 | 5 | 5 | 4 |
| Licence | 2 | 5 | 5 | 5 | 5 | 5 | 2 |
| **Total** | **100** | **91** | **77** | **84** | **75** | **39** | **41** |

**Si le projet partait de zéro**, PlayCanvas ferait jeu égal : 91 % des points sans le critère de migration, contre 90 % pour Three.js en WebGL et 81 % en WebGPU. C'est
l'existant qui départage, et il pèse lourd : un changement ne rapporterait rien de visible au propriétaire.

Les notes qui se discutent :

- **Three.js WebGPU, fluidité : 2.** Sur un portable à puce Intel Iris Xe, une mesure de [ICS MEDIA](https://ics.media/en/entry/250501/) (mai 2025)
  tient 2 562 boîtes séparées à 60 images/s en WebGL, contre 682 en WebGPU. Le [banc d'endel](https://github.com/endel/webgpu-webgl-benchmarks)
  (Three.js r187, Mac M1 Pro, 2026) retrouve le même rapport : 9 100 contre 2 500.
  La [documentation de Three.js](https://threejs.org/manual/pages/webgpurenderer.html) dit elle-même ce rendu « encore expérimental », et recommande WebGLRenderer
  pour une application WebGL 2.
- **PlayCanvas, fluidité : 5.** Dans ce même banc, il mène 9 400 objets séparés en WebGPU quand Three.js en mène 2 500. Dans le palais de Sponza avec 31 lampes
  et des ombres, il met 5,1 ms par image, Three.js WebGPU 46 ms. C'est le cas qui ressemble le plus à TheHeist, et il nous concerne peu pour une raison précise :
  nous n'employons pas les lampes de Three.js. Notre éclairage lit une grille déjà calculée, au même prix pour une lampe ou pour trente.
- **Si la fluidité ne départageait personne** (4 partout) : Three.js WebGL 91, Three.js WebGPU 85, PlayCanvas 80. Le premier rang ne change pas.
- **Godot et Unity, partage : 1.** Nos règles sont en TypeScript, exécutées par le serveur et par la page. Godot 4
  [ne sait pas exporter C# vers le web](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html) et n'y offre que son rendu
  simplifié, en WebGL 2. Il faudrait récrire la simulation et la tenir en double.
- **Navigateurs.** WebGPU répond sur 83 % des machines relevées par [Web3D Survey](https://web3dsurvey.com/webgpu), dont 87 % sous Windows et 18 % sous Linux.
  WebGL 2 reste obligatoire à côté.

## 4. TheStick : PixiJS, et notre physique

TheStick n'a pas de physique à simuler : quatre bonshommes, des plateformes, des coups. Il a besoin de **rejouer le passé** à 300 ms de latence. Nous avons
mesuré un pas de 1/60 s et un retour en arrière de 24 pas, dans l'arène du cirque.

| | Un pas | Retour de 24 pas | Poids | Remarque |
|---|---:|---:|---:|---|
| **Le nôtre** | 33 µs | **65 µs** | 0 | règles, coups et objets compris ; ne rejoue que son bonhomme |
| Matter | 30 µs | 508 µs | 26 Ko | sans les règles ; rejoue tout le lieu ; version de juin 2024 |
| Planck (Box2D) | 76 µs | 2 257 µs | 41 Ko | sans les règles ; contacts perdus au retour |
| Rapier | 79 µs | 1 311 µs | 1 068 Ko | sans les règles ; WebAssembly, donc interdit |

À pas égal, Matter fait jeu égal ; le retour en arrière départage, parce que nous n'y rejouons qu'un bonhomme. Un moteur physique coûterait plus et ferait moins. Il ne redevient utile que pour un vrai besoin de corps empilés ou articulés.

## 5. Assouplir la CSP : ce que cela achète, ce que cela coûte

Essayé dans Chromium, avec l'en-tête exact du serveur (`scripts/etude/csp.ts`).

| Assouplissement | Ce qu'il permet | Risque ajouté |
|---|---|---|
| `script-src 'wasm-unsafe-eval'` | Rapier, Basis, Meshopt, Draco ; `eval` reste interdit | Faible : il faut déjà pouvoir exécuter un script du site. Mais du code compilé, opaque, entre dans la page. |
| `worker-src blob:` | Les chargeurs KTX2 et Draco de Three.js, tels quels | Faible à moyen : un script déjà présent peut lancer un ouvrier fabriqué à la volée. |
| `script-src blob:` (Unity) | Unity, avec WebAssembly en plus | Moyen : un script déjà présent peut en fabriquer d'autres, et la CSP ne sait plus dire d'où vient le code. |

**On ne touche à rien.** Le seul gain sérieux serait les textures compressées pour la carte graphique, et nous l'avons sans assouplissement : la page
télécharge du WebP et fabrique elle-même les blocs BC5, en JavaScript. Détail et chiffres dans le volet 2.

## 6. Ce qu'on fait, étape par étape

Three.js reste : il n'y a donc pas de grand basculement, mais une rénovation, un lieu à la fois. Chaque étape se joue, et se retire en changeant un réglage.

| Étape | Contenu | Retour arrière |
|---|---|---|
| 1. TheHeist, casino | Matière commune, feuilles de textures, sonde de reflets, ombre sous les meubles | un réglage remet l'ancienne matière |
| 2. TheHeist, rue et métro | Mêmes matières, feuilles propres au lieu | par lieu |
| 3. TheHeist, personnages | Proportions, étoffes, mouvement | par classe |
| 4. Plateaux | Matière commune sur les pions et le décor de table | par plateau |
| 5. Porte et affiches | Refaites avec les nouvelles matières (images fixes) | les fichiers d'avant |
| Plus tard : WebGPU | Récrire en TSL environ 520 lignes de GLSL d'aujourd'hui, et la matière commune : Three.js n'accepte plus le GLSL maison en WebGPU | WebGL reste derrière |

**Ce qui ne bouge pas** : les règles et le réseau (environ 17 000 lignes partagées avec le serveur, tests compris), le calcul de la lumière, les maps, les animations, les modèles.
Les modèles reçoivent un mot de plus par peinture, le nom de leur matière ; aucun n'est à redessiner pour cette étape.

**Ce qu'aurait coûté un changement** : 14 600 lignes du client parlent à Three.js. Le coin d'essai, 6 × 6 m, a demandé 415 lignes pour PlayCanvas, à image égale.

## 7. Budgets fermes

Pour TheHeist, dans le lieu le plus chargé, six joueurs. Dessins et triangles : au cran bas et au cran moyen, ce sont les plafonds que `pnpm budget` vérifie déjà ; rien n'est assoupli. Les plateaux gardent les budgets d'[ARCHITECTURE.md](ARCHITECTURE.md) et reçoivent les mêmes
plafonds de textures.

| | Cran bas (portable, puce intégrée) | Cran moyen | Cran haut (carte dédiée) |
|---|---:|---:|---:|
| Images par seconde visées | 60 | 60 | 60 et plus |
| Pixels au plus | 1,3 million | 2,1 millions | 9 millions |
| Calcul par image | 4 ms | 5 ms | 6 ms |
| Appels de dessin | 100 | 130 | 180 |
| Triangles | 200 000 | 280 000 | 400 000 |
| Textures en mémoire vidéo | 24 Mo | 48 Mo | 96 Mo |
| Cibles de rendu | 8 Mo | 90 Mo | selon l'écran |
| À télécharger en plus, une fois pour tous les lieux | 2 Mo | 2 Mo | 7 Mo |

## 8. Ce qui nous ferait changer d'avis

Le propriétaire a trouvé l'aperçu 33a2171 « très fluide » sur un de ses PC, avant le nouvel éclairage. C'est encourageant, pas une mesure. **Aucun chiffre d'images par
seconde n'existe à ce jour** : la page d'essai les donnera (un fichier, un bouton, trois minutes). Voici ce que ses chiffres changeraient.

| Si la page dit… | Alors |
|---|---|
| Réaliste, cran bas : plus de 12 ms par image sur le portable | On allège la matière (une lecture de texture au lieu de deux, sonde plus petite) avant de toucher au moteur. |
| PlayCanvas plus rapide de 25 % ou plus sur le coin, au même cran | Le verdict tombe pour TheHeist : on refait l'étape 1 avec lui et on compare une map entière. |
| Three.js WebGPU plus rapide que WebGL à 1 500 objets, sur ses deux PC | On avance l'étape WebGPU. |
| Un jeu futur demande plus de 1 000 objets séparés, ou du calcul sur la carte (foule, fluides) | On compare de nouveau PlayCanvas et WebGPU, pour ce jeu. |
