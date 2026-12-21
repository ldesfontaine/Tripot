# Tripot — Architecture

Plateforme privée de jeux multijoueur temps réel, sur invitation, jouée sur PC par des joueurs
répartis dans le monde (RTT 150-300 ms, gigue, pertes). Version 0.1.0 = socle (phase 1).

## 1. Les jeux (noms et contenus 100 % originaux)

| Id | Nom | Genre (mécanique reprise) | Type |
|---|---|---|---|
| `cadastre` | **Cadastre** | Trading de propriétés sur plateau circulaire : achat de parcelles, loyers, quartiers (groupes), construction, hypothèques, enchères, échanges, « fourrière » (prison), cartes « Arrêté municipal » / « Rumeur ». | Plateau, tour par tour |
| `bout-du-mois` | **Bout du Mois** | Plateau calendrier d'un mois : paie en fin de mois, factures, courrier, événements, achats/revente, paris, tirage du dimanche. | Plateau, tour par tour |
| `batons-rompus` | **Bâtons Rompus** | Brawler de bonshommes bâtons, ragdoll légère, coups, projections, bonus aléatoires. | Temps réel |

Aucun nom, texte de carte, nom de case, logo ou charte d'un jeu commercial. Monnaie fictive : `¤`.
Noms de cases/cartes à écrire dans les jalons concernés, avec une relecture IP dédiée.

## 2. Stack

| Brique | Choix | Pourquoi |
|---|---|---|
| Monorepo | **pnpm workspaces** (`packages/shared`, `apps/server`, `apps/client`) | Types et protocole partagés à la source, une seule install. |
| Langage | **TypeScript strict** (`noUncheckedIndexedAccess`) | Mêmes types client/serveur, refactors sûrs. |
| Serveur | **Node 20 + `ws`** | `ws` est pur JS, éprouvé, sur npm. `uWebSockets.js` est plus rapide mais distribué hors npm (binaire GitHub) : chaîne d'approvisionnement moins sûre, et le gain est inutile pour quelques dizaines de joueurs. L'API socket est isolée dans `server.ts` si on doit changer. |
| Validation | **zod 4**, schémas stricts | Toute clé inconnue rejetée, bornes numériques, un seul endroit pour les règles d'entrée. |
| Client | **Vite + PixiJS 8 (WebGL)** | Rendu 2D GPU, batching, 60 fps facile ; Vite pour le dev rapide. UI lobby en DOM natif (pas de framework : moins de dépendances, aucune `innerHTML`). |
| Tests | **Vitest** | Rapide, ESM/TS natif. |
| Build serveur | **esbuild** (bundle unique) | Démarrage instantané, `node apps/server/dist/index.js`. |

Pas de base de données en phase 1 : salons en mémoire, invitations dans `data/invites.json` (hachées).

## 3. Arborescence

```
packages/shared/src/
  protocol.ts   schémas zod des messages client, types des messages serveur, codes d'erreur
  games.ts      catalogue des jeux, schémas des paramètres de partie + descripteurs d'UI
  binary.ts     codec binaire (ByteWriter/Reader, varuint, quantification) + paquet d'input
  lag.ts        simulateur de réseau dégradé (latence, gigue, perte → retransmission)
  names.ts      pseudo et code de salon
apps/server/src/
  server.ts     HTTP(S) + upgrade WebSocket, auth, rate-limit, heartbeat, diffusion
  lobby.ts      logique pure sessions/salons (idempotence, grâce de reconnexion)
  invites.ts    invitations (SHA-256), rechargement à chaud ; invite-cli.ts pour les gérer
  http.ts       fichiers statiques sûrs + en-têtes de sécurité (CSP…)
  config.ts     configuration par variables d'environnement (voir .env.example)
apps/client/src/
  net/client.ts reconnexion, outbox fiable, ping/gigue, lag simulé
  ui/app.ts     écrans (invitation, pseudo, accueil, salon, partie) ; ui/devlag.ts (F2)
  demo/scene.ts scène PixiJS de démonstration
```

## 4. Protocole réseau

Un seul WebSocket par onglet (`/ws`), deux canaux :

- **Contrôle** (lobby, jeux de plateau) : JSON texte, validé par zod. Peu de messages, lisibles, faciles à déboguer.
- **Temps réel** (Bâtons Rompus, jalon 3) : trames **binaires** (`binary.ts`), quantifiées, delta. Le canal de contrôle refuse aujourd'hui toute trame binaire.

### Messages (v1, `PROTOCOL_VERSION = 1`)

Client → serveur :

| `t` | Champs | Rôle |
|---|---|---|
| `hello` | `v`, `invite`, `name`, `resume?` | Authentification (1er message obligatoire, < 5 s). |
| `ping` | `n` | Mesure du RTT. |
| `room.create` | `id`, `game` | Créer un salon (le créateur est hôte). |
| `room.join` | `id`, `code` | Rejoindre par code. |
| `room.leave` / `room.ready` / `room.game` / `room.settings` / `room.start` / `room.end` | `id`, … | Gestion du salon (hôte pour jeu, réglages, lancement). |

