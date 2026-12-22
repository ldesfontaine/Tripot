# Origine des contenus

Tout ce qu'on voit et entend dans Tripot est fait pour Tripot.

| Élément | Origine |
|---|---|
| Plateaux, île, bâtiments, pions, dés, billets, cartes, décors 3D | Modelés en code (`apps/client/src/games/**`), sans fichier 3D. |
| Textures (bois, natte, eau, toile cirée, papier, enduit) | Calculées en code (`common/three/textures.ts` et scènes). |
| Pictogrammes, logo, icône | Dessinés à la main en tracés vectoriels. |
| Décors, événements et objets de TheStick | Inventés pour Tripot, dessinés en code (`arena-art.ts`, `hazard-art.ts`, `figures.ts`). |
| Ville, foule, crabes et objets de Shell Heist | Modelés et peints en code (`apps/client/src/games/bernards/`). L'univers (la Basse-Ville, ses métiers, ses enseignes) est inventé pour Tripot. |
| Affiches et mur du lobby (`apps/client/public/art/*.webp`) | Rendus de nos propres scènes, par `pnpm art`. |
| Sons et musique | Synthétisés à la volée (`sound.ts`, `bernards/sounds.ts`), aucun fichier. |
| Règles, cases et histoires de MonoFlop | Lucas et ses amis (projet d'origine), puis règles propres à Tripot. Les noms de lieux sont de vrais lieux de Nouvelle-Calédonie. |
| Pack de cartes de Jour de paie | Fourni par Lucas, effets et prix ajustés pour les 0.6.0 et 0.6.1. |

Aucune image générée par un modèle d'images, aucun asset téléchargé.

## Logiciels et polices

| Composant | Licence |
|---|---|
| Three.js, PixiJS, zod, ws, Vite, Vitest, esbuild, tsx, gifenc | MIT |
| TypeScript, Playwright | Apache 2.0 |
| Bricolage Grotesque, DM Sans, JetBrains Mono (servies en local, via Fontsource) | SIL Open Font License 1.1 |
