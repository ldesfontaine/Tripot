# Tripot

Plateforme privée de jeux multijoueur temps réel, sur invitation, **PC uniquement**.
Trois jeux originaux prévus : **Cadastre** (immobilier), **Bout du Mois** (calendrier), **Bâtons Rompus** (baston de bonshommes bâtons).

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
pnpm invite create Bob   # crée un lien d'invitation (affiché une seule fois)
pnpm invite list
pnpm invite revoke <id>  # coupe immédiatement ses sessions
```

Au premier démarrage, s'il n'existe aucune invitation, le serveur en crée une (« hôte ») et
affiche son lien dans la console. Ouvre-le, choisis un pseudo, c'est parti.

En dev : **F2** ouvre le simulateur de réseau (latence, gigue, perte) ; le ping est affiché en haut à droite.

## Configuration

Par variables d'environnement, toutes optionnelles : voir [`.env.example`](.env.example)
(port, hôte, origines autorisées, TLS direct ou derrière un proxy, limites, lag simulé).
Par défaut le serveur n'écoute que sur `127.0.0.1` et refuse d'écouter en clair sur une IP publique.
