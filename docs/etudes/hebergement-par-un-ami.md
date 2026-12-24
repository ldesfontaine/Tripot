# Un ami clique, son navigateur héberge

23 décembre 2026. Étude et prototype jetable : le jeu lui-même n'a pas changé. Choix déjà fait : **gratuit, rien à installer, aucun port à ouvrir**.

**En bref.** C'est faisable, et gratuit. Le prototype relie quatre navigateurs, fait tourner le vrai moteur de TheStick chez l'un d'eux et survit à son départ. Je conseille de le faire **pour TheStick d'abord**. Pour TheHeist, l'hôte
pourrait savoir où est tout le monde : entre amis de confiance seulement. Les jeux de plateau n'en ont pas besoin.

## Qui aurait quel ping

Cas étudié : le serveur et toi en France, les amis en Nouvelle-Calédonie, à 560 ms.

| La partie tourne | Amis entre eux | Toi, si tu joues |
|---|---|---|
| Sur ton serveur, comme aujourd'hui | 560 ms | presque rien |
| **Chez un ami, en direct** | **5 à 40 ms** (estimé), 0 pour l'hôte | **560 ms**, le même chemin à l'envers, pas 400 |
| Chez un ami, par ton serveur en relais | **1 120 ms** : deux fois le trajet | 560 ms |
| *Pour comparer : serveur loué à Sydney, 5 $/mois* | *30 à 60 ms (estimé)* | *270 à 320 ms (estimé)* |

560 ms semble long : Nouméa–Sydney se mesure à 23 à 45 ms [1] et Paris–Sydney à 248 à 285 [2], soit environ 300 bout à bout. Un détour ou un wifi chargé peut l'expliquer.

L'anti-lag cache déjà les ratés (mon geste répond tout de suite, les autres ne sautent plus), pas la distance : à 560 ms on voit les autres là où ils étaient plus d'une demi-seconde plus tôt.

## 1. Traverser les box

- **Comment** : WebRTC. Un serveur STUN dit à chacun son adresse publique, puis les deux box s'ouvrent l'une vers l'autre. Celui de Cloudflare est gratuit et sans limite [3].
- **Échecs.** Les seules vraies mesures trouvées sont anciennes : **18 à 22 %** des appels avaient besoin d'un relais (2016 et 2017) [4][5]. Tailscale estime plus de 90 % de réussite, sans mesure [6]. Avec trois invités et 20 % d'échec chacun,
  **une partie sur deux** aurait au moins un joueur à relayer. Le relais n'est donc pas une option.
- **Adresses partagées (CGNAT).** Australie : 24 fournisseurs sur 53 en utilisent, dont Aussie Broadband et Superloop ; pas Telstra, Optus ni TPG [7]. Nouvelle-Calédonie : **rien trouvé**. Le CGNAT passe en général ; le cas pénible est celui de deux amis derrière le même,
  s'il ne sait pas renvoyer le trafic vers lui-même [6].

**Le secours gratuit**

| Relais | Ping entre amis | Ce qu'il faut |
|---|---|---|
| **Cloudflare TURN** | proche du direct s'il passe par leur site de Nouméa [8] ou de Sydney, à vérifier | un compte, et notre serveur qui donne des clés de courte durée. **1 000 Go gratuits**, puis 0,05 $/Go [3]. Une partie relayée consomme environ 10 Mo par heure et par joueur. La page ne dit pas si le quota revient chaque mois |
| Ton serveur, en WebSocket sur le 443 | 1 120 ms | rien à ouvrir, Caddy le laisse passer. Mais c'est **pire que de jouer chez toi** |
| Ton propre serveur TURN | 1 120 ms aussi | ouvrir des ports, ou partager le 443, ce que Caddy ne fait pas seul |

**Conseil** : direct, sinon Cloudflare, sinon la partie reste sur ton serveur comme aujourd'hui. Pas de relais maison.

## 2. Le moteur dans le navigateur de l'hôte

La salle, le chat, les pseudos et les réglages **restent sur le serveur**. Seule la partie en temps réel déménage, donc peu de choses sortent de `apps/server` :

