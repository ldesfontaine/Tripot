# Tripot — Architecture

Plateforme privée de jeux multijoueur temps réel, sur invitation, jouée sur PC par des joueurs
répartis dans le monde (RTT 150-300 ms, gigue, pertes). Version 0.2.0 = socle + MonoFlop jouable.

## 1. Les jeux (noms et contenus 100 % originaux)

| Id | Nom | Genre (mécanique reprise) | Type |
|---|---|---|---|
| `monoflop` | **MonoFlop** | Le jeu immobilier entre potes, tel que codé dans le projet d'origine de Lucas (`ldesfontaine/Monopoly`) : plateau « Le Caillou » (Nouvelle-Calédonie), achat de terrains avec maisons, construction en s'arrêtant sur son terrain, tribus, taxes, prison, cartes Coutume et « Evenement de la vie » ; les règles classiques comblent le reste (enchères, hypothèques, échanges, doubles). Second plateau : Bourg-les-Bizarres. | Plateau 3D, tour par tour |
| `jour-de-paie` | **Jour de paie** | Plateau-calendrier sur plusieurs mois : salaire en fin de mois, courrier (factures, pubs, amendes), affaires à acheter et revendre, cartes bonus et malus, loterie, paris, prêt bancaire. Pack de cartes original fourni (`games/jour-de-paie/cartes.json`). | Plateau, tour par tour |
| `thestick` | **TheStick** | Brawler 2D de profil, uniquement des stickmen : frappe devant soi (gauche, droite, haut), plateformes traversables, chute hors de l'arène, physique simple et marrante, objets à la con (arc à charge, épée lente et puissante…), modes 1v1, chacun pour soi jusqu'à 4, 2v2. | Temps réel |

Les noms des jeux (MonoFlop, Jour de paie, TheStick) sont choisis par Lucas. Aucun nom de case,
texte de carte, logo ou visuel d'un jeu commercial. Ce que Lucas et ses potes ont inventé dans leur
ancien projet (noms calédoniens, cartes, valeurs de jeu) est repris tel quel ; seules les tournures
issues du jeu commercial ont été réécrites (cartes de prison).

## 2. Stack

| Brique | Choix | Pourquoi |
|---|---|---|
| Monorepo | **pnpm workspaces** (`packages/shared`, `apps/server`, `apps/client`) | Types et protocole partagés à la source, une seule install. |
| Langage | **TypeScript strict** (`noUncheckedIndexedAccess`) | Mêmes types client/serveur, refactors sûrs. |
| Serveur | **Node 20 + `ws`** | `ws` est pur JS, éprouvé, sur npm. `uWebSockets.js` est plus rapide mais distribué hors npm (binaire GitHub) : chaîne d'approvisionnement moins sûre, et le gain est inutile pour quelques dizaines de joueurs. L'API socket est isolée dans `server.ts` si on doit changer. |
| Validation | **zod 4**, schémas stricts | Toute clé inconnue rejetée, bornes numériques, un seul endroit pour les règles d'entrée. |
| Client | **Vite + Three.js (3D, MonoFlop) + PixiJS 8 (2D)** | Three.js : moteur WebGL le plus mûr, sans `eval` (compatible avec notre CSP stricte), ombres, matériaux PBR et géométries prêts à l'emploi ; chargé à la demande (le salon reste à ~160 ko gzip, le plateau 3D ~140 ko de plus). Babylon.js est plus lourd ; un moteur physique complet (cannon, rapier) est inutile pour deux dés : une petite simulation maison suffit. PixiJS pour la 2D (scène de démo, TheStick). UI en DOM natif (pas de framework, aucune `innerHTML`). |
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

## 3 bis. MonoFlop (0.2.0, refonte 0.3.0)

**Référence des mécaniques (0.3.0)** : le jeu tel que codé dans `ldesfontaine/Monopoly`
(lu en lecture seule). Là où ce projet diffère du classique, il gagne ; là où il ne codait rien,
le classique complète. Par défaut :

