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
| **Feuilles partagées** | Une couche par matière, commune aux lieux qui s'en servent. Quatre valeurs : relief en x et y, rugosité, mélange de deux teintes. | 1,5 Mo à télécharger en 512, 6,3 Mo en 1024 |
| **Couleurs gardées** | La couleur reste dans les sommets ; la feuille la fait varier autour de 1. La direction artistique et la couleur des joueurs ne bougent pas. | rien |
| **Pas de dépliage** | La feuille se lit sur le plan qui regarde la face, en mètres. Aucun modèle à déplier. | deux lectures de texture par pixel |
| **Numéro de matière** | Un octet par sommet, déjà libre dans nos fichiers. 42 modèles réécrits en moins d'une minute. | un octet au téléchargement, quatre en mémoire |
| **Sonde de reflets** | Un cube pris une fois par lieu, ramené à la boîte de la pièce ([Lagarde, 2012](https://seblagarde.wordpress.com/2012/09/29/image-based-lighting-approaches-and-parallax-corrected-cubemap/)) et à la lumière reçue ici ([Lazarov, 2013](https://blog.selfshadow.com/publications/s2013-shading-course/lazarov/s2013_pbs_black_ops_2_notes.pdf)). | 1 Mo, deux lectures |
| **Ombre des meubles** | Un rectangle par objet : contact, et ombre du plateau sous ses deux lampes. | un appel de dessin |
| **Décalques** | Gravures, taches, crasse : ils multiplient ce qu'ils couvrent, sans calcul de lumière. | un appel de dessin |
| **Anti-répétition** | Une tache lente à l'échelle de la pièce : elle nuance la teinte et efface le motif par endroits. | deux bruits calculés par pixel |
| **Anti-scintillement** | Le relief trop fin devient de la rugosité ([Tokuyoshi et Kaplanyan, 2019](https://www.jp.square-enix.com/tech/library/pdf/ImprovedGeometricSpecularAA(slides).pdf)). | calcul seul |

**La lumière reste la règle.** Un reflet est toujours rapporté à la lumière reçue à cet endroit : dans le noir, il s'éteint avec elle. La clarté moyenne d'une vue du casino bouge de moins
de 4 % aux lampes. Matière par matière, l'écart est plus grand, et il se surveille : un métal sombre, privé de sa lumière diffuse, tombait au noir et aurait caché une silhouette. Corrigé.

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
Sans l'extension, la page garde deux canaux nus : le double de mémoire, et une image presque identique (essayé en la retirant).

## 4. Un même noyer, par trois voies

![Le même coffret : noyer calculé en code, noyer fabriqué dans Blender, photo de placage CC0](etude-3d/bois.jpg)

| | Calculé en code | Fabriqué et cuit dans Blender | Photo CC0 |
|---|---|---|---|
| Source | la formule déjà présente dans `textures.ts` | nœuds de Blender, cuits à plat | [Black Walnut Veneer 01](https://polyhaven.com/a/black_walnut_veneer_01), Poly Haven, [CC0](https://polyhaven.com/license) |
| De loin | bien | bien | bien |
| De près | taches floues, pas de fibre | fibre régulière, un peu mécanique | **vraie fibre, vrais pores** |
| Poids en 1024 | 76 Ko une fois enregistré, 0 si la page le calcule | 117 Ko | 771 Ko |
| Fabrication, mesurée ici | 2,7 s | 2,4 s | 2,6 s, téléchargement à part |
| Mise au point | longue pour chaque matière | longue pour chaque matière | courte : choisir, régler la brillance |
| Cohérence | parfaite, tout se ressemble | bonne | bonne, car la photo ne donne que ses variations, pas sa couleur |

**Choix** : la photo CC0 pour ce qui est organique (bois, cuir, étoffe, velours), Blender pour ce qui a une forme (lambris, moulures, gravures), le code pour les motifs et l'usure
(tapis, papier peint, marbre, laiton). Tout passe par le même script, qui n'en garde que quatre valeurs grises.

## 5. Le coin de casino, mesuré ici

| | Actuel, bas | Nouveau, bas | Actuel, haut | Nouveau, haut |
|---|---:|---:|---:|---:|
| Calcul par image, lampes | 0,3 à 0,5 ms | 0,3 à 0,4 ms | 0,5 à 1,1 ms | 0,4 à 0,6 ms |
| Appels de dessin, lampes / torche | 10 / 13 | 14 / 17 | 15 / 18 | 19 / 22 |
| Triangles, lampes / torche | 12 800 / 10 600 | 11 900 / 12 100 | 15 100 / 15 000 | 32 900 / 35 900 |
| Textures en mémoire vidéo | 4,4 Mo | 18,7 Mo | 30,0 Mo | 70,5 Mo |
| Cibles de rendu, en 1280 × 720 | 0 | 0,4 Mo | 44 Mo | 46 Mo |
| À télécharger | 1,0 Mo | 2,6 Mo | 1,0 Mo | 7,3 Mo |
| Images décodées puis compressées | | 1,3 s | | 2,8 à 4,3 s |

- Le coffret vedette compte pour 19 400 des triangles du cran haut.
- Le temps de décodage vient de cette machine chargée. Dans le jeu il se passe dans un ouvrier, pendant qu'on joue déjà.
- Ce coin a un seul personnage. Le vrai casino peut montrer trois torches : c'est lui qu'il faudra mesurer sur les PC du propriétaire, avec F2.

### Le vrai casino

![Le vrai casino, avant et après, à la même place : cran haut, puis cran bas](etude-3d/casino.jpg)

**Les matières seules ne suffisaient pas.** À murs et meubles égaux, elles changeaient l'image de 5 points sur 255 en moyenne : la salle se joue dans la pénombre, et un voile bleu uniforme
les endormait. Trois choses les ont réveillées :

1. **Une pénombre qui a une direction** : clair de lune par la verrière, veilleuses au ras du sol, alcôves plus sombres (`light/night.ts`).
2. **Une torche qui montre la matière** : cœur chaud, bord roux, couronne très faible. Avant, elle brûlait tout en blanc.
3. **Des formes** : cloisons capitonnées, cadres et moulures (Gemini Neon).

Un agent neuf a comparé trois vues sans savoir laquelle était la nouvelle : il l'a choisie trois fois, et l'a notée de 6 à 7 sur 10 à côté du coin d'essai.

| Pire image, `pnpm budget` | Dessins (plafond) | Triangles (plafond) | Calcul (plafond) |
|---|---:|---:|---:|
| Casino, cran haut | 90 (130) | 212 600 (280 000) | 2,5 ms (6) |
| Casino, cran moyen | 85 (130) | 205 600 (280 000) | 2,4 ms (6) |
| Casino, cran bas | 60 (100) | 141 200 (200 000) | 1,9 ms (6) |

L'écran dit toujours la même chose que les règles : 0,06 % de décisions différentes sur 16 384 points, murs seuls.

### La rue et le métro

![La rue et le métro, avant et après, aux mêmes places](etude-3d/rue-metro.jpg)

Même recette, autres matières : pavé, brique, enduit et trottoir de pierre dehors ; béton, faïence et ballast sous terre ; de l'eau par endroits. Chaque lieu garde ses teintes et son contraste.
Un agent neuf a préféré le nouveau rendu quatre fois sur quatre (net, net, net, hésitant), noté 5,5 à 6,5 sur 10. Sa critique la plus utile : au métro, les flaques passaient pour des endroits
éclairés. Elles ont été assombries ensuite ; il n'a pas rejugé.

L'écran suit toujours les règles : 0,12 % de décisions différentes dans la rue, 0,10 % au métro.

### Feuilles partagées, ou textures propres à un objet ?

L'atelier prépare une roulette vedette, avec ses neuf images à elle. Elles ne sont pas encore cuites : la qualité de près n'a donc **pas** pu être comparée. Les tailles prévues, elles, se calculent.

| | Feuilles partagées | Roulette vedette |
|---|---:|---:|
| Mémoire vidéo, gros PC | 30,8 Mo pour tous les lieux | 113 Mo pour un objet |
| Mémoire vidéo, portable | 7,7 Mo | 28 Mo |
| Ce qu'on peut y mettre | grain, usure générale | chiffres peints, rayures et poussière à leur place |
| Travail par objet | aucun dépliage, moins d'une minute | modèle détaillé, dépliage, plusieurs cuissons |

**Règle proposée** : les feuilles partagées partout ; des textures propres pour un ou deux objets qu'on regarde de près, compressées comme nos feuilles, sinon elles dépassent à elles seules le
plafond de 96 Mo.

**Page d'essai** : `tsx scripts/etude/page.ts` donne un seul fichier HTML, à ouvrir d'un double clic. Un bouton mesure tout en trois minutes et le relevé se copie.

### Le lointain

Travail de Gemini Neon, détaillé dans `LOINTAIN-RUE.md` (branche `tripot-decors`) ; chiffres relevés par lui, dans la rue de nuit.

| | Avant | Nouveau, cran bas | Nouveau, cran haut |
|---|---:|---:|---:|
| Dessins pour le lointain | | 2 | 6 |
| Triangles, scène entière | 140 400 | 121 800 | 128 300 |
| À télécharger | 0 | 35 Ko | 155 Ko |

La triche : une ville entière cuite dans Blender sur des plans courbes, de vrais immeubles devant, et derrière les fenêtres de fausses pièces calculées sans texture.
**L'image gagne et les triangles baissent.** C'est la règle à retenir : ce qu'on n'atteint jamais se cuit à plat, ce qu'on touche garde matière et relief.

## 6. Le mouvement

![Départ, course, quart de tour, arrêt : avant en haut, après en bas](etude-3d/geste-virage.jpg)

![Un tir et son recul : avant en haut, après en bas](etude-3d/geste-tir.jpg)

Quatre règles, ajoutées par-dessus nos animations sans en refaire une seule (`art/etude/mouvement.ts`) :

1. **Le poids** : le corps penche où il pousse, et s'abaisse quand il freine.
2. **Les appuis** : un pied posé reste où il s'est posé ; la jambe suit par le calcul.
3. **Le regard** : la tête tourne avant le buste.
4. **Le recul** : l'épaule, puis le buste, puis la tête, chacun à son rythme.

| Glissement de la cheville pendant un appui, mesuré ici | Avant | Après |
|---|---:|---:|
| Course droite | 10,2 cm | 5,8 cm |
| Départ | 7,7 cm | 3,0 cm |
| Virage à 90°, au pire | 23,7 cm | 6,5 cm |
| Arrêt, au pire | 24,0 cm | 12,0 cm |
| Marche | 13,2 cm | 0,9 cm |

Une part est normale : la cheville avance quand le talon se lève. **Coût : 0,12 ms par personnage et par image.** Pas d'anticipation avant un tir : il doit partir au clic.

**Une vraie capture ?** [100STYLE](https://zenodo.org/records/8127870) (Ian Mason, CC BY 4.0) se reporte bien sur notre squelette (`scripts/etude/capture.ts`). Mais sur les six courses
essayées, la plus rapide va à 2,4 m/s, et la nôtre à 5,6. Elle peut servir pour la marche et le trot, pas pour le sprint.

**La vraie cause de la course « jouet » : la cadence.** Nous faisons des petits pas trop vite. Comparé à neuf coureurs mesurés sur piste
([Dorn, Schache et Pandy, 2012](https://journals.biologists.com/jeb/article/215/11/1944/10883/Muscular-strategy-shift-in-human-running), tableau 2 ; leurs foulées ramenées au pas) :

| | Pas par seconde | Longueur d'un pas | Pied au sol |
|---|---:|---:|---:|
| Coureurs, 5,0 m/s | 2,9 | 1,71 m | 188 ms |
| Coureurs, 7,0 m/s | 3,5 | 2,00 m | 145 ms |
| Coureurs, 8,9 m/s | 4,4 | 2,05 m | 118 ms |
| **Notre course, 5,6 m/s** | **4,0** | **1,40 m** | **125 ms** |

Un vrai coureur à notre vitesse serait vers 3,1 pas par seconde. Nos personnages ont les jambes plus courtes : viser 3,4 à 3,5. Pour l'atelier : cycle `run` de 0,50 à
0,58 s, appui de 0,25 à 0,27 du cycle, puis reposer bras et genoux sur ce rythme plus lent. La vitesse du jeu ne change pas.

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
| Fluidité **annoncée** | 28 à 30 images/s, portable Apple, écran Retina | visée : 14 ms sur **RTX 5090** | trop lourd pour le téléphone du propriétaire |
| Attente | 3,7 à 4,6 s | moins de 15 s visées | moins de 20 s |

Ce que nous en retenons :

1. **Les matières calculées plafonnent.** L'auteur de Claude of Duty l'écrit lui-même : ses surfaces « se lisent comme du bruit calculé, pas comme une réalité photographiée ».
   La plus belle des trois démos emploie des photos.
2. **Ce qui change l'image et tient sur une puce intégrée** : matières, éclat des lampes, sonde, ombre de contact, étalonnage. Nous l'avons.
3. **Ce qui change l'image et demande une vraie carte** : reflets dans l'image, anticrénelage temporel, ombres douces partout, faisceaux fins. À garder pour un cran « film ».
4. **Compiler d'avance.** Claude of Duty se figeait jusqu'à 1,2 s en pleine partie : un programme compilé à la première apparition. Chez nous aussi, tout doit être compilé avant de jouer, sonde comprise.
5. **La méthode.** Trois passes de six agents, un dossier chacun, ont rapporté 0,46 point sur 10 ; une passe d'un seul agent sur la lumière et les tons, 1 point. Chez nous : un seul
   responsable pour lumière, matières et image finale.

## 8. Décision

**Ordre des travaux, du meilleur rapport effet sur coût au moins bon.**

| | Travail | Effet | Coût à l'image | Risque |
|---:|---|---|---|---|
| 1 | Matière commune et feuilles, casino puis rue et métro | très fort | deux lectures par pixel | puce intégrée, à confirmer sur les PC du propriétaire |
| 2 | Ombre sous les meubles | fort | un dessin | faible |
| 3 | Sonde de reflets | fort sur laiton, marbre, vernis | deux lectures | une sonde par grande pièce, pas plus |
| 4 | Poids des mouvements | fort | 0,1 ms par personnage | rester sous le rythme des tirs |
| 5 | Lumière de la pénombre : direction, veilleuses, torche | très fort | trois lectures par pixel | ne jamais faire croire qu'on est vu |
| 6 | Moulures : plinthe, cimaise, corniche | moyen | quelques milliers de triangles | aucun effet sur les collisions |
| 7 | Personnages remodelés : tête, mains, plis | fort de près | mêmes triangles | silhouettes à garder distinctes |
| 8 | Décalques | moyen | un dessin | ne pas salir les zones de lecture |
| 9 | Cran « film » : reflets dans l'image, anticrénelage temporel | moyen | fort | gros PC seulement |

**Jusqu'où pousser le réalisme.** Le décor peut aller loin. Trois limites :

- la clarté moyenne d'une surface ne change pas : une cachette d'aujourd'hui reste une cachette ;
- du sol à 2,1 m, pas de motif contrasté : une silhouette doit s'y découper ;
- un objet et un joueur déguisé passent par la même matière, la même ombre, le même reflet.

**Plateaux** : la même matière sur les pions, les dés et la table, en gardant des couleurs franches. Pas de salissure sur les cases. **Accueil** : images fixes, donc au plus beau.

**À ne pas faire** : changer de moteur ; passer à WebGPU maintenant ; assouplir la CSP ; une texture propre à chaque objet, sauf pour un objet vedette ; pousser le grain au cran bas ;
annoncer des images par seconde sans mesure.

**Budgets** : voir le [volet 1, § 7](ETUDE-3D-MOTEUR.md#7-budgets-fermes).

## 9. Ce qui reste incertain

- **La fluidité sur une vraie puce intégrée.** Quatre lectures de texture et deux bruits calculés de plus par pixel : c'est peu, mais ce n'est pas mesuré. La page d'essai le dira.
- **L'écart avec les plus belles images.** Notre coin tient de près sur le bois, le cuir et le laiton. Il reste en dessous sur les personnages, et sur la lumière indirecte, qui est
  approchée.