| Fichier | Que faire |
|---|---|
| `realtime.ts` (22 lignes) | le déplacer dans `packages/shared` |
| `rateLimit.ts` | en partager le compteur : l'hôte doit aussi se protéger des invités |
| `server.ts` | sortir la boucle des parties (`realtimeTick`) et la réception des paquets, dans un fichier commun aux deux |
| `lobby.ts` | reste, mais apprend qu'une partie peut tourner ailleurs : départ, pause, abandon, résultat, changement d'hôte |

À ajouter : messages de mise en relation dans `packages/shared/src/protocol.ts`, un second chemin dans `apps/client/src/net/client.ts`, l'ouvrier, la liaison WebRTC, le bouton. **Rien à toucher** dans les moteurs (`packages/shared/src/games`), l'anti-lag, les comptes et les invitations.
Ordre de grandeur : 1 000 à 1 500 lignes avec les essais.

## 3. L'hôte

- **Charge** : 1 à 1,5 % d'un cœur pour TheStick à quatre ; il envoie environ 2 ko/s par invité.
- **Onglet derrière un autre** : la page tombe à 1 ou 2 battements par seconde, mais l'ouvrier garde ses 250 et le canal WebRTC ses 60 messages par seconde. **La partie des autres continue**, mesuré aussi après six minutes. Le mode économie d'énergie ne gèle pas un onglet qui a un canal WebRTC ouvert [9]. PC en veille : tout s'arrête.
- **Il part** : dans le prototype, un autre a repris la partie en **0,2 s**, avec le même monde (23 ko à garder en double chez le suivant). Un départ brutal prendrait plutôt 2 ou 3 s, le temps de s'en apercevoir. À TheHeist, c'est plus de travail, et le remplaçant recevrait lui aussi tous les secrets.
- **Triche.** À TheStick, tout est déjà à l'écran : il peut fausser un score, pas espionner. À **TheHeist, il peut lire la place de chacun**, et on ne peut pas l'empêcher.
- **Avantage** : 0 ms de ping contre 20 à 40. Peu sensible avec l'anti-lag.
- **Adresses IP.** En direct, l'hôte voit celle de chaque invité, et chaque invité celle de l'hôte. Les invités ne se voient pas entre eux, sauf si l'on mesure tous les pings deux à deux. Tout passer par Cloudflare les cache. Il faut l'écrire à côté du bouton.
- **Sécurité** : les données reçues viennent alors d'un ami, plus du serveur. Le client devra les vérifier comme le serveur vérifie les siennes.

## 4. Et si tu n'es pas là ?

Ton serveur reste nécessaire : page du jeu, lien de salle, pseudos, mise en relation (24 petits messages à quatre), clés du relais, reprise. Toi, non. S'il tombe en pleine partie, elle peut finir.
**Mais aujourd'hui, seul un administrateur peut créer une salle.** Il faudra autoriser certains comptes, sinon tes amis ne pourront rien lancer sans toi.

## 5. Choisir l'hôte tout seul

Chacun mesure son ping vers les autres et vers ton serveur, et l'on prend **la plus petite somme**. Regarder le pire ping ne marche pas : dès que tu joues, il vaut 560 pour tout le monde. Le prototype a bien choisi un ami (somme 602, contre 1 683 pour la France).
Le jeu **propose**, l'ami accepte d'un clic. Si le gain est faible, on reste sur ton serveur.

## Recommandation

**Oui, pour TheStick**, avec Cloudflare en secours et ton serveur en dernier recours. TheHeist ensuite, avec un avertissement clair.

**Première petite étape** : une page de test, sans jeu. Deux amis l'ouvrent et elle dit : « reliés en direct », « par relais » ou « impossible », avec le ping. C'est gratuit, une centaine de lignes, et cela répond à la seule vraie inconnue : **est-ce que ça passe chez eux ?**

**À décider** : d'accord pour un compte Cloudflare gratuit ? Quels amis peuvent créer une salle sans toi ? TheHeist hébergé par un ami, avec avertissement, ou jamais ?

## Ce que le prototype ne prouve pas

Quatre navigateurs sur une seule machine, sans box entre eux, avec des retards simulés : la traversée des box, le relais, Firefox, Safari et les téléphones ne sont pas essayés. Un canal ne se confie à un ouvrier qu'à sa création : vu dans Chromium, à vérifier ailleurs.
Code : branche locale `ldesfontaine/proto-ami-hote`.

## Sources, ouvertes le 23 décembre 2026

