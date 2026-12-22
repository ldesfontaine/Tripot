# Jeu surprise : rapport de la bêta 2

Concept et choix : [`CONCEPT.md`](CONCEPT.md).

**Prêt à essayer : tag `v0.8.0-beta.2`**, réuni avec la v0.7.3 (comptes, connexion, nouveau MonoFlop). Sur la branche `beta`, jamais sur `main`.

**Shell Heist** : casse nocturne coopératif, seul ou jusqu'à six. L'objet volé sert à la fois de cachette, d'outil et de
butin, et il ralentit celui qui le porte. Trois nuits, 32 objets, 10 améliorations, environ 16 minutes.

| | |
|---|---|
| ![](captures/lobby.png) | ![](captures/debut.png) |
| ![](captures/place.png) | ![](captures/cran-bas.png) |

En bas : la même scène au cran haut, puis au cran bas pour laptop.
En mouvement : les trois GIF du [README](../../README.md), refaits par `scripts/bernards/gif.ts`.

## Essayer

```sh
scripts/try-tag.sh v0.8.0-beta.2     # copie à part, http://127.0.0.1:8790, le lien pour créer son compte s'affiche
```

Partie courte : 2 nuits de 60 s dans les réglages de la salle. Joueur loin : `TRIPOT_LAG_MS=75
TRIPOT_JITTER_MS=15 TRIPOT_LOSS=0.02` devant la commande (300 ms affichés).

## Ce qui change depuis la bêta 1

- **Comptes** : le jeu n'a rien eu à changer. Vérifié par la vraie page (`pnpm e2e:bernards comptes`) : depuis un autre
  navigateur, on retrouve son crabe et l'objet porté ; un compte ne prend qu'une place ; « Jouer ici » rend la partie ;
  le lien de salle en pleine partie est refusé avec une explication ; un administrateur observe ; un joueur expulsé sort
  tout de suite et ne revient pas, la nuit continue.
- **Qualité automatique** : le régulateur de la v0.7.3 remplace celui du jeu. Le cran bas n'allégeait presque rien ; il
  vise maintenant un laptop : pixels plafonnés, sol sec, pas de post-traitement, ombres des corps et des objets seulement.
- **Repos** : en pause, en fin de partie ou entre deux nuits, le jeu ralentit puis cesse de dessiner.
- **Début de partie** : une consigne à la fois. D'abord l'objectif, le temps et « Vole un objet ». Le niveau, la cible,
  l'ombre, l'alerte et chaque touche apparaissent quand ils servent. Jamais deux flèches de guidage en même temps.
- **Affiche** recadrée : le cartouche du lobby cachait les pattes sous le distributeur.
- **État « Caché »** écrit à l'écran, objet trop lourd avec le niveau qu'il faut, flèche qui contourne les gros objets.

## Vérifié sur cette version

| Quoi | Résultat |
|---|---|
| `vitest`, `typecheck` | 441 tests, types sans erreur |
| Parcours dans Chromium | Les quatre jeux, `comptes`, `interface`, `qualite`, `relance` et `proxy` (image Docker derrière un vrai proxy HTTPS) passent |
| Autres jeux | Aucun fichier modifié depuis la v0.7.3, hors un commentaire de l'accueil |
| Lobby à quatre affiches | Rien ne déborde ni ne se croise à 1920, 1366 et 1280 px de large |
| Endurance | Page : 24 parties des quatre jeux, 20 min, sans recharger, stable. Serveur dans son conteneur limité à 160 Mo : 38 parties sur cinq tables, dont une de ce jeu, 59 Mo à la fin |
| Sons | Aucun ne sature, aucun ne dépasse les autres jeux de plus de 2 dB |

### Charge par cran (6 joueurs, 1080p)

| Cran | Calcul par image | Appels de dessin | Triangles |
|---|---:|---:|---:|
| Haute | 1,4 ms | 134 | 278 237 |
| Moyenne | 1,3 ms | 142 | 276 579 |
| Basse (laptop) | 1,1 ms | 78 | 187 832 |

