# Prototype de lointain nocturne — La rue de nuit (et déclinaison Casino / Métro)

Prototype autonome sur `ldesfontaine/tripot-decors` (à partir de `2b97898`), **sans remplacer `fonds.ts`** :
- Cuisson Blender 5.2 (Cycles CPU → WebP externes sans `blob:` ni WebAssembly) : `art/blender/lointain/cuire_ville.py` → `apps/client/public/textures/theheist/lointain/*.webp`
- Module Three.js testable selon 3 modes (`"cartes"`, `"silhouettes"`, `"hybride"`) : `apps/client/src/games/theheist/lointain-rue.ts`

Planches comparatives vérifiées visuellement (Avant vs 3 approches, cran haut & cran bas) :
- Grande rue : `/tmp/lointain-rue/planche_grande_rue.png`
- Ruelle : `/tmp/lointain-rue/planche_ruelle.png`
- Terrasse : `/tmp/lointain-rue/planche_terrasse.png`
- Séquence en mouvement (course, virages, saut terrasse) : `/tmp/lointain-rue/planche_mouvement.png`

---

## 1. Comparatif des approches sur les trois points de vue

| Approche | Forces constatées | Limites constatées |
|---|---|---|
| **Avant (`fonds.ts`)** | Simple et léger. | Trois façades `fond_immeuble_a/b/c` répétées (`abcabc`), 5 arbres identiques, fenêtres trop lumineuses au loin, horizon vide derrière le square. |
| **1. Cartes Blender seules (`cartes`)** | Densité urbaine remarquable (22 immeubles variés, lucarnes, balcons, clocher, grue, toits industriels) pour seulement **47,8 Ko WebP** et **1 312 tris** ; la carte `(NormalX, NormalY, Profondeur)` donne un vrai relief lunaire et une parallaxe douce. | Juste derrière les murs de la rue (`d < 20 m`), l'absence de vrais volumes 3D aux angles se remarque dès qu'on court ou tourne près des boutiques. |
| **2. Silhouettes 3D + faux intérieurs (`silhouettes`)** | Parallaxe 100 % juste en courant et en sautant ; zéro immeuble copié ; **Interior Mapping 3D** analytique dans chaque fenêtre (pièce en profondeur, plafond, rideaux, bascule lente allumé/éteint, ombres qui passent) pour **1 seul appel et 0 Ko de texture**. | Au-delà de 60 m, les blocs 3D d'horizon restent plus massifs et moins finement découpés que la ville cuite dans Blender. |
| **3. Hybride (`hybride`) — RETENU** | **Combine le meilleur des cinq triches** : (1) vraies silhouettes 3D variées proches + clocher & grue 3D ; (2) fenêtres à faux intérieur 3D vivant ; (3) couronnes courbes cuites dans Blender (couleur + normale/profondeur) à 62–94 m pour la densité lointaine ; (4) dôme nuit, lune avec double halo et brume stratifiée qui sépare les trois plans ; (5) micro-mouvements (fumée de cheminées, balises grue, oiseaux nocturnes, phares lointains très tamisés). | Aucune limite visible : tient en course, virage et saut (`planche_mouvement.png`), zéro bord plat, zéro scintillement, zéro copie. |

**Pourquoi on garde l'hybride** : en vue épaule à l'échelle humaine, l'œil juge la 3D vraie jusqu'à ~35 m (où le parallaxe en courant/sautant trahirait une carte plane), puis juge surtout la **richesse de silhouette et l'étagement atmosphérique** au-delà de 50 m (où la couronne cuite dans Blender écrase la géométrie brute à poids quasi nul). Le résultat surpasse la référence sur le lointain (zéro tour copiée) tout en coûtant **moins de triangles et de temps CPU** que `fonds.ts` actuel.

---

## 2. Mesures avant / après et budgets (rue de nuit, base `2b97898`)

Mesures relevées dans `lumiere.html` (`ERRORS_haute: []`, `ERRORS_basse: []`, WebP servis depuis `'self'`, 100 % conformes CSP). Aucun FPS réel n'est annoncé (rendu logiciel SwiftShader sans GPU).

