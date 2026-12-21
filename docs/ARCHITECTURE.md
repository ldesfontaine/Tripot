# Tripot — Architecture

Plateforme privée de jeux multijoueur temps réel, sur invitation, jouée sur PC par des joueurs
répartis dans le monde (RTT 150-300 ms, gigue, pertes). Version 0.2.0 = socle + Cadastre jouable.

## 1. Les jeux (noms et contenus 100 % originaux)

| Id | Nom | Genre (mécanique reprise) | Type |
|---|---|---|---|
| `cadastre` | **Cadastre** | Trading de propriétés sur plateau circulaire, dans la ville absurde de Bourg-les-Bizarres : achat de rues, loyers, quartiers, cabanes et tours, hypothèques, enchères, échanges, Fourrière, cartes « Rumeur » / « Arrêté municipal ». | Plateau, tour par tour |
| `bout-du-mois` | **Bout du Mois** | Plateau calendrier d'un mois : paie en fin de mois, factures, courrier, événements, achats/revente, paris, tirage du dimanche. | Plateau, tour par tour |
| `batons-rompus` | **Bâtons Rompus** | Brawler de bonshommes bâtons, ragdoll légère, coups, projections, bonus aléatoires. | Temps réel |

Aucun nom, texte de carte, nom de case, logo ou charte d'un jeu commercial. Monnaie fictive : `¤`.
Les prix et loyers de Cadastre sont calculés par formule (`board.ts`), pas recopiés d'une table existante.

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
  games/        un dossier par jeu (definition.ts : méta, paramètres, moteur) + registry.ts + types.ts
  games.ts      façade du registre (catalogue, paramètres par défaut, validation)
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
  games/        un dossier par jeu (écran) + registry.ts
  net/client.ts reconnexion, outbox fiable, ping/gigue, lag simulé
  ui/app.ts     écrans (invitation, pseudo, accueil, salon, partie) ; ui/devlag.ts (F2)
  demo/scene.ts scène PixiJS de démonstration
