# Jour de paie et la vraie Bonne Paye : ce qui diverge

> **Suite donnée.** Lucas a répondu « prends tout du vrai ». Le jeu suit maintenant la notice de 1996, et nos ajouts sont
> dans l'option « Règles maison ». Les règles en service : [`JOUR-DE-PAIE.md`](../JOUR-DE-PAIE.md). Le texte ci-dessous
> décrit le jeu d'avant.

Étude du 23 décembre 2026. Aucun code n'a été changé. À toi de dire, numéro par numéro, ce qu'on garde et ce qu'on
remet.

**Quelle édition ?** D'abord celle en francs. J'ai retrouvé sa notice d'éditeur, datée de 1996 [A] : c'est « l'original
» ci-dessous, sauf mention contraire. Les éditions en euros de 2005 [B] et de 2014 [C] sont citées quand elles changent
quelque chose.

**Comment lire.** Les écarts vont du plus sensible en jeu au moins sensible. Les deux jeux n'ont pas la même monnaie :
la paye est de 6 500 F dans l'original et de 2 000 ¤ chez nous. Pour comparer, je donne les sommes « à notre échelle » :
les francs divisés par 3,25.

**Effort.** Petit : une valeur ou une règle à changer, avec son essai. Moyen : la règle, l'écran et les robots. Gros :
un mécanisme nouveau.

## D'un coup d'œil

| N° | Sujet | Type | Déjà réglable ? | Conseil | Effort |
|---:|---|---|---|---|---|
| 1 | Transactions trop petites | Différent | Non | **Remettre** de gros montants | Moyen |
| 2 | Pas d'épargne | Manquant | Non | **Remettre** | Gros |
| 3 | La cagnotte se gagne par un vote, pas par un 6 | Différent | Non | **Remettre** | Moyen |
| 4 | Loterie | Différent | Oui ou non seulement | **Remettre** les billets | Moyen |
| 5 | Partie de dé | Différent | Oui ou non seulement | **Remettre** | Petit |
| 6 | Vendre en passant, et « Vendez ! » sans limite | Ajouté par nous | Non | Garder, sauf si on remet le n° 1 | Petit |
| 7 | Commission après une vente | Manquant | Non | **Remettre** | Moyen |
| 8 | Prêts limités à 1 000 ¤, sans échéance | Différent | Le taux seulement | **Remettre** un vrai prêt | Moyen |
| 9 | Dimanche fait perdre un tour | Différent | Non | **Remettre** le simple repos | Petit |
| 10 | Mini-jeux | Ajouté par nous | Oui | Garder l'option | Aucun |
| 11 | Changement d'heure | Manquant | Non | **Remettre**, en dernier | Gros |
| 12 | Personne ne peut être ruiné | Différent | Non | Garder | Moyen |
| 13 | Évènements | Ajouté par nous (existe en 2014) | Non | Garder | Aucun |
| 14 | Courrier : effets immédiats | Différent | Non | Garder | Aucun |
| 15 | Assurances, et « En cas de besoin » | Manquant | Non | Garder sans | Moyen |
| 16 | Soldes, fisc, café, cadeau, banque | Ajouté par nous | Non | Garder | Aucun |
| 17 | Argent de départ | Différent | Oui | **Remettre** une paye | Petit |
| 18 | Valeur des transactions gardées | Différent | Non | **Remettre** zéro, avec le n° 1 | Petit |
| 19 | Fin de partie raccourcie | Ajouté par nous | Oui | Garder | Aucun |
| 20 | Place des cases dans le mois | Différent | Non | **Remettre** les jours connus | Petit |
| 21 | Anniversaire et course de vélo | Manquant (éditions récentes) | Non | Garder sans | Petit |
| 22 | Petites différences | Différent | En partie | Garder | Aucun |

**Si tu ne devais en remettre que trois :** les grosses transactions (1), l'épargne (2) et la cagnotte sur un 6 (3).
L'original est un jeu où l'on gère un budget : économiser, emprunter, risquer gros. Le nôtre est plus un jeu de cartes
drôles.

## Les écarts, un par un

