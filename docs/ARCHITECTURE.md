# Tripot : architecture

Plateforme privée de jeux multijoueur temps réel, avec comptes sur invitation, jouée sur PC par des joueurs
répartis dans le monde (150 à 300 ms d'aller-retour, gigue, pertes).

## 1. Les jeux

| Id | Nom | Ce que c'est | Type |
|---|---|---|---|
| `monoflop` | **MonoFlop** | « Le Tour du Caillou » : une boucle de 38 cases autour d'une île. On achète, on bâtit, on enchérit, on négocie, on fait la coutume dans les tribus. | Plateau 3D |
| `jour-de-paie` | **Jour de paie** | Un bloc-calendrier sur la table de la cuisine : trente et un jours de courrier, d'affaires et de tuiles, puis la paie. | Plateau 3D |
| `thestick` | **TheStick** | Baston de bonshommes bâtons dans un théâtre de papier. | Temps réel 2D |
| `theheist` | **TheHeist** | Des voleurs dans le noir, des vigiles avec une lampe, une seule cible à sortir. Quatre classes, trois lieux. | Temps réel 3D |

Règles, cartes, plateaux, personnages, textes, sons et visuels sont propres à Tripot : voir
[`CREDITS.md`](CREDITS.md). Seules les mécaniques générales des genres sont reprises.

## 2. Pile

| Brique | Choix | Pourquoi |
|---|---|---|
| Dépôt | pnpm workspaces (`packages/shared`, `apps/server`, `apps/client`) | Règles, types et protocole partagés à la source. |
| Langage | TypeScript strict | Mêmes types des deux côtés. |
| Serveur | Node 20, `ws`, zod 4, esbuild | Pur JavaScript, schémas stricts, un seul fichier à lancer. |
| Client | Vite, Three.js (plateaux, TheHeist), PixiJS 8 (TheStick), DOM sans framework | Chargés à l'entrée en partie ; aucun `eval`, compatibles avec la CSP. |
| Tests | Vitest, Chromium piloté par Playwright | |

## 3. Arborescence

```
packages/shared/src/
  protocol.ts, binary.ts, lag.ts, names.ts   protocole, codec binaire, réseau dégradé simulé
  games/<jeu>/        règles pures : board, cards, settings, moves, engine, journal, definition
  games/titles.ts     noms affichés des jeux, à un seul endroit
  games/registry.ts   catalogue ; games.ts en est la façade
apps/server/src/
  server.ts           HTTP(S), WebSocket, administration, débit, diffusion
  lobby.ts            joueurs, salles, parties, absents (logique pure, sans réseau)
  accounts/           api (demandes HTTP), accounts, logins (sessions), password, throttle, cookies
  invites.ts          liens à usage unique ; invite-cli.ts, la commande en console
  sockets.ts          prises réseau, partagées entre adresses ; journal.ts, le journal borné
  files.ts, persist.ts, audit.ts, http.ts, net.ts, rateLimit.ts, realtime.ts, config.ts
apps/client/src/
  net/                client (reconnexion, file d'actions fiable, ping), account (demandes de compte)
  ui/                 app (coquille), door (la porte), account, home, room, admin, chat, fields, kit, perf-panel
  games/common/       board-screen (écran de plateau), three/ (studio, caméra, post-traitement,
                      dés, pions, cartes, billets, modelage, textures)
  games/<jeu>/        plateau, écran, scene/ (objets et décor)
  art/                scènes hors ligne qui produisent la porte, les affiches et le mur du lobby (`pnpm art`)
scripts/              parcours, endurance, showcase, équilibrage, playtests
```

Le cœur manipule une partie comme une boîte noire (`GameEngine`, `RealtimeEngine`). Ajouter un jeu
ne le modifie pas : [`ADDING_A_GAME.md`](ADDING_A_GAME.md).

## 4. Protocole réseau

**Entrer** se fait en HTTP, avant le WebSocket (`packages/shared/src/accounts.ts`) : `GET /api/session` dit qui
est là ; `POST /api/<demande>` (JSON) pour `link` (que permet ce lien ?), `signup`, `login`, `reset`,
`password`, `color`, `logout`. Le serveur pose un cookie de session que la page ne peut pas lire ; le WebSocket
est authentifié par ce cookie, à l'ouverture.

Ensuite, un seul WebSocket (`/ws`), deux canaux :

- **Contrôle** (lobby, jeux de plateau) : JSON texte, validé par zod. Peu de messages, lisibles, faciles à déboguer.
- **Temps réel** (TheStick, TheHeist) : trames **binaires** (`binary.ts`), quantifiées, en delta. Ignorées hors d'un match.

### Messages (`PROTOCOL_VERSION = 5`)

Client → serveur :

| `t` | Champs | Rôle |
|---|---|---|
| `hello` | `v`, `client`, `salon?` | 1er message obligatoire (< 5 s). `client` : numéro de l'onglet ; `salon` : salle où entrer. Qui parle, le serveur le sait par le cookie. |
| `ping` | `n` | Mesure du RTT. |
| `room.create` | `id`, `game` | Créer un salon (le créateur est hôte). |
| `room.join` | `id`, `code` | Rejoindre par code. |
| `room.leave` / `room.ready` / `room.game` / `room.settings` / `room.start` / `room.end` | `id`, … | Gestion du salon (hôte pour jeu, réglages, lancement). |
| `room.pause` | `id`, `paused` | Pause / reprise (hôte) : coups refusés et échéances gelées pendant la pause. |
| `room.rename` / `room.relink` | `id`, … | Nom du salon, nouveau lien d'invitation (hôte). |
| `room.chat` | `id`, `text` | Chat du salon (300 caractères, nettoyé). |
| `room.watch` | `id`, `code` | Observer une partie sans jouer (administrateurs). |
| `admin.*` | `id`, … | Salles : `list`, `pause`, `end`, `delete`, `kick`, `relink`. Comptes : `invite`, `revoke`, `disable`, `reset`, `logout`. Administrateurs seulement, journalisés. |
| `game.move` | `id`, `move` | Coup de jeu (voir `moves.ts` de chaque jeu). |

Serveur → client : `welcome` (playerId, `resumed`, `lastAck`), `ack {id, ok, code?}`,
`room` (état complet du salon, avec `rev` monotone et le jeton du lien de salon), `game {seq, state, events}`
(état de partie sans l'ordre des paquets + événements à animer), `link` (lien à usage unique demandé par un administrateur), `pong`, `error`, `bye` + code de fermeture 4001-4006.
`ack` porte aussi un message lisible (`msg`) quand le moteur refuse un coup.

### Fiabilité « aucune action perdue »

0. **Une place par compte** : le même joueur, la même partie, depuis n'importe quel navigateur. Le dernier ouvert prend la main, l'autre est prévenu.
1. Chaque action porte un `id` croissant par joueur. Le client la garde dans une **outbox** jusqu'à son `ack`.
2. Le serveur traite dans l'ordre et mémorise `lastActionId` + les 64 derniers résultats : un `id` déjà vu est **ré-acquitté à l'identique, jamais rejoué** (idempotence).
3. Au retour du même onglet (`client` identique), `welcome{resumed, lastAck}` : le client purge l'outbox jusqu'à `lastAck` et renvoie le reste. Depuis un autre onglet, il repart de `lastAck`.
4. Un joueur déconnecté garde sa place **120 s** (le salon affiche « reconnexion… »). Au-delà, elle est libérée et l'hôte transmis.
5. Reconnexion avec backoff exponentiel + aléa (250 ms → 5 s).

Les états de plateau sont envoyés **complets** (petits, quelques Ko) avec une révision : le client
ignore un état plus ancien que celui affiché. Pas de delta côté plateau : plus simple et robuste.

## 5. Modèle d'état

- **Persistance** : comptes (`accounts.json`), sessions (`logins.json`), liens (`invites.json`) ; salons, joueurs et parties en cours sont sauvegardés dans `data/state.json`
  (0600, écriture atomique, au plus une fois par seconde et à l'arrêt). Au redémarrage, tout est
  restauré (les parties reviennent en pause, l'hôte relance) ; chaque joueur reprend sa place
  avec son compte.
  Chaque lancement porte un numéro (`match`) : client web, robot et client texte oublient tout de la
  partie précédente dès qu'il change (`sameMatch`), même s'ils n'ont pas vu la salle entre les deux.
  En partie, la place d'un absent est gardée indéfiniment ; un salon dont tous les joueurs sont
  absents depuis 12 h est supprimé (30 min si la partie est finie).
- **Serveur seul source de vérité.** Le client envoie des *intentions* (`room.ready`, `game.move`), jamais des résultats.
- Hasard (dés, cartes, bonus) tiré côté serveur avec `crypto` ; les tirages ne sont révélés qu'au moment où ils deviennent publics.
- Chaque jeu = une **machine à états pure** `(state, action, rng) → state' + events` dans `packages/shared`, testable sans réseau. Le serveur ne diffuse que la vue autorisée par joueur (ex. cartes en main).
- **UI optimiste** : le client affiche immédiatement l'effet attendu de ses actions en attente (déjà en place pour « prêt », le choix du jeu et les réglages), puis se cale sur l'état serveur. Les dés sont en main dès le clic et y restent jusqu'à la réponse : l'aller-retour de 150-300 ms ne se voit pas.
- **Une animation ne retient jamais une décision** (`board-screen.ts`) : on décide sur la dernière vue reçue, pendant que l'écran raconte encore la précédente ; agir solde aussitôt le retard. Seul ce qui dévoilerait la suite (mes dés, un trajet, une carte) la garde le temps de le voir, avec un bouton « Passer » (ou Espace).

## 6. Administration, quitter, inactivité, chat

- **Administrateur** = le compte de l'hôte, et ceux créés avec `pnpm invite create <nom> --admin`. Bouton
  « Administration » : inviter (lien à usage unique), comptes (nouveau mot de passe, déconnexion partout,
  désactivation), salons et parties en cours (pause, arrêt, suppression, expulsion, nouveau lien,
  observer) et journal. Ce qui coupe quelqu'un est
  confirmé côté client et tout est journalisé côté serveur dans `data/audit.log` (JSON par ligne, 0600).
- **Quitter** à tout moment (salle ou partie), avec confirmation. En partie, selon l'option du
  salon : **tour auto** (défaut, la partie joue prudemment pour lui) ou **faillite**.
- **Absents et inactifs** : un joueur déconnecté est joué prudemment après `afkSec` (90 s), un joueur
  connecté qui ne fait rien après `idleSec` (180 s, averti 30 s avant). Une fois « endormi », ses
  tours suivants passent en 10 s jusqu'à sa prochaine action. Le journal et l'écran annoncent « Tour de X
  joué automatiquement ». TheStick, en temps réel, n'attend personne.
- **Chat** de salon (50 derniers messages), **observateurs** (maître du jeu).
- **Playtests par agents** : client CLI `pnpm playtest` sur le vrai protocole, voir [`PLAYTEST.md`](PLAYTEST.md).
- **Essayer une version taguée** sans toucher au dossier de développement : `scripts/try-tag.sh [v0.3.0]`.

## 7. MonoFlop

**Plateau** (`board.ts`) : 38 cases qui suivent la géographie calédonienne, sept régions au caractère
propre (la Brousse rapporte tôt, les Baies une fois bâties), quatre tribus, quatre taxes,
Gendarmerie, Camp Est, Place des Cocotiers. Prix, loyers et coûts sont calculés par formule.

**Construction, règles classiques** (`buildRefusal`, `sellRefusal`) : on achète nu ; il faut toute la région, sans
gage ; on bâtit pendant son tour, un niveau d'écart au plus, et on revend dans l'ordre inverse. Région complète :
loyer doublé sur un terrain nu. Une région bâtie ne se gage ni ne s'échange. L'écran dit en une phrase ce qui
manque, avec un bouton pour demander le terrain à son propriétaire. Une partie sauvegardée sous l'ancienne règle
reprend sous celle-ci (`upgradeState`) : ce qui est bâti reste et se revend.

**Règles propres** : le bâtiment se transforme (case, maison, villa, hôtel) ; un double
rapporte une bonne pêche au lieu de rejouer ; la coutume est une part de l'argent du visiteur ; la
gendarmerie contrôle au dé ; la caution du Camp Est baisse chaque nuit ; les Cocotiers donnent la
cagnotte (taxes et amendes, rien d'autre) puis un bus vers un de ses biens. Mise en gage à 60 % du
prix, rachat à 75 %. Enchères : 20 s, 8 s de plus par offre, départ à 10 % et paliers de 5 % du prix.
Fin à 40 tours par défaut, au patrimoine ; à la limite de temps, la dette ou l'enchère en cours se règle
d'abord. Le créancier d'un failli est remboursé, sans plus ; ses autres biens redeviennent libres.
Équilibrage : `pnpm balance`, chiffres dans `playtests/2026-12-22-monoflop-regles-classiques.md`.

**Offres d'échange** : après chaque coup, une offre dont un bien a changé de mains ou d'état est retirée,
avec une ligne au journal ; l'acceptation revérifie tout. **Dettes** : `coverPlan` choisit le moins cher
(gages hors région, puis bâtiments), le bouton « Couvrir ma dette » l'applique et paie en un coup.

**Écran** (`board3d.ts`, `scene/`) :

- `caledonie.ts` place les vraies côtes et la barrière (`caledonie-data.ts`, tiré de Natural Earth par
  `scripts/art/geography.ts`). L'île est tournée pour tenir en largeur, élargie en travers ; les petites
  îles et la presqu'île de Nouméa sont un peu grossies, les Bélep rapprochées. Positions relatives gardées.
- `relief.ts` calcule une fois, sur une grille, les hauteurs, les couleurs du sol et la clarté de l'eau :
  chaîne centrale, est boisé, ouest sec, sud rouge, et la bande de pays qui porte le chemin (`road.ts`).
- `layout.ts` cherche la place de chaque parcelle pour que son bâtiment ne cache aucun nom ni prix ;
  `quarters.ts` sème le décor avec la même exigence (`clear`), vérifiée par `scene.test.ts`.
- `tiles.ts` montre l'état, toujours visible : anneau et signe du propriétaire (`emblems.ts`, le même
  signe qu'à côté de son nom), points et bâtiment pour le niveau, panneau « En gage ».
- `places.ts` : les petits lieux des cases spéciales et leur courte scène à l'arrivée d'un pion.

**Mouvement** (`common/three/`) : `tweens.ts` déroule les animations selon l'horloge et passe le reste d'une
image à la suivante ; `pawn-track.ts` donne du poids aux pions (ressort d'écrasement) ; `dice-cup.ts` lance
les dés depuis la main, avec chocs et frottements ; `motes.ts` fait la poussière et les confettis ;
`contact.ts`, les ombres de contact ; `pieces.ts` charge les modèles de l'atelier, ou garde ceux du code s'ils
manquent. Chaque animation notée, avant et après : `playtests/2026-12-22-animations-plateaux.md`.

Une famille d'objets = un appel de rendu : `BatchedMesh` pour les dalles, les anneaux et les bâtiments,
instances pour le décor. Dés : lancer physique simulé, puis rotation fixe qui amène la valeur du serveur sur le dessus.

## 8. Jour de paie

**Calendrier** (`board.ts`) et **pack de cartes** original de Lucas (`cartes.json`) : `regle` et `notes`
disent exactement ce que fait le moteur. Ce qui se jouait « en vrai » passe par des votes, des dés ou
un pierre-feuille-ciseaux à choix secrets. Pas de faillite : la banque prête d'office par 100.

Noms des cases et des cartes, avec leurs sources : [`JOUR-DE-PAIE.md`](JOUR-DE-PAIE.md).

**Règles notables** : on vend en s'arrêtant sur une case de vente, ou une seule affaire en passant
devant ; « Vendez ! » utile même sans rien à vendre (une acquisition à 10 % de moins) ; partie de dé
facultative, mise au choix, égalité remboursée ; cadeau empoisonné à vrai choix ; 1000 d'emprunt
volontaire au plus, prêt à taux zéro remboursable ; score estimé visible à tout moment, où une affaire
gardée vaut la moitié du plus bas de ses deux prix ; quand un joueur a fini, les autres ont trois tours,
puis chacun touche sa dernière paie ; un joueur qui a fini ne tire plus rien ; le plus endetté ouvre le
mois suivant.

**Écran** (`calendar3d.ts`, `scene/`) : trente-deux cartons dans un atlas, jours vécus barrés au
crayon, quatre pioches, piste du dé dans les cases vides, bocal de la cagnotte, six objets pour pions.

## 9. TheStick et netcode temps réel

**Jeu** : brawler 2D de profil, stickmen uniquement, simulation à pas fixe de 60 Hz, déterministe à
graine égale. `sim.ts` (contrôles, physique, coups), `arenas.ts`, `items.ts`, `hazards.ts`. Chute hors de
l'arène = une vie ; éjection proportionnelle aux dégâts accumulés. Chacun pour soi (2 à 4), 1 contre 1,
2 contre 2 sans coups entre coéquipiers.

- **Contrôles** : pleine vitesse en 4 ticks, arrêt en 5 ; saut plus ou moins haut selon l'appui ; saut encore
  possible 6 ticks après un bord ; saut et coup demandés trop tôt gardés 7 ticks ; Bas descend d'une
  plateforme sur un simple appui ; un rebord raté de peu est rattrapé. On frappe du côté où l'on pousse.
  Frapper devant un objet, les mains vides, le ramasse : une seule touche pour s'armer et se battre.
- **Coups** : préparation, impact, retour visibles ; tous ceux d'un même tick portent, sans avantage de
  place ; un coup sans effet se voit (« DING ! ») ; dès le troisième coup encaissé d'affilée, on part plus
  loin et l'étourdissement raccourcit. L'arrêt à l'impact suit la force (`stopFor`, 3 à 12 ticks), pour les
  deux. `HARD` et `HUGE` séparent coup faible, fort, et coup qui éjecte. Quand la victime ne peut plus
  éviter le KO (`doomed`), elle reste suspendue un instant : 16 ticks, 27 si la manche se termine là.
- **Onze arènes** dont la forme change le jeu : terrasses (Les Toits), bloc central (L'Usine), gouffre (Le
  Volcan), nacelles qui tournent (La Grande Roue), murs à ricochets (La Cave), trampolines (Le Cirque),
  sol qui file et renvoie en arrière (Le Train), glace et télésiège (Les Pistes), monte-charges et poutrelle
  qui balance (Le Chantier), deux portes qui communiquent (L'Hôtel), nuages qui se dissipent (Les Nuages).
  Plateformes mobiles, nuages et lustre sont des fonctions pures du tick ou du compteur de l'arène ;
  `envAt` garde les derniers décors calculés, que la prédiction redemande à chaque paquet.
- **Événements** (deux par arène, option) : le serveur tire lequel, quand, et un nombre ; tout le reste est
  une fonction pure du tick (`envAt`, `dangersAt`). Annoncés 1,5 s avant, 8 s au plus.
- **Treize objets**, chacun avec un usage et un défaut (`ITEMS`). `robot.ts` est le robot de combat des
  mesures et des parcours : il voit ce que voit un joueur et tient des touches.

Équilibre : `pnpm balance:stick`. Réseau : `pnpm netcode:stick`.

**Écran** (`apps/client/src/games/thestick/`) : PixiJS pour les images et la caméra, le reste à la main.

- **Décor** (`sheet.ts`, `scenes.ts`, `lieux.ts`) : des plans découpés, texturés et ombrés une fois dans des
  canvas, limités à la zone qu'ils peignent, puis décalés selon la caméra.
- **Tout ce qui bouge** (`brush.ts`) : bonshommes, objets, dangers, plateformes, météo, étincelles sont
  écrits dans un seul tampon de sommets réutilisé, envoyé en un appel de dessin. Couleurs prémultipliées :
  l'encre couvre, les lueurs s'ajoutent, dans le même maillage. Aucun objet créé par image.
- **Squelettes** (`puppet.ts`) : l'état du combat donne une pose cible ; mains, pieds, bassin et buste la
  rejoignent par des ressorts résolus sur le temps écoulé, coudes et genoux suivent. La pose ne retarde ni ne
  modifie rien : elle lit la simulation. `pnpm tsx scripts/art/sheet.ts "scene=stick-planche&page=gestes"`
  en photographie une planche.
- **Impact** (`fx.ts`, `screen.ts`) : trois forces, distinctes par l'éclat, la secousse, le son et la
  déformation du corps (écrasé par le coup, étiré par le vol). KO joué d'avance : décor éteint, gros plan
  léger, puis départ. Stock fixe de particules ; secousse réglable (Affichage). Mon coup fait son effet dès
  qu'il touche ce que je vois, et l'autre se plie aussitôt ; le serveur décide du reste.
- **Qualité** : haute, moyenne, basse ou automatique (`pace.ts`). Le cran bas plafonne les pixels, fond les
  arrière-plans en une image et retire premier plan et lueurs. « Animations réduites » du système : ni
  salto, ni culbute, ni secousse.
- `controls.ts` : touches repérées par leur place (AZERTY et QWERTY), modifiables, souris, manette standard.
- `guide.ts` : la carte des touches au début, puis chaque touche rappelée au-dessus du personnage quand elle
  sert, jusqu'à ce qu'on l'ait assez utilisée. `practice.ts` : entraînement dans la salle d'attente, un vrai
  match joué dans la page contre un mannequin ; il s'ouvre seul la première fois.

**Plateforme** : interface `RealtimeEngine` (créer, input binaire, pas de simulation, snapshot
par joueur, vue JSON, abandon). Le serveur fait tourner les matchs à pas fixe (boucle à
accumulateur), reçoit les inputs binaires avec un seau dédié (240, +150/s) et envoie à chaque
joueur et observateur son snapshot. Un match n'est pas persisté (redémarrage = retour au salon).

**Netcode** (`net.ts`), conçu pour 150-300 ms de RTT :

- **Inputs** : 60 paquets/s d'environ 12 octets, échantillonnés sur une minuterie dédiée
  (indépendante de la fréquence d'affichage), chacun répétant les 4 derniers inputs.
  Le serveur consomme un input par tick et par joueur.
- **Paquet perdu** : le serveur ne devine pas. Il attend jusqu'à 430 ms, puis rejoue tous les pas en retard,
  chacun avec le décor et les coups de son propre tick : le joueur obtient ce que son écran lui a montré.
  Pendant ce temps, les autres voient la suite probable de son geste, et c'est là qu'on peut le toucher.
- **Snapshots** : 30 Hz, binaires, en **delta par rapport au dernier snapshot acquitté par ce
  client** (groupes de champs masqués, positions au 1/8 px). Mesuré : ~50 octets par snapshot
  à 2 joueurs en mouvement (moins de 2 ko/s).
- **Prédiction** du bonhomme local avec la même fonction que le serveur (`stepFighter`) : il
  réagit à l'image même de l'appui. **Réconciliation** à chaque snapshot (état serveur au
  dernier input traité + rejeu des inputs en attente), petites corrections lissées.
- **Interpolation** des autres dans le passé, tampon adaptatif à la gigue mesurée.
- **Objets et projectiles** (`objects.ts`) : une chute et un vol se calculent. Le client les rejoue avec les
  fonctions du serveur (`fallItem`, `fly`) et les montre à l'instant exact de l'image ; les états reçus
  servent à vérifier. Ramasser et lancer sont prédits : l'objet part à l'image suivante, puis le vrai prend
  sa suite. Chaque objet a son horloge : il apparaît à son point de départ et rattrape le présent en douceur.
- **Entre deux ticks** : mon bonhomme et les plateformes sont avancés jusqu'à l'instant de l'image. Rien ne
  garde la cadence de 60 Hz sur un écran à 144 Hz. Mesure : `pnpm objets:stick`.
- **Rewind des boîtes de coups** : le serveur teste la victime là où l'attaquant la voyait
  (tick d'affichage envoyé avec les inputs), plafonné à 400 ms : ce qu'il faut à 300 ms d'aller-retour.
- Mesures (`pnpm netcode:stick`, combats de robots dans les six arènes, pertes comprises) :

  | Aller-retour, gigue, pertes | Correction médiane et 95e centile | Reculs chez soi | Sauts de l'autre |
  |---|---:|---:|---:|
  | 0 ms | 0,1 et 0,1 px | 0 | 0 |
  | 80 ms, 8 ms, 1 % | 0,1 et 0,2 px | 0 | 0 |
  | 150 ms, 15 ms, 2 % | 0,1 et 0,2 px | 0 à 0,5 par min | 0 |
  | 250 ms, 25 ms, 2 % | 0,1 et 0,2 px | 0 à 2 par min | 1 à 6,5 par min |

  Avant la 0.7.1, à 250 ms : 95e centile de 25 à 50 px et 16 à 26 reculs par minute.
- **Rollback (GGPO) évalué, non retenu** : il exige une simulation strictement déterministe sur
  tous les clients et rejoue N images à chaque input tardif ; à 300 ms de RTT il devient
  visuellement chaotique à 4 joueurs. Le modèle serveur autoritaire + rewind garde aussi
  l'anti-triche simple.
- **Transport** : WebSocket (TCP). Si les mesures en conditions réelles le justifient :
  WebTransport (datagrammes UDP) pour les snapshots, sans changer le codec.

## 10. TheHeist

Règles et choix : [`surprise/CONCEPT.md`](surprise/CONCEPT.md). Code commun : `packages/shared/src/games/theheist/`.

| Fichier | Rôle |
|---|---|
| `classes.ts` | Les quatre classes : armes, lampes, pouvoirs, vision de nuit. Tout leur équilibrage est là. |
| `props.ts` | Les 26 objets dont on prend l'apparence : tailles de collision, vitesses, lieux. |
| `maps.ts` | Les trois lieux en volumes simples ; `PLANS` (cible, sorties, départs, rondes, petite et grande zone), `ZONES` et lampes ; `dress` les meuble. |
| `light.ts` | Quelle lumière reçoit un point : lampes, torches, éclairs, murs compris. Le même calcul décide qui se voit et éclaire l'image. |
| `light.ts` | Quelle lumière reçoit un point : lampes, torches, éclairs, murs. La même réponse pour les règles et pour l'image. |
| `gates.ts` | Portes, grilles, volets, vitrine : ce qui arrête un corps, un regard, et ce qu'on peut y faire à la main. |
| `space.ts` | Collisions, rayons, regards ; chemins des robots (`Nav`), jamais calculés chez un joueur. |
| `body.ts` | Un pas de temps d'un corps, fonction commune au serveur et à la prédiction : course, glissade, arme, pouvoir, tâches. |
| `sim.ts` | Manches, équipes, cible, sorties, lampes, armes, retours, points ; `canSee`, la règle de visibilité. |
| `bots.ts` | Adversaire quand on joue seul, ronde, et joueur vif pour les mesures. Ils voient par `canSee`, comme tout le monde. |
| `net.ts` | Codec, hôte et client ; `bench.ts` : banc réseau à temps virtuel. |

**Secret** : la table envoyée à un joueur est construite pour lui, à chaque instantané, sans rien garder du précédent. Un adversaire qu'il ne
voit pas n'y a ni place, ni classe, ni geste ; un voleur déguisé et éclairé y est une ligne d'objet ordinaire, à une place tirée au sort.
`net.test.ts` compare les octets reçus.

| Ce qui pourrait trahir | Ce qui part |
|---|---|
| Pas, tir, coup, impulsion d'un adversaire caché | Une direction au huitième de tour, une distance par palier, un étage |
| Charge, coup dans le vide, impact hors de vue | Rien |
| Faisceau dont le porteur est caché | Il commence à son premier point visible |
| Éclair d'un tir, place de la cible portée | Seulement en vue directe |
| Tourner sur soi pour additionner les points de vue | La caméra ne voit que devant elle, et rien ne se cumule |

Reste une limite : deux directions d'un même faisceau, recoupées, situent son porteur.

**Réseau** : gestes à 60 Hz rejoués à crédit après une perte, instantanés à 20 Hz en delta. Mon personnage est prédit, arme et rechargement
compris. Un tir se juge au tick que montrait l'écran du tireur, 40 ticks en arrière au plus, et ne porte plus sur qui est à l'abri depuis
14 ticks. Un adversaire est annoncé avec une avance égale au retard réel du joueur, 0,16 s au plus ; le fondu se fait à l'écran.

**Pertes** : le jeu passe par TCP, une perte retient tous les paquets suivants ; répéter les touches ne servirait à rien. Garder le coup en
suspens jusqu'à leur arrivée a été essayé et retiré : les coups mérités tombaient alors une fois à l'abri (8 sur 108, contre 2 sur 111 sans).

| Aller-retour (gigue ± 20 ms, perte 2 %) | Réaction | Correction médiane | Écarts > 30 cm | Tirs droits qui touchent | Coups reçus à l'abri |
|---|---:|---:|---:|---:|---:|
| 0 ms | même tick | 0,2 cm | 0,3 % | 18 sur 18 | 0 sur 28 |
| 150 ms | même tick | 0,2 cm | 0,8 % | 23 sur 25 | 0 sur 32 |
| 300 ms | même tick | 0,1 cm | 0,5 % | 18 sur 21 | 0 sur 36 |
| 400 ms | même tick | 0,1 cm | 0 % | 16 sur 19 | 0 sur 24 |

Relevé par `scripts/theheist/latence.ts`. `scripts/theheist/visee.ts` refait la mesure avec une main humaine (retard, tremblement) : à 60 ms
comme à 300 ms, un tir parti viseur sur le corps touche dans 87 à 100 % des cas, et dans 80 à 100 % avec 2 % de pertes. Un joueur reçoit au plus
1,1 ko/s et en envoie 0,9.

**Lumière** (`light.ts`, puis `apps/client/src/games/theheist/light/`) : on ne voit un adversaire que s'il est éclairé, donc
l'écran et les règles lisent la même chose. Chaque lampe a sa grille d'octets, tous les 25 cm et sur une douzaine de hauteurs,
calculée une fois par lieu : murs et sols arrêtent la lumière, un peu de rebond adoucit les ombres. Le serveur lit ces grilles
(0,3 à 0,6 µs par point, sans allocation, moins de 1 µs avec trois torches et un éclair). La carte graphique reçoit les mêmes octets et
additionne les lampes allumées dans une petite texture, en un appel de dessin, seulement quand une lampe change ; une surface n'a plus que
cette somme à lire. Torches et éclairs suivent les mêmes formules des deux côtés.

| Fichier | Rôle |
|---|---|
| `lighting.ts` | Les lampes additionnées, les trois torches affichées, le cran de qualité ; `Light.frame` à chaque image, avant le rendu. |
| `shader.ts` | Ce que chaque surface fait de la lumière, et la pénombre. `RELIEF` et `GLOSS` : deux entrées pour enrichir une matière. |
| `torches.ts` | Une carte d'ombres par torche : les volumes des règles en un seul maillage, et ce qui est dans le cône. |
| `shadows.ts` | L'ombre d'un personnage sous les lampes : sa silhouette projetée au sol et sur le mur. |
| `air.ts` | Faisceaux, éblouissement, halos, en trois appels de dessin. |
| `dyn.ts` | Éclairs, fusées, cible qui brille : des lampes de passage. |
| `eye.ts` | L'œil qui s'habitue, l'éblouissement, le réglage de luminosité (0,7 à 1,6). |
| `openness.ts` | Coins plus sombres et lune : l'image seulement, sans effet sur les règles. |

Choix mesuré, au casino (24 lampes), en temps de rendu logiciel, donc pour comparer seulement : lire la somme 4,4 ms, une grille par lampe
21,8 ms, une carte par zone 40,5 ms. Refaire la somme prend 0,3 ms de processeur. Grilles et somme occupent 9,3 Mo de
mémoire vidéo ; les cartes d'ombres des torches, 15,7, 8,8 ou 3,9 Mo selon le cran.

| Écran contre règles, 16 384 points au hasard | Écart moyen | Décisions différentes |
|---|---:|---:|
| Casino | 0,001 | 0,04 % |
| Rue | 0,001 à 0,002 | 0,08 à 0,16 % |
| Métro | 0,001 | 0,04 à 0,07 % |

`pnpm exec tsx scripts/theheist/lumiere.ts --ecart` refait cette mesure ; `--cout`, `--options` et `--lisible` les autres.

Un joueur caché n'est pas dessiné, et son fondu vient du réseau : ni la luminosité ni la qualité ne le montrent. Le sol affiche la lumière
que recevrait un corps debout, et la lumière affichée tombe vite sous le seuil `LIT` : on voit où passer caché.

**Matières** (`apps/client/src/games/common/matter/`) : la couleur reste dans les sommets, et un numéro par sommet (`kind`) dit
ce que c'est : noyer, papier peint, laiton, peau. Seize feuilles grises font varier cette couleur et donnent relief et
rugosité ; chaque lieu ne charge que les siennes (`matters.ts`, `SHEETS_OF`).

| Fichier | Rôle |
|---|---|
| `matter/kinds.ts` | Les matières et leurs réglages. Même liste que `art/blender/tripot/matieres.py`. |
| `matter/sheets.ts`, `bc5.ts`, `decode*.ts` | Télécharge les feuilles (1,5 Mo ; 6,3 Mo au cran haut) et les compresse pour la carte graphique, dans un ouvrier, sans WebAssembly. |
| `matter/matter.glsl.ts` | Teinte, relief, rugosité, éclat, reflet. Rien d'un jeu. |
| `matter/surface.ts` | La sonde : un cube du lieu, pris une fois, qui sert aux reflets. |
| `theheist/light/surface.ts` | La matière sous la lumière des règles : un reflet se rapporte à la lumière reçue, il s'éteint avec elle. |
| `theheist/light/night.ts`, `beams.ts` | La pénombre d'un lieu : lune, veilleuses, sol mouillé, étalonnage, rais de lune. L'image seulement. |
| `theheist/light/grounds.ts` | Ce qui pose un objet au sol : contact et ombre de ses deux lampes, un seul appel de dessin. |

Un lieu s'y met quand sa boîte figure dans `ROOMS` (`stage.ts`) et sa pénombre dans `HUSH` (`night.ts`). Le menu « Matières » remet celles d'avant.

En qualité automatique, une machine à la peine perd d'abord le relief, puis le reflet du lieu, puis les nuances lentes, en fondu d'une seconde ; ensuite seulement le cran
change. Teintes, motifs et lumière des règles ne bougent pas. `scripts/theheist/matieres.ts`
photographie les deux ; `scripts/theheist/pannes.ts` vérifie les cas où quelque chose manque. L'étude : [ETUDE-3D.md](ETUDE-3D.md).

**Écran** (`apps/client/src/games/theheist/`) : le lieu est fondu en quelques maillages par carrés de 13 m, avec des motifs
calculés dans le shader. Objets et mobilier sont des instances, un appel de dessin par modèle ; un voleur déguisé passe par le même
chemin que le décor. Un modèle qui n'est pas arrivé est remplacé par une forme simple de la même taille, et redemandé.

**Ce qu'un mur cache** (`sight.ts`) n'est pas dessiné : mobilier, objets et habillage ont des points d'essai, revus depuis la caméra. Rien ne
doit sortir en retard : les personnages, les torches, les tirs et les fusées n'y passent jamais ; un objet caché est revu à chaque image, le décor une sur deux, et ce qui entre dans
le champ aussitôt. On regarde aussi d'où l'œil sera dans un quart de seconde, et les bords libres des murs reculent de 20 cm pour ce calcul. `scripts/theheist/retard.ts` mesure ce
retard image par image, à 60 images par seconde (rotation vive, course, adversaire qui sort) : zéro pour les joueurs et les objets, deux au plus pour le décor. Seuls
comptent les volumes pleins ; une vitre ou une grille ne cachent rien. Un vrai objet et un joueur déguisé passent par le même essai. `scripts/theheist/charge.ts` cherche la vue la
plus lourde d'un lieu, place par place et dans huit directions, à six joueurs et trois torches ; il échoue si elle dépasse le budget.

**Qualité** : trois crans et le régulateur des plateaux (`pace.ts`), avec un cran gardé à part. Au cran bas : pixels plafonnés, pas de
post-traitement, ombres de torche moins fines, faisceaux en moins de tranches, silhouettes allégées. Les informations de jeu restent les
mêmes. En pause et en fin de partie, le jeu ralentit puis cesse de dessiner.

**Serveur** : les chemins des trois lieux se calculent au démarrage (`prepare`), pas pendant la partie des autres.

## 11. Tenir trois heures

- **Rien ne s'alloue en jeu** : un plateau crée tous ses objets à l'ouverture (dalles, anneaux,
  bâtiments, billets, pièces) et ne fait plus que les montrer, les cacher, les déplacer.
- **Tout se rend à la fermeture** : géométries, matériaux, textures, cibles de rendu, contexte WebGL,
  minuteries, écouteurs, abonnements réseau.
- **Qualité** (`stage3d.ts`, `pace.ts`), choisie dans Affichage ou automatique. L'automatique part du
  haut sur une vraie carte graphique, du bas sur une puce intégrée, puis suit le temps réel entre deux
  images : deux secondes lentes et il descend d'un cran ; vingt-cinq secondes fluides et il tente mieux,
  à un moment calme. Une remontée ratée rend la suivante trois fois plus rare, la seconde est la dernière.
  Le changement est compilé à l'avance et fondu ; le cran trouvé est gardé pour la partie suivante.
- **Cran bas**, pour un laptop : 1,3 million de pixels au plus, ni post-traitement ni vernis, sol deux fois
  plus grossier, végétation éclaircie, ombres des seuls pions, dés, cartes et bâtiments.
- **Au repos** : la boucle s'arrête. Jour de paie, dont le décor ne bouge pas, une seconde après la dernière
  action ; MonoFlop laisse vivre son eau à 30 images/s, puis l'apaise (3, 10 ou 20 s selon le cran).
  Onglet caché, plus d'images et animations terminées d'un coup.
- **Ombres** (`shadows.ts`) : celles du décor sont calculées une fois et gardées ; en mouvement, on repart de
  cette copie et on n'y ajoute que les pièces qui bougent. La caméra seule n'en recalcule aucune.
- **« Réduire les animations »** du système : caméra immobile, ni vol, ni rebond, ni confettis ; on montre le résultat.
- **Le temps, pas les images** : tout avance selon l'horloge, à 30, 60, 120 ou 144 Hz.
- **Tout est borné** : journal (120 lignes à l'écran, 200 dans l'état), chat (50 messages), file
  d'animation (8 états), messages d'erreur, tampons réseau, journal d'administration (2 Mo).

Budgets par image, mesurés sur la build de production :

| Jeu, qualité | CPU par image (budget) | Appels de dessin (budget) | Triangles (budget) | Géométries | Textures |
|---|---:|---:|---:|---:|---:|
| MonoFlop, haute | 1,5 ms (6) | 65 (300) | 344 571 (850 000) | 56 | 41 |
| MonoFlop, moyenne | 1,2 ms (6) | 68 (300) | 330 169 (850 000) | 56 | 41 |
| MonoFlop, basse | 1,3 ms (6) | 61 (200) | 206 782 (350 000) | 53 | 35 |
| Jour de paie, haute | 1,1 ms (5) | 37 (260) | 51 847 (300 000) | 33 | 29 |
| Jour de paie, moyenne | 0,8 ms (5) | 37 (260) | 51 847 (300 000) | 33 | 29 |
| Jour de paie, basse | 1,1 ms (5) | 35 (220) | 50 346 (150 000) | 31 | 23 |
| TheStick | 1,5 ms (4) | 14 (40) | 5 594 (20 000) | 25 | 36 |
| TheHeist, rue, haute | 2,2 ms (6) | 80 (130) | 170 067 (280 000) | 87 | 17 |
| TheHeist, rue, moyenne | 2,2 ms (6) | 90 (130) | 186 001 (280 000) | 96 | 17 |
| TheHeist, rue, basse | 2,0 ms (6) | 78 (100) | 163 950 (200 000) | 107 | 11 |
| TheHeist, casino, haute | 2,1 ms (6) | 83 (130) | 191 581 (280 000) | 93 | 18 |
| TheHeist, casino, moyenne | 2,1 ms (6) | 77 (130) | 174 701 (280 000) | 98 | 18 |
| TheHeist, casino, basse | 1,8 ms (6) | 65 (100) | 155 886 (200 000) | 111 | 12 |
| TheHeist, métro, haute | 2,4 ms (6) | 78 (130) | 113 929 (280 000) | 88 | 16 |
| TheHeist, métro, moyenne | 2,4 ms (6) | 76 (130) | 122 287 (280 000) | 89 | 16 |
| TheHeist, métro, basse | 3,2 ms (6) | 68 (100) | 100 910 (200 000) | 102 | 10 |

En 0.7.1, MonoFlop dessinait 667 000 à 670 000 triangles en 293 à 297 appels à tous les crans.

Relevé par `pnpm budget` : 1920 × 1080, partie avancée, en pleine action. Le temps CPU
est celui du code (la machine de mesure n'a pas de carte graphique, les pixels ne sont pas calculés) ;
les images par seconde se vérifient sur un vrai PC avec **F2**.

## 12. Outils de mesure

- **Ping dans l'UI** (coin haut droit) : RTT lissé, coloré seulement quand il gêne, bandeau « connexion perdue » ou « instable ».
- **F2** : mesures de rendu (images/s, temps CPU par image, appels de dessin, triangles, objets GPU, tas, DOM).
- **F8 (dev)** : panneau de simulation côté client — latence aller, gigue, perte, préréglages (40 / 150 / 300 ms, « wifi pourri »). La perte est modélisée en retransmission TCP (retard ordonné), pas en suppression.
- **Côté serveur** : `TRIPOT_LAG_MS`, `TRIPOT_JITTER_MS`, `TRIPOT_LOSS` (utile pour tester avec plusieurs vrais clients).

## 13. Tests

- `pnpm test` : règles des quatre jeux (un test par règle, parties aléatoires complètes sous
  invariants), protocole, codec, réseau dégradé, salles, serveur WebSocket réel, dés.
- `pnpm e2e`, `pnpm e2e:jdp`, `pnpm e2e:thestick` : parties jouées par l'interface jusqu'au
  classement, avec coupure du serveur de cinq secondes, échange, et latence simulée.
- `pnpm e2e:theheist` : seul (touches, menu, classes, vol, rechargement de page), à deux avec latence et secret de la lumière,
  les comptes (autre navigateur, lien de salle, observateur, expulsion), une partie entière jusqu'à « Rejouer », et la qualité
  automatique avec le repos.
- `pnpm e2e:comptes` : la porte, par la vraie page : invitation, connexion au clavier, lien de salle sans
  compte, changement de navigateur en pleine partie, coupure par l'hôte, ancienne invitation.
- `pnpm e2e:proxy` : l'image Docker derrière un vrai proxy HTTPS (Caddy), cookies `Secure` et WebSocket
  chiffré dans Chromium.
- `pnpm soak` : l'équivalent de trois heures sans recharger la page ; échoue si la mémoire monte.
  En durée réelle et détaché de la session : `scripts/soak/detached.sh`. La première ligne du relevé dit
  « En cours », « Terminé » ou « Planté », avec la cause. La mémoire du serveur y est suivie à part, sans
  forcer de nettoyage : total et tas après nettoyage, et s'ils plafonnent.
- `pnpm e2e:interface` : les plateaux à trois tailles d'écran, de 2 à 6 joueurs aux noms longs ; rien ne
  déborde ni ne se chevauche, le détail s'ouvre au survol et au clavier.
- `pnpm e2e:animations` : à 300 ms du serveur, une décision n'attend aucune animation ; onglet caché, rafale,
  animations réduites et repos vérifiés sur les deux plateaux.
- `pnpm planches` : rejoue un événement à horloge virtuelle et range ses images dans une planche.
  `pnpm mesures:plateaux` : ce que coûtent les plateaux pendant leurs animations.
- `pnpm e2e:qualite` : images ralenties exprès, la qualité descend ; fluide, elle remonte ; immobile, le
  plateau cesse de dessiner.
- `pnpm e2e:relance` : un observateur coupé pendant que la table change de partie.
  `pnpm soak:server` : le serveur seul, dans son image Docker, sous limite mémoire.
- `pnpm balance`, `pnpm balance:jdp`, `pnpm balance:stick` : équilibrage mesuré sur des parties de robots.

Sécurité : [`SECURITY.md`](SECURITY.md). Versions : SemVer, en 0.x tant que ce n'est pas stable.

| Version | Contenu |
|---|---|
| 0.1.0 à 0.2.1 | Socle, invitations, premier MonoFlop, reprise après redémarrage. |
| 0.3.0 | MonoFlop en 3D, administration, chat, client de playtest. |
| 0.4.0 | TheStick et son netcode. |
| 0.5.0 | Jour de paie. |
| 0.6.0 | Jeux entièrement originaux, refonte visuelle, lobby, endurance, image Docker. |
| 0.6.1 | Retours des playtests de la 0.6.0 : échanges sûrs, fin de partie adoucie, dettes et gages expliqués, observateur gardé après un redémarrage. |
| 0.6.2 | Observateur coupé entre deux parties, arrêt du serveur, relevé d'endurance qui dit « planté ». |
| 0.7.0 | Le plateau d'abord : plus de panneau, l'essentiel posé sur le décor, le reste à la demande. |
| 0.7.1 | TheStick : contrôles refaits, trois arènes, événements, sept objets, commandes modifiables, manette. |
| 0.7.2 | MonoFlop, visuel seulement : le chemin traverse un pays, l'île est la vraie Nouvelle-Calédonie, propriétaires et niveaux se lisent sans survol. Qualité automatique qui descend et remonte, cran bas pour laptop. |
| 0.7.3 | Comptes et page de connexion : invitations à usage unique, une place par compte, sessions coupées à la demande. |
| 0.8.0-beta.1 | Quatrième jeu, à l'essai : un casse coopératif vu de dessus. |
| 0.8.0-beta.2 | Le même avec les comptes, la qualité automatique et le repos de la 0.7.3, début de partie allégé. |
| 0.8.0-beta.3 | TheHeist remplace la première version du quatrième jeu : deux équipes à la troisième personne, une cible, la lumière décide de qui se voit ; trois lieux, modèles de l'atelier. Animations et pièces de MonoFlop et Jour de paie refaites, construction classique à MonoFlop, noms d'époque à Jour de paie. |
