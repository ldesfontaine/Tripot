# Un rendu de bon jeu dans un navigateur : ce que font les autres, ce qu'on prend

Recherche du 23 décembre 2026, avant de refaire la grande salle du casino. Toutes les sources sont ouvertes et ont été lues, sauf mention ; X, fermé sans compte, ne l'a pas été.
**[lu]** dans le code ou l'article, **[mesuré]** chez nous, **[avis]** de moi.

## Ce que font précisément ceux qui travaillent avec Blender piloté par une IA

- **Black Ice** (Opus 5.6, Three.js) [1] : des scripts Python dans Blender font les modèles, réunis par matière au chargement. Trois petites images par lieu
  (bois, métal, givre) portent la clarté, la rugosité et le relief ; la couleur reste dans les sommets. La lueur des fenêtres est calculée une fois par
  sommet. L'image finale fait beaucoup : occlusion, faisceaux, six étages de halo, exposition automatique. Il faut une carte graphique. [lu]
- **Strada** (un autre modèle, WebGL 2) [2] : 24 km de route, des dizaines de scripts Blender, des matières calculées en Python, sans photo. Relief, hauteur et
  rugosité tiennent dans une image. Six crans, une résolution qui s'adapte ; le décor, lui, ne change pas quand la machine peine. [lu]
- **Un portfolio primé** [3] : toute la lumière est cuite dans Cycles. L'auteur a retiré ses images de relief : on ne les voyait plus. Seul le reflet du sol
  reste calculé, à un tiers de la taille. Caméra presque fixe, lumière qui ne s'éteint jamais. [lu]
- **Le point commun** [avis] : la beauté vient de peu de matières très soignées, d'ombres dans les creux et d'une image finale travaillée ; pas du nombre
  d'objets. Une caméra libre coûte trois à neuf fois plus qu'une vue fixe [4].

## Les techniques, comparées

| Technique | Gain visible | Coût à l'image | À télécharger | Difficulté | Chez nous |
|---|---|---|---|---|---|
| **Creux cuits dans Blender** (occlusion) | Très fort : plus rien ne flotte | Nul, un octet par sommet | Quelques dizaines de Ko | Faible | **Pris.** Une ombre de creux ne fait qu'assombrir : juste lampe éteinte |
| **Lumière indirecte cuite** | Très fort | Nul | 3 octets par sommet, ou 30 à 50 Ko par pièce [5] | Forte si les lampes s'éteignent | **Pris en haut seulement**, au-dessus de 2,6 m, et liée à la lampe de la salle |
| **Bandes communes** (trim sheets) | Fort : des arêtes finies partout | Nul | Une image pour toutes les moulures | Moyenne | **Pris** : neuf bandes. Une seule planche a habillé 80 % d'un bar [6] |
| **Détail cuit depuis un modèle fin** | Fort de près, surtout sous une torche | Une lecture | 25 à 830 Ko par matière [mesuré] | Moyenne | **Pris** : capiton, caissons, frises |
| **Couches d'une même texture** | Une matière, un seul dessin | Nul | | Moyenne | **Pris** : douze feuilles, six dessins pour toute la salle |
| **Variation de matière** | Fort : plus d'aplat | Dans l'image, donc nul | Compris | Faible | **Pris** : patine, taches, usure dans chaque feuille |
| **Décalques** | Moyen : ils cassent les blocs [7] | Un dessin, des pixels en double | Une image | Faible | Gardés tels quels : cartes, jetons et verres sont en volume |
| **Reflets par sonde** | Fort sur laiton, marbre, vernis | Deux lectures | 0 | Faite | **Gardée.** Rapportée à la lumière reçue, elle s'éteint avec elle |
| **Brume, poussière dans les faisceaux** | Moyen | Fort sans carte graphique | 0 | Faite | **Gardée** telle quelle |
| **Étalonnage des couleurs** | Fort | Presque nul | 0 | Faible | **Réglé** : la pénombre tirait au violet sur le velours |
| **Instances, niveaux de détail** | Aucun, mais il paie le reste | Gain | Gain | Faible | **Pris** : le détail fin est rangé après le reste, le cran bas s'arrête avant |
| **KTX2** | Aucun | Gain de mémoire : 177 Mo deviennent 44 [5] | **Plus lourd** : 4,5 Mo deviennent 16,8 [5] | | **Non** : il lui faut WebAssembly, que notre CSP refuse. Notre page compresse elle-même ses WebP : même gain, sans le poids |
| **Meshopt** | Aucun | Nul | Gain sur les formes | | **Non**, même raison. Sommets rangés sur 22 octets, puis compressés par le serveur |

## Ce que disent les studios, pour un jeu où l'on se cache

- **Valorant** : l'essentiel du détail au-dessus de la tête des joueurs, pour que les angles restent lisibles [8] ; matières proches en clarté ; aucune
  différence d'information entre les crans [9]. Leur décor lit une seule texture au cran bas [10].
- **Un salon Art déco** [11] : quelques bandes qui partagent un motif, des matières qui changent ; une saleté discrète qui raconte ; laisser des vides.

## Ce qui en découle pour la grande salle

1. **Le faste en haut, le calme en bas.** Lustres, verrière, frises : personne ne s'y tient, on peut les éclairer. En bas, des matières sombres et proches.
2. **Rien de cuit n'éclaire un joueur.** En bas, Blender n'ajoute que des creux : il assombrit, jamais l'inverse. La lumière reste celle des règles.
3. **Rien de mobile n'est cuit.** Un objet qu'on peut copier ne laisse ni ombre ni trace : l'image ne trahit pas un joueur déguisé.
4. **La torche est la vraie lumière du jeu.** Chaque matière se juge sous elle d'abord.

## Sources

1. Black Ice, code et crédits : <https://github.com/flxrnc/black-ice>
2. Strada, code sous licence MIT : <https://github.com/Leonxlnx/Strada>
3. Codrops, portfolio de Brice Deguigne, 25 novembre 2026 : <https://tympanus.net/codrops/2026/11/25/brice-deguigne-3d-portfolio/>
4. MindStudio, coût de démos faites avec Opus : <https://www.mindstudio.ai/blog/claude-opus-5-2-game-demos-cost>
5. Mesures WebP et KTX2 sur deux lieux réels : <https://github.com/shooter-git/all-the-spaces/pull/40>
6. 80.lv, un bar abandonné : <https://80.lv/articles/the-workflow-behind-an-abandoned-bar-modular-environment>
7. 80.lv, Bird Palace : <https://80.lv/articles/bird-palace-scene-breakdown>
8. Riot, *The Art of VALORANT Map Environments* : <https://playvalorant.com/en-us/news/dev/the-art-of-valorant-map-environments/>
9. Riot, *VALORANT Shaders and Gameplay Clarity* : <https://www.riotgames.com/en/news/valorant-shaders-and-gameplay-clarity>
10. Epic, *VALORANT's foundation is Unreal Engine* (extrait lu, pas la page entière) : <https://www.unrealengine.com/tech-blog/valorant-s-foundation-is-unreal-engine>
11. 80.lv, un salon Art déco : <https://80.lv/articles/breakdown-a-bioshock-inspired-eerie-elite-venue-made-with-ue5>

Autres démos recensées, sans détail technique : <https://dsgnbyhl.com/en/blog/ai-built-browser-games/>.
