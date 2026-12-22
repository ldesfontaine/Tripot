# Étude 3D, volet 1 : le bon moteur

Question de Lucas : « Three.js, c'est au top pour la perf et la qualité que je demande ? »

**Verdict : on garde Three.js, en WebGL 2, pour les jeux 3D, et PixiJS pour TheStick.** Le retard vient de nos matières, pas du moteur.
Aucun moteur essayé ne donne une meilleure image avec les mêmes matières, et tous coûtent plus cher à charger ou à migrer.
WebGPU se prépare, sans s'activer : il est encore plus lent que WebGL dans Three.js.

@@IMAGES@@

## 1. D'où vient la limite ? De nos matières

Trois preuves, de la plus directe à la plus large.

1. **Même moteur, autre image.** Les deux premières vignettes sortent de Three.js, avec la même lumière du jeu, la même caméra, les mêmes
   meubles. Entre les deux, seules changent les matières : du relief, une rugosité qui varie, des reflets, une ombre sous les meubles.
   Aujourd'hui, le décor de TheHeist n'a **aucun reflet** : son matériau ne calcule que de la lumière diffuse.
2. **Autre moteur, même image.** La troisième vignette sort de PlayCanvas, avec le même programme GLSL et les mêmes textures.
   @@ECART@@
3. **Ailleurs, même moteur.** *Standing Rain*, le jeu de tir le plus proche du niveau que Lucas demande, tourne sur Three.js r188 en WebGL 2 :
   exactement notre version. *Claude of Duty* aussi est en Three.js et WebGL 2.

## 2. Ce que nous avons mesuré

Le même coin de 6 × 6 m, cran bas, 1520 × 855. Compteurs posés à la porte de WebGL, donc identiques pour tous.

@@TABLE@@

Un moteur se juge aussi au nombre d'objets séparés qu'il sait mener. Des boîtes qui bougent toutes, une matière de série :

@@OBJETS@@

PlayCanvas @@OBJETS_DIT@@. Mais nous n'en avons pas besoin : une image de TheHeist demande 60 à 90 dessins, parce que tout y est déjà regroupé.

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

Note de 0 à 5, multipliée par le poids du critère. Total sur 100.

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

Les notes qui se discutent :

- **Three.js WebGPU, fluidité : 2.** Sur un portable à puce Intel Iris Xe, une mesure de [ICS MEDIA](https://ics.media/en/entry/250501/) (mai 2025)
  tient 2 562 boîtes séparées à 60 images/s en WebGL, contre 682 en WebGPU. Le [banc d'endel](https://github.com/endel/webgpu-webgl-benchmarks)
  (Three.js r187, Mac M1 Pro, 2026) retrouve le même rapport : 9 100 contre 2 500.
- **PlayCanvas, fluidité : 5.** Dans ce même banc, il mène 9 400 objets séparés en WebGPU quand Three.js en mène 2 500.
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
| Matter | 30 µs | 508 µs | 26 Ko | sans les règles ; version de juin 2024 |
| Planck (Box2D) | 76 µs | 2 257 µs | 41 Ko | sans les règles ; contacts perdus au retour |
| Rapier | 79 µs | 1 311 µs | 1 068 Ko | sans les règles ; WebAssembly, donc interdit |

Un moteur physique coûterait plus et ferait moins. Il ne redevient utile que pour un vrai besoin de corps empilés ou articulés.

## 5. Assouplir la CSP : ce que cela achète, ce que cela coûte

Essayé dans Chromium, avec l'en-tête exact du serveur (`scripts/etude/csp.ts`).

| Assouplissement | Ce qu'il permet | Risque ajouté |
|---|---|---|
| `script-src 'wasm-unsafe-eval'` | Rapier, Basis, Meshopt, Draco ; `eval` reste interdit | Faible : il faut déjà pouvoir exécuter un script du site. Mais du code compilé, opaque, entre dans la page. |
| `worker-src blob:` | Les chargeurs KTX2 et Draco de Three.js, tels quels | Faible à moyen : un script déjà présent peut lancer un ouvrier fabriqué à la volée. |
| `script-src blob:` (Unity) | Unity | **Élevé** : tout texte devient exécutable. La CSP ne protège plus. |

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
| Plus tard : WebGPU | Récrire environ 520 lignes de GLSL en TSL | WebGL reste derrière |

**Ce qui ne bouge pas** : les règles et le réseau (21 700 lignes partagées avec le serveur), le calcul de la lumière, les maps, les animations, les modèles.
Les modèles reçoivent un mot de plus par peinture, le nom de leur matière ; aucun n'est à redessiner pour cette étape.

**Ce qu'aurait coûté un changement** : 14 600 lignes du client parlent à Three.js. Le coin d'essai a demandé 322 lignes pour PlayCanvas, à image égale.

## 7. Budgets fermes

Pour TheHeist, dans le lieu le plus chargé, six joueurs. Les plateaux gardent les budgets d'[ARCHITECTURE.md](ARCHITECTURE.md) et reçoivent les mêmes
plafonds de textures.

| | Cran bas (portable, puce intégrée) | Cran moyen | Cran haut (carte dédiée) |
|---|---:|---:|---:|
| Images par seconde visées | 60 | 60 | 60 et plus |
| Pixels au plus | 1,3 million | 2,1 millions | 9 millions |
| Calcul par image | 4 ms | 5 ms | 6 ms |
| Appels de dessin | 160 | 220 | 260 |
| Triangles | 260 000 | 450 000 | 600 000 |
| Textures en mémoire vidéo | 24 Mo | 48 Mo | 96 Mo |
| Cibles de rendu | 8 Mo | 90 Mo | selon l'écran |
| À télécharger en plus par lieu | 2 Mo | 2 Mo | 6 Mo |

## 8. Ce qui nous ferait changer d'avis

Lucas a trouvé l'aperçu 33a2171 « très fluide » sur un de ses PC, avant le nouvel éclairage. C'est encourageant, pas une mesure. **Aucun chiffre d'images par
seconde n'existe à ce jour** : la page d'essai les donnera (un fichier, un bouton, trois minutes). Voici ce que ses chiffres changeraient.

| Si la page dit… | Alors |
|---|---|
| Réaliste, cran bas : plus de 12 ms par image sur le portable | On allège la matière (une lecture de texture au lieu de deux, sonde plus petite) avant de toucher au moteur. |
| PlayCanvas plus rapide de 25 % ou plus sur le coin, au même cran | Le verdict tombe pour TheHeist : on refait l'étape 1 avec lui et on compare une map entière. |
| Three.js WebGPU plus rapide que WebGL à 1 500 objets, sur ses deux PC | On avance l'étape WebGPU. |
| Un jeu futur demande plus de 1 000 objets séparés, ou du calcul sur la carte (foule, fluides) | On compare de nouveau PlayCanvas et WebGPU, pour ce jeu. |
