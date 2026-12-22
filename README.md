# Tripot

Plateforme privée de jeux multijoueur, sur invitation, **sur PC uniquement**. Trois jeux :

- **MonoFlop** : le tour du Caillou, terrain par terrain. Plateau 3D, 2 à 6 joueurs.
- **Jour de paie** : un mois de courrier, d'affaires et de tuiles sur la table de la cuisine. 2 à 6 joueurs.
- **TheStick** : baston de bonshommes bâtons en temps réel. 2 à 4 joueurs.

## En images

### MonoFlop

![Un tour de MonoFlop](docs/showcase/monoflop.gif)

### Jour de paie

![Un tour de Jour de paie](docs/showcase/jour-de-paie.gif)

### TheStick

| La Grande Roue | La Cave |
|---|---|
| ![La Grande Roue](docs/showcase/thestick-roue.gif) | ![La Cave](docs/showcase/thestick-cave.gif) |
| **Le Cirque** | **Les objets** |
| ![Le Cirque](docs/showcase/thestick-cirque.gif) | ![Les objets](docs/showcase/thestick-objets.gif) |

Toutes les captures : [`docs/showcase/`](docs/showcase/README.md).

## Lancer

Node ≥ 20.11 et pnpm 9 (`corepack enable pnpm`).

```sh
pnpm install && pnpm build
pnpm start                    # http://127.0.0.1:8787, le lien du compte d'hôte s'affiche dans la console
scripts/docker-run.sh         # ou en conteneur, sur http://127.0.0.1:8790
scripts/try-tag.sh v0.7.2     # ou une version précise, dans un dossier à part (port 8790)
```

Au premier démarrage, ouvre le lien affiché et crée ton compte d'hôte. Ensuite, invite tes potes depuis
« Administration » : chacun reçoit un lien à usage unique, choisit son pseudo et son mot de passe, et c'est
tout. Le lien d'une salle amène directement à table qui a un compte. Les parties survivent à un redémarrage
du serveur et reviennent en pause ; chacun retrouve la sienne depuis n'importe quel PC.

![La porte](docs/showcase/porte.png)

En console, si besoin :

```sh
pnpm invite host              # mot de passe d'hôte perdu : lien pour en choisir un autre
pnpm invite create Bob        # invitation (--admin pour donner l'administration)
pnpm invite reset Bob         # lien de nouveau mot de passe
pnpm invite list; pnpm invite revoke <id>
```

Tu viens d'une version sans comptes ? Rien à préparer : ouvre Tripot comme d'habitude, il te demande un mot
de passe et tu gardes ta place. Détails dans [`SECURITY.md`](docs/SECURITY.md).

## Développer

```sh
pnpm dev                      # serveur et Vite (http://127.0.0.1:5173)
pnpm typecheck && pnpm test
pnpm e2e:comptes              # la porte : invitation, connexion, coupure, migration
pnpm e2e; pnpm e2e:jdp; pnpm e2e:thestick    # parties complètes dans Chromium, après pnpm build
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

En conteneur derrière un proxy HTTPS : deux réglages, `TRIPOT_PUBLIC_URL` et `TRIPOT_TRUSTED_PROXIES`, voir
[`SECURITY.md`](docs/SECURITY.md#derrière-un-proxy-https).

Configuration : variables d'environnement, toutes optionnelles, décrites dans [`.env.example`](.env.example).
