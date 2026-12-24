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
| `_EFFET` | Attribut maison, quatre octets : part teintée par le joueur, lueur / 4, brillance, matière (numéro × 4 + sens du fil, `tripot/matieres.py`). |
| Nœuds | Le nom du modèle ; `<nom>_bas` pour le cran bas ; `plein` et `vide` pour un point à voler. |
| Couleurs du lieu | Les modèles restent neutres : c'est la lumière de chaque map qui donne l'ambiance. |

| Budget | Triangles |
|---|---:|
| Personnage, crans haut et moyen / cran bas | 5 000 / 2 500 |
| Accessoire de personnage | 700 |
| Arme | 900 |
| Petit objet / moyen / grand | 400 / 900 / 1 800 |
| Socle de la cible, sortie | 2 400 |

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

Les allures et les gestes de base viennent d'une bibliothèque libre, adaptée une fois pour toutes par `scripts/art/mouvements.ts` dans
`art/blender/mouvement/theheist.json` ; l'atelier relit ce fichier, et ses gestes remplacent ceux du même nom écrits à la main. Pour en changer :
`tsx scripts/art/mouvements.ts <archives ouvertes>`, puis `pnpm modeles animations`, deux fois (la seconde avec `ATELIER_CORPS=vrai`).
`walk`, `jog`, `run` et `crouch_walk` existent aussi vers sept autres directions : `run_90` court à gauche, `run_180` recule, `run_-45` part à
droite en avant. Le pied posé recule exactement à `speed` ; `Animator.update(dt, devant, accroupi, àGauche)` mêle les deux directions voisines.

| Clip | Durée | Boucle | Repère utile |
|---|---:|:---:|---|
| `idle` | 4,0 s | oui | |
| `walk` | 0,80 s | oui | pieds calés à 2,2 m/s ; `steps` : phases où un pied se pose |
| `jog` | 0,72 s | oui | 3,8 m/s ; entre marche et course |
| `run` | 0,64 s | oui | 5,6 m/s, 3,1 pas par seconde |
| `crouch`, `crouch_walk` | 2,9 s, 0,86 s | oui | marche accroupie à 1,8 m/s |
| `start`, `stop` | 0,24 s, 0,42 s | non | départ et arrêt |
| `jump` | 0,30 s | tient la fin | l'appel, puis le genou qui monte ; la hauteur vient du jeu |
| `bond` | 0,20 s | tient la fin | le saut en pleine course : la foulée s'ouvre |
| `fall` | 2,5 s | oui | |
| `land` | 0,34 s | non | à l'arrêt ; en course, `Animator.land(force)` plie les jambes sans arrêter la foulée |
| `slide` | 0,2 s | tient la fin | |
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

### Les quatre classes

Un fichier par classe : le corps, le corps du cran bas, l'arme. Même squelette et mêmes plafonds que ci-dessus.

| Fichier | Nœuds | Points d'attache | Silhouette |
|---|---|---|---|
| `tireur.glb` | `tireur`, `tireur_bas`, `fusil` | `bout_arme`, `bout_lampe` (sous le canon) | fine, longue visière, queue de cheval, brassard clair |
| `costaud.glb` | `costaud`, `costaud_bas`, `canon` | `bout_arme`, `bout_lampe` (épaule gauche) | large, casque rond, sac et couverture roulée |
| `ombre.glb` | `ombre`, `ombre_bas`, `matraque` | `bout_arme` | capuche, courte cape, écharpe qui traîne ; dos libre |
| `technicien.glb` | `technicien`, `technicien_bas`, `pistolet` | `bout_arme`, `bout_impulsion` (poignet gauche) | cheveux en bataille, lunettes relevées, sac à outils ; dos libre |

`TEINTE` porte la couleur du joueur sur les quatre. Les voleurs la portent en sourdine : étoffe sombre, liserés
et écharpe plus francs. `voleur.glb` et `vigile.glb` ne servent plus en jeu.
Un point d'attache est un os, une position et une direction : `figs.point(slot, points.get("bout_lampe")!, at, vers)` les
rend dans le repère du personnage, après `figs.put`.

