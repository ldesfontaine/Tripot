# Playtests par agents

But : faire jouer de vraies parties par des agents (par exemple Sonnet), **sans triche**, avec
un agent **maître du jeu** qui observe tout et note chaque bug et chaque moment désagréable.
Les retours servent aux ajustements de règles et d'interface.

## Principe

`scripts/playtest/cli.ts` est un client en ligne de commande qui parle au **vrai serveur** par le
**vrai protocole** (WebSocket, invitation, actions idempotentes), exactement comme un navigateur :

- il ne voit que ce qu'un joueur voit : la vue publique de la partie envoyée par le serveur
  (et, pour les jeux à information cachée, sa propre main). Aucun accès au moteur ni à l'état serveur ;
- il n'envoie que des intentions, validées par le serveur (un coup illégal est refusé avec un message) ;
- il tourne en **démon** : chaque commande est un appel court qui rend la main, utilisable par un
  agent dans un terminal, tour par tour, sans limite de temps.

## Mise en place

```sh
pnpm build && pnpm start                     # serveur (ou un serveur de test : TRIPOT_PORT=8795 TRIPOT_DATA_DIR=/tmp/pt pnpm start)
pnpm invite create MJ                        # invitation personnelle pour le maître du jeu (rôle admin)
```

L'hôte d'une partie de test utilise une invitation personnelle ; les autres joueurs utilisent le
lien du salon, que `etat` affiche.

## Joueurs

```sh
pnpm playtest serve alice --invite "<lien d'hôte>" --url http://127.0.0.1:8787
pnpm playtest do alice "salon creer monoflop Table de test"
pnpm playtest do alice etat                  # affiche aussi le lien d'invitation du salon
pnpm playtest serve bob --invite "<lien du salon>" --url http://127.0.0.1:8787
pnpm playtest do bob pret
pnpm playtest do alice lancer-partie
pnpm playtest do alice actions               # ce qui est possible maintenant
pnpm playtest do alice "jouer lancer"
pnpm playtest do bob "attendre 300"          # bloque jusqu'à son tour (ou un changement)
pnpm playtest do bob "dire belle affaire !"  # chat du salon
pnpm playtest stop alice
```

Commandes : `aide`, `etat`, `actions`, `attendre [s]`, `journal [n]`, `dire <texte>`,
`salon creer [jeu] [nom]`, `salon rejoindre <CODE>`, `salon quitter`, `pret`, `non-pret`,
`lancer-partie`, `regle <clé> <valeur>`, `regles`, `observer <CODE>`, et `jouer <coup>` :
`lancer`, `acheter [0|1|2]`, `passer`, `encherir <n>`, `retirer`, `fin`, `payer`, `faillite`,
`prison-payer`, `prison-bon`, `construire|vendre|hypothequer|lever <case>`,
`echanger <joueur> donne=argent:100,cases:3+5 recoit=cases:6`, `accepter|refuser|annuler <id>`.
Une `<case>` est un numéro (0-39) ou le début de son nom.

Mode interactif (humain ou agent avec un terminal) : `pnpm playtest repl alice --invite "<lien>"`.

## Maître du jeu

```sh
pnpm playtest serve mj --invite "<invitation MJ>" --url http://127.0.0.1:8787 --watch <CODE>
pnpm playtest do mj "attendre 600"           # tout ce qui se passe, au fil de l'eau
pnpm playtest do mj "journal 200"            # journal complet : coups, paiements, cartes, chat
```

L'observateur reçoit les mêmes informations publiques que les joueurs, plus le chat, et **ne peut
pas agir** (le serveur refuse). Il apparaît dans la liste « observateurs » du salon.

Consigne type pour l'agent maître du jeu : noter, avec l'heure et le tour, chaque **bug** (règle
mal appliquée, coup refusé à tort, blocage), chaque **moment désagréable** (attente sans
explication, action peu claire, message incompréhensible, partie qui traîne) et chaque **idée**.

Consigne type pour un agent joueur : jouer pour gagner, honnêtement, uniquement via ces commandes ;
commenter brièvement ses décisions dans le chat ; signaler ce qui le gêne.

## TheStick (temps réel, à venir en 0.4.0)

Un agent ne peut pas jouer à 60 Hz tour par tour. Prévu : des **bots scriptés** (déplacement,
saut, frappe selon des règles simples) branchés sur le même canal binaire que les joueurs, et le
même **mode observateur** pour le maître du jeu, qui recevra un journal d'événements (coups, KO,
objets ramassés) et des statistiques de latence et de corrections de prédiction.