```

## 3 ter. Jeux = modules isolés

Interface commune `GameEngine` (créer, appliquer un coup, vue par joueur, échéances, abandon,
décalage après pause, fin) + `GameDefinition` (méta, schéma de paramètres, descripteurs d'UI).
Registre serveur `packages/shared/src/games/registry.ts`, registre client
`apps/client/src/games/registry.ts`. Le cœur manipule l'état de partie comme une boîte noire.
Marche à suivre : [`ADDING_A_GAME.md`](ADDING_A_GAME.md).

## 3 bis. Cadastre (0.2.0)

**Thème** : Bourg-les-Bizarres, ville administrée par des pigeons. 22 rues en 8 quartiers
(« Impasse des Chaussettes Orphelines », « Quai des Licornes Fiscales »…), 4 téléphériques,
2 usines (« Usine à Brouillard », « Centrale à Ronronnement »), départ = Hôtel de Ville,
prison = Fourrière, case libre = Square des Pigeons, « Rafle des Pigeons » envoie en Fourrière.
Bâtiments : 1 à 4 **cabanes**, puis une **tour**. 15 cartes Rumeur + 15 Arrêtés municipaux, textes originaux.

**Moteur** (`packages/shared/src/cadastre/engine.ts`) : fonctions pures `createGame`, `applyMove`,
`tick` (échéances), `forfeit` (abandon). L'état est cloné, jamais modifié en place ; le hasard
(dés, ordre de jeu, mélange des paquets) vient de `ctx.rng` = `crypto.randomInt` côté serveur.
Les coups sont validés deux fois : forme (zod `CadastreMoveSchema`) puis légalité (moteur).

**Règles couvertes** : ordre tiré au sort ; doubles (rejouer, 3 doubles = Fourrière) ; prime au
passage du départ ; achat ou refus → enchère ouverte (10 s, +6 s à chaque offre, retrait possible
sauf pour le meilleur enchérisseur) ; loyers (rue nue ×2 si quartier complet, cabanes/tour,
téléphériques 1-4, usines × dés) ; construction sur quartier complet sans hypothèque, équilibrée
(réglable), réserve limitée (32 cabanes, 12 tours) ; revente à moitié prix ; hypothèque (½ prix),
levée à +10 % ; Fourrière (double, amende 60 ¤, bon de sortie, amende forcée au 3e essai, loyers
toujours perçus) ; cartes (déplacements avec prime, recul, téléphérique le plus proche à loyer
double, usine à 12 × un nouveau lancer, réparations, payer/recevoir de chaque joueur, bon de sortie
gardé hors du paquet) ; taxes ; cagnotte du Square (option) ; dettes (vendre/hypothéquer/échanger
pour payer, sinon faillite : tout au créancier, ou retour à la banque) ; échanges libres (argent,
biens, bons ; 10 % d'intérêts sur les biens hypothéqués reçus ; refusés si bâtiments dans le
quartier) ; fin par dernier survivant, limite de tours ou de temps (classement à la fortune).

**Ambiance** : la partie du dimanche après-midi qui dure des heures. Plateau « carton » crème
sur table prune, piles de cartes posées de travers, pions à l'ancienne, billets qui volent, dés
qui roulent et rebondissent, cabanes en forme de maison. Partie longue confortable : sauvegarde
continue, reprise après coupure ou redémarrage (la partie revient en pause), pause par l'hôte,
journal des actions, échanges à tout moment.

**Joueur absent** (0.2.1) : si la partie attend un joueur déconnecté depuis `afkSec`
(90 s par défaut, réglable, 0 = jamais), le serveur joue pour lui prudemment, un coup toutes
les 0,8 s : lancer, ne rien acheter, se retirer des enchères, payer (en vendant puis
hypothéquant si besoin, faillite en dernier recours), finir le tour. Les autres voient
« absent · tour automatique dans N s ». Il reprend la main dès qu'il se reconnecte.

**Simplifications assumées** : « chaque joueur vous offre X » prend ce que le joueur a, sans
le mettre en faillite hors de son tour ; une faillite envers plusieurs créanciers va à la banque ;
quitter une partie en cours = faillite envers la banque.

**Paramètres** (salon) : règles classiques par défaut — joueurs max (2-6), argent de départ,
prime de l'Hôtel de Ville, enchères, construction équilibrée, loyers perçus en Fourrière,
limite de tours, limite de temps. Règles maison en option : cagnotte du Square (taxes et
amendes), prime doublée en s'arrêtant pile sur l'Hôtel de Ville, pas de loyer en Fourrière.

**Client** : plateau PixiJS (`apps/client/src/cadastre/board.ts`) et panneaux DOM (`screen.ts`).
Chaque message serveur = état + événements ; le client rejoue les événements en animation
(dés qui roulent, pion qui saute case par case, pièces qui volent du payeur au receveur,
cabanes qui poussent, carte qui se retourne, montants flottants) puis se cale sur l'état. Le
lancer est optimiste (les dés tournent dès le clic). En retard (rafale, reconnexion), la file
accélère pour rattraper. Sons courts synthétisés (WebAudio, aucun fichier), bouton « son » / touche M.
Raccourcis : Espace/Entrée = action principale, Échap = fermer.

## 4. Protocole réseau

Un seul WebSocket par onglet (`/ws`), deux canaux :

- **Contrôle** (lobby, jeux de plateau) : JSON texte, validé par zod. Peu de messages, lisibles, faciles à déboguer.
- **Temps réel** (Bâtons Rompus, jalon 3) : trames **binaires** (`binary.ts`), quantifiées, delta. Le canal de contrôle refuse aujourd'hui toute trame binaire.

### Messages (v1, `PROTOCOL_VERSION = 1`)

Client → serveur :

| `t` | Champs | Rôle |
|---|---|---|
| `hello` | `v`, `invite?`, `salon?`, `name`, `resume?` | Authentification (1er message obligatoire, < 5 s) : invitation personnelle et/ou lien de salon. |
| `ping` | `n` | Mesure du RTT. |
| `room.create` | `id`, `game` | Créer un salon (le créateur est hôte). |
| `room.join` | `id`, `code` | Rejoindre par code. |
| `room.leave` / `room.ready` / `room.game` / `room.settings` / `room.start` / `room.end` | `id`, … | Gestion du salon (hôte pour jeu, réglages, lancement). |
| `room.pause` | `id`, `paused` | Pause / reprise (hôte) : coups refusés et échéances gelées pendant la pause. |
| `game.move` | `id`, `move` | Coup de jeu (Cadastre : `roll`, `buy`, `decline`, `bid`, `pass`, `end`, `jailPay`, `jailCard`, `build`, `sell`, `mortgage`, `unmortgage`, `pay`, `bankrupt`, `propose`, `accept`, `reject`, `cancel`). |

Serveur → client : `welcome` (playerId, jeton de reprise, `lastAck`), `ack {id, ok, code?}`,
`room` (état complet du salon, avec `rev` monotone et le jeton du lien de salon), `game {seq, state, events}`
(état de partie sans l'ordre des paquets + événements à animer), `pong`, `error`, `bye` + code de fermeture 4001-4007.
`ack` porte aussi un message lisible (`msg`) quand le moteur refuse un coup.

### Fiabilité « aucune action perdue »

1. Chaque action porte un `id` croissant par session. Le client la garde dans une **outbox** jusqu'à son `ack`.
2. Le serveur traite dans l'ordre et mémorise `lastActionId` + les 64 derniers résultats : un `id` déjà vu est **ré-acquitté à l'identique, jamais rejoué** (idempotence).
3. À la reconnexion, `hello{resume}` → `welcome{lastAck}` : le client purge l'outbox jusqu'à `lastAck` et renvoie le reste.
4. Une session déconnectée garde sa place **120 s** (le salon affiche « reconnexion… »). Au-delà, elle est libérée et l'hôte transmis.
5. Reconnexion avec backoff exponentiel + aléa (250 ms → 5 s).

Les états de plateau sont envoyés **complets** (petits, quelques Ko) avec une révision : le client
ignore un état plus ancien que celui affiché. Pas de delta côté plateau : plus simple et robuste.

## 5. Modèle d'état

- **Persistance** : salons, sessions et parties en cours sont sauvegardés dans `data/state.json`
  (0600, écriture atomique, au plus une fois par seconde et à l'arrêt). Au redémarrage, tout est
  restauré (les parties reviennent en pause, l'hôte relance) ; chaque joueur reprend sa place
  via son jeton de reprise (seul son haché est stocké).
  En partie, la place d'un absent est gardée indéfiniment ; un salon dont tous les joueurs sont
  absents depuis 12 h est supprimé.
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
| Accès non invité | **Un lien d'invitation par salon** (`#salon=…`, jeton 192 bits) : il ouvre ce salon et rien d'autre (pas de création de salon), et meurt avec le salon. L'hôte peut le régénérer (« Nouveau lien ») : l'ancien est révoqué, les invités déjà admis reviennent avec leur jeton de reprise. L'hôte a une invitation personnelle : jeton 256 bits CSPRNG, transmis dans le fragment d'URL (`#invite=`, jamais envoyé au serveur HTTP ni dans un Referer), stocké en `localStorage`, envoyé dans `hello`. Serveur : SHA-256 seulement, comparaison à temps constant. Révocation à chaud (`pnpm invite revoke <id>`) qui coupe les sessions actives. |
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

