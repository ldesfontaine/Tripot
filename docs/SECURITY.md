# Sécurité

Modèle : un ou deux administrateurs qui ont un compte, des amis qui entrent par le lien d'une salle, un site privé
derrière un VPN, un serveur autoritaire. Le client n'est jamais cru. Le VPN est la première barrière ; derrière, le
compte garde l'administration, et le lien d'une salle n'ouvre que cette salle. Relecture complète faite pour la 0.6.0 ; comptes et sessions soumis à une revue
indépendante avant la 0.7.3 (voir plus bas). La colonne « Vérifié par » dit comment.

## Comptes et sessions

| Surface | Mesure | Vérifié par |
|---|---|---|
| Entrée | Aucune inscription libre. Un compte se crée avec un lien à usage unique (256 bits, 7 jours), dans le fragment d'URL, effacé de l'adresse et de l'historique dès l'arrivée. Le serveur n'en garde que le SHA-256. Un lien de salle ne crée pas de compte. | `accounts/api.test.ts` (lien réutilisé, expiré, annulé, trois demandes simultanées), `pnpm e2e:comptes` |
| Mot de passe | scrypt (N = 2¹⁵, r = 8, p = 3 : réglage OWASP à 32 Mo), sel unique, réglages inscrits dans l'empreinte et mis à jour à la connexion. 10 caractères au moins ; refus de 17 000 mots de passe et mots courants, français compris, des suites de touches, du pseudo et du nom du site. Liste locale, aucun service extérieur. | `accounts/units.test.ts` |
| Calcul | Dans un fil à part, un à la fois, file bornée : les parties ne l'attendent pas. La file sert chaque compte et chaque adresse à son tour, et un navigateur inconnu après deux connus au plus : même un vrai compte qui insiste ne prive personne. | `accounts/units.test.ts` (retard de la boucle mesuré), `accounts/revue.test.ts` (connexion d'un ami pendant l'acharnement) |
| Pseudo | Lettres latines, chiffres et `- _ ' .` : ni autre alphabet, ni lettre invisible. Un pseudo qui se lit comme un autre (« Iucio », « Lucio. ») est refusé à la création. | `accounts/revue.test.ts` |
| Liens en attente | Changer son mot de passe ou se déconnecter partout annule les liens de mot de passe déjà envoyés. Dès qu'un administrateur existe, plus aucun lien d'hôte ne marche. | `accounts/revue.test.ts` |
| Session | Jeton de 256 bits, haché sur disque, neuf à chaque connexion. Cookie `HttpOnly`, `SameSite=Strict`, `Secure` et préfixe `__Host-` en HTTPS, un nom par port. « Rester connecté » : 30 jours sans visite, 180 au plus ; sinon 12 heures et 7 jours. | `accounts/*.test.ts` (fixation, attributs, expiration) |
| Vol de cookie | Le jeton change chaque jour. Un ancien jeton présenté après coup coupe toute la session, celle du voleur comme celle du joueur, et s'inscrit au journal. | `accounts/sessions.test.ts` |
| Coupure | Déconnexion, mot de passe changé, compte désactivé ou supprimé, session expirée : les WebSocket ouverts tombent aussitôt, y compris ceux qui ne se sont pas encore présentés. | `accounts/sessions.test.ts`, `pnpm e2e:comptes` |
| Autre site | `Origin` exigé et comparé à l'hôte (ou à une liste) sur chaque demande HTTP qui change quelque chose et sur le WebSocket ; JSON obligatoire ; `Sec-Fetch-Site` vérifié. Si `TRIPOT_PUBLIC_URL` est donnée, un autre nom de domaine est refusé ; une adresse IP reste admise. | `accounts/api.test.ts`, `server.test.ts` |
| Essais répétés | Ralentir sans fermer : voir plus bas. Même réponse et même durée que le pseudo existe ou non. | `accounts/units.test.ts`, `accounts/api.test.ts` (durées comparées) |
| Administration | Réservée aux comptes administrateurs, confirmée à l'écran, journalisée (`data/audit.log`). Les liens créés ne vont qu'à la personne qui les demande. Un administrateur ne peut toucher à un autre qu'en console ; seul l'hôte du site peut supprimer le compte d'un autre administrateur. | `accounts/sessions.test.ts` (chaque action essayée par un compte normal) |
| Suppression | « Supprimer », dans la liste des comptes, est définitif : voir plus bas. Jamais son propre compte, ni celui de l'hôte : il reste donc toujours un administrateur. | `accounts/erase.test.ts` |
| Secrets | Ni mot de passe ni jeton dans les journaux, les fichiers ou les URL. Un pseudo inconnu n'est pas journalisé : on y tape parfois son mot de passe. | `accounts/api.test.ts` (recherche dans tous les fichiers et journaux) |