### 1. Transactions trop petites (différent)

- **L'original :** l'exemple de la notice est un cheval de course acheté 14 000 F et revendu 28 000 F. C'est un peu plus
  de deux payes à l'achat et de quatre à la vente [A].
- **Chez nous :** un achat coûte de 30 à 400 ¤, 132 en moyenne. Le bénéfice annoncé est de 21 ¤ en moyenne, 60 au plus.
  Quelques objets tentent un dé en plus : les timbres, achetés 50 ¤, en valent 300 sur un 6 (`cartes.json:43-64`).
- **En jeu :** chez nous, une transaction sûre rapporte au mieux 3 % d'une paye. Dans l'original, une seule peut décider
  de la partie, et on emprunte pour l'acheter. Nos essais l'avaient déjà noté : « enjeu faible, le salaire écrase le
  reste ».
- **Conseil :** remettre des montants dignes de ce nom, par exemple de 500 à 4 000 ¤. Les cartes et leurs textes
  restent.
- **Effort :** moyen. Les prix tiennent dans un fichier, mais plusieurs phrases de cartes citent une somme, et il faut
  remesurer l'équilibre. À faire avec les nos 6, 7, 8 et 18.

### 2. Pas d'épargne (manquant)

- **L'original :** chacun a un livret. L'argent placé avant le 23 rapporte 10 % au jour de paye ; après le 23, on ne
  peut plus rien y mettre avant la paye. Chaque retrait en cours de mois coûte 1 000 F, soit environ 310 ¤ à notre
  échelle [A]. En 2005 et 2014, les intérêts suivent un barème imprimé sur le livret [B, C].
- **Chez nous :** rien. L'argent en trop ne sert à rien.
- **En jeu :** il manque le choix de chaque mois : placer son argent, ou le garder pour une bonne transaction.
- **Conseil :** remettre. Avec le n° 1, c'est ce qui fait de la Bonne Paye un jeu de budget.
- **Effort :** gros : un livret par joueur, des boutons, les robots, le compte final et l'équilibre.

### 3. Caisse électorale et cagnotte (différent)

- **L'original :** si quelqu'un tombe sur le 8, tout le monde verse 1 000 F, environ 310 ¤ à notre échelle. L'argent
  reste au milieu du plateau [A, B]. Le premier qui fait un 6 en lançant le dé prend tout [A, B, C].
- **Chez nous :** le 20, chacun met 15 ¤, on raconte une histoire dans le chat, et tout le monde vote. Le plus drôle
  prend la cagnotte tout de suite (`engine.ts:452-458` et `935-949`). Un 6 ne donne rien.
- **En jeu :** dans l'original, chaque lancer peut faire crier la table. Chez nous, la cagnotte ne reste presque jamais
  au milieu, et elle est toute petite.
- **Conseil :** remettre le 6 et de vraies sommes. On perd le vote, qui a pourtant plu à nos quatre joueurs d'essai. On
  peut le garder dans les mini-jeux, où il y en a déjà deux.
- **Effort :** moyen.

### 4. Loterie (différent)

- **L'original :** des billets de loterie arrivent dans le courrier. Si on s'arrête le mardi 30 avec un billet, la
  banque paie le montant inscrit. Le 31, les billets restants sont perdus [A]. En 2005 et 2014, c'est autre chose : la
  banque met 1 000 €, chacun peut ajouter 100 € et choisir un chiffre, et le dé désigne le gagnant [B, C].
- **Chez nous :** le 4, on paie 20 ¤ d'office et on lance deux dés. Un double rapporte 200 ¤ (`engine.ts:419-430`).
- **En jeu :** l'original crée une attente : on garde son billet et on vise le 30. On s'y arrête environ trois fois sur
  dix. Chez nous, tout se joue en une seconde, et seul le joueur dont c'est le tour participe.
- **Réglable :** on peut couper la loterie ; la case donne alors une lettre.
- **Conseil :** remettre les billets, puisque c'est l'édition que tu as connue. Le 30 est aujourd'hui un mini-jeu : la
  place existe.