| Point | Projet d'origine (défaut) | Classique (option) |
|---|---|---|
| Plateau | Le Caillou : 40 cases, 4 tribus (gares), 4 taxes, pas d'usines | Bourg-les-Bizarres : 2 usines, 2 taxes |
| Valeurs | `properties.json` : prix, coût de chaque niveau, loyers par niveau ; tribus 200, loyers 25-50-100-200 | formule maison |
| Niveaux | 0 terrain, 1-3 maisons, 4 hôtel | 0, 1-4 maisons, 5 hôtel |
| Achat | terrain seul ou avec 1 ou 2 maisons d'un coup | terrain seul |
| Construire | sur la case où l'on s'arrête, sans quartier complet | quartier complet, équilibré |
| Loyer nu | jamais doublé | doublé sur quartier complet |
| Cartes | `luck.json` → « Evenement de la vie », `community.json` → « Coutume » | Rumeur / Arrêté municipal |
| Comblé par le classique | enchères, hypothèques, échanges, doubles, prison (amende, bon, 3 essais), dettes, faillite | — |

Valeur non reprise : l'argent de départ de 15 000 du projet d'origine, qui ressemble à une valeur
de test (comme la position de départ 5) ; 1 500 par défaut, réglable jusqu'à 20 000.

La suite de cette section décrit le moteur et le plateau Bourg-les-Bizarres de la 0.2.0, toujours valables.

**Thème** : Bourg-les-Bizarres, ville administrée par des pigeons. 22 rues en 8 quartiers
(« Impasse des Chaussettes Orphelines », « Quai des Licornes Fiscales »…), 4 téléphériques,
2 usines (« Usine à Brouillard », « Centrale à Ronronnement »), départ = Hôtel de Ville,
prison = Fourrière, case libre = Square des Pigeons, « Rafle des Pigeons » envoie en Fourrière.
Bâtiments : 1 à 4 **cabanes**, puis une **tour**. 15 cartes Rumeur + 15 Arrêtés municipaux, textes originaux.

**Moteur** (`packages/shared/src/games/monoflop/engine.ts`) : fonctions pures `createGame`, `applyMove`,
`tick` (échéances), `forfeit` (abandon). L'état est cloné, jamais modifié en place ; le hasard
(dés, ordre de jeu, mélange des paquets) vient de `ctx.rng` = `crypto.randomInt` côté serveur.
Les coups sont validés deux fois : forme (zod `MonoFlopMoveSchema`) puis légalité (moteur).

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

**Client (0.3.0)** : plateau 3D Three.js (`apps/client/src/games/monoflop/board3d.ts`) et panneaux DOM
(`screen.ts`). Plateau en carton texturé (canvas 2048²), pions tournés, maisons et hôtels en volume,
billets qui volent, caméra amortie qui suit l'action ; dés **physiques** : on simule un vrai lancer
(gravité, rebonds sur les coins, frottements, murs invisibles), puis une rotation locale fixe fait
arriver la valeur tirée par le serveur sur la face du dessus. Animations à courbes d'easing,
vitesse réglable (lente par défaut, normale, rapide). Infobulles au survol des cases, statut du
tour et consigne toujours visibles, aide des règles adaptée aux options, quitter avec confirmation.
(Client 0.2 : plateau PixiJS 2D.)
Chaque message serveur = état + événements ; le client rejoue les événements en animation
(dés qui roulent, pion qui saute case par case, pièces qui volent du payeur au receveur,
cabanes qui poussent, carte qui se retourne, montants flottants) puis se cale sur l'état. Le
lancer est optimiste (les dés tournent dès le clic). En retard (rafale, reconnexion), la file
accélère pour rattraper. Sons courts synthétisés (WebAudio, aucun fichier), bouton « son » / touche M.
Raccourcis : Espace/Entrée = action principale, Échap = fermer.

## 4. Protocole réseau

Un seul WebSocket par onglet (`/ws`), deux canaux :

