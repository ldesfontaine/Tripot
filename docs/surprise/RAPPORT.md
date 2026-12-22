# Jeu surprise : rapport de la bêta

Ne pas montrer à Lucas avant la sortie. Concept et choix : [`CONCEPT.md`](CONCEPT.md).

**Prêt à essayer : tag local `v0.8.0-beta.1`.** Jouable du début à la fin, seul et jusqu'à six. Rien n'est poussé.

**Shell Heist** : casse nocturne coopératif. L'objet volé sert à la fois de cachette, d'outil et de butin, et il
ralentit celui qui le porte. Trois nuits, 32 objets, 10 améliorations, environ 16 minutes.

| | |
|---|---|
| ![](captures/salle.png) | ![](captures/interface.png) |
| ![](captures/place.png) | ![](captures/vigile.png) |

Films (moteur réel, robots) : [`poursuite.webm`](captures/poursuite.webm), [`place.webm`](captures/place.webm).

## Essayer

```sh
scripts/try-tag.sh v0.8.0-beta.1     # copie à part, http://127.0.0.1:8790, le lien d'hôte s'affiche
```

Partie courte : 2 nuits de 60 s dans les réglages de la salle. Joueur loin : `TRIPOT_LAG_MS=75
TRIPOT_JITTER_MS=15 TRIPOT_LOSS=0.02` devant la commande (300 ms affichés).

## Ce qui a changé depuis la première version

- **Nom et ton** : Shell Heist (recherche des noms dans `CONCEPT.md`). Vocabulaire de casse, phrases courtes, aucune
  blague écrite. Affiche refaite : une ruelle, une lampe torche, un distributeur de billets qui s'en va.
- **Tension** : l'ombre compte. On y est repéré deux fois moins vite, l'écran dit « Dans l'ombre » ou « Éclairé », et
  34 à 41 % des rues sont dans l'ombre selon le quartier. Lampes torches au bord net, alerte en trois crans, vue qui
  recule pendant une poursuite.
- **Plusieurs façons de réussir** : un même vol réussit de sept façons (pas feutrés, bruit, éblouissement, danse, télé,
  fumée, pince) et échoue si l'on fonce. C'est un test (`sim.test.ts`).
- **Joueur loin** : il se faisait prendre deux à trois fois moins souvent. Les gardes le repèrent maintenant aussi
  souvent qu'un joueur proche. Robots, 30 manches de 150 s par latence : butin 74, 73 et 70, repérés 89, 107 et 110 fois
  à 0, 150 et 300 ms. Attrapés : 4, 2 et 1 fois, trop peu pour conclure. L'arbitrage croit toujours l'écran du joueur.
- **Deuxième nuit** : objectif adouci. Aux deux derniers cycles, toutes les nuits jouées ont été gagnées.
- **Confort** : touches et manette modifiables, flèche qui suit les rues, raccourci par les égouts, reprise plus près
  après une capture, décor transparent devant soi.

## Vérifié sur cette version

| Quoi | Résultat |
|---|---|
| `vitest`, `typecheck` | 346 tests sur 346, types sans erreur |
| Parcours dans Chromium | Les quatre jeux, `e2e:interface` et `e2e:relance` passent |
| Trois autres jeux | Aucun fichier modifié depuis la v0.7.1, hors un commentaire de l'accueil |
| Rendu, 6 joueurs, 1080p, haute qualité | 1,2 ms de calcul, 117 appels de dessin, 256 887 triangles |
| Serveur, 6 joueurs | 0,06 ms par tick en moyenne, 7,4 ms au pire |
| Endurance | 16 parties des quatre jeux, 14 min, sans recharger : tas de 7,8 à 13,5 Mo puis stable, serveur à 139 Mo. Shell Heist joue en temps réel, les autres en accéléré. |
| Sons | Aucun ne sature, aucun ne dépasse les autres jeux de plus de 2 dB |

### Latence (gigue ± 20 ms, perte 2 %)

| Aller-retour | Réaction à mes touches | Correction médiane | Écarts > 30 cm | Prises injustes à l'écran |
|---|---:|---:|---:|---:|
| 0 ms | même tick | 0,2 cm | 0 % | 0 sur 21 |
| 150 ms | même tick | 0,2 cm | 0 % | 0 sur 18 |
| 300 ms | même tick | 0,1 cm | 0,2 % | 0 sur 22 |
| 400 ms | même tick | 0,1 cm | 0,2 % | 0 sur 14 |
| 20 et 400 ms ensemble | même tick | 0,2 et 0,1 cm | 0,4 et 0,9 % | non mesuré |

## Six cycles jouer, noter, corriger

Des agents Sonnet 5.6 neufs à chaque cycle, sans explication, dans un vrai navigateur au ralenti
(`scripts/bernards/playtest.ts`) : seuls, puis à deux dont un à 300 ms.

- **Dernier cycle** (nouveaux textes) : 4 nuits sur 4 gagnées, aucun défaut bloquant. But, ombre, niveau, objectif et
  étoiles compris. Meilleur moment cité au cycle précédent : porter à deux.
- **Corrigé à la suite, sans être rejoué par des agents** : textes ambigus, alerte expliquée au premier cran, flèche qui
  coupait à travers un bâtiment, amélioration d'un équipier qui ne comptait pas à la livraison, touche E qui envoyait
  dans l'égout au lieu d'aider, étiquettes qui se chevauchaient. Couvert par des tests ou vu à l'écran.

## Ce qui reste faible

- **Aucun humain n'a joué.** Les agents disent si c'est compréhensible, pas si c'est amusant. À regarder : est-ce que
  Lucas relance une partie ?
- **La tension reste douce seul** : une joueuse a gagné sans jamais être prise. Si c'est trop facile, régler
  « Vigilance » sur Forte.
- **Images par seconde non mesurées** : pas de carte graphique ici. À lire avec F2 sur un vrai PC ; la qualité
  automatique descend de trois crans si besoin.
- **Sons jamais entendus**, seulement mesurés.
- **Nuit 3** : longs trajets, une capture y coûte cher.
- **Onglet fermé en pleine partie** ou **serveur redémarré** : la partie est perdue, comme pour TheStick. Recharger la
  page ou perdre la connexion, non.

## Changements dans les parties communes

| Fichier | Pourquoi |
|---|---|
| `packages/shared/src/games/registry.ts`, `titles.ts`, `index.ts`, `package.json` (export `./bernards`) | Enregistrer le jeu |
| `apps/client/src/games/registry.ts` | Enregistrer l'écran |
| `apps/client/src/sound.ts` | `tone` et `noise` exportés, rien d'autre |
| `apps/client/src/styles/platform.css`, `art/den.ts`, `public/art/den.webp` | Quatre affiches et quatre lampes au lieu de trois |
| `apps/client/src/ui/home.ts` | Un commentaire |
| `apps/client/src/art/main.ts`, `scripts/art/render.ts` | Affiche du jeu ; une scène ne se joue que si on la demande |
| `scripts/lib/bot-client.ts`, `lag-proxy.ts` (nouveau), `scripts/soak/run.ts`, `scripts/budget.ts` | Robots, joueur loin, endurance (`--jeux=`), budget d'un seul jeu |
| Les quatre `package.json` | Version 0.8.0-beta.1, `e2e:bernards` |
| `README.md`, `docs/ARCHITECTURE.md`, `CREDITS.md`, `PLAYTEST.md` | Documentation |

Pour la fusion avec la v0.7.2 : si `den.webp` a été refait, relancer `pnpm art den bernards`.
