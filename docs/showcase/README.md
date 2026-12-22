# Tripot 0.6.0 en images

- **MonoFlop est un jeu à part entière** : une île sculptée, 38 galets, ses règles, ses prix, ses pions. Plus rien du plateau carré d'avant.
- **Jour de paie** se joue sur un bloc-calendrier, à la table de la cuisine ; **TheStick** dans un théâtre de papier.
- **Le lobby** est devenu l'arrière-salle du Tripot ; les affiches sont de vraies images des jeux.
- **Corrigé** : cagnotte (taxes et amendes seulement), reconnexion après coupure, dés qui mentaient, administration qui annonçait un refus à tort, joueur inactif qui bloquait la table.
- **Endurance** : l'équivalent de trois heures de jeu sans recharger la page, mémoire stable (tableau en bas).

## MonoFlop

| Avant (0.5.0) | Après (0.6.0) |
|---|---|
| ![Avant](monoflop-avant.png) | ![Après](monoflop.png) |

![Un tour de jeu](monoflop.gif)

Film en meilleure qualité : [`monoflop.webm`](monoflop.webm).

![Les dés](monoflop-des.png)
![Le pion avance, la caméra suit](monoflop-pion.png)
![Fiche d'un terrain](monoflop-fiche.png)

## Jour de paie

![Le calendrier](jour-de-paie.png)
![Un tour de jeu](jour-de-paie.gif)

## TheStick

![Combat](thestick.gif)

| Les Toits | L'Usine | Le Volcan |
|---|---|---|
| ![Toits](thestick-toits.png) | ![Usine](thestick-usine.png) | ![Volcan](thestick-volcan.png) |

## Le lobby, la salle, l'administration

![Lobby](lobby.png)
![Salle d'attente](salle.png)
![Administration](admin.png)

## Essayer, mettre à jour

```sh
scripts/try-tag.sh v0.6.0       # copie à part, http://127.0.0.1:8790, le lien d'hôte s'affiche
```

```sh
git switch main && git merge --ff-only v0.6.0 && pnpm install && pnpm build && pnpm start
```

Une partie de MonoFlop commencée avant la 0.6.0 ne peut pas reprendre (le plateau a changé) : sa salle
revient en attente. Jour de paie reprend là où il en était.

## Endurance

`pnpm soak` : 72 parties complètes des trois jeux, 3 h de jeu en 32 minutes (temps accéléré, TheStick
en temps réel), avec retour à la salle entre chaque, sans recharger la page.

| Mesure | Au début | À mi-parcours | À la fin |
|---|---:|---:|---:|
| Tas JavaScript après nettoyage (Mo) | 7,5 | 11,8 | 12,3 |
| Nœuds DOM | 260 | 346 | 363 |
| Écouteurs d'événements | 69 | 70 | 70 |
| Contextes WebGL dans la salle | 0 | 1 | 1 |
| Géométries en jeu (MonoFlop, Jour de paie, TheStick) | 102, 77, 24 | 102, 77, 24 | 103, 77, 24 |
| Textures en jeu | 47, 34, 25 | 47, 34, 25 | 47, 34, 25 |
| Mémoire du serveur (Mo) | 81 | 104 | 109 |

Le demi-mégaoctet gagné en seconde moitié est du code compilé par le navigateur, pas des objets
oubliés (vérifié sur neuf parties, en comparant deux photos du tas). Le contexte WebGL restant est celui, unique, que
Pixi garde pour ses tests.

`pnpm soak:server` : le serveur dans son image Docker, limité à 160 Mo, 105 parties en 10 minutes
réelles : 34 Mo au début, 40 à mi-parcours, 41 à la fin.

En durée réelle (`pnpm soak --real`), le premier essai s'est arrêté à 32 minutes sur les 3 h prévues,
après 15 parties : il a été coupé avec la session qui l'avait lancé, sans panne du jeu. Le navigateur
était stable (tas de 10,2 à 10,4 Mo) ; le serveur montait encore (87 à 102 Mo), trop tôt pour y voir le
palier de 109 Mo atteint en temps accéléré. Il se lance maintenant dans un service à part, avec `scripts/soak/detached.sh <version>`, qui réécrit
son résultat après chaque partie.

Budget par image (code seul, 1920 × 1080, qualité haute) : MonoFlop 1,4 ms et 297 appels de dessin,
Jour de paie 0,8 ms et 198, TheStick 1,1 ms et 12.

Images prises dans Chromium sur la build de production. Cette machine n'a pas de carte graphique : les
plateaux sont filmés image par image, à leur vraie cadence, et le ping affiché est gonflé par le rendu
logiciel. Les images par seconde sont à vérifier chez toi : touche **F2** en jeu.
