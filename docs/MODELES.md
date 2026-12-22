# Modèles 3D : l'atelier et le contrat

Tous les modèles sont faits maison : des scripts Python lus par Blender, qui donnent des fichiers glTF
binaires versionnés. Le jeu, sa construction et son serveur n'ont jamais besoin de Blender.

```sh
pnpm modeles                          # tout refaire (l'image Docker se construit la première fois)
pnpm modeles theheist                 # une famille
pnpm modeles poubelle caisse          # quelques modèles
pnpm modeles:voir vue.png poubelle,caisse     # face, trois quarts, dos, dessus, distance du jeu
pnpm modeles:voir pas.png voleur --clips=walk,run    # huit images de chaque animation
```

Planches avant et après de chaque famille : [`docs/modeles/`](modeles/).

Options de `modeles:voir` : `--cran=bas`, `--pose=run --t=0.2`, `--pieces=acc_casque`, `--noeuds=plein,vide`,
`--cols=2`, `--h=300` (hauteur d'une ligne), et pour la dernière vue `--loin=8.6 --penche=0.76 --cote=0` (la caméra des
plateaux).

## L'atelier

| Chemin | Rôle |
|---|---|
| `art/blender/Dockerfile` | Blender 5.2.6 LTS officiel, somme SHA-256 vérifiée. |
| `art/blender/atelier.sh` | Lance le conteneur : sans écran, sans réseau, sans droits, système en lecture seule. Il voit les sources en lecture et écrit dans `apps/client/public/models/`. |
| `art/blender/tripot/` | Boîte à outils : volumes biseautés, usure, ombre de contact, squelette, animations, écriture glTF. |
| `art/blender/modeles/<jeu>/<id>.py` | **Un fichier par modèle**, trouvé tout seul, qui donne `models/<jeu>/<id>.glb`. |

Un modèle, en entier :

```python
"""Cône de chantier : socle carré, corps souple, deux bandes blanches."""
from tripot.couleurs import BLANC, CAOUTCHOUC, ORANGE

TAILLE = (0.44, 0.44, 0.70)   # largeur, profondeur, hauteur : vérifiée à 2 cm près, posé au sol
TRIANGLES = 400               # plafond vérifié

def construire(m):
    m.boite(0.44, 0.44, 0.045, CAOUTCHOUC, b=0.014, pied=True)
    m.tour([(0, 0.035), (0.175, 0.035, 0.02), (0.034, 0.690, 0.012), (0, 0.700)], ORANGE, seg=16)
```

- **Repère de modelage** : x vers l'avant, y vers la gauche, z vers le haut, en mètres. `boite(dx, dy, dz)` se lit
  donc profondeur, largeur, hauteur. L'export tourne tout seul vers le repère du jeu.
- **Volumes** (`tripot/forme.py`) : `boite`, `cyl`, `tour` (pièce tournée, congés compris), `boule`, `tore`, `tube`,
  `plaque` (contour extrudé), `volume` et `coque` (corps), `applique` (collé sur un volume). `m.pose(at, rot)`
  déplace un groupe. `b` : biseau.
- **Peinture** : couleur, `usure` (arêtes éclaircies), `brille`, `teinte` (couleur du joueur), `lueur` (source de
  lumière). Piocher d'abord dans `tripot/couleurs.py`.
- Plusieurs nœuds (`plein` et `vide`) : `noeuds()` rend `{nom: Modele}` au lieu de `construire(m)`.
- L'ombre de contact est calculée et peinte dans les sommets. Des pièces fermées qui se touchent suffisent.

## Le contrat

| Point | Règle |
|---|---|
| Unité | 1 = 1 mètre (TheHeist) ou 1 unité de plateau. |
| Axes | Y vers le haut, **avant = +Z**. Échelle appliquée au chargement. |
| Origine | Au sol, au centre de l'emprise. |
| Fichiers | Un `.glb` par modèle, au nom de l'objet, en ASCII. Ni texture, ni Draco, ni Meshopt. |
| Couleurs | Par sommet (`COLOR_0`, linéaire), ombre de contact comprise. |
| Matériaux | `mat`, `neon` pour les vraies sources de lumière seulement (écran, lampe, voyant), `joueur` et `joueur_ombre` sur les pièces de plateau. |
| `_EFFET` | Attribut maison, quatre octets : part teintée par le joueur, lueur / 4, brillance, libre. |
| Nœuds | Le nom du modèle ; `<nom>_bas` pour le cran bas ; `plein` et `vide` pour un point à voler. |
| Couleurs du lieu | Les modèles restent neutres : c'est la lumière de chaque map qui donne l'ambiance. |

| Budget | Triangles |
|---|---:|
| Personnage, crans haut et moyen / cran bas | 5 000 / 2 500 |
| Accessoire de personnage | 700 |
| Petit objet / moyen / grand | 400 / 900 / 1 800 |

### Pièces de plateau

`monoflop/` : `cagou`, `crabe`, `roussette`, `tortue`, `dugong`, `nautile`, `case`, `maison`, `villa`, `hotel`, `de`.
`jourdepaie/` : `tasse`, `reveil`, `cactus`, `grille-pain`, `arrosoir`, `lampe`.

- Matériaux : `joueur` (couleur du joueur), `joueur_ombre` (la même à 45 %), `neon` (fenêtre allumée, ampoule,
  voyant), `mat` pour le reste. `COLOR_0` ne porte alors que l'ombre de contact : multiplier par la couleur.
  `loadModel` le fait déjà : `tint` vaut 1, et `joueur_ombre` est assombri.