Serveur → client : `welcome` (playerId, jeton de reprise, `lastAck`), `ack {id, ok, code?}`,
`room` (état complet du salon, avec `rev` monotone), `pong`, `error`, `bye` + code de fermeture 4001-4007.

### Fiabilité « aucune action perdue »

1. Chaque action porte un `id` croissant par session. Le client la garde dans une **outbox** jusqu'à son `ack`.
2. Le serveur traite dans l'ordre et mémorise `lastActionId` + les 64 derniers résultats : un `id` déjà vu est **ré-acquitté à l'identique, jamais rejoué** (idempotence).
3. À la reconnexion, `hello{resume}` → `welcome{lastAck}` : le client purge l'outbox jusqu'à `lastAck` et renvoie le reste.
4. Une session déconnectée garde sa place **120 s** (le salon affiche « reconnexion… »). Au-delà, elle est libérée et l'hôte transmis.
5. Reconnexion avec backoff exponentiel + aléa (250 ms → 5 s).

Les états de plateau sont envoyés **complets** (petits, quelques Ko) avec une révision : le client
ignore un état plus ancien que celui affiché. Pas de delta côté plateau : plus simple et robuste.

## 5. Modèle d'état

- **Serveur seul source de vérité.** Le client envoie des *intentions* (`room.ready`, plus tard `cadastre.buy`…), jamais des résultats.
- Hasard (dés, cartes, bonus) tiré côté serveur avec `crypto` ; les tirages ne sont révélés qu'au moment où ils deviennent publics.
- Chaque jeu = une **machine à états pure** `(state, action, rng) → state' + events` dans `packages/shared` ou `apps/server/games/<jeu>`, testable sans réseau. Le serveur ne diffuse que la vue autorisée par joueur (ex. cartes en main).
- **UI optimiste** : le client affiche immédiatement l'effet attendu de ses actions en attente (déjà en place pour « prêt », le choix du jeu et les réglages), puis se cale sur l'état serveur. Les animations (dés qui roulent ~600 ms, pion qui avance case par case) couvrent l'aller-retour de 150-300 ms : l'action est envoyée au clic, le résultat arrive pendant l'animation.

## 6. Netcode temps réel (Bâtons Rompus, jalon 3)

Cible : jouable et juste à 300 ms de RTT avec 2 % de perte.

- **Simulation serveur à 60 Hz** (pas fixe, déterministe à graine près), **snapshots à 20-30 Hz**.
- **Inputs** client à 60 Hz, ~9 octets (`encodeStickInput` : seq u16, tick varuint, boutons en bits, visée sur 16 bits). Chaque paquet répète les 3-4 derniers inputs non acquittés : une perte ne coûte pas d'input.
- **Snapshots delta binaires** : delta par rapport au dernier snapshot acquitté par ce client, positions quantifiées (1/16 px sur i16/varint), états en bits. Objectif < 200 o/snapshot pour 8 joueurs.
- **Prédiction client + réconciliation** : le joueur local est simulé immédiatement ; à chaque snapshot on repart de l'état serveur au dernier input acquitté et on rejoue les inputs en attente. Correction lissée (pas de téléportation sous 30 px).
- **Interpolation des autres joueurs** : rendu dans le passé avec un tampon adaptatif (≈ 2 snapshots + 2 × gigue mesurée), extrapolation bornée à 100 ms en cas de trou.
- **Lag compensation (rewind des hitboxes)** : le serveur garde 300 ms d'historique des hitboxes ; une frappe est validée contre les positions que l'attaquant *voyait* (tick d'input − délai d'interpolation), plafonnée à 250 ms pour ne pas punir les autres.
- **Rollback (GGPO) évalué, non retenu** : il exige une simulation physique strictement déterministe sur tous les clients (flottants, ragdoll), coûte cher en CPU (re-simuler N frames à chaque input tardif) et devient visuellement chaotique au-delà de ~150 ms. Notre modèle serveur-autoritaire + rewind gère mieux 8 joueurs à 300 ms et garde l'anti-triche simple. À réévaluer seulement pour un mode 1v1 compétitif.
- **Transport** : WebSocket (TCP) en jalon 3. Une perte = blocage en tête de file (~1 RTO). Si les mesures le justifient : **WebTransport datagrams** (UDP, non ordonnés) pour les snapshots, sans changer le codec.

## 7. Sécurité

