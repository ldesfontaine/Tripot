# Origine des contenus

Tout ce qu'on voit et entend dans Tripot est fait pour Tripot, sauf le tracé des côtes, qui vient d'une carte
libre de droits.

| Élément | Origine |
|---|---|
| Plateaux, île, billets, cartes, décors 3D | Modelés en code (`apps/client/src/games/**`). |
| Pions, bâtiments et dés de MonoFlop et Jour de paie | Modelés pour Tripot par des scripts Blender (`art/blender/`), voir [`MODELES.md`](MODELES.md). |
| Tracé des côtes de Nouvelle-Calédonie et de la barrière de corail | [Natural Earth](https://www.naturalearthdata.com/) 1:10m, domaine public. Simplifié et mis en place par `scripts/art/geography.ts` ; relief et couleurs inventés pour le jeu. |
| Textures (bois, natte, eau, toile cirée, papier, enduit) | Calculées en code (`common/three/textures.ts` et scènes). |
| Pictogrammes, logo, icône | Dessinés à la main en tracés vectoriels. |
| Décors, événements et objets de TheStick | Inventés pour Tripot, dessinés en code (`lieux.ts`, `scenes.ts`, `arena-art.ts`, `hazard-art.ts`, `figures.ts`). |
| Personnages, animations, objets et décors de TheHeist (`apps/client/public/models/theheist/*.glb`) | Modelés pour Tripot par nos scripts Blender (`art/blender/`), voir [`MODELES.md`](MODELES.md). Lieux, enseignes et motifs dessinés en code (`apps/client/src/games/theheist/`). |
| Porte, affiches et mur du lobby (`apps/client/public/art/*.webp`) | Rendus de nos propres scènes, par `pnpm art`. |
| Sons et musique | Synthétisés à la volée (`sound.ts`, `theheist/sounds.ts`), aucun fichier. |
| Règles, cases et histoires de MonoFlop | Cases et histoires : le propriétaire du projet et ses amis (projet d'origine). Règles et loyers : ceux du Monopoly, reformulés, sources dans [`etudes/regles-monoflop.md`](etudes/regles-monoflop.md). Les noms de lieux sont de vrais lieux de Nouvelle-Calédonie. |
| Pack de cartes de Jour de paie | Fourni par Lucas, effets et prix ajustés pour les 0.6.0 et 0.6.1. Noms des cases et des types de cartes : ceux du jeu d'époque, sources dans [`JOUR-DE-PAIE.md`](JOUR-DE-PAIE.md). |

Aucune image générée par un modèle d'images, aucun asset téléchargé hors le tracé des côtes.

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