- **Effort :** moyen. Il faut quelques cartes « billet » de plus, avec nos textes.

### 5. Partie de dé (différent)

- **L'original :** le 10, tout le monde lance le dé. Le plus haut gagne 2 000 F payés par la banque, environ 615 ¤ à
  notre échelle. Personne ne mise [A].
- **Chez nous :** le 9, le joueur mise 50, 100 ou 200 ¤ contre un adversaire. S'il fait plus haut, il double sa mise ; à
  égalité, il la reprend (`engine.ts:437-445` et `864-878`).
- **En jeu :** l'original fait jouer toute la table, sans rien à perdre. Chez nous, l'adversaire ne gagne ni ne perd
  rien.
- **Réglable :** on peut couper la partie de dé ; la case donne alors un bon évènement.
- **Conseil :** remettre. C'est plus simple et tout le monde regarde.
- **Effort :** petit.

### 6. Vendre plus facilement (ajouté par nous)

- **L'original :** on vend une seule transaction, et seulement en s'arrêtant sur « Faites vos ventes » [A].
- **Chez nous :** on peut aussi en vendre une en passant devant la case. Le 15, on en vend autant qu'on veut. Si on n'a
  rien à vendre, la case propose un achat à 10 % de moins (`engine.ts:351-357` et `668-681`).
- **En jeu :** avec nos quatre cases de vente, on n'en touche aucune un mois sur cinq environ (calcul sur les seuls
  lancers de dé). Vendre en passant enlève ce risque. Nos essais l'ont fait ajouter : un tiers des achats finissait
  invendu.
- **Conseil :** garder tant que les transactions sont petites. Si on remet le n° 1, remettre aussi l'arrêt obligatoire :
  un gros gain doit pouvoir rater.
- **Effort :** petit.

### 7. Commission après une vente (manquant)

- **L'original :** après une vente, tous les joueurs lancent le dé. Le plus haut reçoit la commission écrite sur la
  carte, payée par la banque : 1 400 F pour le cheval, environ 430 ¤ à notre échelle [A, C].
- **Chez nous :** rien (`engine.ts:684-718`).
- **En jeu :** dans l'original, la vente d'un autre intéresse tout le monde.
- **Conseil :** remettre avec le n° 1, à 10 % du prix d'achat par exemple. Avec nos prix actuels, ce serait quelques
  pièces.
- **Effort :** moyen : un lancer commun, vite montré.

### 8. Prêts (différent)

- **L'original :** chaque prêt vaut 10 000 F, une paye et demie. On paie des intérêts au jour de paye. Il faut tout
  rendre au plus tard à la paye du deuxième mois suivant, sans refaire un prêt pour ça. Celui qui a assez d'épargne n'a
  pas le droit d'emprunter [A]. La notice de 1996 ne donne pas le taux ; celles de 2005 et 2014 disent 10 % [B, C].
- **Chez nous :** on emprunte de 100 en 100, 1 000 ¤ en tout au plus, soit une demi-paye. Aucune échéance. Taux de 10 %,
  réglable de 0 à 30 (`engine.ts:148` et `1158-1163`, `settings.ts:13`).
- **En jeu :** notre prêt ne permet pas un gros coup, et rien n'oblige à le rendre avant la fin.
- **Conseil :** remettre un prêt d'une paye et demie, soit 3 000 ¤, avec le n° 1. Garder le remboursement libre :
  l'échéance punit surtout les distraits.
- **Effort :** moyen.

### 9. Dimanche (différent)

- **L'original :** on se repose et on attend son prochain tour [A, C]. Rien de plus. Un site comprend qu'il faut passer
  un tour [D], mais la notice ne le dit pas.
- **Chez nous :** on reçoit 30 ¤ et on perd le tour suivant (`engine.ts:431-436`). Un seul dimanche est marqué, le 7 ;
  les 14, 21 et 28 portent une autre case.
- **En jeu :** en ligne, perdre un tour, c'est regarder les autres jouer. Six évènements et trois lettres le font déjà.
- **Conseil :** remettre le simple repos. La carte « Canapé en cuir », qui protège du dimanche, devra changer d'effet.
- **Effort :** petit.

