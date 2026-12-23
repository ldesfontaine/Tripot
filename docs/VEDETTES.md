# Objets vedettes

Un objet vedette est un modèle très détaillé, cuit dans Blender vers un modèle léger et trois images. Le premier : la table
de roulette. Elle ne remplace pas `theheist/table_roulette.glb`.

## Brancher la table

Fichiers, dans `apps/client/public/models/vedette/` :

| Fichier | Contenu |
|---|---|
| `roulette.glb` | Nœuds `haut` et `bas` ; `haut_rotor` et `bas_rotor` tournent sur l'axe vertical de la table. Trois matières : `cylindre`, `plateau`, `pied`. Aucune image dedans. Au sol, avant vers +Z, en mètres. |
| `roulette-<matière>-couleur-<qualité>.webp` | Couleur, en sRGB. |
| `roulette-<matière>-relief-<qualité>.webp` | Relief tangent, vert vers le haut (OpenGL). |
| `roulette-<matière>-orm-<qualité>.webp` | Occlusion en rouge, rugosité en vert, métal en bleu. |
| `grain-drap.webp`, `grain-cuir.webp` | Grain fin répété, commun à tous les objets, gros PC seulement. |

Qualités : `pc` et `laptop`. `flipY` à `false`. Une seule UV sert aux trois images. `COLOR_0` n'est pas une couleur : il dit où
poser le grain (rouge pour le drap, vert pour le cuir) et où le bois est verni (bleu).

Dans le jeu : `loadHero("roulette", "haut", "pc")` (`common/models/vedette.ts`) charge le tout et rend deux maillages.
Le laiton et le vernis ont besoin de quelque chose à refléter : sans `scene.environment`, ils paraissent noirs.

## Fabriquer

```sh
sh art/blender/vedette/matieres.sh                      # photos CC0, vérifiées par somme
sh art/blender/vedette.sh forme --vue=table,pres        # aperçu du modèle détaillé
sh art/blender/vedette.sh cuire plateau couleur --lot=0 --part=1/3
sh art/blender/vedette.sh emballe
```

Une passe tient en cinq minutes sur quatre cœurs ; `--lot` et `--part` découpent les plus longues.

## Ce que pèse la table

| | Actuelle | Laptop | Gros PC |
|---|---:|---:|---:|
| Triangles | 1 728 | 10 662 | 43 466 |
| Images à télécharger | 0 | 0,70 Mo | 2,54 Mo |
| Mémoire vidéo | 0 | 28 Mo | 113 Mo |

Le modèle fait 1,0 Mo pour les deux tailles réunies. Le modèle détaillé, qui ne quitte pas l'atelier, a 3,85 millions de triangles. La fluidité n'est
pas mesurée : cette machine n'a pas de carte graphique.

## Ce que l'atelier ne sait pas encore faire

- **Images compressées pour la carte graphique.** Le WebP se déplie en mémoire : 113 Mo pour une table, c'est trop pour en poser dix. Les
  feuilles compressées de l'étude 3D diviseraient ce chiffre par quatre.
- **Reflets du vrai lieu.** Le vernis et le laiton reflètent une salle simplifiée ; ils attendent les reflets propres à chaque lieu.
- **Lumière du jeu.** `loadHero` rend une matière ordinaire de Three.js. Pour la poser dans une partie, il faut la passer par la
  lumière du lieu, comme `placeMaterial` le fait pour les personnages.