## Invités : jouer avec le lien d'une salle

Qui a le lien peut entrer : il se partage comme une clé. Il n'ouvre qu'une salle, et le cookie posé à l'entrée ne vaut
que là.

| Surface | Mesure | Vérifié par |
|---|---|---|
| Lien | 192 bits au hasard, dans le fragment d'URL (ni envoyé au serveur, ni dans le `Referer`), effacé de l'adresse dès l'arrivée, jamais journalisé. Il vit autant que la salle. L'hôte le change quand il veut. Inconnu, remplacé ou d'une salle fermée : la même réponse, « Cette salle est fermée ». | `accounts/guests.test.ts` (réponses comparées, fichiers et journaux fouillés) |
| Droits | Un invité choisit sa couleur, se dit prêt, joue, discute et part. Tout le reste est refusé par le serveur, à un seul endroit (`Lobby.leads`) ; un compte ordinaire n'a pas plus de droits. L'hôte est toujours un administrateur : le rôle ne passe jamais à un invité. | `guests.test.ts` (les 25 actions d'administrateur essayées une à une, en attente et en partie) |
| Cookie | À part de celui des comptes, mêmes protections (`HttpOnly`, `SameSite=Strict`, `Secure` et `__Host-` en HTTPS). Jeton de 256 bits, haché sur disque. Un jeton inconnu du serveur n'est jamais adopté. Il meurt avec la salle, au départ, à l'expulsion, ou quand la place passe à un autre navigateur. | `accounts/guests.test.ts` |
| Reprendre sa place | D'un autre navigateur, il faut l'accord de l'hôte, et que l'absent le soit vraiment. Son retour annule la demande. L'écran demande à l'hôte de vérifier qui parle : le serveur ne peut pas le savoir. | `guests.test.ts`, `accounts/guests.test.ts`, `pnpm e2e:invites` |
| Pseudo | Mêmes lettres que pour un compte. Celui d'un compte, d'un présent, ou un sosie, est refusé. Les invités sont marqués « invité » dans la salle. | `guests.test.ts` |
| Secret du jeu | Qui arrive en pleine partie attend sans la voir : une seconde fenêtre ne renseigne pas un joueur. | `accounts/guests.test.ts` |
| Débit | Par adresse : et par salle, 15 entrées d'affilée puis une toutes les dix secondes, 20 pseudos essayés puis un toutes les cinq secondes ; 24 invités présents en tout. Par salle : autant de personnes que de chaises, 40 fiches ; une place prise sans que la page se connecte est rendue en vingt secondes ; 6 demandes de reprise par adresse puis une toutes les vingt secondes, 12 en attente. Des amis derrière la même box entrent ensemble, et un invité déjà assis a son propre compte. | `accounts/guests.test.ts` |
| Connexions | Tant qu'une page ne s'est pas présentée, son WebSocket compte à part : 12 par adresse et 50 en tout pour les inconnus, 3 par invité connu et 24 par adresse. La première connexion de qui tient une place passe toujours : ni un inconnu, ni un voisin de box n'empêchent un joueur coupé de revenir. Un cinquième des connexions reste réservé aux comptes. Une page congédiée est coupée au bout de deux secondes. | `accounts/guests.test.ts` |
| Journal | Changer le lien, ouvrir ou fermer la porte, expulser, répondre à une demande, fermer la salle : inscrits au journal d'administration. | `accounts/guests.test.ts` |

**Ce qu'une expulsion n'empêche pas.** Elle vise un navigateur. Avec le lien, la même personne peut revenir d'un autre
navigateur, d'une fenêtre privée ou après avoir effacé ses cookies, sous un autre pseudo. Pour l'empêcher : expulser, puis
changer le lien (ou fermer la porte). Le nouveau lien ne va qu'aux administrateurs ; ceux qui sont déjà là restent, et
reviennent sans lien.

Un compte expulsé, lui, ne peut pas revenir comme invité tant qu'il est connecté dans ce navigateur. Le code court d'une
salle ne sert qu'aux administrateurs : il se devine mieux qu'un lien, et ne change pas avec lui.

### Relecture indépendante du 23 décembre 2026

Faite par un relecteur neuf, scripts à l'appui, avant la mise en service. Huit points, tous corrigés avec un test
(`guests.test.ts`, `accounts/guests.test.ts`) :

| N° | Point | Correction |
|---|---|---|
| 1 | Une demande de reprise survivait à l'arrivée de son auteur : acceptée, elle donnait deux places, effaçait une expulsion et pouvait bloquer la salle après un redémarrage | Demande retirée dès que son auteur a une place ou est expulsé, vérifiée encore à l'accord ; places sans joueur écartées au redémarrage |
| 2 | Des cookies d'invité accumulés prenaient toutes les connexions, administrateurs compris | Deux files bornées, inconnus et invités assis, et une réserve pour les comptes |
| 3 | Des places prises sans jamais se connecter remplissaient la salle | Rendues en vingt secondes |
| 4 | Un voisin de box pouvait freiner un invité | Compteurs par salle, et à part pour un navigateur connu |
| 5 | Le code court faisait entrer un compte ordinaire malgré un nouveau lien | Réservé aux administrateurs |
| 6 | Un compte expulsé revenait comme invité dans le même navigateur | Refusé |
| 7 | Trois adresses suffisaient à remplir la file des demandes | La plus gourmande cède sa place |
| 8 | Un compte pouvait être créé sous le pseudo d'un invité présent | L'invité reçoit un numéro |

### Essais de mot de passe

Derrière un VPN ou un proxy, plusieurs joueurs peuvent partager une adresse : bloquer une adresse ou un
compte reviendrait à offrir ce blocage à n'importe qui.

- Un navigateur déjà connecté à ce compte garde un second cookie, qui n'ouvre rien mais fait compter ses essais
  **à part** (dix d'affilée, puis un toutes les dix secondes) : un inconnu ne peut pas les épuiser à sa place,
  même depuis la même adresse.
- Sinon : cinq essais d'affilée par pseudo et par adresse, puis un toutes les dix secondes.
- Par adresse, tous pseudos confondus : vingt d'affilée, puis un toutes les deux secondes.
- Par pseudo, toutes adresses confondues : après vingt échecs en un quart d'heure, chaque essai attend jusqu'à
  trois secondes. Il n'est jamais refusé.
- Un essai réussi est rendu, cinq fois par minute au plus : se reconnecter en boucle est freiné aussi.
- Un lien à usage unique valable est compté pour lui-même : des liens inventés ne retardent pas une vraie
  invitation.
- Une adresse IPv6 publique compte par réseau /64 ; sur un réseau privé (VPN), par appareil.
- Les connexions WebSocket sont comptées par compte pour les joueurs connectés, par adresse pour les autres.

## Le reste de la plateforme

| Surface | Mesure | Vérifié par |
|---|---|---|
| Messages | 4 Ko au plus, schémas stricts (clé inconnue refusée), nombres et chaînes bornés, texte nettoyé. | `protocol.test.ts`, trames hostiles dans `server.test.ts` |
| Débit | Seaux par connexion (messages, binaire, chat), connexions par minute, client lent coupé. Les pages sans session ont leur propre plafond de WebSocket (50) : elles ne prennent jamais la place d'un joueur. | `server.test.ts`, `accounts/revue.test.ts` |
| Prises réseau | 800 au total, 600 par adresse. Quand la place manque, c'est l'adresse la plus gourmande qui perd ses prises muettes ou au repos. Sans demande complète au bout de dix secondes, une prise est fermée. Un proxy déclaré n'a pas de part : c'est à lui de compter ses clients. | `sockets.test.ts`, `accounts/revue.test.ts` (820 prises muettes, dix joueurs sur une adresse) |
| HTTP | GET et HEAD, plus POST sur `/api/` seulement ; chemins enfermés dans le dossier du client, délais courts. | `net.test.ts`, `accounts/api.test.ts` |
| CSP | `default-src 'none'`, tout le reste en `'self'` : ni script en ligne, ni `eval`, ni image ou worker externe. | Parcours réels : la moindre violation fait échouer `pnpm e2e*` |
| XSS | Aucun `innerHTML` ; tout texte passe par `textContent`. | Relecture, `dom.ts` est le seul point d'écriture |
| Triche | Hasard, règles, tours et temps côté serveur. L'ordre des paquets et les choix secrets ne quittent jamais le serveur. En temps réel, seuls des boutons sont reçus. Une place par compte. | Tests des moteurs, `lobby.test.ts` |
| Données | Dossier en 0700, fichiers en 0600, écriture atomique, verrou entre le serveur et la console. Un fichier de comptes abîmé empêche le démarrage au lieu de repartir de zéro. Une panne de moteur reste confinée à sa salle. | `accounts/units.test.ts`, `lobby.test.ts` |
| Disque plein | Le serveur et les parties continuent. Chaque écriture passe par un fichier temporaire : la sauvegarde d'avant reste entière, et tout s'écrit dès que la place revient. Une inscription impossible le dit et ne consomme pas le lien ; désactiver ou supprimer un compte prend effet quand même. L'administration affiche l'alerte. | `accounts/revue.test.ts`, vrai disque plein avec partie en cours et coupure nette |
| Journal | Lignes courtes ; celles qu'un visiteur peut provoquer sont limitées à dix par minute et par source, soixante en tout, le reste est résumé. Journal d'administration : deux fichiers de 2 Mo. Journal du conteneur : deux fichiers de 5 Mo. | `sockets.test.ts`, `accounts/revue.test.ts` |
| Exposition | Écoute sur 127.0.0.1 ; refus de démarrer en clair sur une adresse publique. Conteneur sans privilège, en lecture seule, port publié sur 127.0.0.1 seulement. 384 Mo de mémoire, relance par Docker si le serveur tombe. | `net.test.ts`, `scripts/docker-run.sh` |

Les robots, les parcours et le client texte créent de vrais comptes avec de vraies invitations : il n'existe
ni option, ni variable d'environnement, ni compte d'essai qui saute la connexion.

## Partie portée par un joueur

Éteint par défaut. Allumé, l'hôte d'une salle peut confier la partie au navigateur d'un joueur. Celui-ci a alors tout pouvoir **sur cette partie** (score, hasard, ce que le jeu cache)
et aucun ailleurs. Son résultat est marqué par le serveur, à l'écran et dans le chat.

| Surface | Mesure | Vérifié par |
|---|---|---|
| Qui porte | Le serveur seul le dit, et numérote chaque passage. Une copie ou un canal d'un autre numéro, ou d'un autre joueur, ne compte pas. Un joueur qui prétend ne plus entendre le porteur ne prend pas sa place : si le porteur vit encore, vu du serveur, la partie revient au serveur ; s'il est coupé du serveur, il faut que tous le disent, ou que trois secondes passent. À deux joueurs, l'autre est seul témoin : à la moindre coupure du porteur, il peut hériter de la partie. | `carry.test.ts` |
| Droits | Porter ne donne aucune action de plus. Comptes, salle, chat, pseudos, couleurs, équipes et réglages restent au serveur. | `carry.test.ts`, `carry-server.test.ts` |
| Copie envoyée au serveur | Acceptée du porteur seulement, 128 Ko au plus, 384 Ko dépliée, relue par un schéma strict au moment de reprendre ou d'enregistrer. Illisible : la partie repart de la copie d'avant, sinon du moment où elle a été confiée, avec une phrase dans le chat. Elle ne peut ni gêner l'enregistrement des autres salles, ni rendre un joueur muet. | `carry.test.ts`, `carry-board.test.ts`, `games/*/carry.test.ts` (chaque valeur remplacée) |
| Ce que reçoit un joueur | Trois sortes de trames, bornées en taille et en débit. Chaque nombre d'un instantané est vérifié, et l'heure du jeu ne peut pas bondir. La vue est refaite avec ce que sait la salle : ni texte, ni adresse, ni terrain ne viennent du porteur. Après douze refus, la page demande le retour au serveur. | `games/*/carry.test.ts` |
| Ce que reçoit le porteur | Les gestes des autres, avec la lecture et le débit du serveur, dans un ouvrier. Un coup de plateau : vingt d'affilée, puis cinq par seconde ; seul le remplaçant confirme une copie. | `games/*/carry.test.ts`, `carry/board.test.ts` |
| Mise en relation | Entre joueurs d'une même salle qui ont dit oui, 4 Ko au plus, 24 messages puis 3 par seconde de l'un à l'autre ; un voisin bavard ne fait pas couper celui qui lui répond. Une description qui parle d'autre chose que de données est refusée ; les adresses proposées sont filtrées (UDP, port 1024 et plus, 24 au plus). | `carry.test.ts` |
| Adresses IP | Chacun l'apprend et accepte avant : les joueurs reliés voient l'adresse des autres. Le serveur STUN, et le relais s'il est configuré, voient celle de qui a dit oui. | `pnpm ami:essai eteint` (aucun paquet) |

**Ce qui reste possible** : un porteur ou son remplaçant peut tricher, lire les secrets du jeu, faire ramer ou arrêter la partie ; un joueur relié peut envoyer du trafic inutile à l'adresse
d'un autre ; un joueur qui ment sur ses liaisons peut faire revenir la partie au serveur.

## Derrière un proxy HTTPS

Tripot ne croit `X-Forwarded-For` que s'il vient d'un proxy **déclaré** dans `TRIPOT_TRUSTED_PROXIES`. Sans
cela, l'en-tête est ignoré, tous les joueurs semblent venir d'une même adresse et partagent leurs limites ; le
journal le signale une fois, avec la valeur à mettre.

| Montage | `TRIPOT_TRUSTED_PROXIES` |
|---|---|
| Proxy et Tripot sur la machine, sans conteneur | `127.0.0.1` |
| Proxy sur la machine, Tripot en conteneur | `passerelle` (la machine, vue du conteneur) |
| Proxy et Tripot en conteneurs, sur un même réseau | l'adresse du proxy, ou ce réseau, par exemple `172.30.0.0/24` |

```sh
TRIPOT_PUBLIC_URL=https://jeux.example.org TRIPOT_TRUSTED_PROXIES=passerelle scripts/docker-run.sh
```

et, dans le `Caddyfile` : `jeux.example.org { reverse_proxy 127.0.0.1:8790 }`. Ne jamais déclarer un réseau d'où
viennent des joueurs : ils choisiraient leur adresse. Si le journal ne montre qu'une adresse du réseau Docker
pour tout le monde, c'est Docker qui masque celles des clients devant le proxy : installer le proxy sur la machine.

`pnpm e2e:proxy` vérifie les deux montages en conteneur avec un vrai Caddy et un certificat local : cookies
`__Host-` et `Secure` dans Chromium, WebSocket chiffré, adresses distinctes, en-tête inventé par le client ignoré.

## Retirer l'administration

`pnpm invite demote <pseudo>` (en conteneur : `docker exec tripot-8790 /nodejs/bin/node apps/server/dist/invite-cli.js
demote <pseudo>`). Serveur allumé, l'effet est immédiat : ses pages ouvertes se reconnectent sans l'administration, il ne
mène plus aucune salle, et les liens en attente qu'il a créés (administration, invitation, mot de passe) sont annulés.
Les liens d'administration et de mot de passe créés par une version d'avant n'ont pas d'auteur connu : ils sont annulés aussi. Le journal
d'administration garde une ligne. L'hôte garde toujours son rôle. Les comptes qu'il a créés, administrateurs compris,
restent : la commande liste les autres administrateurs, à retirer un par un.

## Supprimer un compte

Tout de suite : ses pages se ferment, ses sessions, son mot de passe et les liens qu'il a créés ne valent plus rien, une
connexion en cours de vérification échoue. Son pseudo redevient libre et ne rend rien à qui le reprend. Il sort de sa salle ;
celle qu'il menait passe à un autre administrateur présent dedans, sinon elle ferme. Une partie en cours continue avec « Compte
supprimé » à sa place.

Il ne reste ni son pseudo ni son identifiant dans le dossier de données : comptes, sessions, liens, salles, messages, journal
d'administration et copies mises de côté sont nettoyés. Le journal note qu'un compte a été supprimé, et par qui, pas lequel. Si le
disque est plein, le nettoyage recommence jusqu'à réussir.

Hors de portée du serveur : le journal du conteneur (deux fichiers de 5 Mo qui tournent, où figurent pseudos et adresses de
connexion ; `docker rm` les efface) et tes propres sauvegardes du dossier de données.

## Accès perdu

`pnpm invite host` donne un lien, valable une heure, pour choisir un nouveau mot de passe d'hôte. Il marche
serveur allumé ou éteint, et rouvre le compte s'il était désactivé. Qui peut lancer cette commande peut lire
les données : l'accès à la machine reste la clé de tout. En conteneur :
`docker exec <nom> /nodejs/bin/node apps/server/dist/invite-cli.js host`.

## Passage des invitations aux comptes (0.7.3)

Personne n'est enfermé dehors, et rien n'est à préparer :

- une ancienne invitation personnelle reste valable, sans limite de durée, mais sert **une seule fois**, à
  créer le compte. Le navigateur qui l'avait déjà la présente tout seul. L'ancien lien d'hôte crée le compte
  administrateur ;
- tant qu'aucun administrateur n'existe, chaque démarrage affiche en console un lien neuf (24 heures) ;
- dans une partie en cours, chacun retrouve sa place : par son invitation personnelle ou, s'il était venu par
  un lien de salle, par le jeton de place de son onglet, pendant trente jours ;
- `data/avant-comptes/` garde une copie des fichiers d'avant, pour revenir à la 0.7.2 ;
- les invitations personnelles donnaient toutes l'administration ; désormais seul l'hôte l'a. Pour quelqu'un
  d'autre : `pnpm invite create <nom> --admin`.

## Revue indépendante du 22 décembre 2026

Aucun moyen trouvé d'entrer sans compte, de prendre le compte d'un autre ou d'obtenir l'administration sans lien
valable. Huit points corrigés, chacun avec un test qui échouait avant (`accounts/revue.test.ts`), et les scripts
du relecteur rejoués ensuite :

| N° | Point | Correction |
|---|---|---|
| 1 | Un disque plein arrêtait le serveur ; le journal pouvait le remplir | Écritures qui n'arrêtent rien et recommencent ; journal borné |
| 2 | Un compte ordinaire bloquait les connexions des navigateurs neufs | File équitable, contrôles gratuits avant tout calcul, essais réussis comptés |
| 3 | 800 prises muettes fermaient le site | Tri par adresse, dix secondes pour parler |
| 4 | `X-Forwarded-For` ignoré derrière un conteneur | Proxys déclarés, avertissement au journal |
| 5 | Pseudos sosies ou invisibles | Lettres latines, comparaison à l'œil |
| 6 | Un lien de mot de passe survivait au changement de mot de passe | Annulé |
| 7 | Un ancien lien d'hôte pouvait rester actif | Refusé dès qu'un administrateur existe |
| 8 | Des WebSocket anonymes prenaient la place des joueurs | Plafond à part |

## Limites connues

- **HTTP sans TLS** : derrière un VPN, le trafic est chiffré entre les machines, mais le cookie n'est pas
  `Secure`. Avec un proxy HTTPS, donner `TRIPOT_PUBLIC_URL=https://…` : seuls les cookies `Secure` sont alors
  acceptés.
- **Cookies et ports** : un cookie ne distingue pas les ports. Un autre service de la même adresse IP, s'il est
  malveillant, reçoit celui de Tripot. Un nom de domaine à part l'évite.
- **Nom de domaine détourné vers le serveur** (« DNS rebinding ») : un site extérieur ouvert par un joueur
  pourrait essayer des mots de passe à travers son navigateur, sous les mêmes limites, sans jamais avoir ses
  cookies. Donner `TRIPOT_PUBLIC_URL` (ou `TRIPOT_ALLOWED_ORIGINS`) ferme cette voie ; sans l'une des deux, elle
  reste ouverte.
- **Même adresse qu'un acharné** : à son adresse exacte, qui ouvre des milliers de prises par seconde peut encore
  faire échouer une demande de temps en temps. Les autres adresses ne sentent rien.
- **Disque plein** : une session coupée pendant la panne revient si le serveur redémarre avant d'avoir pu
  l'écrire. Libérer le disque d'abord, redémarrer ensuite.
- **Pseudos pris** : le porteur d'une invitation peut apprendre qu'un pseudo existe, un essai par seconde.
- **Attaque pendant une première connexion** : sur un PC neuf, à la même adresse qu'un acharné qui vise ce
  pseudo précis, un joueur peut attendre son tour. Un lien de mot de passe de l'hôte passe outre.
- **Lien de salle partagé** : n'importe qui l'ayant peut entrer tant qu'il y a une chaise, occuper les places libres et
  lire le chat. L'hôte le voit, expulse et change le lien.
- **Porte fermée et nouveau lien** ne visent que les nouveaux. Un invité déjà venu, même parti depuis longtemps, revient
  avec son navigateur tant que la salle existe : c'est ce qui évite à un ami coupé de redemander un lien. L'hôte le voit
  arriver et peut l'expulser ; pour écarter tout le monde, il ferme la salle.
- **Table remplie par une seule personne** : avec le lien et plusieurs navigateurs, on peut occuper toutes les chaises,
  comme le feraient des amis derrière la même box. L'hôte expulse et change le lien.
- **Voisin de box acharné** : à la même adresse et avec le lien, il peut faire attendre quelques secondes un nouvel ami,
  ou retarder de vingt secondes une demande de reprise depuis un autre navigateur.
  Ceux qui sont assis ne sentent rien.
- **Adresses des invités** : elles ne sont pas écrites sur le disque ; après un redémarrage, le plafond par adresse ne
  recompte chacun qu'à son retour.
- **Pseudos de comptes** : un invité qui essaie des pseudos peut apprendre que l'un d'eux est réservé, un essai toutes les
  cinq secondes.
- **Cookie d'invité** : il ne change pas chaque jour comme celui des comptes. Copié, il donne la place dans cette salle,
  jusqu'à sa fermeture ; le dernier navigateur ouvert prend la main et l'autre le voit.
- **Session d'administrateur volée** : elle permet d'inviter, y compris de nouveaux administrateurs, de désactiver et de créer des liens de mot de passe,
  donc de prendre n'importe quel compte ordinaire, sans redemander le mot de passe. Elle peut aussi supprimer des comptes
  ordinaires, pour de bon. Contre un autre administrateur, seule celle de l'hôte du site peut quelque chose : le supprimer.
- Pas de second facteur, ni d'alerte lors d'une connexion depuis un nouvel appareil.
- Pas de protection contre un déni de service venu d'Internet : rester derrière le VPN ou un proxy TLS.
- `pnpm audit` au 22 décembre 2026 : aucune vulnérabilité connue, outils de développement compris. À relancer
  avant d'exposer le serveur.