SemVer strict, en 0.x tant que ce n'est pas stable : PATCH (0.2.1) pour un correctif, MINOR
(0.3.0) pour un nouveau jeu ou une nouvelle fonctionnalité, 1.0.0 quand la plateforme et les
trois jeux sont stables. Pas de saut de version.

| Version | Contenu | Critère de sortie |
|---|---|---|
| **0.1.0** (fait) | Socle : invitations, lobby, paramètres, WebSocket autoritaire fiable, reconnexion, ping, lag simulé, scène PixiJS 60 fps, tests. | Deux PC créent/rejoignent un salon et lancent une partie à 300 ms simulés sans action perdue. |
| **0.2.0** (fait) | **Cadastre** : moteur de règles pur, plateau « carton » animé, règles classiques + règles maison, lien d'invitation par salon, persistance et reprise après redémarrage, pause, journal, sons ; jeux en modules isolés (registre). | 47 tests de règles + 40 parties aléatoires sous invariants ; parcours headless à 3 joueurs jusqu'à la faillite (`pnpm e2e`). |
| **0.3.0** | **Bâtons Rompus** : sim 60 Hz, ragdoll légère (verlet), coups/projections, bonus, 3 arènes, canal binaire, snapshots delta, prédiction/réconciliation/interpolation, rewind. | 8 joueurs à 300 ms ± 40 ms et 2 % de perte, sans téléportation visible. |
| **0.4.0** | **Bout du Mois** : moteur (calendrier, courrier, factures, paris, tirage), réutilise l'UI plateau de Cadastre. | Partie de 3 mois complète en ligne. |
| **0.5.0** | Polish : sons, écrans de fin, stats, reprise après redémarrage serveur (snapshot disque), tests de charge. | — |

Bâtons Rompus passe avant Bout du Mois : c'est le plus risqué techniquement (netcode), on le dérisque tôt.

## 10. Décisions prises et questions ouvertes

Décidé (0.2.0, modifiable) : 2 à 6 joueurs ; persistance disque des parties ; un lien
d'invitation par salon ; thème décalé « Bourg-les-Bizarres » ; sons courts optionnels.

Ouvert :
1. Joueur absent pendant son tour : la partie l'attend. Faut-il un délai (ex. 2 min) puis un tour automatique, ou un vote d'exclusion ?
2. Régénérer le lien d'un salon (s'il a fuité) : utile ?
3. Thème de Bout du Mois.

## 11. Tests

- `pnpm test` : protocole, codec, lag, lobby (dont parties et persistance), serveur WebSocket de bout en bout (salon par lien, redémarrage avec reprise), règles de Cadastre (47 cas + 40 parties aléatoires complètes avec invariants : argent ≥ 0, réserve de bâtiments conservée, cartes conservées, pas de bâtiment hypothéqué, rien à un joueur en faillite).
- `pnpm e2e` (après `pnpm build`) : Chromium headless, 3 joueurs (hôte + 2 invités par lien de salon), partie courte jusqu'à au moins une faillite ; captures dans `e2e-out/`. `CHROMIUM_PATH` pour choisir le navigateur.
