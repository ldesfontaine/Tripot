# Tripot

Plateforme privée de jeux multijoueur, sur invitation, **sur PC uniquement**. Quatre jeux :

- **MonoFlop** : le tour du Caillou, terrain par terrain. Plateau 3D, 2 à 6 joueurs.
- **Jour de paie** : un mois de courrier, d'affaires et de tuiles sur la table de la cuisine. 2 à 6 joueurs.
- **TheStick** : baston de bonshommes bâtons en temps réel. 2 à 4 joueurs.
- **Les Bernards** : des bernard-l'ermite cambriolent une ville de nuit, cachés dans ce qu'ils volent. Coopératif, 1 à 6 joueurs.

Images et films : [`docs/showcase/`](docs/showcase/README.md).

## Lancer

Node ≥ 20.11 et pnpm 9 (`corepack enable pnpm`).

```sh
pnpm install && pnpm build
pnpm start                    # http://127.0.0.1:8787, le lien d'hôte s'affiche dans la console
scripts/docker-run.sh         # ou en conteneur, sur http://127.0.0.1:8790
scripts/try-tag.sh v0.6.2     # ou une version précise, dans un dossier à part (port 8790)
```

Ouvre le lien d'hôte, choisis un pseudo, ouvre une salle, puis envoie son lien. Les parties
survivent à un redémarrage du serveur et reviennent en pause.

```sh
pnpm invite host              # nouveau lien d'hôte (l'ancien est révoqué)
pnpm invite create Bob        # invitation personnelle (droits d'administration)
pnpm invite list
pnpm invite revoke <id>       # coupe aussitôt ses sessions
```

## Développer

```sh
pnpm dev                      # serveur et Vite (http://127.0.0.1:5173)
pnpm typecheck && pnpm test
pnpm e2e; pnpm e2e:jdp; pnpm e2e:thestick; pnpm e2e:bernards    # parcours dans Chromium, après pnpm build
pnpm soak                     # endurance : trois heures de jeu accélérées
pnpm soak:server              # endurance du serveur, dans Docker et sous limite mémoire
pnpm balance; pnpm balance:jdp               # équilibrage mesuré
pnpm art; pnpm showcase       # affiches du lobby, captures et films
```

En jeu, **F2** affiche les mesures de rendu ; en développement, **F8** simule un mauvais réseau.

| Document | Sujet |
|---|---|
| [`ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Code, protocole, jeux, budgets de rendu |
| [`SECURITY.md`](docs/SECURITY.md) | Ce qui est protégé, et comment c'est vérifié |
| [`ADDING_A_GAME.md`](docs/ADDING_A_GAME.md) | Ajouter un jeu |
| [`PLAYTEST.md`](docs/PLAYTEST.md) | Faire jouer des agents ; rapports dans `docs/playtests/` |
| [`CREDITS.md`](docs/CREDITS.md) | Origine des contenus, licences |

Configuration : variables d'environnement, toutes optionnelles, décrites dans [`.env.example`](.env.example).
