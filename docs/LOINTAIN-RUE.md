# Prototype v2 de lointain nocturne — La rue de nuit (et déclinaison Casino / Métro)

Prototype autonome sur `ldesfontaine/tripot-decors` (base `2b97898`), **sans remplacer `fonds.ts`** :
- Cuisson Blender 5.2 haute finesse (2048×512 en cran haut, 1024×256 en cran bas, Cycles CPU → WebP externes sans `blob:` ni WebAssembly) : `art/blender/lointain/cuire_ville.py` → `apps/client/public/textures/theheist/lointain/*.webp`
- Module Three.js : `apps/client/src/games/theheist/lointain-rue.ts` (modes `"cartes"`, `"silhouettes"`, `"hybride"` [brume lunaire] et `"hybride_chaud"` [halo urbain chaud]).

Planches vérifiées visuellement :
- Terrasse côte à côte avec la référence du propriétaire (`ref-3d.jpg`) : `/tmp/lointain-rue/planche_terrasse_vs_ref.png`
- Zoom sur les fenêtres à faux intérieur 3D (rideaux plissés, lampe suspendue, bibliothèque, tableau, parallaxe, bascule on/off et silhouette) : `/tmp/lointain-rue/planche_interieurs_zoom.png`
- Avant / Cartes Blender 2K / Hybride lunaire / Hybride chaud (haute et basse) :
  - Grande rue : `/tmp/lointain-rue/planche_grande_rue.png`
  - Ruelle : `/tmp/lointain-rue/planche_ruelle.png`
  - Terrasse : `/tmp/lointain-rue/planche_terrasse.png`
- Stabilité en mouvement (course rue, virages, saut sur terrasse) : `/tmp/lointain-rue/planche_mouvement.png`

---

## 1. Reprises v2 et choix de la triche retenue

1. **Premier rang 3D au niveau de `fond_immeuble_a/b/c`, sans copie** : 22 immeubles tous distincts autour de la rue, avec volets ouverts colorés (sauge, pétrole, ardoise, rouille), balcons en fer forgé à vrais barreaux verticaux, chaînages d'angle, bandeaux d'étage, corniches et chéneaux/gouttières zinc, lucarnes chapeautées, ateliers à grandes verrières métalliques + lanterneau + citerne, linge étendu, souches brique à mitrons terre cuite et antennes TV — le tout fondu en **1 seul appel de dessin** (`6 932 tris` au total avec les repères 2e rang), avec rebond chaud de rue sur le haut de la grande rue et reflets spéculaires de lune sur le zinc.
2. **Ville Blender 2048×512 (3,2× plus fine)** : `ville_mid_col.webp` (102,5 Ko), `ville_mid_nd.webp` (20,9 Ko, normale écran + profondeur sans bruit), `ville_far_col.webp` (32,0 Ko, clocher à cadran vertical, grue en treillis, coupoles, usines), soit **155,4 Ko** en cran haut (pour 600 Ko permis), avec `GL_REPEAT` matériel (zéro couture de mipmap).
3. **Faux intérieurs 3D lisibles de près (`planche_interieurs_zoom.png`)** : seulement ~22 % des fenêtres allumées, chacune unique par graine (lampe suspendue, étagère à livres sur mur latéral, tableau encadré, meuble bas, rideaux plissés ou store vénitien, bascule lente allumé/éteint et silhouette qui passe) pour **1 appel et 0 Ko de texture**.
4. **Fumée douce (zéro pastille)** : billboards procéduraux vaporeux à double octave et fondu radial (`makeSoftLiveMaterial`), dans le même `InstancedMesh` que les balises rouges de grue, les oiseaux nocturnes battant des ailes et les phares lointains très tamisés (coupés au cran bas et sous `prefers-reduced-motion`).
5. **Cran bas en cartes cuites Blender (1024×256)** : remplace complètement les pignons 3D plats par une couronne courbe Blender + dôme ciel/lune (**2 appels, 516 triangles, 35,3 Ko**), nettement plus propre et beaucoup plus léger que l'ancien `fonds.ts`.
6. **Deux rendus présentés côte à côte** :
   - **`hybride` (lunaire)** : séparation bleutée plus froide entre rue chaude et ville nocturne ; met le plus la rue en avant.
   - **`hybride_chaud` (recommandé)** : halo urbain ambré légèrement plus présent à l'horizon et rebond chaud plus riche sur le haut de la grande rue (`uBounce = 0.54` vs `0.38`), sans jamais concurrencer les lampes de jeu.

---

## 2. Mesures avant / après et budgets (rue de nuit, base `2b97898`)

Mesures relevées dans `lumiere.html` (`ERRORS_haute: []`, `ERRORS_basse: []`, WebP servis depuis `'self'`, 100 % conformes CSP, zéro `blob:` ni WASM). Aucun FPS réel annoncé (rendu logiciel SwiftShader sans GPU).

| Configuration | Appels lointain | Budget appels | Scène totale (Grande rue / Ruelle / Terrasse) | Tris lointain | Budget tris | Scène totale (Terrasse) | Poids WebP | Budget poids | Temps CPU SwiftShader (Grande rue / Terrasse) |
|---|---:|---:|---|---:|---:|---|---:|---:|---|
| **Avant (`fonds.ts`) · haute** | — | — | 51 / 53 / 47 | — | — | 140,4k | 0 Ko | — | 2 211 ms / 766 ms |
| **Hybride / Hybride chaud · haute** | **6** | ≤ 6 | **51 / 52 / 46** | **6 932** | ≤ 25 000 | **128,3k (-12,1k)** | **155,4 Ko** | ≤ 600 Ko | **1 637 ms / 828 ms** |
| **Avant (`fonds.ts`) · basse** | — | — | 46 / 48 / 42 | — | — | 140,4k | 0 Ko | — | 1 108 ms / 854 ms |
| **Hybride / Cartes · basse** | **2** | ≤ 2 | **42 / 43 / 37 (-4 à -5)** | **516** | ≤ 4 000 | **121,8k (-18,6k)** | **35,3 Ko** | ≤ 150 Ko | **1 072 ms / 851 ms** |

**Règles de jeu vérifiées** : aucune écriture dans le champ `Light` (n'éclaire aucun joueur), luminances lointaines plafonnées sous les lampes de rue, phares lointains diffus à `y = 66 m` sans cône (aucune confusion possible avec une torche ou un joueur).

---

## 3. Application au Casino et au Métro

- **Casino** :
  - *Salles et couloirs aperçus derrière portes et baies d'étage (`fond_baie`)* : même shader d'**Interior Mapping 3D** (1 appel, 0 Ko) paramétré en salons profonds (4–6 m) avec colonnes, tapis bordeaux, appliques faibles et lustres éteints.
  - *Plafond et verrière (`fond_verriere`)* : dôme ciel nocturne + lune + nuages lents au-dessus des croisillons dorés (1 appel, 0 Ko).
  - *Reflets* : PMREM sombre calibré bas (`0,04–0,14`) sur marbre, laiton et vitrines (sans SSR temps réel).
- **Métro** :
  - *Tunnels profonds (est / ouest)* : court tube sombre + carte Blender 1024×512 (`tunnel_col.webp` + `tunnel_nd.webp`, ~35 Ko, 1 appel) prolongeant voûtes nervurées, câbles et feux de voie dans la brume froide sur 60 m virtuels avec parallaxe de profondeur.
  - *Rame au loin & autre station* : lueur froide très atténuée d'un quai lointain au fond du tunnel ; au cran haut uniquement, deux feux rouges arrière très doux d'une rame qui s'éloigne hors fosse (impossibles à confondre avec une torche blanche de vigile).
