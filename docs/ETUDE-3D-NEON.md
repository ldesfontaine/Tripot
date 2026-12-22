# Étude 3D réaliste et légère — TheHeist (avis indépendant)

Objectif : passer d'un rendu lisible mais « plastique / maquette » à des matières réalistes et tactiles sur **Casino**, **Rue marchande** et **Métro**, sans sacrifier la cible 60 images/s sur iGPU laptop (cran bas), ni dépasser un téléchargement léger (joueurs à 300 ms), ni enfreindre la CSP stricte du serveur (`apps/server/src/http.ts:6-17` : `script-src 'self'`, `img-src 'self'`, **zéro WebAssembly**, **zéro `blob:`**, **zéro `data:`**).

---

## 1. Les dix causes de l'effet « plastique » (par ordre d'impact visible)

| # | Cause observée | Code source actuel | Preuve visuelle (captures actuelles) |
|---|---|---|---|
| **1** | **Aucune réponse spéculaire ni rugosité différenciée** : toute la scène est en `MeshLambertMaterial` pur diffus. Marbre, laiton, faïence, bois verni, verre et moquette réagissent à la lumière exactement comme de la pâte à modeler mate. | `apps/client/src/games/theheist/place.ts:154`, `objects.ts:104` | `/tmp/heist-lumiere/apres/casino_h.png` (marbre du podium et laiton des lustres ternes), `metro_h.png` (faïence et rails sans reflet), `/tmp/heist-details-casino/apres/05_bar.png` (bar et bouteilles mats). |
| **2** | **Zéro relief de normale** : les motifs procéduraux (`PATTERN` GLSL) modifient uniquement l'albédo (`diffuseColor.rgb`), jamais `vNormal`. En lumière rasante (soleil bas ou **lampe torche**), pavés, briques, carrelage et lambris restent plats comme du papier peint. | `place.ts:138-151`, `183` | `/tmp/heist-details-rue/apres/09_ruelle.png` (briques plates), `01_ouest.png` (pavés lisses), `metro_h.png` (carrelage sans biseau lumineux), `/tmp/preuve-bar/03_avant_torche_haute.png`. |
| **3** | **Absence d'environnement de réflexion (`scene.environment`)** : sans cubemap PMREM même très discrète, aucun métal (`metalness`) ni surface vernie ne peut refléter l'ambiance de la pièce ; le laiton devient jaune moutarde et l'inox gris plat. | `stage.ts:116-148` | `casino_h.png` (laiton des colonnes/roulettes), `metro_h.png` (inox des portiques et rames). |
| **4** | **Motifs procéduraux trop géométriques et monocouches** : le marbre est un `sin()` périodique, la moquette des losanges parfaits, le terrazzo un `step(0.8, hash2)`, le bois des rayures régulières. Aucune micro-texture (fibres, pores, veinage, patine). | `place.ts:141-150` | `casino_h.png` (escalier marbre et moquette), `05_bar.png` (lambris rayé uniforme), `metro_h.png` (sol quai). |
| **5** | **Soubassements en aplat brut (`Pat.Plain`) sous 0,95 m** : le bas des murs passe en couleur unie sans texture ni moulure de transition, créant un contraste façon Lego/Playmobil. | `place.ts:251`, `ambiance.ts:44-76` | `metro_h.png` (bande bleue unie sur piliers/murs), `05_bar.png` (bas de mur brun uni), `/tmp/heist-details-rue/apres/05_bijoux.png`. |
| **6** | **Lightmap 2D basse définition purement diffuse** (`4–6 texels/m`) : `place.rgb` est additionné sans vecteur incident `L`, empêchant les lampes fixes d'accrocher le grain des normales ou le spéculaire des bois/métaux. | `place.ts:16, 189-193` | `casino_h.png` (tables et colonnes sous lustres), `metro_h.png` (sous néons). |
| **7** | **Objets et personnages en `COLOR_0` pur sans micro-grain** : voitures, distributeurs, vases, comptoirs et tenues sont des aplats de couleur par facette, sans écart de rugosité entre peinture, caoutchouc, tissu et chrome. | `objects.ts`, `common/models/glb.ts` | `05_bar.png` (distributeurs rouges et trois vases identiques), `/tmp/heist-details-rue/apres/03_est.png` (voiture bleue), `rue_h.png` (kiosque). |
| **8** | **Effet `rim` identique sur toutes les matières** : `pow(1 - N·V, 3)` ajoute le même liseré sur la moquette, la brique, le tissu et le métal, donnant un aspect « figurine vinyle / silicone ». | `place.ts:194-195` | `rue_h.png`, `casino_h.png`, `05_bar.png`. |
| **9** | **Arêtes géométriques rasoir et jonctions sol/mur immaculées** : angles à 90° parfaits sans chanfrein ni salissure de contact ; au cran bas (sans AO `postfx.ts`), les volumes semblent posés en lévitation. | `place.ts:246-256`, `stage.ts:24` | `metro_h.png` (marches et piliers), `/tmp/heist-lumiere/apres/casino_b.png`, `metro_b.png`. |
| **10** | **Vitrages opaques en aplat bleu-gris mat** : vitrines et vitres de véhicules n'ont ni transparence réaliste ni reflet spéculaire rasant (`roughness ~0,08`). | `ambiance.ts:46, 76` | `/tmp/heist-details-rue/apres/02_centre.png`, `07_bar.png` (vitrine du bar). |

