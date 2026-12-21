# Tripot

Plateforme privée de jeux multijoueur temps réel, sur invitation, **PC uniquement**.
Trois jeux jouables : **MonoFlop** (le jeu immobilier entre potes, plateau 3D), **TheStick**
(baston de stickmen en 2D, temps réel) et **Jour de paie** (le plateau-calendrier, en 3D).

Architecture, protocole, sécurité et jalons : [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Prérequis

Node ≥ 20.11, pnpm 9 (`corepack enable pnpm`).

## Commandes

```sh
pnpm install
pnpm dev          # serveur (8787, watch) + Vite (http://127.0.0.1:5173)
pnpm test         # tests unitaires et d'intégration (Vitest)
pnpm typecheck
pnpm build        # client (apps/client/dist) + serveur (apps/server/dist)
pnpm start        # serveur de prod : sert le client et le WebSocket sur 127.0.0.1:8787
pnpm e2e          # parcours headless à 3 joueurs jusqu'à une faillite (après build)
pnpm playtest     # client de playtest en ligne de commande (agents), voir docs/PLAYTEST.md
pnpm playtest:stick  # bots TheStick et observateur
pnpm e2e:thestick    # parcours headless TheStick à 2 joueurs avec latence simulée
pnpm e2e:jdp         # parcours headless Jour de paie à 3 joueurs
scripts/try-tag.sh [v0.3.0]   # essayer une version taguée dans un dossier à part (port 8790)
pnpm invite host         # nouveau lien d'hôte (l'ancien est révoqué)
pnpm invite create Bob   # crée une invitation personnelle d'hôte (affichée une seule fois)
pnpm invite list
pnpm invite revoke <id>  # coupe immédiatement ses sessions
```

En dev (`pnpm dev`), chaque démarrage affiche dans la console un lien d'hôte neuf qui pointe
sur Vite (port 5173). En prod, le premier démarrage affiche le lien d'hôte ; s'il est perdu,
`pnpm invite host` en génère un nouveau. Ouvre-le, choisis un pseudo, crée un salon : le salon fournit
son propre **lien d'invitation** à envoyer aux autres joueurs (ils arrivent directement dedans).
Les parties en cours survivent à un redémarrage du serveur (`data/state.json`) et reviennent en
pause ; l'hôte peut aussi mettre en pause à tout moment.

Ajouter un jeu : [`docs/ADDING_A_GAME.md`](docs/ADDING_A_GAME.md). Playtests : [`docs/PLAYTEST.md`](docs/PLAYTEST.md).
Administration : bouton « admin » (invitations personnelles), actions journalisées dans `data/audit.log`.

En dev : **F2** ouvre le simulateur de réseau (latence, gigue, perte) ; le ping est affiché en haut à droite.

## Configuration

Par variables d'environnement, toutes optionnelles : voir [`.env.example`](.env.example)
(port, hôte, origines autorisées, TLS direct ou derrière un proxy, limites, lag simulé).
Par défaut le serveur n'écoute que sur `127.0.0.1` et refuse d'écouter en clair sur une IP publique.
