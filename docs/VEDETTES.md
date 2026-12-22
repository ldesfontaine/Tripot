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