| Menace | Mesure (en place) |
|---|---|
| Accès non invité | Invitation = jeton 256 bits CSPRNG, transmis dans le fragment d'URL (`#invite=`, jamais envoyé au serveur HTTP ni dans un Referer), stocké en `localStorage`, envoyé dans `hello`. Serveur : SHA-256 seulement, comparaison à temps constant. Révocation à chaud (`pnpm invite revoke <id>`) qui coupe les sessions actives. |
| Brute-force | 10 échecs d'auth / 10 min / IP → refus dès l'upgrade (429). |
| Vol de session | Jeton de reprise distinct, lié à l'invitation d'origine ; une reprise ailleurs ferme l'ancienne connexion. |
| Cross-site WebSocket hijacking | Vérification stricte de l'en-tête `Origin` (même hôte, ou liste `TRIPOT_ALLOWED_ORIGINS`). |
| Messages hostiles | Taille max 4 Ko (`maxPayload`), JSON parsé sans exception, zod strict, bornes sur tous les nombres et chaînes, pseudo filtré (Unicode lettres/chiffres). |
| Flood | Seau à jetons par connexion (30, +15/s) ; 5 infractions → déconnexion. Max connexions global et par IP. Client lent (> 512 Ko en tampon) coupé. Auth obligatoire sous 5 s. Heartbeat 15 s. |
| Triche | Aucune décision côté client ; RNG serveur ; actions vérifiées (hôte, phase, tour). Temps réel : inputs bornés (boutons + visée), vitesse/cooldowns calculés serveur, rewind plafonné. |
| XSS | Aucune `innerHTML` : texte via `textContent`. CSP `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'`… PixiJS chargé avec `pixi.js/unsafe-eval` pour fonctionner sans `eval`. |
| En-têtes | `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, COOP/CORP, `Permissions-Policy`, HSTS si TLS. Fichiers statiques : anti-traversée de chemin, GET/HEAD seulement. |
| Exposition accidentelle | Écoute sur `127.0.0.1` par défaut. Le serveur **refuse de démarrer en clair** sur une IP publique / `0.0.0.0` (TLS direct via `TRIPOT_TLS_CERT/KEY`, ou proxy TLS devant). `X-Forwarded-For` lu uniquement si `TRIPOT_TRUST_PROXY=1` et connexion depuis la boucle locale. |
| Secrets | Aucun secret dans le code ; `data/`, `.env`, `*.pem` ignorés par git ; fichier d'invitations en `0600`. Aucun jeton dans les logs. |

Configuration complète : `.env.example`.

## 8. Outils de dev latence

- **Ping dans l'UI** (coin haut droit) : RTT lissé, gigue en infobulle, couleur selon la qualité, bandeau « reconnexion » / « instable ».
- **F2 (dev)** : panneau de simulation côté client — latence aller, gigue, perte, préréglages (40 / 150 / 300 ms, « wifi pourri »). La perte est modélisée en retransmission TCP (retard ordonné), pas en suppression.
- **Côté serveur** : `TRIPOT_LAG_MS`, `TRIPOT_JITTER_MS`, `TRIPOT_LOSS` (utile pour tester avec plusieurs vrais clients).

## 9. Jalons (1 jalon = 1 jeu jouable)

| Version | Contenu | Critère de sortie |
|---|---|---|
| **0.1.0** (fait) | Socle : invitations, lobby, paramètres, WebSocket autoritaire fiable, reconnexion, ping, lag simulé, scène PixiJS 60 fps, tests. | Deux PC créent/rejoignent un salon et lancent une partie à 300 ms simulés sans action perdue. |
| **0.2.0** | **Cadastre** : moteur de règles pur (plateau 40 cases original, quartiers, loyers, construction équilibrée, hypothèques, enchères, échanges, fourrière, cartes), règles maison, fin de partie (faillite, limite tours/temps), UI plateau animée (dés, pion, transactions), spectateur/reprise. | Partie complète à 4 en ligne, tests du moteur ≥ 90 % des règles. |
| **0.3.0** | **Bâtons Rompus** : sim 60 Hz, ragdoll légère (verlet), coups/projections, bonus, 3 arènes, canal binaire, snapshots delta, prédiction/réconciliation/interpolation, rewind. | 8 joueurs à 300 ms ± 40 ms et 2 % de perte, sans téléportation visible. |
| **0.4.0** | **Bout du Mois** : moteur (calendrier, courrier, factures, paris, tirage), réutilise l'UI plateau de Cadastre. | Partie de 3 mois complète en ligne. |
| **0.5.0** | Polish : sons, écrans de fin, stats, reprise après redémarrage serveur (snapshot disque), tests de charge. | — |

Bâtons Rompus passe avant Bout du Mois : c'est le plus risqué techniquement (netcode), on le dérisque tôt.

## 10. Questions ouvertes

1. Nombre max de joueurs simultanés attendus (dimensionne les limites et le tick) ?
2. Persistance : faut-il survivre à un redémarrage serveur en pleine partie (sauvegarde disque) dès 0.2.0 ?
3. Invitations : une par personne (révocable individuellement, choix actuel) ou un lien commun ?
4. Thème visuel de Cadastre (ville rétro-futuriste ? village absurde ?) et de Bout du Mois, pour écrire cases et cartes originales.
5. Sons/musique : générés/originaux à produire, ou on s'en passe au début ?
