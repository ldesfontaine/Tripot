# Playtests par agents

But : faire jouer de vraies parties par des agents (par exemple Sonnet), **sans triche**, avec
un agent **maître du jeu** qui observe tout et note chaque bug et chaque moment désagréable.
Les retours servent aux ajustements de règles et d'interface.

## Principe

`scripts/playtest/cli.ts` est un client en ligne de commande qui parle au **vrai serveur** par le
**vrai protocole** (compte, WebSocket, actions idempotentes), exactement comme un navigateur :

- il ne voit que ce qu'un joueur voit : la vue publique de la partie envoyée par le serveur
  (et, pour les jeux à information cachée, sa propre main). Aucun accès au moteur ni à l'état serveur ;
- il n'envoie que des intentions, validées par le serveur (un coup illégal est refusé avec un message) ;
- il tourne en **démon** : chaque commande est un appel court qui rend la main, utilisable par un
  agent dans un terminal, tour par tour, sans limite de temps.

## Mise en place

```sh
pnpm build && pnpm start                     # serveur (ou un serveur de test : TRIPOT_PORT=8795 TRIPOT_DATA_DIR=/tmp/pt pnpm start)
pnpm invite create alice --admin             # qui ouvre et mène le salon doit être administrateur
pnpm invite create bob                       # une invitation par joueur, à usage unique
pnpm invite create MJ --admin                # celle du maître du jeu (observer demande l'administration)
```

Chaque joueur a son compte. L'invitation ne sert qu'au premier `serve` : le client crée le compte, garde sa
session dans un fichier privé et la retrouve ensuite (`--neuf` pour l'oublier). Pour un compte qui existe
déjà : `TRIPOT_MDP=… pnpm playtest serve alice`. Seul un administrateur crée un salon et le mène ; les autres le
rejoignent avec son lien (`--salon`), que `etat` affiche.

## Joueurs

```sh
pnpm playtest serve alice --invite "<invitation d'alice>" --url http://127.0.0.1:8787
pnpm playtest do alice "salon creer monoflop Table de test"
pnpm playtest do alice etat                  # affiche aussi le lien d'invitation du salon
pnpm playtest serve bob --invite "<invitation de bob>" --salon "<lien du salon>" --url http://127.0.0.1:8787
pnpm playtest do bob pret
pnpm playtest do alice lancer-partie
pnpm playtest do alice actions               # ce qui est possible maintenant
pnpm playtest do alice "jouer lancer"
pnpm playtest do bob "attendre 300"          # bloque jusqu'à son tour ou la fin de partie
pnpm playtest do bob "dire belle affaire !"  # chat du salon
pnpm playtest stop alice
```

Commandes : `aide`, `etat`, `actions`, `attendre [s]`, `journal [n]`, `dire <texte>`,
`salon creer [jeu] [nom]`, `salon rejoindre <CODE>`, `salon retour` (fin de partie), `salon quitter`,
`pret`, `non-pret`, `lancer-partie`, `pause`, `reprendre` (hôte, après un redémarrage), `regle <clé> <valeur>`, `regles`, `observer <CODE>`,
`case <nom ou jour>` (fiche d'un terrain, règle d'un jour) et `jouer <coup>` : `aide` donne la liste à jour des coups.
Une `<case>` est un numéro ou un morceau de son nom.

Le client se reconnecte seul après une coupure du serveur et retrouve sa place (elle tient au compte). Les sessions sont rangées par serveur : deux playtests peuvent utiliser les mêmes
noms. Chaque ligne du journal porte l'heure.

Mode interactif (humain ou agent avec un terminal) : `pnpm playtest repl alice --invite "<invitation>"`.

### Par le vrai écran

`cli.ts` juge les règles ; `ecran.ts` juge l'écran. L'agent reçoit des photos de la page, clique et survole comme un
joueur, sans rien lire du code. Des robots tiennent les autres sièges.

```sh
pnpm exec tsx scripts/playtest/ecran.ts monoflop 4701 [tours]   # ou jour-de-paie
curl -s localhost:4701/voir                                     # attend son tour, rend le chemin d'une photo
curl -s "localhost:4701/clic?x=640&y=400"                       # aussi /survol, /touche?k=Escape, /ecrire?texte=300
```

### Jour de paie

Mêmes commandes de salon (`salon creer jour-de-paie [nom]`, `regle months 1`…). En partie,
`etat` montre argent, prêts, mois et jour de chacun, factures en attente et affaires ;
`actions` liste ce qui est possible, y compris quand c'est à toi de **choisir** (achat d'une
affaire, pari, cadeau empoisonné…), de **voter** (apéro, concours de mauvaise foi, tribunal)
ou de jouer à **pierre-feuille-ciseaux** (choix secret) :

