# Jour de paie v0.6.0 : playtest

Deux parties complètes de 3 mois, réglages par défaut, joueurs Sonnet. **P1** à 4, **P2** à 3.
**[J]** vu en partie · **[M]** vérifié en exécutant le moteur v0.6.0 · **[S]** simulation de robots (600 à 1500 parties) · **[C]** lu dans le code · **[H]** hypothèse.
Le client est en texte : l'écran web n'est cité que d'après le code.

## 1. Bugs

Aucun blocage ni plantage, aucun coup accepté à tort. Les comptes de P1 recollent au journal pour les 4 joueurs.

| Gravité | Bug | Reproduire |
|---|---|---|
| Moyenne | **Facture reçue après sa dernière paie** : jamais payée, mais retirée du score (jusqu'à 900). [M] ; environ 1 % des parties [S] ; pas vu en partie | Dernier mois, tomber sur le 29 (deux lettres) : la 1re est « Covoiturage réussi » (paie, joueur fini), la 2e « Loyer » |
| Moyenne | **Prêt à taux zéro impossible à rembourser** : « Aucun prêt à rembourser » alors que l'état affiche « prêt 0 % 1000 ». L'argent imposé est en plus taxé par le contrôle fiscal. [J] P1 M2 J21, [M] | Piocher « Prêt de la banque à taux zéro », puis `jouer rembourser 1000` |
| Faible | **Pause café** : la règle dit bonus puis dé ; le jeu lance le dé et recule d'abord. Un bonus « avancez » part donc de 2 cases plus bas. [M] | Tomber sur le 23 |
| Faible | **« Soldes : … »** affiché aux petites annonces (10 % de moins, pas les soldes). [M] | Tomber sur le 6, 13 ou 24 sans rien à vendre |
| Faible | **Facture annulée d'avance** : protection invisible dans l'état texte [J] et sur l'écran web [C] | Piocher « Facture annulée » sans facture |
| Outil | Le client texte ne montre ni la règle de la case, ni le compte à rebours d'inactivité, ni la poêle, le matelas ou le coupon. `actions` omet le prix de revente à l'achat (il est dans `etat`). `attendre` rend la main à chaque événement au lieu d'attendre son tour. [J], [C] | — |

**Fausse alerte** : Requin croit la guitare vendue plein tarif (200). C'est bien 250 moins 20 %, mais le prix d'origine n'est pas affiché.

## 2. Anciens défauts (v0.5.0)

| Défaut | État |
|---|---|
| Cartes sans effet | **Corrigé.** 40 lettres, 25 malus, 15 bonus et 20 affaires passés au moteur : ils font ce qui est écrit [M]. Vélo, ping-pong, canapé, barbecue, four, casque et meuble aussi vus en partie [J] |
| Beau-frère jamais remboursé | **Corrigé** (240 rendus sur 3 à 6) [M] |
| Raclette affichée 85 au dernier mois | **Corrigé** : vendue 120 en P2 [J] |
| Facture annulée, dictée du banquier : texte faux | **Corrigé** [M]. **Pause café : en partie** (ordre inversé) |
| Partie figée par un joueur inactif | **Corrigé.** Connecté mais muet : 180 s, puis 10 s par action. Déconnecté : 90 s, puis immédiat. Retour sans gêne [J]. Avertissement 30 s avant : web seulement [C] |
| Dernier joueur seul en fin de partie | **Corrigé** : 3 tours chacun, puis la paie tombe [J] |
| Petites annonces inutiles sans affaire | **Corrigé** [J] |
| Cadeau empoisonné, faux choix | **Corrigé** : les deux options ont été choisies [J] |
| Score estimé, prix de revente | **Corrigé** [J]. « Prochaine vente le N » reste trompeur |
| Affaires trop fortes ou perdantes | **Corrigé en gros** : +23 à +96 de gain moyen ; meuble −28 si on ne le monte pas [S] |
| Sessions de playtest mélangées, journal sans heure | **Corrigé** [J] |

## 3. Plaisir de jeu

Notes : P1 7 / 6,5 / 6 / 5 ; P2 7 / 5,5 / 5. Les 4 rejoueraient après P1 ; après P2, les 3 disent « pas tout de suite ».

**Forts**
- Votes et histoires dans le chat : 4 joueurs sur 4.
- Vendre au bon moment (timbres 50 → 300, canapé et meuble d'affilée) : 4 sur 4.
- Affaires qui réagissent entre elles (casque, four, barbecue), en P2 : 2 sur 3.

**Mous**
- « Lancer, subir, finir » : 4 sur 4. Environ 0,4 choix par tour [S].
- Pari sportif obligatoire et défavorable (−8 par mise) : 3 sur 4.
- Attente de 3 minutes sur l'absent, sans signal : 2 sur 2. Aucun journal ne dit qu'un tour a été joué automatiquement, même après coup.
- Cartes déjà vues à la 2e partie : 2 sur 3. À 3, les votes perdent leur suspense : 2 sur 3.

**Incompris**
- Fin de partie : tous les retardataires de P1 (3 sur 3) ont cru perdre leur dernier salaire. Il est versé ; l'annonce ne le dit pas.
- « Prochaine vente le N » : il faut tomber pile dessus. 3 sur 4.
- Dés de la loterie, du pari et de la pétanque : ni « gagné » ni « perdu ». 3 sur 4.
- Case atteinte en reculant : sans effet, jamais dit. 3 sur 4.
- Contrôle fiscal : les 5 % ne sont pas rappelés. 2 sur 4.
- « Le plus endetté joue en premier » désigne Prudence, qui n'a que le prêt imposé. 3 sur 4.

## 4. Équilibrage et durée

| | P1 (4 joueurs) | P2 (3 joueurs) |
|---|---|---|
| Durée | 14 min 12 | 11 min 53, dont 3 min d'absence |
| Lancers | 98 | 80 |
| Scores | 7795, 6984, 6747, 6270 | 7251, 7032, 6160 |
| Écart premier-dernier | 1525 (20 %) | 1091 (15 %) |

Les agents jouent en quelques secondes. Avec des humains, compter 35 à 50 min à 4 [H : 20 à 30 s par tour].

- **Le loyer (900) décide du perdant.** Les deux derniers des deux parties l'avaient tiré [J]. À 4 : tiré dans 70 % des parties ; qui le tire gagne 2 % du temps et finit dernier 80 % du temps [S].
- **Loyer à 300** : 10 % de victoires, 44 % de dernières places, écart 1130 → 910 [S].
- **Baisser le salaire ne sert à rien** : à 2000, 1500 ou 1000, même écart (1130) et mêmes chances de gagner. Tout le monde touche la même somme [S].
- **Les achats comptent un peu** : un robot qui n'achète jamais gagne 16 % des parties à 4, contre 25 % attendus [S].
- **Un tiers des affaires finit invendu.** Vente possible en passant devant la case : 9 % d'invendus, 0,5 choix par tour au lieu de 0,42 [S].
- **L'emprunt ne sert à rien** : 1000 empruntés en P2, 100 d'intérêts, rien à financer [J]. Hors case banque, on emprunte sans plafond, alors que la case dit « jusqu'à 1000 » [M].
- **Fin limitée** : environ 1,8 joueur sur 4 est coupé, en médiane au 22 du dernier mois. Finir premier n'avantage pas (24 % de victoires) [S].

## 5. Ajustements, par priorité

1. **Loyer** : 900 → 300, ou un loyer égal pour tous à chaque paie, hors pioche.
2. **Annoncer la fin** : « Plus que 3 tours. Ensuite, chacun touche sa paie. »
3. **Écrire le résultat des dés** : « 5 et 6, pas de double : perdu » ; « Requin 2, Flambeur 6 : perdu ».
4. **Vendre en passant** devant une case de vente ; à défaut, écrire « il faut tomber pile sur le 6 ».
5. **Corriger les deux bugs moyens** : aucune carte pour un joueur fini ; prêt à 0 % remboursable.
6. **Pari sportif** : pouvoir refuser, et miser 50, 100 ou 200. Cela donne enfin un usage à l'emprunt [H].
7. **Inactivité** : écrire « Tour de X joué automatiquement » dans le journal ; délai 180 → 90 s [H].
8. **Une parade aux tuiles** (assurance, ou payer pour repiocher) pour ajouter des choix [H].
9. **Textes** : case atteinte en reculant sans effet ; « 5 % de votre argent » au contrôle fiscal ; mugs « vous achètent d'office » ; ordre de la pause café ; « Petites annonces » au lieu de « Soldes » ; prix d'origine barré.
10. **Client de playtest** : règle de la case, compte à rebours, protections ; `attendre` jusqu'à son tour.

**Ne pas faire** : baisser le salaire pour « donner du poids aux choix » (recommandé en v0.5.0). La simulation montre que cela ne change que le pourcentage affiché.

## Limites

- Deux parties, mêmes joueurs : les notes de plaisir sont indicatives. Les robots jouent simplement.
- Vélo, casque et autres affaires testés à l'achat, à la vente et sur leur effet principal, pas dans toutes les combinaisons.
- Joueur qui quitte la partie, 2, 5 ou 6 joueurs, et écran web : non testés.
- En P2, Flambeur s'est absenté à ma demande.

Fichiers : `bilans/` (7 bilans), `journaux/` (parties, inactivité, cartes, simulations), `verif/` (scripts).