[1] [GeoCables](http://www.geocables.com/cable/gondwana-1) · [2] [WonderNetwork](https://wondernetwork.com/pings/Paris/Sydney) · [3] [Cloudflare, STUN et TURN](https://developers.cloudflare.com/realtime/turn/faq/) · [4] [webrtcHacks, 2016](https://webrtchacks.com/usage-stats/) ·
[5] mesure appear.in de 2017, citée par [Lumnd](https://www.lumnd.com/insights/webrtc-turn-relay-percentage/) · [6] [Tailscale](https://tailscale.com/blog/how-nat-traversal-works) · [7] [NBN Tracker](https://nbntracker.au/providers) · [8] [Cloudflare, liste des sites](https://www.cloudflarestatus.com/locations) ·
[9] [Chrome, économie d'énergie](https://developer.chrome.com/blog/freezing-on-energy-saver) · prix de comparaison : [Vultr](https://api.vultr.com/v2/plans?per_page=100&type=vc2)

## Suite : ce qui est décidé, et ce que doit savoir qui l'écrira

**Décidé.** Pour les quatre jeux, dans cet ordre : socle et TheStick, jeux de plateau, TheHeist. L'hôte se choisit à la main dans l'administration de la salle, « serveur » par défaut ; les pings sont un conseil. Rien ne propose l'option d'elle-même.
Le passage automatique ne sert qu'à une coupure de l'hôte. Option éteinte pour tout le site par défaut ; relais prévu mais éteint. L'ami choisi accepte d'abord. Pas de page de test : le jeu essaie la liaison lui-même et dit si elle ne passe pas.

**Point de départ.** La branche `ldesfontaine/tripot-reunion-antilag`, protocole 11. Le prototype est à relire, pas à fusionner.

**Pièges rencontrés**
- `RTCDataChannel` se confie à un ouvrier **juste après sa création**, jamais après un premier envoi. D'où un canal neuf par hôte, au numéro convenu d'avance.
- La page du prototype n'avait pas de politique de sécurité (CSP). La nôtre n'a pas été essayée avec WebRTC.
- Playwright force l'onglet « visible », et le Chromium sans fenêtre aussi. Pour un onglet vraiment caché, voir `prototypes/cache.ts` : Chrome entier, piloté sans Playwright.
- `scripts/gel/routeur.py` donne à chaque navigateur sa propre adresse et de vraies pertes : c'est le bon banc pour WebRTC, et il reste à faire.

**Reprise**
- TheStick : le monde se copie tel quel. Le prototype augmente le numéro de manche pour repartir d'un réseau neuf : c'est un détour. Il faut un **numéro d'hôte** dans chaque message, sinon un ancien hôte qui revient parlerait encore.
- Un client du module refuse tout instantané plus vieux que le dernier : au changement d'hôte, il faut un `NetClient` et un `NetHost` neufs.
- TheHeist : le monde contient des objets à méthodes (`space`, `nav`, carte) et la mémoire de chaque joueur (`Viewer`, dans `table.ts`) est à côté. Il lui faut une vraie sauvegarde.
- **Un seul arbitre** : c'est au serveur de dire qui est l'hôte. Deux joueurs qui ne voient plus l'hôte ne doivent pas en nommer deux.
- WebRTC peut mettre plusieurs secondes à déclarer une coupure. Mieux vaut compter le silence des instantanés.

**Données hostiles.** `readSnapshot` borne déjà lignes et colonnes, mais pas les valeurs. Le plus dangereux est la vue JSON : à TheStick, `trust()` **adopte le terrain reçu** quand il diffère. Venu d'un ami, il faut le refuser. Pseudos, places et équipes doivent venir de la salle, jamais de l'hôte.
Prévoir aussi une taille maximale par message et une limite de débit dans les deux sens.

**Jeux de plateau.** Un moteur reçoit son hasard et son heure (`GameCtx`). Le temps qui passe et le tour des absents sont dans `lobby.ts` (`tickGame`), comme la garantie qu'aucun coup n'est perdu ni joué deux fois. C'est cela qu'il faut reproduire chez l'hôte, plus que les règles.
L'état complet contient les cartes cachées : l'hôte et son remplaçant peuvent les lire. À dire aussi pour ces jeux, pas seulement pour TheHeist.