`equipement.glb` : `fusee` (éclairante), `flechette`, `etoiles` (à faire tourner au-dessus d'un assommé, origine au centre),
`lampe_sol` (éclats sous une lampe brisée).

| Clip | Durée | Joué par | Repère utile |
|---|---:|---|---|
| `long_tenu`, `long_marche`, `long_course` | boucle | `upper` | fusil devant, à toutes les allures ; `_marche` et `_course` suivent la foulée |
| `long_tir`, `long_recharge` | 0,36 s, 1,4 s | `upper` | `fire` à 0 s ; `loaded` à 0,96 s |
| `court_tenu`, `court_marche`, `court_course` | boucle | `upper` | canon, main gauche dessous |
| `court_tir`, `court_recharge` | 0,5 s, 1,4 s | `upper` | fort recul |
| `pistolet_tenu`, `pistolet_marche`, `pistolet_course` | boucle | `upper` | bras droit seul, le gauche court |
| `pistolet_tir`, `pistolet_recharge` | 0,24 s, 1,4 s | `upper` | |
| `matraque_coup` | 0,35 s | `upper` | `hit` à 0,14 s |
| `impulsion` | 0,4 s | `upper` | `pulse` à 0,18 s, poing gauche levé |
| `charge` | 0,44 s, boucle | `play` | épaule droite devant |
| `tombe_avant`, `tombe_arriere` | 0,7 s, tient la fin | `play` | frappé dans le dos : `tombe_avant` |
| `releve_avant`, `releve_arriere` | 0,6 s | `play` | repart de la pose au sol |

```ts
a.lookPitch = visee;                                       // le buste, l'arme et sa lampe suivent la visée
a.upper(v < 0.4 ? "long_tenu" : v < 4 ? "long_marche" : "long_course");   // à chaque image, sans coût
a.upper("long_tir", { restart: true, fade: 0.04 });         // un tir va au bout, puis l'arme tenue reprend
a.upper("long_recharge", { restart: true, speed: 1.4 / 1.6 });   // pour une recharge de 1,6 s
a.flinch();                                                 // touché : 0,2 s, les mains gardent l'arme
```

Une arme tenue garde le buste d'aplomb : elle vise à 6° près de `lookPitch` quoi que fassent les jambes.

### Personnages réalistes

Les mêmes classes, aux proportions d'un vrai corps (tête 1/7,5), avec un visage, des vêtements simulés et des images cuites.
Rien ne change pour les règles : mêmes os, mêmes noms, mêmes points d'attache, même taille, mêmes clips.

| Fichier, dans `models/theheist/` | Contenu |
|---|---|
| `animations_vrai.glb` | Le squelette aux proportions réelles et tous les clips, recalés dessus. `rig.palms` dit où sont paumes et semelles. |
| `<classe>_vrai.glb` | `<classe>_haut`, `<classe>` (moyen), `<classe>_bas`, et l'arme en trois tailles de même : `fusil_haut`… |
| `<classe>-haut-couleur.webp`, `-relief`, `-orm` | 1024 px ; `-moyen-…` : les mêmes en 512 px. `orm` : occlusion, rugosité, métal. |
| `<classe>-bas-couleur.webp`, `-relief` | 512 px, l'ombre des plis déjà dans la couleur. |
| `<arme>-…` | Les mêmes, en 512 et 256 px. |

`common/models/perso.ts` donne le nœud (`persoNode`), les images (`persoImages`) et une matière pour des lampes ordinaires
(`persoMaterial`). Sous la lumière du jeu : `placeMaterial(light, { body: true, images })`. Les deux squelettes ne se mélangent pas :
une foule réaliste a son propre `Figures`.

```sh
sh art/blender/perso/sources.sh                      # données CC0, hors du dépôt
sh art/blender/perso.sh tireur tissus                # simule les vêtements, deux minutes par pièce
sh art/blender/perso.sh tireur forme --vue=face,dos  # aperçu du modèle détaillé
sh art/blender/perso.sh tireur cuire couleur         # puis masques, relief, rm, ombre ; --arme pour l'arme
sh art/blender/perso.sh tireur emballe
```

Le relief est cuit vert vers le haut, avec des UV de glTF et sans tangentes : three.js veut alors `RELIEF_CUIT` (common/models/glb.ts)
comme `normalScale`, sinon les pentes s'éclairent à l'envers.

Les deux vigiles portent des bandes réfléchissantes, dans le dos et sur les bottes : elles sont peintes dans l'image à l'emballage
(`bandes=` de `Classe`, `bandes_claires` dans cuisson.py), sans triangle ni lueur propre. Aucun voleur n'en porte.

Au cran bas, un corps et son arme font un seul dessin : `persoPair` réunit leurs images au chargement.

En jeu, ils sont allumés d'office. `?persos=anciens` dans l'adresse ramène les précédents sur cet appareil, `?persos=vrais` les
réalistes. Les quatre changent ensemble. Au cran haut, un corps à plus de cinq mètres prend le maillage moyen, avec les mêmes images.
`<classe>_ombre` (760 triangles, arme comprise) sert à toutes les ombres.

Trois contrôles : `zones.test.ts` (le corps visible tient dans la zone touchée par les tirs ; allongé, trois cylindres en couvrent 97 %), `scripts/theheist/visibilite.ts` (contraste à
l'ombre, de dos lampe éteinte et sous une torche) et `scripts/theheist/foule.ts` (huit personnages à l'écran, par lieu et par cran).

**Leur lumière** (`theheist/light/perso.glsl.ts`) est celle des matières du lieu : mêmes lampes, mêmes torches, mêmes reflets sur le cuir et le métal.
Un corps ne luit jamais de lui-même : ni liseré, ni voile. Dans la pénombre il garde sa couleur, resserrée, et une torche ne blanchit pas un vêtement noir.
De près, l'étoffe et le cuir prennent la trame des feuilles du lieu, déjà en mémoire. Son propre corps est un peu plus clair, sur son écran seulement
(`uMine`). Après tout réglage : `visibilite.ts`, car un corps ne doit ni disparaître ni se détacher davantage qu'avant.

**Par ses yeux** (`AHEAD` dans `people.ts`) : regard droit, le corps s'avance pour que l'arme et les mains entrent dans l'image, et son buste ne se dessine
pas. Yeux baissés, sur une échelle ou en glissade, il est entier, un peu en retrait. La tête ne se dessine jamais. La caméra et les règles n'en savent rien.
`tsx scripts/theheist/gens.ts --out=<dossier>` photographie les quatre classes par les yeux, de dos, de face et à vingt mètres.

Le détail (`atours.py`, `mannequin.py`) et la version légère naissent de la même fonction : ils tombent toujours au même endroit. Les
images d'un rangement ne servent pas à un autre : `emballe` le vérifie et demande de recuire.

### Franchissements

`games/common/models/passages.ts` montre un personnage qui franchit, à partir de deux distances que calculent les règles :
`rise`, le dessus de l'obstacle moins les pieds, et `ahead`, du corps au bord. L'image jouée dépend de la hauteur, pas de l'horloge : le
même geste sert à toutes les hauteurs, et suit un déplacement plus lent ou corrigé par le réseau. Les paumes et la semelle sont ensuite
posées exactement sur le bord (`Animator.touch`).

| Clip | Durée | Appel | Repère utile |
|---|---:|---|---|
| `enjambe` | 0,45 s | `vault(a, rise, ahead, past)` | 0,45 à 1,15 m, main gauche ; `past` : 0 en montant, puis 0 à 1 du sommet à la réception |
| `agrippe`, `hisse` | 0,50 s en tout | `climb(a, rise, ahead)` | 1,15 à 2,15 m ; les bras tendus atteignent 1,60 m |
| `echelle` | 0,55 s, boucle | `ladder(a, z)` | barreaux tous les 30 cm, à 24 cm de l'axe du corps ; un cycle fait 1,20 m |
| `rampe` | 0,5 s, boucle | `play` | 1,8 m/s, 0,94 m au plus haut |
| `degage_grille` | 0,65 s | `play` | `loose` à 0,28 s, `down` à 0,52 s : la grille est posée à gauche |
| `ouvre_porte` | 0,2 s | `upper` | main gauche, `push` à 0,06 s ; l'autre garde l'arme |
| `epaule_porte` | 0,35 s | `upper` | épaule droite, `hit` à 0,18 s |
| `lance_jeton` | 0,25 s | `upper` | main gauche, `release` à 0,14 s |
| `tete_balaie` | 1,2 s | `add` | la tête part, le buste suit ; s'ajoute à tout le reste |

`info.range` : les deux mains sont prises, l'arme ne se montre pas. `letGo(a)` rend mains et pieds en sortant d'un franchissement.
Déplacements conseillés, u de 0 à 1 : `vaultPath(h, u)` et `climbPath(h, u)`. Écarts mesurés par `passages.test.ts` : main qui enjambe
0,4 cm à 0,45 comme à 1,15 m ; mains et pied qui se hissent moins de 0,1 cm à 1,15 comme à 2,15 m ; échelle 0,1 cm aux mains, 1,2 cm aux pieds ;
main qui rampe à 0,4 cm du sol, glisse 0,17 m/s.

### Cibles, sorties, lumières

| Fichier | Nœuds | Origine et taille |
|---|---|---|
| `socle_collier`, `socle_mallette` | `plein`, `vide` | au sol, 1,20 × 0,60 × 1,10 m |
| `socle_jetons` | `plein`, `vide`, `meuble` | de même ; `plein` et `vide` sans le meuble, que `salle/caisse.glb` remplace dans la salle peinte |
| `cible_collier`, `cible_jetons`, `cible_mallette` | un seul | posée ; 0,5 m au plus ; dans le dos : os `sac`, base à (0, -0,29, -0,10) m, tournée d'un demi-tour |
| `sortie_rue`, `sortie_casino`, `sortie_metro` | `ferme`, `ouvert` | au sol, dos au mur (le mur est à l'arrière de l'origine) ; 2,0 × 2,4 m au plus, 0,33 de saillie |
| `tableau` | `allume`, `coupe` | au pied du mur ; le coffret va de 1 à 1,90 m, saillie 0,15 |
| `interrupteur` | `allume`, `eteint` | centre, contre le mur ; éteint, une veilleuse orange le signale |
| `lampe_rue`, `lampe_casino`, `lampe_metro` | `entiere`, `cassee` | le bas de la source, là où est la lampe de la map |

**Éteindre une lueur.** `dressMaterial(mat, { allume: true })` lit un attribut d'instance `allume` (0 à 1) qui multiplie les
lueurs : un seul maillage pour des lampes allumées et éteintes. Éteint, il reste la couleur du verre, éclairée comme le reste.

### Passages des voleurs

Avant = +Z. Les pièces murales sont centrées dans l'épaisseur d'un mur de 0,30 m (sauf la grille, épaisse de 6 cm).

| Fichier | Nœuds | Origine et taille |
|---|---|---|
| `grille_aeration` | `fermee`, `ouverte` | au sol, au milieu ; 1,00 × 1,02 ; ouverte, le volet est posé de biais à +X |
| `conduit` | `droit`, `coude`, `bouche`, et leurs `_bas` | au sol, au milieu du module ; passage 1,00 × 1,02, sol intérieur au sol du jeu, enveloppe 1,12 × 1,08. `droit` : 2,00 m selon Z ; `coude` : entrée à -Z, sortie à +X ; `bouche` : 0,40 m, collerette à +Z |
| `porte` | `fermee`, `ouverte`, `verrouillee`, `enfoncee` | au sol ; 1,60 × 2,40 ; les vantaux s'ouvrent vers -Z |
| `fenetre` | `fermee`, `ouverte`, `cassee` | au sol sous l'ouverture ; 1,20 × 1,20, appui à 0,90 ; battants vers +Z |
| `passe_plat` | `ferme`, `ouvert`, `casse` | au bas du passage (1,00 m du sol) ; 1,40 × 1,00 ; débris au sol à -Z |
| `vitrine_bijouterie` | `fermee`, `ouverte`, `cassee` | au bas du passage (0,50 m du sol) ; 5,50 × 2,10, soubassement jusqu'au sol, rue à +Z ; sans verre, la vitre est celle du jeu ; ouverte ou cassée, rien au-dessus de l'appui dans le passage (vantaux repliés hors des 5,50 m) |
| `trappe` | `fermee`, `ouverte` | au sol, au milieu ; 1,20 × 1,20 ; charnière à -Z |
| `echelle` | `h240`, `h360` | au pied, contre le mur ; 0,50 de large ; barreaux tous les 30 cm à partir de 30 cm, à 11,5 cm du mur |
| `echafaudage` | `simple`, `double`, `rue` | au sol, au milieu ; 3,00 × 1,20, plateaux à 2,00 et 4,00, bâche à -Z. `rue` : 3,95 × 1,30, paliers à 1,84, 2,76 et 3,12 qui montent vers +X, bâche à +Z |
| `paravent` | un seul | au sol ; 2,40 × 2,10 × 0,12 |
| `rideau_velours` | un seul | au sol ; 3,00 × 2,80 × 0,20 |
| `jeton` | un seul | posé à plat ; 6 cm |
| `planche` | un seul | au milieu, au bas de la boîte du plan (z = 3,36) ; 3,30 selon X × 0,90 × 0,08, flèche de 5 cm ; consoles contre les murs à X = ±1,25 |
| `palissade` | `l16`, `l20`, `l28` | au sol ; 1,60, 2,00, 2,80 selon X × 2,10 × 0,16 ; affiches côté +Z, pieds à ±0,23 |
| `panneau` | `l16`, `l28` | comme la palissade ; affiches des deux côtés |

**Couleur du lieu.** `porte` (vantaux), `fenetre` (menuiserie), `passe_plat` (lames et coffre) et `paravent` (étoffe) sont
teintés : posés en `InstancedMesh`, ils prennent la couleur d'instance, sans géométrie de plus. Sans couleur, ils restent
blanc cassé, et la fenêtre en bois sombre. Les planches sont rendues avec `0x9A3441` (casino) et `0x41729A` (métro).

Les battants ouverts, le vantail enfoncé et les débris dépassent du mur : à l'image seulement, les collisions sont celles
du plan. Le verre de la fenêtre est opaque.

### La grande salle du casino

Un seul fichier, `models/salle/casino.glb`, bâti d'un coup par `art/blender/salle/kit.py` : sol, murs, paravents, scène, colonnes, escaliers, tables, plafond, lustres.
Il remplace, dans ce rectangle, ce que `place.ts`, `furnish.ts`, `fonds.ts` et `details-casino.ts` dessinaient. `?salle=avant` dans l'adresse ramène l'ancienne
sur cet appareil, `?salle=neuve` la nouvelle. **Aucune collision n'en dépend** : elles restent dans `maps.ts`, et `salle.test.ts` vérifie que chaque volume a son habillage.

```sh
sh art/blender/salle/sources.sh            # photos libres, hors du dépôt
sh art/blender/salle.sh matieres [feuille…]   # les douze feuilles, huit secondes chacune
sh art/blender/salle.sh kit                # assemble, cuit, écrit le fichier : une minute et demie
sh art/blender/salle.sh kit --autour       # seulement l'entrée, les ailes et le côté service
sh art/blender/salle.sh kit --poids        # où partent les triangles, sans rien écrire
sh art/blender/salle.sh vue /atelier/sortie/a.jpg table,ilot [--torche]   # aperçu dans Blender, sans le jeu
tsx scripts/theheist/salle.ts --out=<dossier>   # photos dans le jeu, toujours aux mêmes places
```

| Fichier | Rôle |
|---|---|
| `salle/matieres.py` | Douze feuilles carrées qui se répètent : couleur, relief, rugosité, creux et métal. Les formes sont modelées en hauteur. |
| `salle/outils.py` | `Kit` : `face`, `pave`, `baguette` (moulure), `tour`, `tube`, `nappe`, `drape`. Les coordonnées sont en mètres ; `bande=` choisit une moulure de la feuille `moulures`. |
| `salle/kit.py` | La salle, pièce par pièce. `k.avec(detail=True)` : absent au cran bas. `k.avec(haut=True)` : éclairé par les lustres. |
| `salle/entree.py`, `salle/ailes.py` | Le reste du rez-de-chaussée, dans `autour.glb` : entrée, machines, bar, couloir de service, coffre, réserves. Mêmes feuilles, creux cuits, aucune lumière cuite. |

**Les lustres**, `models/salle/lustre.glb`, sont une pièce posée six fois (`Salle.crown`, un `InstancedMesh` nommé `lustre`, directement dans le lieu). Le premier
exemplaire est le grand : `lustre.ts` le retrouve par ce nom et le fait tomber. Sa lumière est cuite à part ; chaque sommet de la salle garde la part qu'il en
reçoit. Il suit la première lampe de la map, les cinq autres et les appliques suivent le secteur de la salle (`CROWNS`, `crownLamps`).

**Ce qui est cuit, et pourquoi cela reste juste**

- *Les creux*, partout, par sommet : ils ne font qu'assombrir. Lampe éteinte, ils sont toujours vrais.
- *La lumière des lustres et des appliques*, rebonds compris, seulement au-dessus de 2,2 m : plus haut qu'un joueur debout. Elle est multipliée par la lampe de
  la salle, et s'éteint avec elle. Plus bas, rien ne s'ajoute à la lumière des règles.
- *Aucun objet mobile* n'entre dans la cuisson : il ne laisse ni ombre ni trace.

Un long panneau n'a que les creux de ses sommets : `cadre` le découpe près des bords, sinon l'ombre des angles noircit tout le milieu.

**La rue** suit la même méthode, avec les mêmes outils : `models/rue/rue.glb`, `art/blender/rue/kit.py` et `matieres.py`.

```sh
sh art/blender/rue.sh matieres [feuille…]   # dix feuilles ; `moulures` et `ivoire` viennent du casino
sh art/blender/rue.sh kit [--poids]         # assemble, cuit les creux, écrit le fichier : une demi-minute
sh art/blender/rue.sh vue                   # aperçu dans Blender
tsx scripts/theheist/salle.ts --lieu=rue --out=<dossier> [--grande]
```

Trois différences. Aucune lumière cuite : la rue n'a que celle des règles. Le fichier a quatre secteurs : murs et sols, toits (retirés pour le survol), puis ce
que la petite zone bouche en plus. Et la pénombre dépend du ciel : bleue et presque sans couleur dehors, plus chaude sous un toit (`outAt`, `hallAt`, `salle.glsl.ts`).
`lieux.test.ts` vérifie que chaque volume a son habillage dans les deux zones, et que rien de dessiné ne barre le passage sans volume.

**Le métro** aussi : `art/blender/metro/kit.py` et `matieres.py`, `sh art/blender/metro.sh matieres | kit`. Deux nouveautés. Le script lit les volumes de `maps.ts`
(`scripts/theheist/volumes.ts`) : si un mur bouge, il suffit de relancer `kit`. Et la rame est un fichier à part, `models/metro/rame.glb`, une voiture posée trois fois
(`Salle.train`) que `place.ts` fait rouler. Ses globes et ses phares suivent la lampe des règles la plus proche (`uSalleRame`).

Après avoir touché à un sol, passer `tsx scripts/theheist/lumiere.ts --sols --lieu=<lieu> --cran=moyenne --pas=3.4 --w=640 --h=360` : aucun sol à l'ombre ne doit paraître éclairé.

**Agrandir un lieu.** Les trois modèles lisent leurs murs et leurs meubles dans `maps.ts` (`salle/plan.py`, par `scripts/theheist/volumes.ts`).

- *Une porte percée* s'ouvre dans l'habillage, avec son chambranle. Au métro, l'affiche qui gênait s'en va.
- *Un meuble ajouté* prend l'habit de sa sorte. Ceux qui existaient gardent leur tirage au sort, donc leur image.
- *Une pièce ajoutée*, au-delà des murs actuels, s'habille d'office : murs, sol, plafond (`neuf` dans chaque `kit.py`). `connu.json` garde ce que la main a déjà dessiné.
- *Un volume retiré* de `maps.ts` disparaît du modèle, et le script le dit.

Pour juger d'un plan avant de l'écrire dans `maps.ts` :

```sh
tsx scripts/theheist/volumes.ts casino > essai.json     # puis modifier essai.json
VOLUMES=essai.json sh art/blender/salle.sh kit --poids --maquette=/atelier/sortie/essai.jpg --oeil=30,41,1.6 --vers=20,44,1.4
```

Sans `--poids`, la même commande remplace les modèles du dépôt. Au casino et dans la rue, un trou propre à la petite zone se ferme avec un volume `rideau`, que le jeu dessine : un mur
plein n'aurait pas d'habit.

**Ce qui part à la carte graphique** (`tile`, `Sight.tiles`, dans `theheist/sight.ts`). Ces grands modèles sont découpés en carreaux de quatre mètres. À chaque
image, seuls partent ceux qui se voient : dans le champ, et pas cachés par un mur. Un triangle trop mince pour couvrir un pixel et demi ne part
pas : moins de 1,25 cm au-delà de 7,5 m, 2 cm au-delà de 12, 3 au-delà de 20, 5 au-delà de 30. Au cran bas, dont l'image a moins de points, ces distances sont réduites d'un cinquième. La liste n'est récrite que si un carreau manque ou si trop ne servent plus. `scripts/theheist/charge.ts`
donne la vue la plus lourde, `retard.ts` vérifie que rien n'apparaît en retard.

La sonde des reflets (`Stage.probe`) se prend une fois, au chargement. Chacune de ses six faces ne dessine que ce qu'elle voit.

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

### Petits détails

Les petits détails de la rue et du casino sont en code (`details-rue.ts`, `details-casino.ts`). Le métro pose les pièces de
`theheist/details_metro.glb`, un nœud par pièce, aux places de `details-metro.ts` ; `details.ts` les fond en peu de maillages.
Images, écrans et affiches sont dessinés au chargement. Une pièce ou une image peut suivre une lampe de la map
(son rang), le secteur (par défaut) ou sa pile (`PILE`) : `details.setLamps(lampes, secteur)`.

`tsx scripts/theheist/visite.ts metro --nue --out=/tmp/visite` photographie dix-huit points de vue, sans puis avec les
détails, et compte appels et triangles. `tsx scripts/theheist/scenes.ts /tmp/scenes` met les quatre classes en scène au casino.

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
