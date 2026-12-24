# Une partie portée par un ami : ce qui est mesuré

24 décembre 2026. Plan et choix : [`ami-hote-plan.md`](ami-hote-plan.md). Quatre joueurs : Ana mène la salle à côté du serveur ; Bob, Cléo et Dan sont voisins (20 ms entre eux) et loin d'elle.
Vrais Chromium, vrai serveur, chacun dans son réseau derrière une box simulée qui traduit les adresses ; chaque paquet IP est retardé ou perdu pour de bon (`scripts/ami/`). Machine partagée et chargée : les temps de calcul sont plutôt trop hauts.

## En bref

- **Cela marche** entre joueurs voisins : 20 à 40 ms au lieu de 300, dans les quatre jeux.
- **Une coupure sèche** arrête la partie environ une seconde (deux si c'est le câble, jusqu'à trois si le réseau perd des paquets) ; on y perd moins d'un quart de seconde de jeu, et rien sur un plateau.
- **Le portable de l'ami** : moins de 5 % d'un cœur, sauf TheHeist, 10 à 19 % à quatre et environ 30 % à six.
- **La grande inconnue** : de vraies box. Rien n'a été essayé hors de cette machine.

## Le ping

| Serveur à | Sans l'option, Bob voit | Bob porte : ses voisins voient | Ana, près du serveur, voit |
|---|---|---|---|
| 40 ms | 40 ms | 26 ms | 40 ms |
| 300 ms | 300 ms | 21 à 40 ms | 300 ms |
| 560 ms | 560 ms | 30 à 67 ms | 560 ms |

Ana perd ce que les autres gagnent : c'est elle qui est loin, maintenant. Le conseil affiché à l'hôte donne la moyenne et le pire pour chaque choix, il ne choisit rien.
Du oui de chacun à « Bob peut porter » : 0,9 s à 40 ms, 3 à 4 s à 300 ms, 6 s à 560 ms.

## Quand ça change de main (TheStick)

« Arrêt » : le plus long moment sans image neuve à l'écran. « Perdu » : le temps de jeu qui disparaît.

| Essai | Arrêt | Perdu |
|---|---|---|
| Porteur tué net, serveur à 300 ms | 0,9 s | 67 à 133 ms |
| Le suivant tué aussi | 0,6 à 1,2 s | 0 à 233 ms |
| Porteur tué, 560 ms | 1,15 s | 100 ms |
| Porteur tué, 560 ms et 2 % de paquets perdus | 1,2 à 3,2 s | 0 à 67 ms |
| Câble débranché 5 s ; l'ancien porteur revient en joueur, 10 s plus tard | 1,9 à 2,0 s | 67 à 100 ms |
| L'hôte passe la partie de Bob à Cléo | 0,1 à 0,5 s à 300 ms, jusqu'à 0,7 s à 560 ms | 0 |
| L'hôte la reprend au serveur | 0,4 s à 300 ms, 0,7 s à 560 ms | 0 |

Au lancement, chaque page charge aussi son décor. Sur cette machine sans carte graphique, elle reste figée jusqu'à douze secondes à MonoFlop ; le serveur attend donc trente secondes
le premier signe du porteur avant de confier la partie à un autre.

Deux voisins derrière des box « symétriques » (les plus fermées) : le jeu essaie, dit « La liaison directe ne passe pas entre Bob et Ana, Dan, Cléo… » et la partie se lance sur le serveur.
Option éteinte : aucun fichier de plus chargé, aucun paquet vers le serveur STUN.

## TheHeist

Serveur à 300 ms, casino, quatre joueurs. Bob porte ; Cléo et Dan voient 23 ms au lieu de 300.

| Essai | Arrêt | Perdu |
|---|---|---|
| Porteur tué net | 1,1 s | 0,18 s |
| Le suivant tué aussi | 0,8 à 1,1 s | 0 |
| L'hôte passe la partie de Bob à Cléo | 0,2 à 0,5 s | 0 |
| L'hôte la reprend au serveur | 0,4 à 0,7 s | 0 |

## Les plateaux

Serveur à 300 ms, trois joueurs, Bob porte.

| Jeu | Réponse à un coup de Cléo | Porteur tué : la suite en |
|---|---|---|
| MonoFlop | 0,04 à 0,20 s (0,34 s par le serveur) | 0,6 à 0,9 s |
| Jour de paie | 0,19 à 0,24 s | 0,8 s |


Un coup n'est montré qu'une fois sa copie chez le remplaçant : aucun coup vu n'a disparu quand le porteur est tué.

## Ce que porter coûte

`pnpm ami:charge` : le vrai moteur et de vrais clients, à horloge simulée, seul le travail du porteur est compté.

| Jeu | Joueurs | Un cœur | Montée |
|---|---|---|---|
| TheStick | 2 / 4 | 4 à 6 % / 3 à 5 % | 6,5 / 12,1 ko/s |
| TheHeist | 2 / 4 / 6 | 11 % / 12 à 19 % / 30 % | 14,3 / 21,0 / 28,8 ko/s |
| MonoFlop | 2 / 4 / 6 | 0,3 à 0,4 % | 3,4 / 4,9 / 5,9 ko/s |
| Jour de paie | 2 / 4 / 6 | 0,4 à 0,6 % | 6,5 / 10,3 / 13,2 ko/s |

Dans un vrai Chromium, compté par le système, à quatre joueurs : TheStick 4,5 à 4,7 % d'un cœur et 9 à 10 ko/s, TheHeist 10 à 13,5 % et 15 à 17 ko/s, MonoFlop 0,2 à 1 %, Jour de paie 0,7 à 1,3 % (trois joueurs).

À TheHeist, la moitié du temps part dans la vue des vigiles : qui voit qui, rayon par rayon. Le moteur n'a pas été touché.
Une copie pèse 0,8 Ko à TheStick, 2,5 à 3 Ko à TheHeist : quatre fois par seconde au remplaçant, une fois au serveur.
La page de tous s'alourdit de 3,7 Ko (moins de 1 %) ; le reste ne se charge que dans une salle où l'option sert.

## Pas vérifié

- De vraies box, de vrais fournisseurs, un vrai Wi-Fi : c'est la grande inconnue. Sans relais, certains couples de joueurs ne se relieront pas.
- Le relais de Cloudflare : écrit, essayé contre un faux service seulement.
- Firefox, Safari et les téléphones.
- Des humains : ni le ressenti d'une coupure, ni la clarté des phrases.
- Le bruit du ventilateur d'un vrai portable.