- **Contrôle** (lobby, jeux de plateau) : JSON texte, validé par zod. Peu de messages, lisibles, faciles à déboguer.
- **Temps réel** (TheStick, jalon 0.4.0) : trames **binaires** (`binary.ts`), quantifiées, delta. Le canal de contrôle refuse aujourd'hui toute trame binaire.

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
| `room.rename` / `room.relink` | `id`, … | Nom du salon, nouveau lien d'invitation (hôte). |
| `room.chat` | `id`, `text` | Chat du salon (300 caractères, nettoyé). |
| `room.watch` | `id`, `code` | Observer une partie sans jouer (administrateurs). |
| `admin.*` | `id`, … | `list`, `pause`, `end`, `delete`, `kick`, `relink`, `revoke` : administrateurs seulement, journalisés. |
| `game.move` | `id`, `move` | Coup de jeu (MonoFlop : `roll`, `buy`, `decline`, `bid`, `pass`, `end`, `jailPay`, `jailCard`, `build`, `sell`, `mortgage`, `unmortgage`, `pay`, `bankrupt`, `propose`, `accept`, `reject`, `cancel`). |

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
- **Serveur seul source de vérité.** Le client envoie des *intentions* (`room.ready`, plus tard `monoflop.buy`…), jamais des résultats.
- Hasard (dés, cartes, bonus) tiré côté serveur avec `crypto` ; les tirages ne sont révélés qu'au moment où ils deviennent publics.
- Chaque jeu = une **machine à états pure** `(state, action, rng) → state' + events` dans `packages/shared` ou `apps/server/games/<jeu>`, testable sans réseau. Le serveur ne diffuse que la vue autorisée par joueur (ex. cartes en main).
- **UI optimiste** : le client affiche immédiatement l'effet attendu de ses actions en attente (déjà en place pour « prêt », le choix du jeu et les réglages), puis se cale sur l'état serveur. Les animations (dés qui roulent ~600 ms, pion qui avance case par case) couvrent l'aller-retour de 150-300 ms : l'action est envoyée au clic, le résultat arrive pendant l'animation.

## 5 bis. Administration, quitter, chat, playtests

- **Administrateur** = joueur entré avec une invitation personnelle (pas un lien de salon). Bouton
  « admin » : salons et parties en cours (pause, arrêt, suppression, expulsion, nouveau lien,
  observer), invitations personnelles (révocation, sessions coupées) et journal. Chaque action est
  confirmée côté client et journalisée côté serveur dans `data/audit.log` (JSON par ligne, 0600).
- **Quitter** à tout moment (salle ou partie), avec confirmation. En partie, selon l'option du
  salon : **tour auto** (défaut, la partie joue prudemment pour lui) ou **faillite**.
- **Chat** de salon (50 derniers messages), **observateurs** (maître du jeu).
- **Playtests par agents** : client CLI `pnpm playtest` sur le vrai protocole, voir [`PLAYTEST.md`](PLAYTEST.md).
- **Essayer une version taguée** sans toucher au dossier de développement : `scripts/try-tag.sh [v0.3.0]`.

## 6. Netcode temps réel (TheStick, jalon 0.4.0)

Cible : jouable et juste à 300 ms de RTT avec 2 % de perte.