### 10. Mini-jeux (ajouté par nous)

- **L'original :** aucun, dans les trois éditions.
- **Chez nous :** le 14 et le 30, un mini-jeu au hasard parmi six : marchandage, excuse la plus absurde,
  pierre-feuille-ciseaux, dictée, tribunal, tombola (`cartes.json:122-129`, `engine.ts:801-839`). Ils viennent de ton
  paquet de cartes.
- **En jeu :** ils font rire, surtout les votes, mais ils cassent un peu le rythme.
- **Réglable :** oui, « Mini-jeux entre joueurs ». Coupés, la case donne un bon évènement.
- **Conseil :** garder l'option telle quelle. Si on remet la loterie (n° 4), seul le 14 reste un mini-jeu.
- **Effort :** aucun.

### 11. Changement d'heure (manquant)

- **L'original :** quand quelqu'un tombe sur cette case, tout le monde recule d'un jour et joue sa nouvelle case. Qui se
  retrouve sur Départ retourne au 31 et touche une deuxième paye [A, B, C].
- **Chez nous :** rien.
- **En jeu :** c'est la case la plus drôle de l'original : elle touche toute la table d'un coup.
- **Conseil :** remettre, mais en dernier. Elle irait le 26, à la place du « Cadeau empoisonné ».
- **Effort :** gros. Aujourd'hui, seul le joueur dont c'est le tour peut jouer une case ; là, il faut en jouer jusqu'à
  six à la suite.

### 12. Personne ne peut être ruiné (différent)

- **L'original :** le 31, qui ne peut plus payer vend ses transactions et ses assurances aux enchères, puis à la banque.
  S'il doit encore de l'argent, il quitte la partie [A].
- **Chez nous :** la banque prête d'office ce qui manque, sans limite (`engine.ts:284-291`). On finit dernier, mais on
  joue jusqu'au bout.
- **En jeu :** aucun joueur ne passe la soirée à regarder.
- **Conseil :** garder.
- **Effort :** moyen, à cause des enchères.

### 13. Évènements (ajouté par nous)

- **L'original :** rien de tel en 1996 : seulement Transactions, Courrier et Prêt [A]. Les éditions de 2005 et 2014 ont
  la case « Quoi de neuf ? » et des cartes Évènement : on reçoit de l'argent, ou on en met dans la cagnotte [B, C].
- **Chez nous :** 25 mauvais évènements et 15 bons, sur cinq cases (`board.ts:58-73`, `cartes.json:66-107`). Ils peuvent
  aussi faire reculer, avancer ou passer un tour. L'argent perdu va à la banque.
- **En jeu :** beaucoup de hasard, et beaucoup de textes drôles.
- **Conseil :** garder, c'est l'âme de ton paquet de cartes. Si on remet la cagnotte (n° 3), y verser ces amendes, comme
  en 2014.
- **Effort :** aucun.

### 14. Courrier (différent)

- **L'original :** 80 cartes, une à trois par case. Cartes postales et publicités ne coûtent rien. Tout ce qui se paie
  attend le jour de paye [A].
- **Chez nous :** 39 cartes, une ou deux par case. Dix factures attendent la paye. Les amendes, les publicités, les
  demandes d'argent et les voyages agissent tout de suite, et certains font bouger le pion (`cartes.json:3-41`,
  `engine.ts:506-604`).
- **En jeu :** chaque lettre fait quelque chose, mais la pile de factures du 31 est moins effrayante.
- **Conseil :** garder. Des lettres sans effet seraient vite passées en ligne.
- **Effort :** aucun.

### 15. Assurances et « En cas de besoin » (manquant)

- **L'original :** l'assurance Médica annule les factures de médecin, Caroto celles du garage ; on choisit de les payer
  ou non. La carte « En cas de besoin » permet de miser un peu moins de 2 000 F : sur un 5 ou un 6, la banque rend dix
  fois la mise, sinon la mise va à la cagnotte [A, C].
