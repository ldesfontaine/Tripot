# Jeu surprise : rapport

Ne pas montrer à Lucas avant la sortie. Concept et choix : [`CONCEPT.md`](CONCEPT.md).

**Jouable, seul et jusqu'à six, du début à la fin.** Pas de tag, rien de poussé, commits locaux sur `tripot-surprise`.

**Les Bernards** : des bernard-l'ermite d'égout cambriolent une ville de nuit. L'objet volé est à la fois le
déguisement, l'outil, le butin et le fardeau. Trois nuits, 32 objets, 10 mues, environ 16 minutes.

| | |
|---|---|
| ![](captures/cuvette.png) | ![](captures/vigile.png) |
| ![](captures/interface.png) | ![](captures/village.png) |

Films (moteur réel, robots) : [`poursuite.webm`](captures/poursuite.webm), [`voitures.webm`](captures/voitures.webm).

## Lancer

```sh
pnpm install && pnpm build
TRIPOT_PORT=8797 TRIPOT_DATA_DIR=/tmp/tripot-surprise pnpm start     # ouvrir le lien d'hôte, quatrième affiche
```

Simuler un joueur loin : ajouter `TRIPOT_LAG_MS=75 TRIPOT_JITTER_MS=15 TRIPOT_LOSS=0.02` (300 ms affichés).
Partie courte pour essayer : 2 nuits de 60 s dans les réglages de la salle.

## Vérifié

| Quoi | Résultat |
|---|---|
| Moteur et réseau (`vitest`) | 43 tests du jeu. Suite complète : 296, dont un échec aléatoire sur les dés (voir plus bas). |
| `pnpm e2e:bernards` | Seul : touches, menu, pause, touche changée, premier vol, rechargement de page. À deux avec latence : mon crabe bouge d'abord chez moi, un joueur coupé ne retient personne. |
| Partie entière par l'interface | Deux nuits, mue, fin, « Rejouer » : `scripts/bernards/fin.ts` |
| Trois autres jeux | `e2e`, `e2e:jdp`, `e2e:thestick` : passent. Aucun de leurs fichiers n'est modifié. |
| Endurance | 13 parties de suite, 27 min, sans recharger : tas 7,5 puis 8,5 Mo, 12 textures, serveur stable à 144 Mo. Le temps réel ne s'accélère pas ; les robots sans écran, eux, jouent en accéléré. |
| Rendu, 6 joueurs, 1080p, qualité haute | 1,3 ms de calcul, 116 appels de dessin, 298 535 triangles |
| Serveur, 6 joueurs, nuit 3 | 0,2 ms par tick, 5,5 ms au pire |

**Les images par seconde ne sont pas mesurées** : cette machine n'a pas de carte graphique. À vérifier sur un vrai
PC avec F2. Si ça rame, la qualité automatique descend d'elle-même de trois crans.

### Latence (gigue ± 20 ms, perte 2 %)

| Aller-retour | Réaction à mes touches | Correction médiane | Écarts > 30 cm | Prises injustes à l'écran |
|---|---:|---:|---:|---:|
| 0 ms | même tick | 0,2 cm | 0 % | 0 sur 21 |
| 150 ms | même tick | 0,1 cm | 0 % | 0 sur 10 |
| 300 ms | même tick | 0,1 cm | 0 % | 0 sur 7 |
| 400 ms | même tick | 0,1 cm | 0 % | 0 sur 8 |
| 20 ms et 300 ms ensemble | même tick | 0,1 cm | 0,3 % et 0,1 % | 0 |

À noter : un joueur loin se fait prendre environ deux à trois fois moins souvent. C'est le prix d'un arbitrage qui croit son
écran. En coopération, cela ne vole rien à personne.

## Ce que des agents ont dit en jouant

Quatre agents Sonnet 5.6, sans explication, dans un vrai navigateur au ralenti (`scripts/bernards/playtest.ts`).
Ils disent si c'est **compréhensible**, pas si c'est drôle.

- Compris dès la première commande : trouver un objet, s'installer, rapporter.
- Moments pénibles du premier tour, corrigés : coquille invisible quand l'image rame (vrai bug), consigne par-dessus le
  score, boutons de fin coupés, menu ouvert par le bas, valeur des objets inconnue, capture sans explication, objectif de
  la deuxième nuit décourageant, humains hors champ.
- La quatrième joueuse, après ces corrections, a compris presque tout et réussi la première nuit (30 sur 21), pas la
  seconde (42 sur 65). Elle cherchait les grosses prises à l'aveugle, d'où le flair (touche C), ajouté ensuite, avec le
  passage sous les tables et le conseil sur « pincer ». **Ces trois ajouts n'ont été rejoués que par moi.**
- Sans que rien ne soit écrit : un passant assis sur la cuvette volée et emporté avec, un ballon habité qu'on tire,
  quatre curieux entassés autour d'un crabe tassé, un vigile par terre sans que personne n'ait rien fait.

## Ce qui reste faible

- **Le rire n'est pas prouvé.** Aucun humain n'a joué. À regarder : est-ce qu'on relance après la première partie ?
- **Équilibrage réglé sur des robots.** Une foule trop calme ou trop sévère se corrige dans `sim.ts` (`GOALS`,
  `LEVEL_AT`, `LUNGE`) et `humans.ts` (`KINDS`), ou par le réglage « Les gens ».
- **Sons et musique jamais entendus**, seulement écrits : volumes à vérifier à l'oreille.
- **Porter à plusieurs** : testé par le moteur, jamais par deux humains à distance.
- **Onglet fermé en pleine partie** : la place est perdue (jeton lié à l'onglet, règle de la plateforme). Recharger la page
  ou perdre la connexion, non.
- **Redémarrage du serveur** : la partie est perdue, comme pour TheStick (les jeux en temps réel ne sont pas sauvegardés).
- Les auvents se découpent en pointillés devant le crabe : lisible, pas joli.

## Changements dans les parties communes

| Fichier | Pourquoi |
|---|---|
| `packages/shared/src/games/registry.ts`, `titles.ts`, `index.ts`, `package.json` (export `./bernards`) | Enregistrer le jeu |
| `apps/client/src/games/registry.ts` | Enregistrer l'écran |
| `apps/client/src/sound.ts` | `tone` et `noise` exportés, rien d'autre |
| `apps/client/src/styles/platform.css`, `art/den.ts`, `public/art/den.webp` | Quatre affiches et quatre lampes au lieu de trois |
| `apps/client/src/ui/home.ts` | Un commentaire |
| `apps/client/src/art/main.ts`, `scripts/art/render.ts` | Affiche du jeu ; une scène ne se joue que si on la demande |
| `scripts/lib/bot-client.ts`, `scripts/soak/run.ts`, `scripts/budget.ts`, `package.json` | Robots, endurance (`--jeux=`), budget, `e2e:bernards` |
| `README.md`, `docs/ARCHITECTURE.md`, `CREDITS.md`, `PLAYTEST.md` | Documentation |

Pour la fusion : si le socle a refait `den.webp`, relancer `pnpm art den bernards`.

## Trouvé en passant, hors de mon périmètre

- `pnpm art` échoue sur la base 0.6.2 : la mise en scène de Jour de paie n'atteint jamais le mois 2.
- `dice.test.ts` (« deux dés… ») échoue au hasard sur la base 0.6.2 ; le socle a un correctif (`77bd14e`).