- **Simulation serveur à 60 Hz** (pas fixe, déterministe à graine près), **snapshots à 20-30 Hz**.
- **Inputs** client à 60 Hz, ~9 octets (`encodeStickInput` : seq u16, tick varuint, boutons en bits, visée sur 16 bits). Chaque paquet répète les 3-4 derniers inputs non acquittés : une perte ne coûte pas d'input.
- **Snapshots delta binaires** : delta par rapport au dernier snapshot acquitté par ce client, positions quantifiées (1/16 px sur i16/varint), états en bits. Objectif < 200 o/snapshot pour 8 joueurs.
- **Prédiction client + réconciliation** : le joueur local est simulé immédiatement ; à chaque snapshot on repart de l'état serveur au dernier input acquitté et on rejoue les inputs en attente. Correction lissée (pas de téléportation sous 30 px).
- **Interpolation des autres joueurs** : rendu dans le passé avec un tampon adaptatif (≈ 2 snapshots + 2 × gigue mesurée), extrapolation bornée à 100 ms en cas de trou.
- **Lag compensation (rewind des hitboxes)** : le serveur garde 300 ms d'historique des hitboxes ; une frappe est validée contre les positions que l'attaquant *voyait* (tick d'input − délai d'interpolation), plafonnée à 250 ms pour ne pas punir les autres.
- **Rollback (GGPO) évalué, non retenu** : il exige une simulation physique strictement déterministe sur tous les clients (flottants, ragdoll), coûte cher en CPU (re-simuler N frames à chaque input tardif) et devient visuellement chaotique au-delà de ~150 ms. Notre modèle serveur-autoritaire + rewind gère mieux 8 joueurs à 300 ms et garde l'anti-triche simple. À réévaluer seulement pour un mode 1v1 compétitif.
- **Transport** : WebSocket (TCP) en 0.4.0. Une perte = blocage en tête de file (~1 RTO). Si les mesures le justifient : **WebTransport datagrams** (UDP, non ordonnés) pour les snapshots, sans changer le codec.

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
| **0.2.0** (fait) | **MonoFlop** : moteur de règles pur, plateau « carton » animé, règles classiques + règles maison, lien d'invitation par salon, persistance et reprise après redémarrage, pause, journal, sons ; jeux en modules isolés (registre). | 47 tests de règles + 40 parties aléatoires sous invariants ; parcours headless à 3 joueurs jusqu'à la faillite (`pnpm e2e`). |
| **0.2.1** (fait) | Tour automatique d'un absent (délai réglable), régénération du lien de salon, lien d'hôte affiché à chaque `pnpm dev`. | Tests lobby/serveur. |
| **0.3.0** (fait) | **MonoFlop, refonte** : renommage des jeux, règles et plateau du projet d'origine (Le Caillou), plateau 3D Three.js avec dés physiques, animations lentes et réglables, quitter à tout moment, panneau admin journalisé, chat, observateurs, accueil « Créer / Rejoindre une salle », guide de première visite, aide des règles, infobulles, client de playtest CLI. | Tests de règles (défaut et classique) ; parcours headless à 3 joueurs jusqu'à la faillite. |
| **0.4.0** | **TheStick** (spec révisée) : 2D de profil, stickmen, frappe gauche/droite/haut, plateformes traversables vers le bas, chute hors arène, physique simple sans ragdoll complexe ; objets au sol (arc à charge : la flèche ne va loin que si l'on charge longtemps, épée lente mais puissante, + 3 ou 4 objets du même esprit) ; modes 1v1, chacun pour soi jusqu'à 4, 2v2 si simple ; netcode tolérant à la latence (prédiction, réconciliation, interpolation, rewind, snapshots delta binaires). Base sur la branche `batons-rompus-wip`. | Parcours headless à 2 joueurs avec lag simulé ; bots scriptés pour les playtests. |
| **0.5.0** | **Jour de paie** : plusieurs mois (réglable), salaire en fin de mois, courrier, affaires, bonus/malus, loterie, paris, prêt bancaire ; pack de cartes original intégré tel quel, actions « en vrai » (chanter, blague) remplacées par des votes ou des dés. | Partie complète en ligne + playtests. |
| **1.0.0** | Plateforme et trois jeux stables. | — |

Ordre décidé par Lucas : MonoFlop (0.3.0), puis TheStick (0.4.0), puis Jour de paie (0.5.0).

## 10. Décisions prises et questions ouvertes

Décidé (modifiable) : 2 à 6 joueurs ; persistance disque des parties ; un lien d'invitation par
salon ; MonoFlop = le jeu du projet d'origine ; sons courts optionnels ; animations lentes par défaut.

Ouvert :
1. Argent de départ du Caillou : 1 500 (classique) ou 15 000 (valeur du projet d'origine) ?
2. Le nom « MonoFlop » reste proche d'une marque commerciale : à réserver à l'usage privé.

## 11. Tests

- `pnpm test` : protocole, codec, lag, lobby (dont parties et persistance), serveur WebSocket de bout en bout (salon par lien, redémarrage avec reprise), règles de MonoFlop (47 cas + 40 parties aléatoires complètes avec invariants : argent ≥ 0, réserve de bâtiments conservée, cartes conservées, pas de bâtiment hypothéqué, rien à un joueur en faillite).
- `pnpm e2e` (après `pnpm build`) : Chromium headless, 3 joueurs (hôte + 2 invités par lien de salon), partie courte jusqu'à au moins une faillite ; captures dans `e2e-out/`. `CHROMIUM_PATH` pour choisir le navigateur.
