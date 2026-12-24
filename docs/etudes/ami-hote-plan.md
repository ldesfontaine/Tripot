# Une partie portée par un ami : plan

23 décembre 2026. Suite de [`hebergement-par-un-ami.md`](hebergement-par-un-ami.md) : les choix y sont notés, ils ne sont pas rediscutés ici.
Un mot à part : dans le code et à l'écran, l'**hôte** reste celui qui mène la salle. Celui dont le navigateur fait tourner la partie est le **porteur**.

## Qui décide quoi

| | Serveur | Porteur | Joueur |
|---|---|---|---|
| Comptes, droits, salle, chat, pseudos, places, couleurs, réglages | **oui** | non | comme aujourd'hui |
| Lancer, mettre en pause, arrêter, expulser | **oui**, sur demande de l'hôte | obéit | non |
| Qui porte la partie | **oui, lui seul** | non | l'hôte de la salle choisit, l'intéressé accepte |
| Le jeu : pas du monde, coups, hasard, scores | seulement quand il porte | **oui** | envoie ses gestes |
| Dire que le porteur a disparu | tranche | non | le signale |

Chaque passage de main porte un **numéro**, donné par le serveur. Le porteur ouvre à chacun un canal neuf, marqué de ce numéro. Un joueur n'écoute que le canal du porteur en cours :
un ancien porteur qui revient parle dans le vide. Deux joueurs ne peuvent pas en nommer deux, puisqu'ils n'en nomment aucun.

## Ce que voit l'hôte de la salle

Dans la salle comme pendant une partie, si l'option du site est allumée : « Partie portée par : le serveur », et la liste des joueurs. Un bouton mesure les pings entre joueurs ; chaque choix affiche alors le
ping du groupe, moyen et pire. C'est un conseil, rien n'est présélectionné. Pour les jeux de plateau, la ligne est repliée et ne conseille rien.

1. Il choisit un joueur. Celui-ci reçoit une demande : ce que son ordinateur fera, et que les joueurs de la salle verront son adresse IP, comme lui la leur.
2. Les autres disent oui une fois par salle, pour la même raison, et disent s'ils veulent bien **prendre la suite** en cas de coupure. Sans ce second oui, on ne chargera jamais leur PC.
3. Les navigateurs se relient. Tout passe : le choix est validé. Sinon une phrase dit qui n'arrive pas à se relier à qui, et la partie reste sur le serveur.
4. Au lancement, si quelqu'un n'est plus relié au porteur, la partie démarre sur le serveur et le dit.

## Ce que le serveur garde

- La salle entière, et une **copie** de la partie, reçue du porteur une fois par seconde (à chaque coup pour un plateau). Elle est comprimée, bornée en taille, et relue seulement s'il doit reprendre.
- Il crée toujours la partie lui-même, puis la confie : un départ chez un ami et un changement en cours de route sont la même chose.
- Il ne voit plus les gestes ni les images : ils vont d'un joueur à l'autre.

## Le passage de main

Tous les joueurs sont reliés deux à deux d'avance. Le remplaçant est connu et garde une copie récente, envoyée en direct plusieurs fois par seconde.

| Cas | Ce qui se passe | Perte visée |
|---|---|---|
| L'hôte change le porteur | l'ancien s'arrête, envoie sa dernière copie au suivant, qui repart | rien |
| Le porteur quitte | pareil, avant de partir | rien |
| **Coupure sèche** | les joueurs comptent le silence (0,5 s : doute ; 1,5 s : perdu ; canal fermé : tout de suite). Le serveur tranche : tous le disent, ou un seul si la connexion du porteur est tombée aussi | un quart de seconde de jeu, 1 à 3 s d'arrêt ; à mesurer |
| Un seul joueur ne l'entend plus | il essaie de se relier de nouveau ; après 8 s, retour au serveur pour tous | rien |
| Personne ne peut reprendre | le serveur repart de sa copie | une seconde ou deux |
| L'ancien porteur revient | il joue, comme les autres | |
| La partie finit | la dernière image de la partie revient au serveur, le PC du porteur est libéré | |
| L'option est éteinte en cours de partie | retour au serveur | rien |

Le remplaçant est choisi par le serveur : relié à tous, d'accord pour porter, et le plus proche du groupe. Il ne sert qu'à finir **cette** partie ; la suivante revient au choix fait à la main.

## Ce qu'un porteur malveillant peut faire