Avant : 254 216 triangles et 131 appels au cran bas. Le gain principal, moins de pixels et un sol plus simple, ne se
mesure que sur une vraie carte graphique.

### Latence (gigue ± 20 ms, perte 2 %)

| Aller-retour | Réaction à mes touches | Correction médiane | Écarts > 30 cm | Prises injustes à l'écran |
|---|---:|---:|---:|---:|
| 0 ms | même tick | 0,2 cm | 0 % | 0 sur 21 |
| 150 ms | même tick | 0,2 cm | 0 % | 0 sur 18 |
| 300 ms | même tick | 0,1 cm | 0,2 % | 0 sur 22 |
| 400 ms | même tick | 0,1 cm | 0,2 % | 0 sur 14 |

## Agents joueurs : cycles 7 et 8

Cinq agents Sonnet 5.6 neufs, sans explication, dans un vrai navigateur au ralenti : un seul, deux paires dont un joueur à
300 ms.

- **Corrections du sixième cycle, rejouées** : aide à la planque, alerte, étiquettes et messages confirmés. L'amélioration
  Receleur n'a jamais été proposée : son partage entre porteurs n'est couvert que par un test.
- **Cycle 7** : seul, 2 nuits sur 2, début jugé clair. La paire n'a réussi qu'une nuit sur 3 et a trouvé deux vrais défauts :
  une cible impossible à soulever, et un objectif « plus bas » qui montait.
- **Cycle 8**, après correction : 2 nuits sur 2, cible portée à deux, « Caché » compris, aucun mur au bout de la flèche.
- Aucun défaut bloquant. Les derniers textes (capture, évasion, fin de nuit à deux) ne sont pas rejoués.

## Ce qui reste faible

- **Aucun retour humain intégré** : l'avis de Lucas sur la bêta 1 n'est pas arrivé ici.
- **Images par seconde non mesurées** : pas de carte graphique ici. À lire avec F2, surtout sur un laptop.
- **Sons jamais entendus**, seulement mesurés.
- **Nuits courtes** : sous 150 s, les trajets prennent trop de place et des débutants manquent l'objectif. Garder 300 s.
- **Message de bienvenue** du Tripot : dans un navigateur neuf, il s'ouvre par-dessus la partie qu'on reprend. C'est la
  plateforme, je n'y ai pas touché.
- **Serveur redémarré** : la partie est perdue, comme pour TheStick. Recharger la page ou changer de navigateur, non.

## Changements dans les parties communes

| Fichier | Pourquoi |
|---|---|
| `packages/shared/src/games/registry.ts`, `titles.ts`, `index.ts`, `package.json` (export `./bernards`) | Enregistrer le jeu |
| `apps/client/src/games/registry.ts` | Enregistrer l'écran |
| `apps/client/src/sound.ts` | `tone` et `noise` exportés, rien d'autre |
| `apps/client/src/styles/platform.css`, `art/den.ts`, `public/art/den.webp` | Quatre affiches et quatre lampes au lieu de trois |
| `apps/client/src/ui/home.ts` | Un commentaire |
| `apps/client/src/art/main.ts`, `scripts/art/render.ts` | Affiche du jeu ; une scène ne se joue que si on la demande |
| `scripts/lib/bot-client.ts`, `lag-proxy.ts` (nouveau), `harness.mjs` (option `via`), `scripts/soak/` (`run`, `server`, `verdict`), `scripts/budget.ts` | Robots, joueur loin, quatrième jeu dans les bancs ; le verdict attend 16 parties avec quatre jeux |
| Les quatre `package.json` | Version 0.8.0-beta.2, `e2e:bernards` |
| `README.md`, `docs/ARCHITECTURE.md`, `CREDITS.md`, `PLAYTEST.md` | Documentation |