---

## 2. Recette de matières (10 matières partagées, légère et 100 % CSP)

### Stratégie technique (sans `blob:`, sans `data:`, sans WebAssembly)
1. **Fichiers `.webp` statiques servis depuis `'self'`** (`apps/client/public/textures/theheist/*.webp`, MIME `.webp` déjà déclaré dans `apps/server/src/http.ts:36`) chargés par `THREE.TextureLoader` (cache navigateur 1 an, décodage matériel natif).
2. **Channel packing ORM** (3 canaux dans 1 seul fichier WebP linéaire) : **R = Ambient Occlusion**, **G = Roughness**, **B = Metalness**. Combiné à `col` (sRGB) et `nrm` (OpenGL Y+ linéaire), chaque matière ne coûte que **3 petits fichiers** au cran haut, et **1 seul fichier `col` 256²** au cran bas.
3. **Teinte par `vertexColors: true` + regroupement par matière** : les albédos de plâtre, bois, métal, béton et faïence sont neutres/désaturés et teintés par sommet. Une seule matière `enduit_platre` couvre ainsi les façades crème/ocre de la rue, les salons du casino et les couloirs techniques du métro. Dans `place.ts`, `Bag.box()` émet des UV monde (1 tuile/mètre) et regroupe la géométrie statique en **5 à 6 `Mesh` par map** (+4 à +5 appels de dessin seulement pour toute l'architecture).
4. **Environnement PMREM sans téléchargement** : `THREE.PMREMGenerator` sur `RoomEnvironment` (déjà présent dans `three/examples/jsm/environments/RoomEnvironment.js`), généré une fois au chargement (0 octet réseau), mais avec **`scene.environmentIntensity` piloté très bas** (`0,14–0,18` sous lampe, `0,03–0,05` en pénombre/torche) pour ne jamais laver l'obscurité furtive.
5. **Objets GLB (`Objects`, `People`)** : zéro texture dans les GLB (règle CSP conservée) ; on attache à leur matériau partagé une unique paire **256² `micro_grain` (normal + roughness)** (~18 Ko) pour briser l'effet vinyle tout en gardant 100 % d'instancing.

### Bibliothèque des 10 matières réutilisables (licences CC0 1.0)

| # | Matière | Lieux & surfaces | Tailles (`col` / `nrm` / `orm`) | Réglages `MeshStandardMaterial` (haut) | Cran bas (`basse`) | Poids WebP (haut / bas) | Réf. photo **CC0 1.0** |
|---|---|---|---|---|---|---|---|
| 1 | `enduit_platre` | Rue (façades), Casino (salons, coulisses), Métro (technique) | 512 / 256 / 256 | `rough 0.80–0.94`, `metal 0`, `nrmScale 0.55`, `env 0.45` | `col 256²`, `rough 0.86` | ~24 Ko / 2 Ko | AmbientCG `Plaster003` (CC0 1.0) |
| 2 | `bois_verni` | Casino (bar, lambris, rangées), Rue (comptoirs, bancs) | 512 / 512 / 256 | `rough 0.34–0.54` (rainures `0.86`), `metal 0`, `nrmScale 0.50`, `env 0.90` | `col 256²`, `rough 0.40` | ~32 Ko / 3,5 Ko | AmbientCG `Wood051` (CC0 1.0) |
| 3 | `moquette_tissu` | Casino (salles, bar, balcon), Rue (tapis bijouterie, auvents) | 512 / 256 / 256 | `rough 0.88–0.98`, `metal 0`, `nrmScale 0.65`, `env 0.35` | `col 256²`, `rough 0.93` | ~49 Ko / 2,4 Ko | AmbientCG `Carpet012` (CC0 1.0) |
| 4 | `marbre_poli` | Casino (podium, colonnes, escaliers), Rue (seuil bijouterie) | 512 / 256 / 256 | `rough 0.14–0.28`, `metal 0`, `nrmScale 0.18`, `env 1.15` | `col 256²`, `rough 0.22` | ~28 Ko / 2,5 Ko | Poly Haven `marble_01` (CC0 1.0) |
| 5 | `pave_pierre` | Rue (chaussée, ruelle, cour), Métro (bordures/ballast) | 512 / 512 / 256 | `rough 0.55–0.88` (flaques `0.18`), `metal 0`, `nrmScale 0.80`, `env 0.60` | `col 256²`, `rough 0.72` | ~45 Ko / 3,5 Ko | Poly Haven `cobblestone_floor_02` (CC0 1.0) |
| 6 | `brique_ancienne` | Rue (ruelle, Disques, cour), Métro (voûte tunnel) | 512 / 512 / 256 | `rough 0.78–0.95`, `metal 0`, `nrmScale 0.75`, `env 0.35` | `col 256²`, `rough 0.86` | ~42 Ko / 3,2 Ko | AmbientCG `Bricks059` (CC0 1.0) |
| 7 | `faience_metro` | Métro (quais, piliers, couloirs), Rue (soubassements) | 512 / 512 / 256 | `rough 0.18` (émail) / `0.90` (joint), `metal 0`, `nrmScale 0.75`, `env 1.0` | `col 256²`, `rough 0.28` | ~34 Ko / 2,8 Ko | Poly Haven `white_ceramic_tiles` (CC0 1.0) |
| 8 | `beton_terrazzo` | Métro (quais, passerelle), Rue (trottoirs, toit), Casino (coffre) | 512 / 256 / 256 | `rough 0.52–0.78`, `metal 0`, `nrmScale 0.45`, `env 0.50` | `col 256²`, `rough 0.65` | ~30 Ko / 2,5 Ko | AmbientCG `Concrete034` (CC0 1.0) |
| 9 | `metal_brosse` | Casino (laiton, grille), Rue (volets, conteneurs), Métro (rames, portiques) | 256 / 256 / 256 | `rough 0.24–0.42`, `metal 0.88`, `nrmScale 0.35`, `env 1.35` | couleur sommet, `rough 0.30`, `metal 0.85` | ~22 Ko / 0 Ko | Poly Haven `brushed_metal` (CC0 1.0) |
| 10 | `micro_grain_props` | Tous GLB (`Objects`, `People`) + variante `vitre` (`rough 0.08`, `opacity 0.32`) | — / 256 / 256 | garde `COLOR_0`, `rough 0.45–0.78`, `nrmScale 0.22`, `env 0.65` | désactivé (`COLOR_0` + `rough 0.65`) | ~18 Ko / 0 Ko | Procédural / AmbientCG `Noise` (CC0 1.0) |

**Budget global de la bibliothèque** : **~324 Ko** pour les 10 matières réunies (soit **~130 à 190 Ko chargés par map** en cran haut, **< 16 Ko par map** en cran bas ; **~14 à 20 Mo de VRAM** mipmaps inclus en haute, **~2 Mo** en basse).

---

## 3. Preuve mesurée : mur et sol du bar du casino

Protocole isolé hors jeu (`scratch/preuve-bar.mts`, zéro modification des fichiers de jeu) : même coin exact du bar du casino (moquette bordeaux `0x441f23`, enduit crème `0xcbbba0`, lambris/comptoir noyer `0x3d261c`, cimaise/barre laiton `0xc89b3c`, deux bouteilles verre), même caméra (`fov 62`, `NeutralToneMapping`), servi sous la **CSP exacte de Tripot** (`CSP_ERRORS: []`).
Planche comparative 2×4 vérifiée visuellement : `/tmp/preuve-bar/planche_preuve_bar.png` (et vues individuelles `/tmp/preuve-bar/01_avant_lampe_haute.png` à `08_apres_torche_basse.png`).

### Résultats visuels et mesures (SwiftShader CPU-WebGL, moyenne sur 24 images + `gl.finish()`)

| Cas (mur + sol du bar) | Calls | Triangles | Temps rendu CPU | Téléchargement WebP | VRAM textures (mipmaps ×4/3) | Effet visible |
|---|---:|---:|---:|---:|---:|---|
| **Avant** · Lampe · Cran haut (`Lambert + PATTERN`) | 28 | 486 | 3,69 ms | 0 Ko | 0 Mo | Mur et soubassement plastiques, bois plat, moquette lisse. |
| **Après** · Lampe · Cran haut (PBR 512/256 + PMREM `0.16`) | 28 | 486 | **2,56 ms** | **126,9 Ko** | **8,0 Mo** | Plâtre taloché, vernis satiné sur les lames de noyer, velours mat, laiton et verre brillants. |
| **Avant** · Torche · Cran haut (`Lambert + PATTERN`) | 18 | 366 | 1,01 ms | 0 Ko | 0 Mo | Disque crayeux plat sur mur lisse, aucune lecture de matière. |
| **Après** · Torche · Cran haut (PBR 512/256 + PMREM `0.035`) | 18 | 366 | **1,41 ms** | **126,9 Ko** | **8,0 Mo** | Le faisceau rasant révèle chaque rainure du bois, le grain de l'enduit et les fibres mates de la moquette sans casser la pénombre. |
| **Avant** · Lampe · Cran bas (`Lambert + PATTERN`) | 12 | 222 | 0,38 ms | 0 Ko | 0 Mo | Aplats uniformes très « maquette ». |
| **Après** · Lampe · Cran bas (`Standard` + `col 256²` seul) | 12 | 222 | **0,28 ms** | **7,9 Ko** | **1,0 Mo** | Gain visuel immédiat malgré 0 normalMap, 0 ORM, 0 ombre, 0 PMREM. |
| **Avant** · Torche · Cran bas (`Lambert + PATTERN`) | 12 | 222 | 0,20 ms | 0 Ko | 0 Mo | Cercle lumineux plat sans relief ni matière. |
| **Après** · Torche · Cran bas (`Standard` + `col 256²` seul) | 12 | 222 | **0,25 ms** | **7,9 Ko** | **1,0 Mo** | +0,05 ms seulement (vs `0,23 ms` en `Lambert 256²`) en conservant la séparation mat/satiné/métal sous torche. |

*Note technique* : génération unique du PMREM `RoomEnvironment` = `158,8 ms` sur SwiftShader CPU (~2–4 ms sur iGPU). Aucun FPS réel n'est annoncé (rendu logiciel sans GPU dédié). Deux enseignements clés issus des essais :
1. **Calibrer `scene.environmentIntensity`** : à `0.75`, `RoomEnvironment` inonde la scène de lumière blanche et détruit la furtivité sous torche ; abaissé à `0.035` (torche) / `0.16` (lampe), il conserve la pénombre tout en donnant vie au laiton et au vernis.
2. **Normal maps 256² sur matières granuleuses (moquette, plâtre)** : passer la normale moquette de 512² à 256² a divisé son poids WebP par **3,3×** (`119,6 Ko → 36,3 Ko`) tout en éliminant le scintillement spéculaire.

---

## 4. Ce que je refuserais de faire (et pourquoi)

1. **Textures 2K/4K ou textures dédiées par objet/façade** : 10 matières 2K en RGBA8 + mipmaps consommeraient > 500 Mo de VRAM et > 15 Mo à télécharger — rédhibitoire sur laptop 8 Go et liaison 300 ms Nouvelle-Calédonie, alors qu'à 1–4 m en caméra épaule une 512² bien répétée est indiscernable.
2. **KTX2/Basis, Draco, Meshopt ou textures embarquées dans les GLB** : les transcodeurs KTX2/Draco/Meshopt imposent WebAssembly (interdit par `script-src 'self'`), et les textures internes GLB passent par `URL.createObjectURL` (`blob:`, interdit par `img-src 'self'`). Des WebP statiques externes respectent nativement la CSP.
3. **Effets post-traitement lourds (SSR, SSAO haute résolution, bloom multi-étages) ou ombres sur plusieurs `PointLight`** : sur iGPU intégré, un second rendu de shadow-cubemap ou du SSR détruit la fluidité au profit d'un gain moindre que de bonnes normal/roughness maps.
4. **`MeshPhysicalMaterial` (clearcoat, sheen, transmission) sur le décor** : double le coût fragment shader pour une nuance invisible en action ; `MeshStandardMaterial` suffit pour tout le jeu.
5. **Normal maps très bruyantes sans filtrage/anisotropie** : sous une lampe torche mobile, le micro-bruit haute fréquence provoque du scintillement blanc (« sparkle ») et triple le poids des fichiers WebP.
6. **Envmap non modulée dans les maps sombres** : une IBL fixe à intensité 1 tue le contraste des cachettes et annule la mécanique de visibilité par lampe torche.

---

## Sources et licences
- Codebase du dépôt : `apps/server/src/http.ts` (CSP et MIME `.webp`), `apps/client/src/games/theheist/{place.ts,ambiance.ts,stage.ts,objects.ts}`, `apps/client/src/games/common/three/postfx.ts`, `packages/shared/src/games/theheist/maps.ts`.
- Three.js (version du dépôt `apps/client/node_modules/three`) : `MeshStandardMaterial`, `PMREMGenerator`, `examples/jsm/environments/RoomEnvironment.js`, `NeutralToneMapping` (Khronos PBR Neutral).
- Bibliothèques photo PBR recommandées pour la production : **AmbientCG** (`ambientcg.com`) et **Poly Haven** (`polyhaven.com/textures`), toutes publiées sous licence **CC0 1.0 Universal (Public Domain)** ; textures de la preuve générées de façon procédurale originale (CC0 1.0).