- **Chez nous :** ni l'une ni l'autre. Notre « Assurance habitation » est une simple facture. Le matelas à 100 ¤, qui
  annule le prochain mauvais évènement, s'en approche (`engine.ts:517-522`).
- **En jeu :** nous n'avons qu'une facture de garage et un seul rendez-vous chez le dentiste : une assurance servirait
  peu.
- **Conseil :** garder sans. « En cas de besoin » rapporte beaucoup trop pour ce qu'elle risque.
- **Effort :** moyen, avec de nouvelles cartes.

### 16. Nos cinq cases (ajouté par nous)

- **L'original :** aucune n'existe, dans les trois éditions.
- **Chez nous :** Soldes le 12, une transaction à 20 % de moins, et 10 ¤ si on refuse. Contrôle fiscal le 17, 5 % de
  l'argent liquide. Pause café le 23, un bon évènement puis un dé. Cadeau empoisonné le 26. Journée de la banque le 28
  (`cartes.json:109-121`, `engine.ts:446-488`).
- **En jeu :** elles donnent du caractère au mois. La Journée de la banque sert peu : on peut déjà emprunter à chaque
  tour.
- **Conseil :** garder. Si on remet l'épargne ou le changement d'heure, prendre la place du 28 et du 26.
- **Effort :** aucun.

### 17. Argent de départ (différent)

- **L'original :** exactement une paye, 6 500 F [A]. De même en euros : 1 500 € pour l'un et l'autre [B, C].
- **Chez nous :** 1 500 ¤, pour une paye de 2 000 (`settings.ts:10-11`).
- **En jeu :** on commence un peu plus pauvre, et on emprunte plus tôt.
- **Réglable :** oui, les deux sommes.
- **Conseil :** remettre 2 000 ¤ par défaut.
- **Effort :** petit.

### 18. Transactions gardées à la fin (différent)

- **L'original :** le compte final additionne l'argent, l'épargne et ses intérêts, et retire les dettes [A]. Les
  transactions gardées n'y sont pas. En 2005 et 2014, on les défausse à la dernière paye [B, C].
- **Chez nous :** elles comptent pour la moitié du plus bas de leurs deux prix (`engine.ts:234-241`).
- **En jeu :** presque rien avec nos prix actuels : 200 ¤ au plus.
- **Conseil :** remettre zéro si on remet le n° 1. Acheter à la fin du dernier mois redevient alors un vrai pari.
- **Effort :** petit.

### 19. Fin de partie raccourcie (ajouté par nous)

- **L'original :** celui qui a fini attend que les autres terminent leur mois [A, C].
- **Chez nous :** dès qu'un joueur a fini, chacun des autres n'a plus que trois tours. Ensuite, sa dernière paye tombe,
  factures et intérêts compris (`engine.ts:783-799`, `settings.ts:14-15`).
- **En jeu :** personne ne joue seul pendant dix tours. Dans nos essais, finir premier n'avantageait pas.
- **Réglable :** oui, « Tours restants quand un joueur a fini ». Zéro donne la règle d'origine.
- **Conseil :** garder.
- **Effort :** aucun.

### 20. Place des cases (différent)

- **L'original :** la notice donne quelques jours : caisse électorale le 8, partie de dé le 10, billets de loterie le
  mardi 30, paye le mercredi 31 [A]. Les éditions en euros placent une case d'achat le 25 et laissent comprendre que le
  changement d'heure est le 26 [B, C].
- **Chez nous :** caisse électorale le 20, partie de dé le 9, loterie le 4 (`board.ts:40-75`).
- **En jeu :** aucun effet sur l'équilibre, mais le plateau serait plus familier.
- **Conseil :** remettre ces trois jours en échangeant des cases, en même temps que les nos 3, 4 et 5.
- **Effort :** petit.
- **Pas trouvé :** la liste complète des 31 cases. Une photo lisible du plateau en francs suffirait.

### 21. Anniversaire et course de vélo (manquant)

- **L'original :** absents en 1996. En 2005 et 2014, « Joyeux anniversaire » rapporte 150 € de chaque joueur [B, C]. En
  2014, une course de vélo fait verser 150 € par joueur dans la cagnotte ; elle remplace la caisse électorale [C].