| Configuration (vue Terrasse / Grande rue / Ruelle) | Appels lointain | Budget appels | Appels scène totale (Avant → Après) | Triangles lointain | Budget tris | Tris scène totale (Avant → Après) | Poids WebP | Budget poids | Temps CPU SwiftShader (Terrasse / Grande rue) |
|---|---:|---:|---|---:|---:|---|---:|---:|---|
| **Hybride · Cran haut** | **6** | ≤ 6 | 47→46 / 51→51 / 53→52 | **5 862** | ≤ 25 000 | 140,4k → **127,2k** (-13,2k) | **47,8 Ko** | ≤ 600 Ko | **960 ms** (vs 1 659) / **1 710 ms** (vs 3 241) |
| **Hybride · Cran bas** | **2** | ≤ 2 | 42→38 / 46→43 / 48→44 | **2 194** | ≤ 4 000 | 140,4k → **124,6k** (-15,8k) | **11,6 Ko** | ≤ 150 Ko | **393 ms** (vs 403) / **591 ms** (vs 886) |
| *Cartes Blender · Cran haut* | 4 | ≤ 6 | 47→44 / 51→49 / 53→50 | 1 312 | ≤ 25 000 | 140,4k → 122,6k | 47,8 Ko | ≤ 600 Ko | 1 115 ms / 1 458 ms |
| *Silhouettes 3D · Cran haut* | 4 | ≤ 6 | 47→44 / 51→49 / 53→50 | 6 168 | ≤ 25 000 | 140,4k → 127,5k | 0 Ko | ≤ 600 Ko | 958 ms / 1 523 ms |

Détail des fichiers WebP (`apps/client/public/textures/theheist/lointain/`) :
- Cran haut : `ville_mid_col.webp` (26,3 Ko) + `ville_mid_nd.webp` (6,8 Ko) + `ville_far_col.webp` (14,7 Ko) = **47,8 Ko**.
- Cran bas : `ville_basse_col.webp` (512×128) = **11,6 Ko**, et fenêtres fusionnées dans le maillage 3D simplifié (0 appel supplémentaire, animations coupées ; également coupées sous `prefers-reduced-motion`).

**Vérification des règles de jeu** :
- Le lointain n'écrit jamais dans la grille `Light` et n'éclaire aucun joueur.
- Les fenêtres intérieures sont plafonnées (`≤ 0,44` linéaire + brume), les phares lointains glissent à `y = 64 m` fortement noyés dans la brume (aucun cône directionnel, aucune confusion possible avec une torche ou un personnage), et la palette refroidie garde toute l'attention sur la rue jouable.

---

## 3. Application au Casino et au Métro

### Casino (lieu clos)
1. **Salles et couloirs aperçus derrière les portes fermées et baies d'étage (`fond_baie`)** : réutiliser le **shader d'Interior Mapping 3D** (`makeInteriorWindowMaterial`, 1 appel de dessin, 0 Ko) paramétré en grandes salles profondes (profondeur virtuelle 4–6 m) : colonnes, tapis bordeaux, appliques faibles, portes entrouvertes sur des salons annexes et silhouettes de lustres éteints. Au cran bas, simples plans teintés fusionnés.
2. **Plafond et verrière (`fond_verriere`)** : placer au-dessus de la verrière le même **dôme ciel nocturne + lune + nuages lents** (1 appel, 0 Ko) vu à travers les croisillons dorés, donnant une profondeur verticale réelle sans alourdir la scène.
3. **Reflets** : utiliser une envmap PMREM sombre (`scene.environmentIntensity: 0,04–0,14`) pour faire briller le marbre de l'allée, le laiton et les vitrines sans SSR temps réel ; aucune fausse lumière qui éclaire un joueur.

### Métro (souterrain)
1. **Profondeur des tunnels (est et ouest)** : remplacer les fonds plats `fond_tunnel_vert/rouge` par **2 courts cylindres sombres + une carte cuite dans Blender** (`tunnel_col.webp` + `tunnel_nd.webp`, ~25 Ko, 1 appel de dessin) montrant des voussoirs courbes, câbles, niche de secours et feux rouges/verts de voie qui fuient dans une brume froide sur 60 m virtuels avec parallaxe de profondeur.
2. **Autre station et rame au loin** : au bout du tunnel (plan 2), une lueur froide très atténuée suggère le quai suivant ; en cran haut uniquement (1 `InstancedMesh` partagé avec la vapeur de grille), **deux feux rouges arrière très tamisés** d'une rame lointaine qui s'éloigne lentement dans la brume (strictement rouges et loin hors de la fosse, impossibles à confondre avec la torche blanche d'un vigile), plus quelques étincelles fugaces sur caténaire et ventilation qui tourne.
