# Jour de paie v0.5.0 : playtest interrompu

**Base** : P1 finie (3 joueurs, 1 mois, 32 lancers). P2 coupée au début du mois 1 (4 joueurs, 3 mois prévus). Les comptes de P1 recollent au journal. **Les bilans des joueurs ne sont pas dans les sauvegardes** (probablement perdus) : il ne reste que leur chat.
**[J]** journal ou états · **[C]** code · **[D]** déduction. « socle » = `tripot-socle` au commit 87b156d (lu, non testé).

## 1. Bugs

| Gravité | Bug | Preuve | Socle |
|---|---|---|---|
| Haute | Des cartes annoncent un effet jamais appliqué : vélo « revendable à tout moment » (vente sur case Acheteur ou Vide-grenier seulement), mugs, ping-pong, trottinette, canapé, barbecue, casque VR, four à pizza, aquarium ; poêle, pizza, tapage | [C] ; [J] Prudence achète le vélo 400 en affichant cette règle et ne peut jamais le vendre | Corrigé (4d48d6f) |
| Haute | Prêt au beau-frère jamais remboursé : c'est un don de 200, contre 50 pour refuser | [C] | Corrigé (240 rendus sur 3 à 6 au dé) |
| Moyenne | Textes différents de la règle : « dictée du banquier » (simple dé), « Pause café » (blague jugée au dé), raclette « en décembre » (dernier mois) | [C], [J] dictée | Corrigé |
| Moyenne | « Facture annulée : de votre choix » : le jeu choisit (la plus chère) | [C], [J] électricité annulée d'office | Texte corrigé |
| Moyenne | Raclette affichée « revente 85 » alors qu'elle vaut 120 au dernier mois (toute partie d'1 mois) | [J] états P1, [C] | Règle précisée ; affichage non vérifié |
| À élucider | P2 : partie immobile environ 10 min (20:42 à 20:52) au tour de Candide | [J] états ; cause inconnue. [D] session du client de test perdue (un script les restaurait) ; le tour auto ne vise que les déconnectés [C] | Non établi |
| Outil de test | Sessions dans `/tmp/tripot-playtest`, communes à tous les serveurs : collisions entre playtests | [C] | **Non corrigé** |

## 2. Expérience joueur

- **Acheteur vide** : 4 passages sur 5 sans rien à vendre [J].
- **Attente en fin de partie** : Requin joue ses 5 derniers tours seul (14 lancers contre 9 et 9) [J]. Toujours vrai dans socle [C].
- **Score illisible** : l'état montre l'argent (Prudence 5885), le classement ajoute la demi-revente (6272) [J]. Le joueur ne le voit qu'à la fin [D].
- **Revente obscure** : Candide demande où revendre sa machine à pain [J].
- **Faux choix** : « Cadeau empoisonné », donner 100 est toujours perdant ; malus choisi 2 fois sur 2 [J], [D].
- **Ce qui marche** : l'apéro fait écrire trois histoires et voter ; les joueurs commentent en restant dans leur rôle [J].

## 3. Équilibrage

**P1** [J]

| Joueur | Salaire | Gains hors salaire | Pertes hors achats | Achats | Score |
|---|---|---|---|---|---|
| Requin | 3500 | 250 | 323 | 40 | 6387 |
| Prudence | 3500 | 110 | 200 | 525 | 6272 |
| Flambeur | 3500 | 330 | 690 | 0 | 6140 |

- **Enjeu faible** : 247 d'écart (4 %) entre premier et dernier. Le salaire écrase le reste. Un seul mois, donc à confirmer [D].
- **Prêt** : Flambeur emprunte 1000, paie 100 d'intérêts, n'en fait rien [J].
- **Durée** : moins de 17 min pour P1, avec des agents [J]. [D] 3 mois à 4 joueurs : environ 120 tours, soit près d'une heure.

**Cartes** [C], espérances calculées [D]
- Moyennes : courrier −63 (loyer −900), malus −83 (6 cartes sur 25 font aussi passer un tour), bonus +81 (hors effets non monétaires).
- Trop fortes : **timbres** gardés = +150 au score pour 50 (vendus : environ +17 en moyenne) ; **guitare** +180 ; **vinyles** environ +167 ; **vélo** +150, et +230 en soldes, sans risque dès le tour suivant dans socle.
- Perdantes : montre (environ −35), canapé (−40), aquarium (−30). Canapé gagne un usage dans socle (dimanche).
- Sans intérêt : catalogue (aucun effet), coupon (−10).
- Pari sportif : environ −8 par mise. Loterie : environ +13.

## 4. Ajustements pour la v0.6.0 (par priorité)

1. **Isoler les sessions de playtest** par serveur (`TMPDIR` dédié en attendant), et noter l'heure de chaque événement pour expliquer un blocage.
2. **Donner du poids aux décisions** : salaire 3500 → 2500 (réglage existant), à valider sur 3 mois.
3. **Timbres et revente finale** : compter une affaire invendue à min(prix d'achat, revente) / 2.
4. **Fin de partie** : quand le premier a fini, limiter les autres (ex. 2 tours, puis paie forcée).
5. **Cadeau empoisonné** : « recevoir 100 de sa part » contre « lui faire piocher un malus ».
6. **Afficher le score estimé** et le prix de revente réel de chaque affaire, avec où la vendre.
7. **Acheteur sans affaire** : petit lot de consolation (30) ou pioche d'une affaire.
8. **Au prochain playtest** : vérifier les effets ajoutés par 4d48d6f (surtout vélo, ping-pong, beau-frère), jouer 3 mois complets et sauvegarder chaque bilan joueur dans un fichier.
