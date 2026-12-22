# Étude 3D : du réaliste, léger et rapide, dans un navigateur

Volet 1, le choix du moteur : [ETUDE-3D-MOTEUR.md](ETUDE-3D-MOTEUR.md) (Three.js en WebGL 2, gardé).

**La recette en une phrase** : une même matière pour tout le lieu, qui lit onze feuilles grises partagées, garde les couleurs d'aujourd'hui et n'invente jamais
de lumière là où les règles n'en mettent pas.

![Le même coin de casino : aujourd'hui au cran haut, nouvelles matières au cran bas, nouvelles matières au cran haut ; lampes, éteint, torche](etude-3d/preuve.jpg)

*De gauche à droite : aujourd'hui (cran haut), nouvelles matières (cran bas, celui du portable), nouvelles matières (cran haut). Même caméra, même lumière du jeu.*

« Mesuré ici » vient de nos scripts, sans carte graphique ; aucun chiffre d'images par seconde n'est de nous. Le reste porte un lien.

## 1. Ce qui fait « jouet » aujourd'hui, par effet visible

| Rang | Cause | Où cela se voit | Remède |
|---:|---|---|---|
| 1 | **Aucun reflet.** Le décor de TheHeist ne calcule que de la lumière diffuse ; une porcelaine et un tapis renvoient pareil. | vase, laiton, marbre | éclat des lampes, sonde de reflets |
| 2 | **Des aplats.** Une couleur par pièce, un motif tracé au trait. | murs, tapis, bois | feuilles de matières |
| 3 | **Des têtes d'un quart du corps** (un septième chez un adulte), des oreilles et des mains sans modelé. | personnages | modelage, pas texture |
| 4 | **Rien ne pose les meubles.** Une tache ronde, la même pour tous. | tables, chaises | ombre de contact et ombre de lampe |
| 5 | **Des détails trop gros.** Un tracé de table est en relief d'un centimètre, pour se voir sans texture. | tables de jeu | imprimer au lieu de modeler |
| 6 | **Des arêtes nues** : mur, soubassement et plafond se touchent sans moulure. | tous les murs | plinthe, cimaise, corniche |
| 7 | **Des mouvements sans poids** : pieds qui glissent, buste droit en virage. | course, arrêt | § 6 |
| 8 | Tons : la torche brûlait les murs clairs. | torche | corrigé par le moteur de lumière (2f871a3) |

**MonoFlop et Jour de paie** partent de plus haut : reflets, bois et ombres y sont déjà. Il leur manque de l'usure et un grain sur les pions et les cartes. Leur côté
jouet est voulu, et il se lit bien : on n'y touche que par petites touches.

## 2. La recette

| Élément | Ce que c'est | Coût mesuré ici |
|---|---|---|
| **Feuilles partagées** | Une couche par matière, commune à tous les lieux. Quatre valeurs : relief en x et y, rugosité, mélange de deux teintes. | 1,5 Mo à télécharger en 512, 6,3 Mo en 1024 |
| **Couleurs gardées** | La couleur reste dans les sommets ; la feuille la fait varier autour de 1. La direction artistique et la couleur des joueurs ne bougent pas. | rien |
| **Pas de dépliage** | La feuille se lit sur le plan qui regarde la face, en mètres. Aucun modèle à déplier. | deux lectures de texture par pixel |
| **Numéro de matière** | Un octet par sommet, déjà libre dans nos fichiers. 38 modèles réécrits en 17 s. | un octet |
| **Sonde de reflets** | Un cube pris une fois par lieu, ramené à la boîte de la pièce ([Lagarde, 2012](https://seblagarde.wordpress.com/2012/09/29/image-based-lighting-approaches-and-parallax-corrected-cubemap/)) et à la lumière reçue ici ([Lazarov, 2013](https://blog.selfshadow.com/publications/s2013-shading-course/lazarov/s2013_pbs_black_ops_2_notes.pdf)). | 1 Mo, une lecture |
| **Ombre des meubles** | Un rectangle par objet : contact, et ombre du plateau sous ses deux lampes. | un appel de dessin |
| **Décalques** | Gravures, taches, crasse : ils multiplient ce qu'ils couvrent, sans calcul de lumière. | un appel de dessin |
| **Anti-répétition** | Une tache lente à l'échelle de la pièce. | calcul seul |
| **Anti-scintillement** | Le relief trop fin devient de la rugosité ([Tokuyoshi et Kaplanyan, 2019](https://www.jp.square-enix.com/tech/library/pdf/ImprovedGeometricSpecularAA(slides).pdf)). | calcul seul |

**La lumière reste la règle.** Un reflet est toujours rapporté à la lumière reçue à cet endroit : dans le noir, il s'éteint avec elle. Mesuré ici, courant coupé, le mur vaut
57 au lieu de 59 sur 255, le mur sombre 31 au lieu de 33, le tapis 18 au lieu de 14 : les cachettes gardent la même clarté.

## 3. Textures compressées sans toucher à la CSP

Essayé dans Chromium avec l'en-tête exact du serveur (`scripts/etude/csp.ts`).

| Notre CSP… | Conséquence |
|---|---|
| bloque WebAssembly | pas de Basis, Zstandard, Draco ni Meshopt |
| bloque les images `blob:` | GLTFLoader ne lit pas une texture rangée dans un `.glb` |
| bloque les ouvriers `blob:` | les textures Basis de KTX2Loader et DRACOLoader ne démarrent pas |
| laisse passer les ouvriers servis par le site, `createImageBitmap`, et les blocs BC5 et BC7 | **de quoi s'en passer** |

La page télécharge du WebP, le décode, et range elle-même les pixels en blocs BC5, dans un ouvrier. Onze matières, mesuré ici :

| | Téléchargement | Mémoire vidéo |
|---|---:|---:|
| Textures habituelles en 1024, non compressées (deux textures RGBA) | | 123 Mo |
| Nos feuilles en 1024 | 6,3 Mo | 30,8 Mo |
| **Nos feuilles en 512 (cran bas)** | **1,5 Mo** | **7,7 Mo** |

Les blocs BC sont conseillés par [Intel](https://www.intel.com/content/www/us/en/developer/articles/guide/lp-api-developer-optimization-guide.html) pour ses puces intégrées, contre le manque de débit mémoire.
Sans l'extension, la page garde deux canaux nus : le double de mémoire, la même image.

@@TROISVOIES@@

## 5. Le coin de casino, mesuré ici

@@TABLEAU@@

@@GESTES@@

## 7. Ce que font les plus belles démos

Code lu, jamais exécuté ni copié.

| | [Claude of Duty](https://github.com/mshumer/Claude-of-Duty) (licence MIT) | [Standing Rain](https://github.com/RezAIT00/agent-demos) (sans licence) | [Manhattan à vélo](https://bikenyc.netlify.app) (sans licence) |
|---|---|---|---|
| Moteur | Three.js r180, WebGL 2 | Three.js r188, WebGL 2 | Three.js 0.186, WebGPU |
| Matières | 19, calculées en code | calculées en code | photos CC0 (ambientCG, Poly Haven) |
| Lumière | ombres en cascade, occlusion, sonde | projecteurs, faisceaux, éclairs | |
| Reflets | dans l'image, 28 pas | dans l'image, selon la rugosité | |
| Image finale | anticrénelage temporel, AgX, étalonnage, exposition automatique | étalonnage bleu et orange, pluie sur la visière | |
| Dessins, triangles | 11,3 millions de triangles | budget : 600 dessins, 5 millions de triangles | |
| Fluidité **annoncée** | 28 à 30 images/s, portable Apple, écran Retina | visée : 14 ms sur **RTX 5090** | trop lourd pour le téléphone de Lucas |
| Attente | 3,7 à 4,6 s | moins de 15 s visées | moins de 20 s |

Ce que nous en retenons :

1. **Les matières calculées plafonnent.** L'auteur de Claude of Duty l'écrit lui-même : ses surfaces « se lisent comme du bruit calculé, pas comme une réalité photographiée ».
   La plus belle des trois démos emploie des photos.
2. **Ce qui change l'image et tient sur une puce intégrée** : matières, éclat des lampes, sonde, ombre de contact, étalonnage. Nous l'avons.
3. **Ce qui change l'image et demande une vraie carte** : reflets dans l'image, anticrénelage temporel, ombres douces partout, faisceaux fins. À garder pour un cran « film ».
4. **Compiler d'avance.** Claude of Duty se figeait jusqu'à 1,2 s en pleine partie : un programme compilé à la première apparition. Nous compilons déjà à l'ouverture.
5. **La méthode.** Trois passes de six agents, un dossier chacun, ont rapporté 0,46 point sur 10 ; une passe d'un seul agent sur la lumière et les tons, 1 point. Chez nous : un seul
   responsable pour lumière, matières et image finale.

## 8. Décision

**Ordre des travaux, du meilleur rapport effet sur coût au moins bon.**

| | Travail | Effet | Coût à l'image | Risque |
|---:|---|---|---|---|
| 1 | Matière commune et feuilles, casino puis rue et métro | très fort | deux lectures par pixel | puce intégrée, à confirmer sur les PC de Lucas |
| 2 | Ombre sous les meubles | fort | un dessin | faible |
| 3 | Sonde de reflets | fort sur laiton, marbre, vernis | une lecture | une sonde par grande pièce, pas plus |
| 4 | Poids des mouvements | fort | 0,1 ms par personnage | rester sous le rythme des tirs |
| 5 | Moulures : plinthe, cimaise, corniche | moyen | quelques milliers de triangles | aucun effet sur les collisions |
| 6 | Personnages remodelés : tête, mains, plis | fort de près | mêmes triangles | silhouettes à garder distinctes |
| 7 | Décalques | moyen | un dessin | ne pas salir les zones de lecture |
| 8 | Cran « film » : reflets dans l'image, anticrénelage temporel | moyen | fort | gros PC seulement |

**Jusqu'où pousser le réalisme.** Le décor peut aller loin. Trois limites :

- la clarté moyenne d'une surface ne change pas : une cachette d'aujourd'hui reste une cachette ;
- du sol à 2,1 m, pas de motif contrasté : une silhouette doit s'y découper ;
- un objet et un joueur déguisé passent par la même matière, la même ombre, le même reflet.

**Plateaux** : la même matière sur les pions, les dés et la table, en gardant des couleurs franches. Pas de salissure sur les cases. **Accueil** : images fixes, donc au plus beau.

**À ne pas faire** : changer de moteur ; passer à WebGPU maintenant ; assouplir la CSP ; une texture propre à chaque objet, sauf pour un objet vedette ; pousser le grain au cran bas ;
annoncer des images par seconde sans mesure.

**Budgets** : voir le [volet 1, § 7](ETUDE-3D-MOTEUR.md#7-budgets-fermes).

## 9. Ce qui reste incertain

- **La fluidité sur une vraie puce intégrée.** Deux lectures de texture et une sonde par pixel : c'est peu, mais ce n'est pas mesuré. La page d'essai le dira.
- **L'écart avec les plus belles images.** Notre coin tient de près sur le bois, le cuir et le laiton. Il reste en dessous sur les personnages, et sur la lumière indirecte, qui est
  approchée.