- Truquer sa partie : score, hasard, coups, terrain. Le résultat est donc marqué « portée par… », à l'écran et dans le chat, par le serveur.
- Lire tout ce que le jeu cache : les cartes à venir, et à TheHeist la place de chacun. L'écran le dit à l'hôte avant qu'il choisisse. Le remplaçant peut en lire autant.
- Arrêter la partie, ou la faire ramer. L'hôte la reprend au serveur d'un clic.
- Voir l'adresse IP des joueurs reliés.

**Ce qu'il ne peut pas** : toucher aux comptes, aux droits, au chat, à la salle ou aux autres salles ; parler au nom de quelqu'un ; changer pseudos, couleurs ou équipes ; faire afficher un texte de son choix (hors du journal d'un plateau) ou charger une adresse ; rester porteur une fois
remplacé ; faire tomber le serveur ou la page d'un joueur.

Comment : par la liaison directe ne passent que trois choses, les images du jeu, sa vue et la copie. Chacune est bornée en taille et en débit, puis relue valeur par valeur ; au moindre écart elle est jetée, et après plusieurs la page demande le
retour au serveur. Le terrain de TheStick est reconstruit par chaque page, jamais adopté. Pseudos, places, équipes et réglages viennent de la salle. Le porteur, lui, traite les invités comme le serveur le fait : même lecture, même débit.

## Par où ça passe

- **WebRTC**, un lien chiffré par paire de joueurs. La mise en relation passe par notre serveur, entre joueurs d'une même salle qui ont dit oui.
- Un canal fiable et ordonné : le module réseau est écrit pour cela. Entre amis proches, une perte coûte un court aller-retour.
- Le jeu tourne dans un **ouvrier** (un fil à part) : il continue quand l'onglet est caché, et n'est pas gêné par le dessin. Un navigateur qui ne sait pas confier un canal à un ouvrier (Chrome avant 130, Firefox avant 144) peut jouer mais pas porter.
- Rien de tout cela n'est chargé par une salle portée par le serveur.

**Services extérieurs.** Un seul : un serveur **STUN**, qui dit à un navigateur son adresse publique. Par défaut `stun.cloudflare.com`, réglable ou supprimable (`TRIPOT_STUN`). Il n'est contacté qu'une fois l'option allumée **et** le oui du joueur donné.
Le **relais** (TURN de Cloudflare) est écrit mais éteint : sans `TRIPOT_TURN_KEY_ID` et `TRIPOT_TURN_KEY_TOKEN`, rien n'est appelé. Aucun compte n'est créé.

## Dans le code

| Où | Quoi |
|---|---|
| `packages/shared/src/carry/` | la boucle du porteur, la copie, les messages ; chargé à part |
| `packages/shared/src/games/<jeu>/carry.ts` | par jeu : sauver, reprendre, vérifier ce qui vient d'un ami |
| `apps/server/src/carry.ts`, `site.ts`, `ice.ts` | l'arbitre, l'option du site, les adresses STUN et le relais |
| `apps/client/src/net/direct/`, `ui/carrier.ts` | les liens, l'ouvrier, les cartes et la ligne de l'hôte |
| `lobby.ts`, `server.ts`, `client.ts`, `app.ts`, écrans des jeux | quelques lignes d'accroche chacun |

Protocole 13. Étapes : 1. socle et TheStick ; 2. plateaux, où un coup n'est annoncé qu'une fois la copie chez le remplaçant ; 3. TheHeist, avec une vraie sauvegarde.

## Écarté

- **Choix automatique au départ, conseil insistant, page de test** : non, décidé.
- **Relais par notre serveur** quand un lien ne passe pas : 1 120 ms, pire que de rester au serveur. C'est donc tous reliés, ou personne.
- **Demander seulement l'accord du porteur** : les autres montrent aussi leur adresse IP. Un clic par personne et par soirée ; à retirer si on le juge de trop.
- **Se relier au remplaçant après la coupure** : deux à trois secondes de plus.
- **Envoyer les différences** plutôt que la copie entière : moins d'octets, mais du code fragile à protéger. À revoir si la mesure l'exige.
- **Canal sans garantie** : le module n'envoie un geste et un événement qu'une fois.
- **Signer les coups pour empêcher la triche** : on joue entre amis ; le résultat est marqué, c'est tout.
- **Observer une partie portée par un ami** : refusé avec une phrase. L'outil sert aux essais, sur le serveur.

## Limites connues d'avance

Pas de vraies box dans les essais : la traversée reste la grande inconnue. Si le serveur redémarre pendant une partie en temps réel, elle s'arrête, comme aujourd'hui ; un plateau, lui, continue chez l'ami, et le serveur le retrouve à son retour.

Le journal d'un plateau porté est écrit par le navigateur du porteur : son texte est borné et reste du texte, mais il peut mentir, comme le reste de la partie.
