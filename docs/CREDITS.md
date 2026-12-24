# Origine des contenus

Tout ce qu'on voit et entend dans Tripot est fait pour Tripot, à partir de quelques données libres de droits : le tracé des
côtes, des photos de matières et un corps humain de base.

| Élément | Origine |
|---|---|
| Plateaux, île, billets, cartes, décors 3D | Modelés en code (`apps/client/src/games/**`). |
| Pions, bâtiments et dés de MonoFlop et Jour de paie | Modelés pour Tripot par des scripts Blender (`art/blender/`), voir [`MODELES.md`](MODELES.md). |
| Tracé des côtes de Nouvelle-Calédonie et de la barrière de corail | [Natural Earth](https://www.naturalearthdata.com/) 1:10m, domaine public. Simplifié et mis en place par `scripts/art/geography.ts` ; relief et couleurs inventés pour le jeu. |
| Textures (bois, natte, eau, toile cirée, papier, enduit) | Calculées en code (`common/three/textures.ts` et scènes). |
| Pictogrammes, logo, icône | Dessinés à la main en tracés vectoriels. |
| Décors, événements et objets de TheStick | Inventés pour Tripot, dessinés en code (`flat.ts`, `figures.ts`, `body.ts`, `things.ts`). |
| Personnages, animations, objets et décors de TheHeist (`apps/client/public/models/theheist/*.glb`) | Modelés pour Tripot par nos scripts Blender (`art/blender/`), voir [`MODELES.md`](MODELES.md). Lieux, enseignes et motifs dessinés en code (`apps/client/src/games/theheist/`). |
| Gestes de TheHeist : attente, marche, trot, course, accroupi, saut, chute, réception, glissade, coup de matraque, tomber en arrière et se relever | Adaptés de [Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) 1 et 2 de Quaternius, version Standard, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (licence lue dans l'archive le 23 décembre 2026). Foulées refaites à nos vitesses et dans huit directions par `scripts/art/mouvements.ts`. Les autres gestes sont de nous. |
| Corps, visages et peau des personnages réalistes de TheHeist | Morphologies inventées à partir des données [MakeHuman / MPFB2](https://github.com/makehumancommunity/mpfb2), CC0 1.0. Vêtements, cuirs et cheveux par nos scripts. Détail : [`perso/SOURCES.md`](../art/blender/perso/SOURCES.md). |
| Matières des objets vedettes (table de roulette) | Cuites à partir de photos [Poly Haven](https://polyhaven.com/license), CC0 : Rosewood Veneer 1 et Smoked Walnut Veneer (Jenelle van Heerden), Leather Red 02 (Rob Tuytel), Caban (colormass, Rico Cilliers) ; chiffres peints d'après Abril Fatface (TypeTogether, OFL 1.1). Détail : [`vedette/SOURCES.md`](../art/blender/vedette/SOURCES.md). |
| Grande salle du casino de TheHeist (`apps/client/public/models/salle/`, `apps/client/src/games/common/matter/salle/`) | Formes et dessins par nos scripts (`art/blender/salle/`). Grain des matières tiré d'images CC0 : [Poly Haven](https://polyhaven.com/license) (Black Walnut Veneer 01 et 02, Rosewood Veneer 1, de Jenelle van Heerden ; Velour Velvet, de colormass et Rico Cilliers ; Dirty Carpet, de Rohit Seervi ; Leather Red 02, de Rob Tuytel) et [ambientCG](https://docs.ambientcg.com/license/) (Marble 012 et 016). Détail : [`salle/SOURCES.md`](../art/blender/salle/SOURCES.md). |
| Dehors des trois lieux de TheHeist (`apps/client/public/models/dehors/`) | Formes et dessins par nos scripts (`art/blender/dehors/`), avec les matières de la grande salle (voir la ligne précédente). |
| Rue de TheHeist (`apps/client/public/models/rue/`, `apps/client/src/games/common/matter/rue/`) | Formes et dessins par nos scripts (`art/blender/rue/`). Grain du chêne et des planches tiré d'une image CC0 : [Poly Haven](https://polyhaven.com/license) (Black Walnut Veneer 01, de Jenelle van Heerden). |
| Métro de TheHeist (`apps/client/public/models/metro/`, `apps/client/src/games/common/matter/metro/`) | Formes, affiches et dessins par nos scripts (`art/blender/metro/`). Grain des lattes tiré d'une image CC0 : [Poly Haven](https://polyhaven.com/license) (Black Walnut Veneer 01, de Jenelle van Heerden). |
| Porte, affiches et mur du lobby (`apps/client/public/art/*.webp`) | Rendus de nos propres scènes, par `pnpm art`. |
| Sons et musique | Synthétisés à la volée (`sound.ts`, `theheist/sounds.ts`), aucun fichier. |
| Règles, cases et histoires de MonoFlop | Cases et histoires : l'auteur et ses amis (projet d'origine). Règles et loyers : ceux du Monopoly, reformulés, sources dans [`etudes/regles-monoflop.md`](etudes/regles-monoflop.md). Les noms de lieux sont de vrais lieux de Nouvelle-Calédonie. |
| Pack de cartes de Jour de paie | Fourni par l'auteur, effets et prix ajustés pour les 0.6.0 et 0.6.1. Noms des cases et des types de cartes : ceux du jeu d'époque, sources dans [`JOUR-DE-PAIE.md`](JOUR-DE-PAIE.md). |
| Matières de TheHeist : noyer, cuir, velours, étoffe, fil du tapis, pavé, brique, enduit, béton | Tirées de photos de [Poly Haven](https://polyhaven.com), [CC0](https://polyhaven.com/license) : [Black Walnut Veneer 01](https://polyhaven.com/a/black_walnut_veneer_01) et [02](https://polyhaven.com/a/black_walnut_veneer_02) (Jenelle van Heerden), [Leather White](https://polyhaven.com/a/leather_white) (Rob Tuytel), [Denim Fabric 04](https://polyhaven.com/a/denim_fabric_04), [Velour Velvet](https://polyhaven.com/a/velour_velvet) (colormass, Rico Cilliers), [Dirty Carpet](https://polyhaven.com/a/dirty_carpet) (Rohit Seervi) ; pavé, brique, enduit et béton : [Cobblestone Floor 08](https://polyhaven.com/a/cobblestone_floor_08), [Red Brick 03](https://polyhaven.com/a/red_brick_03) (Rob Tuytel), [Beige Wall 001](https://polyhaven.com/a/beige_wall_001) (Dimitrios Savva, Rico Cilliers), [Concrete Wall 008](https://polyhaven.com/a/concrete_wall_008) (Charlotte Baglioni, Dario Barresi). Le jeu n'en garde que le relief, la rugosité et les variations de clarté. |

Aucune image générée par un modèle d'images. Rien d'autre n'est téléchargé, et rien n'est sous licence non commerciale.

## Logiciels et polices

| Composant | Licence |
|---|---|
| Three.js, PixiJS, zod, ws, Vite, Vitest, esbuild, tsx, gifenc | MIT |
| TypeScript, Playwright | Apache 2.0 |
| Bricolage Grotesque, DM Sans, JetBrains Mono (servies en local, via Fontsource) | SIL Open Font License 1.1 |

## Données

La liste des mots de passe refusés (`apps/server/src/accounts/common-passwords.json`) est tirée de deux listes
publiques, filtrées et fondues en une : [SecLists](https://github.com/danielmiessler/SecLists) (liste des
100 000 plus courants du NCSC, licence MIT, © Daniel Miessler) et
[Richelieu](https://github.com/tarraschk/richelieu) (20 000 plus courants en France, licence CC BY 4.0).