- Les pions ont un nœud `<nom>_bas` pour le cran bas. Les plateaux se regardent de 44 à 62° au-dessus : c'est le dessus d'un pion
  qui compte, et la tortue montre donc son dos. Le dé est centré sur l'origine, 1 vers +Y, 2 vers +X, 3 vers +Z.
- Formes animales : `argile` fond des volumes entre eux ; `yeux` les pose sur la peau (`tripot/plateau.py`).

| Pièce | Triangles, haut / bas | Hauteur | Rayon |
|---|---:|---:|---:|
| Pion | 5 000 / 1 300 | 0,53 à 0,64 | 0,27 (tortue, roussette 0,34 ; arrosoir 0,31) |
| Case, maison, villa, hôtel | 700, 1 000, 1 200, 1 800 | 0,44, 0,34, 0,30, 0,69 | emprise 0,54 × 0,42 |
| Dé | 2 500 | 0,50 | |

### Personnages

`theheist/voleur.glb`, `theheist/vigile.glb` et `theheist/animations.glb` partagent un squelette de 23 os.
1,75 m, rayon 0,32 m, 0,9 m de haut en glissade.

- Os : `racine`, `bassin`, `dos`, `torse`, `cou`, `tete`, `sac`, puis à gauche (`_g`) et à droite (`_d`) : `epaule`,
  `bras`, `avantbras`, `main`, `cuisse`, `tibia`, `pied`, `orteils`.
- `voleur.glb` : `voleur`, `voleur_bas`, et un accessoire par joueur : `acc_casque`, `acc_lunettes`, `acc_visiere`,
  `acc_foulard`, `acc_oreilles`, `acc_frontale`.
- `vigile.glb` : `vigile`, `vigile_bas`, `lampe` (main gauche), `scanner` (main droite).

| Clip | Durée | Boucle | Repère utile |
|---|---:|:---:|---|
| `idle` | 4,0 s | oui | |
| `walk` | 0,64 s | oui | pieds calés à 2,2 m/s ; `steps` : phases où un pied se pose |
| `jog` | 0,56 s | oui | 3,8 m/s ; entre marche et course |
| `run` | 0,50 s | oui | 5,6 m/s |
| `crouch`, `crouch_walk` | 3,0 s, 0,72 s | oui | marche accroupie à 1,5 m/s |
| `start`, `stop` | 0,24 s, 0,42 s | non | départ et arrêt |
| `jump` | 0,32 s | tient la fin | la hauteur vient du jeu |
| `fall` | 0,6 s | oui | |
| `land` | 0,36 s | non | |
| `slide` | 0,4 s | oui | |
| `search` | 2,0 s | oui | fouille debout |
| `throw` | 0,62 s | non | `release` : l'objet part à 0,31 s |
| `aim`, `shoot` | 2,0 s, 0,34 s | oui, non | `fire` : le tir part à 0 s |
| `grab` | 0,7 s | non | `contact` à 0,3 s |
| `stun` | 1,4 s | oui | |
| `caught` | 1,1 s | tient la fin | mains en l'air, puis à genoux |
| `win`, `lose` | 1,3 s, 3,2 s | oui | |
| `hide` | 2,4 s | oui | replié sous un objet |
| `disguise`, `reveal` | 0,42 s, 0,44 s | tient la fin, non | `cover` à 0,2 s, `uncover` à 0,08 s : montrer ou retirer l'objet |
| `carry`, `torch` | 2,0 s | oui | haut du corps, à superposer à la marche |
| `lookout` | 3,6 s | oui | le vigile balaie de sa lampe |

Les repères sont dans `extras` de chaque animation, donc dans `clip.info`.

### Arrière-plans

Fichiers `theheist/fond_*.glb`, posés par `games/theheist/fonds.ts` : hors du jeu, sans collision, un appel de
dessin par module. `art/blender/tripot/lieux.py` fournit fenêtres, balcons, souches et toits.

```ts
const fond = await loadBackdrop(map.id, matiereDuLieu);
place.group.add(fond.group); place.roofs.add(fond.roofs);   // `roofs` se cache avec les plafonds
disposeBackdrop(fond, matiereDuLieu);
```

| Lieu | Modules | Appels | Triangles |
|---|---|---:|---:|
| Rue | trois immeubles (au-dessus des murs), arbre, tour d'horloge, toits lointains | 6 | 18 000 |
| Casino | caissons, verrière, corniche, baies drapées, nez de mezzanine, mur du bar | 6 | 21 500 |
| Métro | voûte, murs du fond, colliers de piliers, deux tunnels, tuyaux, panneaux suspendus | 7 | 12 000 |

## Dans le client

`apps/client/src/games/common/models/` :

```ts
const { parts } = await loadModel("theheist/poubelle");   // nœud -> géométrie prête pour Mesh ou InstancedMesh
const mat = modelMaterial();                              // ou dressMaterial(monMateriau)

const rig = await loadRig("theheist/animations");
const figs = new Figures(rig, 12);                        // douze personnages au plus
figs.add("voleur", voleur.parts.get("voleur")!, modelMaterial(figs));
const a = new Animator(rig);                              // un par personnage

// À chaque image, sans rien allouer :
a.update(dt, vitesse, accroupi);     // attente, marche et course se mêlent selon la vitesse, pieds en phase
a.play("slide"); a.release();        // geste du corps entier, puis retour au déplacement
a.upper("torch"); a.upper(null);     // haut du corps seulement
figs.begin(); figs.put(slot, a); figs.show("voleur", slot, matrice, couleur); figs.end();
figs.bone(slot, "main_d", m);        // pour mettre un objet en main
```

Toute la foule se dessine en un appel par maillage : les poses vont dans une petite texture lue par la carte
graphique. Les ombres suivent le squelette sans réglage. `dressMaterial`
s'ajoute à un matériau déjà modifié par le jeu.