```sh
pnpm playtest do alice "jouer lancer"
pnpm playtest do alice "jouer choisir 1"        # option 1 du choix en cours
pnpm playtest do bob "dire Mon excuse : un pigeon a mangé mon réveil"
pnpm playtest do bob "jouer voter Alice"
pnpm playtest do alice "jouer pfc feuille"
pnpm playtest do alice "jouer utiliser 1"        # vélo, trottinette ou meuble : voir « actions »
pnpm playtest do alice "jouer emprunter 500"    # ou : jouer rembourser 300
pnpm playtest do alice "jouer fin"
```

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

## TheStick (temps réel)

Un agent ne peut pas jouer à 60 Hz tour par tour : on fait jouer des **bots scriptés** sur le
vrai protocole (inputs clavier binaires, snapshots publics, prédiction comme un vrai client), et
le maître du jeu **observe** le match.

```sh
# Un bot, administrateur, crée le salon (réglages au choix) et lance le match dès que 2 joueurs sont prêts.
pnpm playtest:stick bot Robo --invite "<invitation de Robo>" --url http://127.0.0.1:8787 \
  --creer --demarrer 2 --mode ffa --vies 2 --duree 60 --arene toits --style agressif
# Il affiche le lien du salon : les autres bots (ou des humains) le rejoignent.
pnpm playtest:stick bot Dodo --invite "<invitation de Dodo>" --salon "<lien du salon>" --url http://127.0.0.1:8787 --style prudent
# Le maître du jeu observe (compte administrateur) :
pnpm playtest:stick observe MJ --invite "<invitation MJ>" --watch <CODE> --url http://127.0.0.1:8787
```

Styles de bot : `agressif` (fonce, frappe, saute vers la cible), `prudent` (ramasse d'abord un
objet, évite presque tous les événements), `aleatoire` (n'importe quoi, pour stresser le
netcode). Modes : `ffa` (2 à 4), `duel` (exactement 2), `teams` (exactement 4).

L'observateur écrit un journal horodaté (coups avec éjection, KO, objets ramassés, flèches,
explosions, glissades, réapparitions, classement final) et, toutes les 15 s, des statistiques :
snapshots reçus, taille moyenne, coups, KO. Chaque bot termine par ses statistiques de netcode
(correction de prédiction médiane et maximale). Pour simuler l'Internet mondial, lancer le
serveur de test avec `TRIPOT_LAG_MS=75 TRIPOT_JITTER_MS=20`.

Ce que le maître du jeu note : coups qui « ne passent pas » alors qu'ils semblaient toucher,
téléportations, objets incompréhensibles ou déséquilibrés, morts injustes, temps morts.

## TheHeist (temps réel, au ralenti)

Le jeu se lit à l'écran : l'agent joue donc dans un vrai navigateur, avec de vraies touches. Le temps ne
coule que pendant ses gestes ; entre deux, la partie est en pause et il regarde la capture.

```sh
tsx scripts/theheist/playtest.ts serve lea --lieu=Casino --manches=2      # garde la main : à lancer à part
tsx scripts/theheist/playtest.ts do lea "Z 800 ; souris 40 -5 ; Z+D 400 90 ; E ; clic"
tsx scripts/theheist/playtest.ts stop lea
```

Chaque réponse donne le texte de l'interface et le chemin d'une capture. À deux, l'un des joueurs peut être loin :
`--avec=tom --rtt=300`. Consigne : ne rien expliquer à l'agent, et lui demander à quel moment il a compris chaque règle.

Sans agent : `scripts/theheist/equilibre.ts` (équilibre des camps, robots), `scripts/theheist/discretion.ts` (peut-on se cacher, par combien
de routes), `scripts/theheist/plan.ts` (plan d'un lieu vu de dessus), `scripts/theheist/photos.ts` (photo d'un moment
choisi, vrai écran et vrai moteur), `scripts/theheist/poids.ts` (triangles par élément du décor), `scripts/theheist/gif.ts` (GIF du README).