- **Chez nous :** rien d'équivalent en case. Deux bons évènements font payer les autres joueurs, 15 ou 20 ¤ chacun.
- **Conseil :** garder sans : ce n'est pas l'édition que tu as connue.
- **Effort :** petit.

### 22. Petites différences (différent)

Toutes à garder, sans effort.

- **Qui commence :** la notice de 1996 ne le dit pas ; en 2014, c'est le plus jeune. Chez nous, l'ordre est tiré au
  sort, puis le plus endetté ouvre chaque nouveau mois (`engine.ts:167` et `1064-1078`).
- **Ordre du jour de paye :** dans l'original, paye, intérêts de l'épargne, intérêts du prêt, factures, puis
  remboursement. Chez nous, factures puis intérêts : le résultat est le même (`engine.ts:753-781`).
- **Premier mois d'un prêt :** en 2005 et 2014, on peut ne rien payer le mois où on emprunte. Chez nous, les intérêts
  sont dus dès la première paye.
- **Pouvoirs des objets :** le vélo se revend quand on veut, la poule rapporte 5 ¤ par tour, la trottinette avance de
  deux cases. Dans l'original, une transaction s'achète et se vend, c'est tout.
- **Le banquier :** c'est l'ordinateur. Le tour d'un absent se joue tout seul, prudemment, et c'est réglable
  (`settings.ts:19-22`).

## Ce qui est identique

- **Plateau :** 31 jours, le 1er est un lundi, on part de Départ.
- **Dé :** un seul, et on s'arrête toujours sur le 31, même avec trop de points.
- **Joueurs :** de deux à six (`settings.ts:8`).
- **Durée :** choisie avant de commencer, de un à douze mois, trois par défaut (`settings.ts:9`).
- **Transactions :** on pioche, on achète ou on refuse, on revend à la banque.
- **Factures :** gardées en main, payées le jour de paye.
- **Intérêts des prêts :** payés le jour de paye ; on rembourse tout, une partie ou rien.
- **Vainqueur :** le plus riche, dettes déduites. Si tout le monde est endetté, le moins endetté gagne.
- **Noms :** Départ, Transactions, Courrier, Faites vos ventes, Dimanche, Partie de dé, Caisse électorale et Jour de
  paye sont ceux de l'édition en francs.

## Sources

**Notices d'éditeur**

- **[A] Édition en francs, MB Jeux, © 1996 Tonka Corporation, distribuée par Hasbro France** :
  <https://ludosierre.ch/zwook/liens/catalogue/1656/texte_fck/image/labonnepaye.pdf>. C'est un scan ; je l'ai lu en
  entier.
- **[B] Petite édition en boîtier, en euros, © 2005 Hasbro** : <https://regle.escaleajeux.fr/bonpa_rg.pdf>
- **[C] Édition en euros, © 2014 Hasbro** : <https://i6.cdscdn.com/imagesOK/notice/la-bonne-paye-5010994858735.pdf>

**Source secondaire**

- **[D] Résumé des règles en francs et en euros** : <https://www.regles-de-jeux.com/regle-la-bonne-paye/>. Il reprend la
  notice de 1996 presque mot pour mot.

**Pas trouvé :** la liste des 31 cases en francs, le texte et les prix des 16 transactions, le détail des 80 lettres, et
une notice plus ancienne que 1996. Le cheval de course est le seul prix que donne la notice.

**À corriger dans la doc :** `docs/JOUR-DE-PAIE.md` dit qu'aucune notice d'éditeur en francs n'a été retrouvée. Il y en
a une : [A]. Elle confirme les noms choisis.

**Côté jeu :** lu dans le code au commit `1e232a9`, dossier `packages/shared/src/games/jour-de-paie/`. Les résultats
d'essais viennent de [`2026-12-21-jour-de-paie-v0.5.0.md`](../playtests/2026-12-21-jour-de-paie-v0.5.0.md) et
[`2026-12-22-jour-de-paie-v0.6.0.md`](../playtests/2026-12-22-jour-de-paie-v0.6.0.md).
