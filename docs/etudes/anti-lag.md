# Anti-lag : étude, banc de mesure et plan d'un module commun

23 décembre 2026. Mesuré sur TheStick (branche `tripot-socle`, commit `b255eab`) et TheHeist (`2527ae2`).
Aucun des deux jeux n'a été modifié. Le module proposé ici est écrit depuis : ses mesures sont au § 8. TheHeist (§ 9) puis TheStick (§ 10) y sont passés.

## En vingt lignes

1. Sur une connexion stable, même lente (200 à 300 ms), les deux jeux répondent tout de suite. Ce sont les pics qui cassent.
2. **Défaut grave dans TheStick** : après une reconnexion, ou un gel d'environ 1,5 s, le serveur ignore le joueur jusqu'à la
   fin de la manche. À corriger sans attendre le module.
3. Jusqu'à 0,2 s de gel, on ne sent presque rien. À 0,5 s, on voit des bonds et des coups qui ne comptent pas.
4. À 1 s, TheStick perd un geste sur cinq et le personnage saute. TheHeist garde les gestes, mais les rejoue en accéléré.
5. Après un gel de 4 s, le serveur peut expulser le joueur : il prend le retour des paquets pour un abus.
6. Couper exprès sa connexion ne rapporte rien de net dans les essais. Un tricheur plus malin que mes robots n'est pas exclu.
7. Aucune étude trouvée ne mesure des pics de 0,2 à 2 s. Mes chiffres viennent donc du banc, pas des articles.
8. Je propose un module unique, fait de cinq mécanismes connus, avec une règle simple au centre :
   **ton écran te laisse faire une demi-seconde de gestes sans nouvelles, et le serveur accepte exactement cette demi-seconde.**
9. Au-delà, ton personnage s'arrête et l'écran le dit. Mieux vaut un arrêt clair qu'un coup qui ne comptera pas.
10. Les autres continuent un court instant sur leur lancée, puis pâlissent. Au retour, ils glissent vers leur vraie place.
11. On garde WebSocket. Changer de transport n'enlèverait pas les gels du wifi, et le proxy conseillé (Caddy) ne le relaie pas.
12. Avant d'y revenir, il faut compter les vrais pics chez les vrais joueurs : on ne les a jamais mesurés.
13. Les jeux de plateau ont déjà l'essentiel : file d'actions, renvoi, reprise. Il leur manque surtout l'alerte rapide.
14. Ordre conseillé : corriger TheStick, écrire le module, passer TheHeist, puis TheStick.
15. Le module est écrit et mesuré sur un petit jeu d'essai, de deux à six joueurs, et dans un vrai navigateur (§ 8).
16. TheHeist et TheStick jouent maintenant sur ce module (§ 9 et 10). Pas vérifié : un vrai wifi et le ressenti d'un humain.

## 1. Ce que font les jeux aujourd'hui

Lu dans le code. Les deux réseaux ont la même ossature : prédiction de soi, rejeu, autres joueurs montrés un peu dans le passé,
coups jugés sur ce que montrait l'écran. Ils divergent surtout sur les pics.

| | TheStick | TheHeist |
|---|---|---|
| Pas de nouvelles d'un joueur | attend 26 ticks (0,43 s), puis joue sans lui | attend 30 ticks (0,5 s), puis l'arrête |
| Retour | tout le retard joué en un seul tick | rejoué quatre fois plus vite, 75 gestes au plus |
| Gestes trop vieux | jetés, autant que de ticks joués sans lui | tous joués, sauf au-delà de 75 |
| Ce que les autres voient de lui | son geste probable pendant 0,43 s, puis sa vraie place | sa dernière place |
| Les autres, sans nouvelles | figés après 4 à 16 ticks de tampon | figés après 80 à 240 ms de tampon |
| Retour dans le temps pour un coup | 32 ticks (0,53 s) au plus | 40 ticks (0,67 s), refusé à l'abri depuis 14 ticks |
| Horloge | se cale d'un coup au-delà de 12 ticks d'écart | ralentit ou accélère de 6 à 12 % ; se cale au-delà de 0,7 s |
| Page rechargée ou reconnectée | même numérotation : c'est là que naît le défaut | numéro de page, la numérotation repart |

Côté plateforme : une alerte « Connexion instable » n'arrive qu'après 5 s sans réponse (`client.ts`), et rien n'est envoyé pendant
une reconnexion. Le débit toléré est de 240 paquets d'avance, puis 150 par seconde (`server.ts`).

### Trois défauts à corriger, avec ou sans module

1. **TheStick, joueur ignoré.** Dans `BrHost.feed`, chaque commande jetée par `skip` vide la file ; la file vide fait remonter
   `skip` au même tick. Le compteur ne redescend plus. Reproduit sur le serveur de match seul : coupure de 0,5 s suivie d'une
   reconnexion, ou gel de 1,5 s, et le contrôle n'est pas revenu une minute plus tard. Le même code est dans `main`.
2. **Expulsion au retour.** Avec les vrais seaux du serveur, 4,1 s de gel de la montée suffisent : l'avalanche dépasse le débit
   permis et la connexion est fermée (code 4003). Le client se reconnecte ensuite.
3. **Alerte tardive.** Cinq secondes, c'est bien plus long que tous les pics étudiés ici.

## 2. Les méthodes connues

Fiabilité de chaque source : **lu** (texte de l'article, des planches ou du code), **résumé** (résumé ou extraits seulement), **rapporté**
(par un tiers). « Mesuré » veut dire que les auteurs donnent une expérience ; « affirmé », un retour de métier.

| Source | Ce qu'elle apporte | Nature |
|---|---|---|
| [Bernier, Valve, 2001][bernier] (lu) | Prédiction, interpolation, retour dans le temps. Le tireur en retard « tire à travers les coins » ; QuakeWorld bornait l'extrapolation à 100 ms | affirmé |
| [Mauve et al., 2004][mauve] (résumé) | Local-lag : retarder tout le monde un peu pour diverger moins. Timewarp : revenir en arrière et rejouer | formalisé ; chiffres non lus |
| [Pantel et Wolf, 2002][pantel] (résumé) | Prolonger les commandes du joueur fait en général mieux que prolonger sa position | mesuré |
| [Claypool et Claypool, 2006][claypool] (lu) | Seuils de gêne d'environ 100 ms à la première personne, 500 ms à la troisième, 1 000 ms vu de haut | mesuré, synthèse |
| [Liu et al., CS:GO, 2022][csgo] (lu) | De 0 à 100 ms, jusqu'à 15 % de performance en moins | mesuré |
| [Savery, Graham et Gutwin, 2010][savery10] (lu en partie) | Aucun niveau de cohérence ne convient à tout ; juger la fréquence et la taille des corrections | cadre d'analyse |
| [Savery et Graham, 2014][savery14] (résumé) | Une correction se remarque selon l'endroit où l'on regarde, sa douceur et sa durée | mesuré ; tailles non lues |
| [Liu, Xu et Claypool, 2022][survey] (lu en partie) | Synthèse de plus de 80 articles. Plus de la moitié n'ont pas d'essai avec des joueurs | synthèse |
| [Lee et Chang, 2017 et 2018, repris dans la thèse][thesis] (lu en partie) | À 4 m/s, 250 ms de retour est une borne convenable ; juger coup par coup enlève 94,1 % des morts à couvert | mesuré |
| [Tokey et al., 2024][peek] (lu en partie) | L'avantage de celui qui déboule dépend plus de la latence du défenseur que de la sienne | mesuré |
| [Cronin et al., 2003][cronin] (lu en partie) | Se taire presque jusqu'à la limite, regarder, puis jouer : la triche « suppress-correct », ancêtre du lag switch | analysé |
| [Gutwin et al., 2004][gutwin] (résumé) | Montrer le retard aux gens réduit nettement les erreurs dans certaines tâches | mesuré, hors jeu |
| [Gambetta][gambetta], [Fiedler, instantanés][fiedler1] et [état][fiedler2] (lus) | Extrapoler 50 à 250 ms si le mouvement est simple. Garder l'écart à part et le fondre, plus vite s'il est grand | affirmé |
| [Overwatch, GDC 2017][overwatch] (rapporté) | Le serveur répète la dernière commande ; le client accélère un peu (16 → 15,2 ms) ; chaque paquet renvoie tout ce qui n'est pas confirmé ; au-delà de 220 ms, certains coups ne sont plus prédits | affirmé |
| [Rocket League, GDC 2018][rocket] (lu) | File de commandes côté serveur, vidée de 0, 1 ou 2 par image ; tout est prédit, bien pour la balle, moins pour les voitures | affirmé |
| [GGPO][ggpo] (lu, code) | Prédit 8 images au plus, puis s'arrête et le dit | fait vérifiable |
| [Mortal Kombat, GDC 2018][mk] (rapporté) | 3 images de retard fixe, 7 images de retour au plus | affirmé |
| [Valorant, 2020][valorant] (lu) | Retour borné contre l'abus ; sans commande, le serveur prolonge la dernière | affirmé, calculé |
| [Halo Reach, GDC 2011][halo] (rapporté) | Cacher l'attente dans un geste : le bras part tout de suite, la grenade attend le serveur | affirmé |
| [World of Warcraft, file de sorts][wow] (rapporté) | Un sort demandé jusqu'à 400 ms trop tôt est gardé au lieu d'être refusé | affirmé ; pas de page officielle trouvée |

Un rapport d'étudiants ([WPI, 2026][iqp], 25 joueurs, interruptions de 0 à 120 ms) est ce que j'ai trouvé de plus proche des pics : la performance
bouge peu, le ressenti beaucoup. **Je n'ai trouvé aucune étude sur des pics de 0,2 à 2 s.**

### Ce que chaque méthode donne pendant un pic

Les colonnes de durée sont **déduites** du fonctionnement de la méthode, pas tirées des articles.

| Méthode | Règle | Coûte | Fait mal | 0,2 s | 0,5 s | 1 s | 2 s | Pour nous |
|---|---|---|---|---|---|---|---|---|
| Prédiction de soi et rejeu | la réponse à mes touches | rejouer les pas en attente | ment si le serveur refuse | invisible | bon | l'écran promet trop | faux | **Oui**, bornée à 0,5 s |
| Interpolation à tampon | la gigue | du retard sur les autres | rien au-delà du tampon | presque couvert | figé 0,3 s | figé | figé | **Oui** |
| Extrapolation (dead reckoning) | les trous courts | un pas simple par autre joueur | virages, murs | bon | moyen | absurde | absurde | **Oui**, 0,2 s puis arrêt |
| Local-lag | les divergences | du retard permanent | la réactivité | couvert si 0,2 s | non | non | non | Non : tout serait mou, tout le temps |
| Timewarp, rollback (GGPO) | l'égalité entre pairs | tout rejouer, simulation exacte | les longs retards | possible | rejeu de 30 ticks | trop | trop | Non : le serveur décide déjà |
| Tout prédire (Rocket League) | contacts physiques | rejouer tout le monde | les gens imprévisibles | bon | moyen | faux | faux | Non : nos joueurs tournent sec |
| Retour dans le temps pour les coups | coup vu, coup compté | un historique court | mort à couvert | bon | à la borne | hors borne | hors borne | **Oui**, borné par le lien habituel |
| Rejeu borné des gestes | gestes faits dans le trou | une file, un crédit | accélère le personnage | bon | bon | on jette | on jette | **Oui** |
| Rythme du client réglé (Overwatch) | file vide ou pleine | un retour du serveur | lent à réagir | trop lent | trop lent | inutile | inutile | Pas au début : utile contre la gigue, pas les pics |
| Correction fondue | la téléportation | un écart à part | écart plus long | bon | bon | fondu | fondu | **Oui** |
| Cacher l'attente dans un geste | les actions qui se jouent au serveur | une animation | rien de grave | bon | bon | geste sans effet | idem | **Oui**, pour objets et vols |
| Montrer le retard | l'incompréhension | un signe à l'écran | rien | inutile | utile | nécessaire | nécessaire | **Oui** |

## 3. Pendant un pic : que faire

Une seule constante gouverne tout : **la grâce, 500 ms**. C'est le trou que laisse un paquet perdu à 300 ms d'aller-retour dans
le modèle de TCP du banc (300 ms d'aller-retour, 200 ms de marge). Le client ne promet rien au-delà, le serveur n'accepte rien au-delà.

| Temps sans nouvelles | Moi | Les autres | Coups, projectiles, objets | Ce qui s'affiche |
|---|---|---|---|---|
| 0 à 0,2 s | normal | normal, puis sur leur lancée | normal | rien |
| 0,2 à 0,4 s | normal | ralentissent jusqu'à l'arrêt | normal | rien |
| 0,4 à 0,5 s | normal | arrêtés, pâlis | le geste part, l'effet attend le serveur | petit signe près de mon personnage |
| 0,5 à 1 s | je m'arrête ; la caméra et la visée restent libres | arrêtés, pâlis | plus de coup possible | le signe reste, mon personnage pâlit |
| plus de 1 s | arrêté | arrêtés, pâlis | rien | « Connexion perdue, on réessaie » |

**Projectiles.** Un projectile lancé avant le trou suit une trajectoire connue : on continue de le dessiner 0,5 s, sans jamais montrer
d'impact sur un joueur sans l'accord du serveur. **Objets.** Une prise prédite reste en main 0,5 s ; sans accord, l'objet revient
au sol en fondu. **Coup reçu.** Il se montre dès qu'on l'apprend, avec sa direction, même si l'image est en retard.

**L'avalanche au retour.**
- Client : lire tous les instantanés, ne rejouer mes gestes qu'une fois, sur le dernier. Les effets de plus de 0,3 s ne sont pas
  rejoués ; seul l'état final compte. Ne pas recaler l'horloge sur les paquets en retard.
- Serveur : pour un joueur qui n'a rien confirmé depuis 0,5 s, n'envoyer qu'un instantané tous les 250 ms. Même chose pour ses
  commandes : un paquet groupé tous les 100 ms. Un gel de 2 s donne alors, par calcul, environ 65 messages au lieu de 180, et
  personne n'est expulsé. Le tampon du WebSocket ne suffit pas à voir le blocage : si peu d'octets dorment dans celui du système.

**Se recaler sans téléportation.** L'écart est gardé à part et fondu en 0,3 s, sans dépasser trois fois la course. Au-delà d'une
seconde de course d'écart, on ne glisse pas à travers le décor : fondu court, disparition ici, apparition là.

**Ce qu'on garde des gestes.**
- Les déplacements : la première demi-seconde de chaque trou, rejouée dans l'ordre, deux pas et demi par tick au plus (quatre à TheStick).
- Les coups, tirs et vols : seulement s'ils ont moins de 0,5 s à l'arrivée. Sinon le déplacement reste, le coup non (`harmless`).
- Ce qui vient ensuite est perdu, mais le client le sait et ne l'a pas montré.

**Contre celui qui coupe exprès.** On ne peut pas le distinguer d'un malchanceux (Cronin le dit aussi). On rend donc la coupure
sans intérêt :
1. Pendant le trou, son personnage reste là, visible et vulnérable.
2. Le retour dans le temps suit son lien **habituel** : retard habituel, suivi pas à pas, plus 100 ms, 670 ms au plus. Un pic
   n'ouvre aucun droit de plus. Lee et Chang conseillent 250 ms ; à 300 ms d'aller-retour, affichage compris, il nous en faut environ 400. La
   borne reste donc plus large, et c'est la règle d'abri (point 4) qui protège la victime.
3. Un crédit : 0,5 s de retard à rejouer, qui se recharge en dix secondes (3,3 s à TheStick). Un retard vieux de plus de trois à six secondes ne se rattrape plus.
4. Un coup sur quelqu'un à l'abri depuis plus de 0,25 s ne porte pas : la règle de TheHeist, pour tous les jeux qui ont des abris.

## 4. Transport : on garde WebSocket

Un gel du wifi arrête tous les transports de la même façon. La différence vient des **pertes** : TCP attend, réessaie, et double son
attente à chaque échec ([RFC 6298][rfc]). Calcul du modèle, à 200 ms d'aller-retour, pour une panne où tout se perd :

| Panne | Silence avec TCP | Silence sans retransmission | Gain possible |
|---:|---:|---:|---:|
| 0,2 s | 0,4 s | 0,2 s | 0,2 s |
| 0,5 s | 1,2 s | 0,5 s | 0,7 s |
| 1 s | 1,2 s | 1 s | 0,2 s |
| 2 s | 2,8 s | 2 s | 0,8 s |

Le gain existe donc, mais seulement si nos pics sont des pertes. On ne le sait pas.

| | WebSocket | WebTransport | WebRTC, canal non fiable |
|---|---|---|---|
| Pertes | tout attend | seul le paquet perdu manque | pareil |
| Mesures | un mémoire ([DiVA][diva]) trouve 0,17 ms puis 50,7 ms de retour moyen à 5 % de pertes, en local | même mémoire : inchangé en datagrammes, mais 10 % des messages manquent | un court article ([Orlando et Gember-Jacobson][browser]) le place entre les deux autres |
| Navigateurs | tous | « Baseline » depuis mars 2026 ([MDN][mdn]) : les appareils plus anciens non | presque tous |
| Serveur Node | en place | rien d'intégré ; bibliothèque tierce qui se dit provisoire ([fails-components][fails]) | bibliothèque native tierce |
| Proxy | Caddy en deux lignes | pas relayé par Caddy, nginx, Traefik ni le CDN Cloudflare, d'après un seul [billet][lupyd] ; Envoy oui | ne passe pas par un proxy HTTP : port UDP ouvert |
| Sécurité | un seul port, déjà éprouvé | deuxième porte d'entrée, à protéger et limiter | pareil, plus ICE et DTLS |
| Repli | sans objet | il faut garder WebSocket à côté | pareil |

**Avis : rester en WebSocket, et ne pas y toucher maintenant.** Les cinq mécanismes sont utiles quel que soit le transport ; le
nouveau transport doublerait l'entrée du serveur pour un gain inconnu. On rouvre le dossier si les relevés de vraies parties
montrent que plus d'un tiers des trous de plus de 0,3 s viennent de pertes, et non de gels. Si on change un jour, WebTransport
avant WebRTC : il parle à un serveur, sans négociation entre pairs.

## 5. Jeux de plateau

Ils ne prennent pas le module de temps réel, mais trois de ses pièces :
- **Déjà là** (`client.ts`) : file d'actions numérotées, gardée au rechargement, renvoyée à la reprise, jamais jouée deux fois ; réponse
  optimiste pour les dés et les réglages.
- **À partager** : la santé du lien (`bon`, `retard`, `coupé`), pour prévenir en moins d'une seconde quand une action attend, et non en cinq.
- **À étendre** : montrer tout de suite chaque action sans hasard ni secret (acheter, finir son tour, enchérir) comme « envoyée »,
  puis la confirmer. Un refus la retire avec son motif. Rien de tiré au sort ne s'anticipe.
- **Au retour d'une coupure** : l'état final d'abord, un résumé de ce qui s'est passé, pas toutes les animations.

## 6. Le banc

`packages/shared/src/net/bench/`, non exporté par le paquet :

| Fichier | Rôle |
|---|---|
| `spikes.ts` | Les pics, à graine, posés sur `LagQueue` de `lag.ts` |
| `duel.ts` | Deux joueurs, un serveur, la boucle et les mesures, les mêmes pour tous les jeux |
| `stick.ts`, `heist.ts` | Un adaptateur par jeu ; les réseaux ne sont pas modifiés |
| `*.test.ts` | 15 tests, dont un faux jeu aux défauts connus d'avance pour vérifier le mètre |

```
pnpm antilag stick pics 64 8 200     # tous les pics : secondes, parties, aller-retour
pnpm antilag heist triche 60 10 200  # celui qui coupe exprès
pnpm antilag heist couvert 64 5 200  # coups reçus à l'abri
TRIPOT_STICK=/chemin/du/dépôt pnpm antilag stick   # le TheStick d'une autre branche
```

Les formes : gel des deux sens ou d'un seul, rafale, file qui se remplit, pertes avec attente de TCP, connexion tombée puis reprise.

**Ce qui vient de mesures publiées.** Le scénario « wifi mesuré » passe par deux points de [Pei et al., INFOCOM 2016][pei] : saut wifi de plus de
20 ms une fois sur deux, de plus de 100 ms une fois sur dix (47 bornes d'un campus). La loi tirée de ces deux points donne 370 ms au
centième le plus lent ; [Zhuge, SIGCOMM 2022][zhuge] mesure environ 400 ms. Le gel complet existe bien : [Blade, NSDI 2026][blade] observe des trous de
200 ms sans un seul paquet livré, liés à 86 % des blocages de vidéo, plus fréquents quand il y a beaucoup de bornes autour. Une liaison
Starlink a aussi un à-coup toutes les 15 s ([mesures][starlink]).
**Ce qui est supposé** : la durée d'un mauvais moment de wifi (0,3 s), les durées de gel, les 400 ms de la file saturée.

### Chiffres de départ, 200 ms d'aller-retour

Gigue ± 10 ms, aucune perte hors pics, 8 parties de 64 s par ligne, 80 pics. Une fenêtre va du début du pic à 1,5 s après sa fin.

**TheStick** (la course vaut 7,2 px par tick)

| Pic | Bonds de soi, par pic | Glissement le plus vif | Autre figé | Son plus grand bond | Bonds du coupé, vus par le voisin | Coups vus, non comptés | Gestes perdus | Attente d'un geste |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| calme | 0,2 | 5 × | 67 ms | 38 px | 0,4 | 22 % | 0 % | 117 ms |
| gel 0,2 s | 0,4 | 5 × | 84 ms | 38 px | 0,4 | 26 % | 0 % | 133 ms |
| gel 0,5 s | 1,1 | 7 × | 100 ms | 41 px | 1,0 | 41 % | 0 % | 383 ms |
| gel 1 s | 4,8 | 114 × | 176 ms | 132 px | 1,6 | 64 % | 21 % | 417 ms |
| gel 2 s (*) | 13,8 | 715 × | 528 ms | 508 px | 0,2 | 100 % | 100 % | — |
| montée seule 1 s | 7,7 | 130 × | 123 ms | 38 px | 1,3 | 53 % | 25 % | 417 ms |
| descente seule 1 s | 1,0 | 8 × | 189 ms | 164 px | 0,6 | 50 % | 0 % | 117 ms |
| pertes TCP 0,5 s (*) | 6,2 | 500 × | 386 ms | 376 px | 0,3 | 97 % | 96 % | — |
| rafale 5 × 0,2 s | 0,5 | 5 × | 189 ms | 42 px | 1,4 | 29 % | 0 % | 267 ms |
| file saturée 3 s | 5,4 | 15 × | 196 ms | 41 px | 1,5 | 59 % | 0 % | 483 ms |
| wifi mesuré | 0,3 | 5 × | 80 ms | 37 px | 0,4 | 23 % | 0 % | 200 ms |
| coupure 1 s (*) | 5,1 | 709 × | 529 ms | 693 px | 0,2 | 100 % | 100 % | — |

(*) Le défaut du joueur ignoré se déclenche au premier pic : les suivants mesurent un joueur déjà perdu.

**TheHeist** (la course vaut 8,3 cm par tick)

| Pic | Bonds de soi, par pic | Glissement le plus vif | Autre figé | Son plus grand bond | Bonds du coupé, vus par le voisin | Coups vus, non comptés | Gestes perdus | Attente d'un geste |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| calme | 0 | 1 × | 8 ms | 0,3 m | 0,1 | 0 % | 0 % | 117 ms |
| gel 0,2 s | 0 | 1 × | 61 ms | 0,9 m | 0,4 | 0 % | 0 % | 150 ms |
| gel 0,5 s | 0 | 1 × | 191 ms | 2,4 m | 2,7 | 11 % | 0 % | 500 ms |
| gel 1 s | 0,1 | 4 × | 375 ms | 2,4 m | 5,4 | 32 % | 0 % | 950 ms |
| gel 2 s | 0,5 | 52 × | 841 ms | 2,6 m | 7,3 | 55 % | 18 % | 1 233 ms |
| montée seule 1 s | 0,1 | 2 × | 10 ms | 0,3 m | 5,5 | 28 % | 0 % | 1 000 ms |
| descente seule 1 s | 0 | 2 × | 381 ms | 2,8 m | 0,1 | 15 % | 0 % | 117 ms |
| pertes TCP 0,5 s | 0,2 | 43 × | 468 ms | 2,6 m | 7,2 | 73 % | 0 % | 1 233 ms |
| rafale 5 × 0,2 s | 0 | 1 × | 98 ms | 0,8 m | 2,8 | 1 % | 0 % | 267 ms |
| file saturée 3 s | 0 | 2 × | 322 ms | 0,5 m | 0,2 | 11 % | 0 % | 483 ms |
| wifi mesuré | 0 | 1 × | 22 ms | 0,4 m | 0,2 | 0 % | 0 % | 217 ms |
| coupure 1 s | 0,5 | 80 × | 789 ms | 2,4 m | 0 | 21 % | 62 % | 117 ms |

Le délai de réaction reste d'un tick (17 ms au 95e centile) dans presque tous les cas : on répond toujours à ses propres touches. Seule
la coupure de TheStick monte à 67 ms.
« Glissement » : le mouvement en trop de mon personnage en un tick, en multiples de la course. « Autre figé » est une moyenne sur tous les pics,
y compris ceux où l'autre ne bougeait pas : elle est donc plus courte que le gel.

**Lecture.** TheStick cède dès que le trou dépasse sa patience de 0,43 s. TheHeist tient bien mieux pour soi, mais le voisin voit alors
le coupé filer en accéléré (cinq à sept bonds par pic), et jusqu'à trois coups vus sur quatre ne comptent pas.

**À 300 ms** (4 parties par ligne), même image : gel de 0,5 s, coups vus non comptés 46 % et 11 % ; gel de 1 s, 71 % et 45 %.

**Coups reçus à couvert.** TheHeist, un voleur sort d'un pilier une demi-seconde toutes les deux secondes. Pics chez la victime : 0 à 2 coups
injustes par ligne, pour 31 à 126 reçus. Pics chez le tireur : 0 sur 591. La règle d'abri fait son travail. TheStick n'a pas d'abri ; j'y compte
les coups donnés par quelqu'un qui, à mon écran, est hors de portée : 3 sur 54 au calme, 27 sur 134 avec pertes TCP.

**Celui qui coupe exprès.** Il coupe sa montée dès que l'autre est à portée.

| Coupure | TheStick : part des coups donnés | TheHeist : vigile qui coupe, coups portés par minute | TheHeist : voleur qui coupe, coups reçus par minute | Voleur qui sort du couvert en coupant, coups reçus par minute |
|---:|---:|---:|---:|---:|
| aucune | 50 % | 72,7 | 72,7 | 29,3 |
| 0,2 s | 49 % | 73,4 | 72,8 | 41,8 (0,3 s) |
| 0,4 s | 49 % | 71,2 | 72,5 | 40,4 (0,5 s) |
| 0,8 s | 38 % | 71,0 | 63,9 | 26,9 |
| 1,2 s | 6 % | 55,9 | 72,8 | 28,0 (1 s) |

TheStick : moyenne des deux places, car la première a un léger avantage sans tricher (56 % contre 44 %). Un seul chiffre favorise le tricheur, le
voleur qui coupe 0,8 s (63,9 contre 72,7) : il disparaît à 1,2 s, et je n'en connais pas la cause. À surveiller.

## 7. La proposition : `packages/shared/src/net/`

### Cinq mécanismes, pas plus

| Fichier | Mécanisme | Vient de |
|---|---|---|
| `clock.ts` | Horloge du serveur et tampon qui suit la gigue, sans à-coup ; santé du lien | TheHeist, Overwatch |
| `wire.ts` | Les deux messages : commandes numérotées, instantanés | les deux |
| `rows.ts` | Tables d'entiers, envoyées en différences | TheHeist |
| `client.ts` | Prédiction et rejeu de soi ; les autres : interpolés, prolongés 0,2 s, arrêtés, fondus au retour | les deux |
| `host.ts` | Grâce, crédit, rattrapage ; retour dans le temps borné par le lien habituel de chacun ; envois ralentis | TheHeist, Rocket League, Lee et Chang |

`limits.ts` réunit tous les nombres, chacun avec sa raison. Un jeu ne les change pas : c'est ce qui rend les jeux comparables.

**Générique** : tout ce qui précède, le numéro de page à la reconnexion, le tri des vieux effets, le signe « connexion ». **Au jeu** : son
monde, un pas de personnage, ce que chacun a le droit de voir, ce qu'un geste devient sans son effet sur les autres, le dessin.

**Laissé aux jeux** : l'arrêt à l'impact et les objets prédits de TheStick, le secret et la lumière de TheHeist. Ils se branchent sur `play`,
`rows` et `predict`, sans entrer dans le module.

### L'interface

Écrite dans [`rules.ts`](../../packages/shared/src/net/rules.ts) : onze fonctions par jeu, dont quatre pour les commandes. Un nouveau jeu complet, règles et
client, tient en moins de cent lignes : [`bench/palets.ts`](../../packages/shared/src/net/bench/palets.ts).

### Ordre de travail

1. **Tout de suite, dans TheStick** : corriger le joueur ignoré, avec un test « coupure de 0,5, 1 et 2 s, puis contrôle rendu ».
2. **Le module**, essayé sur les palets et sur le banc, sans toucher aux jeux.
3. **La plateforme** : santé du lien, signe à 0,4 s, message à 1 s, envois ralentis. Les jeux de plateau en profitent aussitôt.
4. **TheHeist** : le plus proche du module (tables d'entiers, numéro de page, horloge douce). Le secret se vérifie par ses tests actuels.
5. **TheStick** : le plus à gagner, mais le plus délicat (décor mobile, objets, arrêt à l'impact). Il passe quand le module a fait ses preuves.
6. **Compter les vrais pics** : durée et sens des trous, sans donnée personnelle, visibles dans l'administration. C'est ce qui tranchera le transport.

Chaque étape garde les tests du jeu tels quels, et l'ancien réseau n'est supprimé qu'une fois les critères tenus.

### Critères à tenir

Mêmes commandes, mêmes graines, 200 ms d'aller-retour. Ce sont des objectifs : rien ne prouve encore qu'on les atteint.

| Mesure | TheStick aujourd'hui | TheHeist aujourd'hui | À tenir |
|---|---:|---:|---:|
| Réaction à mes touches, gel de 0,5 s ou moins | 17 ms | 17 ms | 17 ms |
| Contrôle rendu après une coupure | jamais (reconnexion, ou gel de 1,5 s) | oui | moins de 0,5 s après le retour |
| Gestes perdus, gel de 0,5 s | 0 % | 0 % | 0 % |
| Bonds de soi, gel de 1 s, par pic | 4,8 | 0,1 | 0,2 au plus |
| Glissement le plus vif, gel de 1 s (hors fondu) | 114 × | 4 × | 3 × |
| Autre figé, gel de 0,5 s | 100 ms | 191 ms | 110 ms |
| Bonds du coupé vus par le voisin, gel de 1 s | 1,6 | 5,4 | 1 au plus |
| Coups vus, non comptés, gel de 0,5 s | 41 % | 11 % | 30 % et 10 % |
| Coups vus, non comptés, gel de 1 s | 64 % | 32 % | 30 % et 10 % |
| Messages au retour d'un gel de 2 s | 184 | 164 | 70 au plus |
| Expulsion après un gel de 10 s | oui | oui | non |
| Coups reçus injustes, voleur au pilier | — | 6 sur 763 | pas plus de 1 % |
| Part des coups de celui qui coupe exprès | 50 % au mieux | pas de gain net | jamais plus de 3 points de gain |

Les coups vus et non comptés ne tomberont pas à zéro : au calme, TheStick en a déjà 22 %, surtout quand les deux frappent ensemble.

## 8. Le module, mesuré

Écrit le 23 décembre 2026, essayé sur les palets seulement. Deux joueurs (un en difficulté), quatre (deux) et six (trois en même temps), sur le banc du § 6.
Les palets se poussent de 50 px pour une allonge de 60 : beaucoup de coups s'annulent parce que l'autre a frappé avant. Ces échanges
sont comptés à part, et les coups vus et non comptés le sont hors échanges.

| Critère du § 7 | À tenir | Palets, neuf cas (2, 4 et 6 joueurs ; 100, 200 et 300 ms) | |
|---|---:|---:|---|
| Réaction à mes touches, gel de 0,5 s | 17 ms | 17 ms | tenu |
| Contrôle rendu, coupures et gels de 0,5 à 10 s | moins de 0,5 s, plus le trajet | 36 cas testés sur 36 (à deux) | tenu |
| Gestes perdus, gel de 0,5 s | 0 % | 0 % à deux, 0 à 1 % à quatre et six | presque |
| Bonds de soi, gel de 1 s, par pic | 0,2 | 0 à 0,03 | tenu |
| Glissement le plus vif, gel de 1 s | 3 × | 2,8 à 3 × | tenu |
| Autre figé, gel de 0,5 s | 110 ms | 58 à 97 ms | tenu |
| Bonds du coupé vus par le voisin, gel de 1 s | 1 | 0,05 à 0,8 | tenu |
| Coups vus, non comptés, gel de 0,5 s (calme : 2 à 6 %) | 30 % (TheStick), 10 % (TheHeist) | 5 à 15 % | tenu pour 30, pas pour 10 |
| Coups vus, non comptés, gel de 1 s | 30 % et 10 % | 12 à 22 % | tenu pour 30, pas pour 10 |
| Messages au retour d'un gel de 2 s, par joueur | 70 | 46 à 53 | tenu |
| Expulsion après un gel de 10 s | non | moins de 200 messages dans les deux sens, limite 240 dans un seul | tenu |
| Coups reçus de quelqu'un hors d'atteinte | 1 % | 15 sur 14 069, soit 0,1 % | tenu |

Ce qui reste moins bon :
- **Les coups vus et non comptés** au début d'un gel long : on les montre pendant les 0,15 s où l'on ne sait pas encore que le lien est muet. TheHeist vise 10 % ;
  il faudra le vérifier avec ses tirs, qui n'ont pas les échanges des palets.
- **Une coupure franche à 300 ms** : deux secondes de silence avec la reconnexion, 72 à 80 % des gestes de la fenêtre perdus, presque tous pendant l'arrêt affiché.
- **La file saturée** : 27 à 32 % des coups vus ne comptent pas à deux joueurs, et 3 à 5 % des gestes sont perdus.
- **La montée seule qui gèle** : le glissement monte à 3,7 ×, avec 0,05 à 0,2 bond par pic.
- À quatre et six joueurs, un gel de 0,5 s donne 1,1 à 1,8 bond chez les voisins (0,3 à 0,9 à deux) : le critère ne visait que le gel de 1 s.

**Tricher.** Celui qui coupe sa montée dès que l'autre est à portée porte 50 % des coups sans couper, 50 % en coupant 0,2 s, 46 % à 0,4 et 0,8 s, 42 % à 1,2 s (48 minutes de jeu par
durée). Il n'y gagne rien. Les tests couvrent aussi l'inondation, les pages neuves, les numéros sautés, les mensonges sur ce qu'il voyait, le retard mis en réserve et la
présence au compte-gouttes : dans aucun cas il ne joue plus de pas que le temps écoulé.

**Dans un vrai navigateur** (`pnpm antilag:gel`) : Chromium, vrai TCP du noyau, une coupure faite sur de vrais paquets. Un témoin envoie 20 messages par seconde sans
se retenir ; le jeu passe par le module.

| Aller-retour | Panne | Silence, banc | Silence, réel | Messages en retard | Première vague | Tout arrivé après | Module, première vague |
|---:|---|---:|---:|---:|---:|---:|---:|
| 100 ms | pertes 0,5 s | 950 ms | 677 ms | 13 | 9 | 104 ms | 9 |
| 100 ms | pertes 2 s | 2 150 ms | 2 536 ms | 50 | 6 | 112 ms | 8 |
| 200 ms | pertes 0,5 s | 1 300 ms | 922 ms | 16 | 8 | 206 ms | 12 |
| 200 ms | pertes 1 s | 1 300 ms | 1 689 ms | 32 | 7 | 203 ms | 6 |
| 200 ms | pertes 2 s | 2 900 ms | 3 329 ms | 65 | 7 | 203 ms | 6 |
| 200 ms | retenue 2 s | 2 000 ms | 2 004 ms | 38 | 21 | 102 ms | 17 |
| 300 ms | pertes 2 s | 3 650 ms | 4 308 ms | 82 | 7 | 604 ms | 8 |

L'avalanche existe bien, mais le banc est plus dur que la réalité : il livre tout en un instant, le vrai TCP par vagues, étalées sur un à deux allers-retours. Le silence réel après
des pertes s'écarte du banc de 0,3 à 0,7 s, dans les deux sens : l'heure du dernier essai de TCP en décide. Mon personnage a bondi une fois sur 18 pannes, et une fois sur 6 à l'essai refait avec la version finale (200 ms).

Les mesures de ce paragraphe précèdent la dernière correction (voir « La relecture »). Refaites ensuite à deux joueurs, à 200 et 300 ms : seule la file saturée a changé. Les parties
à quatre et six et celles du tricheur n'ont pas été refaites.

### Ce qui a changé par rapport au plan

- **Deux pas par tick au rattrapage, pas trois.** À trois, les voisins voyaient encore des bonds. (Quatre depuis TheHeist, voir § 9.)
- **Le serveur patiente 50 ticks, pas 30.** La demi-seconde se compte chez le joueur, qui a un trajet d'avance ; à 30, ses derniers gestes étaient perdus.
- **Le joueur saute des numéros quand il s'arrête.** Le serveur sait ainsi quels gestes n'existeront jamais. C'est l'absence de ce signal qui bloquait TheStick.
- **L'effet des coups attend dès 0,15 s sans réponse**, au lieu de 0,4 s : c'est ce qui réduit le plus les coups vus et non comptés.
- **Le retard habituel se suit pas à pas**, au lieu d'une médiane sur dix secondes : même effet, sans liste à garder.
- **Une fonction de plus au jeu**, `trace` : ce qu'il faut garder d'un personnage pour juger un coup plus tard.

### La relecture

Un agent neuf a relu le module et prouvé deux défauts graves, quatre moyens et cinq mineurs. Tous sont corrigés, les graves et les moyens avec un test. Les deux graves :
un onglet ralenti deux secondes ne pouvait plus toucher personne ; un tricheur qui n'envoyait qu'une commande de temps en temps restait
presque hors du monde. Sa correction du premier aurait jeté des gestes honnêtes quand une file wifi se vide : la mienne fait compter au joueur les
ticks que sa machine a manqués.

Relu une seconde fois après ces corrections : plus rien de grave, deux défauts moyens (du retard qui se mettait encore en réserve, une machine lente dont les coups étaient jugés
trop tard), réglés par une même ligne. Elle a un prix : quand une file saturée se vide, 3 à 5 % des gestes sont perdus, au lieu de 0. Restent deux points mineurs acceptés :
un joueur peut vivre à demi-vitesse, comme une machine lente ; après un trajet devenu long puis redevenu court, 0,1 s de délai peut rester.

## 9. TheHeist sur le module

23 décembre 2026. Le jeu ne garde que ses gestes (`net.ts`), ce que chacun voit (`table.ts`) et son image (`scene.ts`). Ses règles n'ont pas bougé, ses
tests non plus : ils passent tels quels.

### Avant et après

Poursuite dans la rue, 8 parties de 64 s par ligne et par latence. Chaque case : ancien réseau → module, à 100, 200 et 300 ms. Colonne
« module » refaite avec la version finale, au rattrapage plus lent.

| Gel des deux sens | 0,5 s | 1 s | 2 s |
|---|---|---|---|
| Autre figé (ms) | 183, 191, 171 → 34, 40, 34 | 407, 375, 408 → 249, 246, 233 | 798, 841, 805 → 671, 572, 573 |
| Bonds du coupé chez le voisin, par pic | 2,4, 2,7, 2,3 → 0,1 | 5,5, 5,4, 5,4 → 0, 0,1, 0,1 | 6,5, 7,3, 7,3 → 0,1 |
| Glissement le plus vif (× la course) | 1,3, 1,3, 1,2 → 1,3, 1,6, 1,3 | 2,2, 4,4, 11,9 → 2,7, 2,8, 2,8 | 63, 52, 64 → 3,5, 3,3, 3,3 |
| Tirs droits non comptés | 10, 11, 13 % → 5, 7, 5 % | 39, 32, 44 % → 1, 9, 6 % | 33, 34, 22 % → 0, 3, 2 % |
| Gestes perdus | 0 → 0 | 0 → 15, 16, 14 % | 19, 18, 17 → 33, 32, 33 % |
| Messages au retour | 44 → 33 à 38 | 84 → 39 à 46 | 165 → 49 à 55 |

Au calme, rien ne change : réaction en un tick, aucun tir perdu, aucun geste perdu. Une file saturée ne fige plus l'autre que 18 à 34 ms (322 à 343 avant).

### D'où viennent les tirs non comptés

Chaque tir est jugé à l'instant où il part. Un tir que la règle d'abri refuse est mis à part : la cible était à couvert depuis plus d'un quart de seconde.

Les lignes « Pilier » et « abri » datent d'avant le rattrapage plus lent.

| Les douze pics, trois latences | Ancien | Module |
|---|---:|---:|
| Poursuite : tirs droits non comptés | 563 sur 3 361 (17 %) | 113 sur 2 789 (4 %) |
| Pilier : tirs droits | 1 012 | 964 |
| dont refusés à raison par l'abri | 191 | 113 |
| dont non comptés sans raison | 53 (7 % du reste) | 44 (5 %) |
| Coups reçus une fois à l'abri, chez la victime | 60 sur 1 872 | 15 sur 2 111 |

Un relevé détaillé, un par un, a montré ce qui reste : à 1 s de gel, presque tous (27 sur 31) sont des tirs partis au début du gel et arrivés plus d'une demi-seconde trop tard. C'est la règle du
module. TheHeist n'a jamais montré un impact avant l'accord du serveur : le tireur voit son arme partir, pas un faux touché.

### Ce que TheHeist a fait changer dans le module

- **Des commandes oubliées** : en sortant d'un pic, le client n'envoyait pas les dernières, jusqu'à quatre. Vrai défaut, présent aussi sur les palets.
- **Un seul compte de temps perdu**, au lieu de deux et bientôt cinq. La file se vide jusqu'à deux commandes. Avant, elle gardait six commandes : 0,1 s de
  retard sur « je me baisse ».
- **Les voisins ne voient pas filer celui qui rattrape** : l'écran borne la course des autres à 2,6 fois la normale.
- **L'horloge d'affichage** se calait sur le premier paquet en retard après un gel, et montrait les autres une demi-seconde en arrière pendant plusieurs secondes.
- **Un jeu qui a sa règle d'abri le dit** (`shelters`) : un tir en retard y est jugé sur ce que le joueur voyait. Les autres jeux gardent la borne stricte.
- **Un fait se dit toujours** (touché, volé), même après deux secondes. Seul le décor sonore périmé est jeté.
- **Un joueur muet ne se dit qu'à qui le voit.** Sinon un vigile aurait su qu'un voleur caché avait un problème de connexion.
- **Le crédit revient en dix secondes**, pas cinq : voir la triche.

### Le secret pendant un pic

`net-secret.test.ts` gèle la montée, la descente ou les deux, du vigile ou du voleur. Un voleur dans le noir donne au vigile **les mêmes octets qu'une pièce vide**, pendant le gel et
au rattrapage. Sur des manches entières, ni sa place, ni son objet, ni un événement, ni son silence ne sortent. Deux fuites remises exprès font échouer ces tests. Par l'interface : hors de vue
60 fois sur 60, rien dans les messages.

### Triche

- **Couper dès que l'autre est à portée** : le vigile porte 72 coups par minute, avec ou sans coupure courte, 45 à 1,2 s. Le voleur en reçoit 72, et 69 à 74 en coupant.
- **Couper juste avant de sortir du couvert**, à chaque sortie : 29 coups reçus par minute sans couper, 45 à 0,3 s, 27 à 0,5 s, 28 à 0,8 s, 27 à 1 s. Pas de gain net. Avec un crédit revenu en cinq
  secondes, il passait deux fois plus vite, à chaque fois. `net-triche*.test.ts` le surveillent. Une coupure toutes les dix secondes est traitée plus bas.
- **Palets**, refaits avec cette version : 50 % des coups sans couper, 46 % à 0,2 s, 44 % à 0,4 s, 38 % à 0,8 s, 40 % à 1,2 s.

### Palets à deux, quatre et six, refaits

Version finale, à 200 ms. Gel de 0,5 s : aucun geste perdu, aucun bond chez les voisins, autre figé 68 à 86 ms, 6 à 10 % de coups vus non comptés. Gel de 1 s : bonds de soi 0 à 0,01, glissement 2,8 ×,
13 à 25 % de coups non comptés. Gel de 2 s : 51 à 52 messages par joueur gelé.

### Une vraie partie

`pnpm antilag:partie` : l'hôte à côté du serveur, l'invité derrière un vrai réseau IP, deux Chromium, deux robots, cinq gels du noyau (retenus ou perdus, 0,5 à 2 s). À 100, 200 et 300 ms, version finale :
aucun bond de soi, aucun chez l'hôte, un seul de l'autre (27 cm), aucune connexion fermée. Les robots se voient peu : c'est
une vérification, pas une statistique.

### Le joueur ramené en arrière : d'où cela venait, et ce qui a changé

24 décembre 2026, depuis la réunion de TheHeist (`27de4d7`). Un bond : une correction de plus de 0,3 m.

**Avec des pertes.** Une perte bloque la montée 0,3 à 0,4 s, et il s'en produit une par seconde environ. Chacune puise dans la réserve de rattrapage, qui met dix secondes à se remplir (contre la triche). Une fois vide, le serveur jetait
d'un coup les gestes en retard. Il les écarte maintenant un par un, tous les quatre ticks (`trim`, limits.ts), et seulement après un silence de moins d'une demi-seconde, mesuré par lui. Un geste qui ne déplace personne part toujours tout de suite :
« je me baisse » n'attend pas. TheStick garde son réglage.

| 2 % de pertes, parties de 30 s | Bonds, moyenne | Pire partie | Gestes jetés | File du serveur |
|---|---:|---:|---:|---:|
| 400 ms, d'un coup → un par un (30) | 0,029 → 0,007 | 0,055 → 0,025 | 237 → 127 | 1,9 → 6,1 ticks |
| 300 ms, d'un coup → un par un (10) | 0,024 → 0,004 | 0,040 → 0,010 | 142 → 83 | 2,0 → 4,4 ticks |

Le prix : à 400 ms avec ces pertes, ses déplacements attendent en moyenne 0,07 s de plus au serveur.

**Ce qu'un tricheur y gagne, au pire** : 340 façons régulières de bloquer sa montée, 36 où il économise puis dépense, 150 au hasard.

| | Avant | Après |
|---|---:|---:|
| Gestes joués en 30, 60 et 120 ticks, au plus | 61, 91, 151 | 61, 91, 151 |
| Part des gestes joués, bloqué 0,4 s toutes les 0,8 s (honnête : 1) | 0,79 | 0,86 |
| À découvert par traversée, en bloquant à chaque fois : 100, 200, 300 ms (ticks, au mieux pour lui) | 16,6, 16,3, 16,5 | 20,6, 16,1, 18,8 |
| Touché en traversant | 100 % | 100 % |

Garder toute la file sans rien jeter donnait encore moins de bonds, mais on était touché une fois recaché bien plus souvent (16 coups contre 3 permis). Écarté.

**Sans perte.** Des bonds isolés, jusqu'à 3 m, et de petits écarts restaient. Quatre causes, toutes corrigées :

- La place était arrondie à 4 mm à l'envoi seulement : la prédiction repartait à 2 mm près, et un saut partait ou non. Serveur et joueur calculent maintenant sur la même grille, d'un quart de millimètre.
- Sauter à travers une vitrine fermée : tant que le joueur n'avait pas appris qu'elle était cassée, son écran le renvoyait 0,4 m en arrière.
- Une glissade arrêtée net par un mur repartait dans un sens quelconque, même hors ligne.
- Coincé entre deux objets, un voleur n'était pas poussé dans le même ordre que sur le serveur.

**Mesures ajoutées.** Les mêmes parties sans perte, et `astray` (games/theheist/bench.ts) : d'un instantané au suivant, la prédiction refait les gestes joués par le serveur, et on additionne les écarts. Il est nul dans les trois lieux. Un
ralentissement oublié exprès chez le joueur, qu'aucun bond ne montre, le fait dépasser 0,1 m par minute.

L'essai « muret, 300 ms, 2 % de perte » passe, mais de peu : sur douze graines, 13 % de coups reçus une fois recaché avant comme après, pour 10 % permis sur ses trois graines à lui.

### Ce qui reste moins bien qu'avant

- **Au-delà d'une demi-seconde, on s'arrête.** L'ancien réseau gardait tous les gestes d'un gel d'une seconde et les rejouait en accéléré ; le module en refuse 14 à 16 %, pendant l'arrêt affiché. Si seule la montée gèle,
  24 à 27 % ; si seule la descente gèle, 10 %, alors que le serveur les aurait reçus : le joueur ne peut pas le savoir.
- **Montée seule gelée, au pilier** : 12 tirs perdus sur 40, contre 5 sur 48.
- **Coupure franche à 300 ms** : 6 tirs perdus sur 14, contre 11 sur 75. Moins de tirs perdus, mais une plus grande part.
- Avec 2 % de pertes à 300 ms, derrière un muret : touché une fois recaché 27 fois sur 266, contre 21 sur 236. L'écart tient dans le hasard.

L'ancien réseau a été retiré en un seul commit une fois ces critères tenus : l'annuler suffit à le faire revenir.

### Seconde relecture, par un agent neuf

- **Grave** : un paquet fabriqué, au numéro démesuré, faisait échouer l'écriture des messages et arrêtait la partie de tout le monde. Refusé à la lecture.
- **Un retard se gardait en réserve** avec un petit trou toutes les 0,3 s. Il se périme maintenant en trois à six secondes.
- **Une machine lente** (45 à 50 ticks par seconde, 250 ms) finissait par ne plus toucher personne. Corrigé.
- Laissé tel quel : l'instant regardé, annoncé par le joueur, peut mentir jusqu'à la borne de retour dans le temps, comme avant. Un serveur
  qui tombe à 50 ticks par seconde jette environ 17 % des gestes. Le signe « connexion » vient de la branche plateforme : TheHeist ne l'affiche pas lui-même.

### Celui qui coupe et traverse à découvert

D'un pilier à l'autre, une coupure toutes les douze secondes : son compte est plein. Le vigile tire dès qu'il peut toucher.

- **Pendant la coupure**, les autres le voient arrêté, et il est touché plus de 9 fois sur 10.
- **Au rattrapage, il était presque intouchable** s'il coupait au moment de s'élancer : un dixième de seconde à découvert, touché 0 à 4 fois sur 20 dans
  les pires cas, contre 19 à 20 sans couper. Une première mesure, à d'autres instants, l'avait manqué.
- **Resserré** : deux pas et demi par tick au lieu de quatre, et jamais plus d'une demi-seconde d'arriéré. À 100 et 200 ms il est touché 16 à 20 fois sur 20.
  À 300 ms, 9 à 13 fois sur 20 dans le pire cas : quand le tir arrive, il est caché depuis un quart de seconde, et la règle d'abri du jeu le refuse.
- Le prix, pour l'honnête joueur : un geste qui suit un gel est joué un peu plus tard, toujours en moins d'une demi-seconde.

### Quatre navigateurs

`pnpm antilag:quatre` : quatre Chromium, TCP réel, un joueur gelé à la fois puis deux. À 100, 200 et 300 ms : un seul bond de soi à 100 et à 300 ms, aucun à 200, aucun chez les autres, aucune connexion fermée.
Entre joueurs non gelés, un bond au plus par partie. Le parcours complet par l'interface passe aussi (seul, deux, manche, comptes, partie, qualité).

## 10. TheStick sur le module

Le réseau du jeu passe de 1 181 à 805 lignes. Aucun de ses essais n'a été modifié. L'ancien réseau est retiré en un seul commit.

### Avant et après

24 parties de 60 s par case, deux joueurs, un seul coupé. Chaque case : ancien réseau → module, à 100, 200 et 300 ms.

| | Calme | Gel de 0,5 s | Gel de 1 s | Gel de 2 s |
|---|---|---|---|---|
| Coups vus, non comptés (%) | 14, 22, 23 → 15, 18, 21 | 50, 51, 57 → 27, 36, 40 | 70, 71, 73 → 36, 44, 39 | 83, 81, 81 → 36, 49, 47 |
| Bonds de l'autre, par pic | 0,4 → 0 | 1,3, 1,3, 1,5 → 0,1 | 2,0, 1,9, 1,7 → 0,1, 0,2, 0,1 | 1,9, 1,7, 1,9 → 0,2, 0,1, 0,2 |
| Bonds du coupé chez le voisin | 0,4 → 0 | 0,5 → 0 à 0,1 | 0,5 → 0 à 0,1 | 0,6 à 0,8 → 0 à 0,1 |
| Autre figé (ms) | 67, 70, 78 → 40, 54, 72 | 160, 164, 155 → 85, 84, 100 | 252, 262, 217 → 155, 204, 230 | 431, 387, 371 → 521, 440, 491 |
| Bonds de soi | 0,1 à 0,3 → 0,2 à 0,3 | 1,2, 1,8, 2,3 → 0,6, 0,6, 0,8 | 2,9, 4,1, 5,3 → 2,8, 2,5, 3,5 | 3,0, 4,0, 5,0 → 5,0, 6,5, 7,1 |
| Gestes perdus (%) | 0 → 0 | 0 → 0 | 0 → 18, 17, 20 | 29, 27, 26 → 44 |
| Messages au retour | 6 → 6 | 50 → 39 à 43 | 94 → 44 à 52 | 185 → 54 à 62 |

- **Tenus** : réaction en un tick, 0 % de gestes perdus et autre figé moins de 110 ms à 0,5 s, bonds chez le voisin, messages au retour, contrôle rendu en moins d'une demi-seconde, tricheur.
- **Pas tenus** : 30 % de coups non comptés au plus (27 % à 100 ms, mais 36 et 40 % à 200 et 300 ms), et bonds de soi à 1 s. Ces bonds sont surtout des coups
  reçus pendant la coupure : au retour, on se découvre projeté plus loin.
- **Moins bien qu'avant** : plus de coups reçus alors que personne n'était près à mon écran, sur les gels de 1 et 2 s. Sur un relevé détaillé, 26 sur 28 ont été reçus pendant la coupure.
- **Ligne qui perd 2 % de ses paquets**, sans pic : au niveau de l'ancien réseau (74 % des coups comptés contre 78 % à 150 ms, 64 % contre 62 % à 250 ms). Il a fallu pour cela un compte de rattrapage
  qui se remplit en 3,3 s.

### Les deux règles du jeu, gardées

- **Même terrain des deux côtés** : 39 terrains comparés entre serveur et page, tous identiques.
- **L'effet prédit ne ment pas** : petit effet au contact, grand choc seulement quand le serveur l'accorde, pendant l'arrêt à l'impact. Un coup refusé ne le montre jamais. Le message d'accord n'attend pas l'image.

### Triche

Couper dès que l'autre est à portée : 47 et 53 % des coups sans couper (selon la place), 41 et 50 % à 0,2 s, 38 et 43 % à 0,4 s, 31 et 33 % à 0,8 s, 28 et 27 % à 1,2 s. Couper fait perdre.

### Une vraie partie

`pnpm antilag:partie 200 stick`, deux Chromium, TCP réel, cinq gels du noyau. À 100, 200 et 300 ms : l'autre fait 1, 2 et 0 bonds, de 26 px au plus ; aucune connexion fermée. Soi : 14, 15 et 55 écarts, 64 px au
plus, presque tous juste au-dessus du seuil de 24 px.

Ces essais en navigateur ont montré un vrai défaut, invisible sans eux et présent aussi à TheHeist : deux images demandées dans le désordre, à quelques millisecondes, pouvaient faire disparaître un joueur. Corrigé, avec un essai.

### À quatre navigateurs

`pnpm antilag:quatre 200 stick` : un joueur gelé à la fois, puis deux, de 1 à 2 s. À 100, 200 et 300 ms : le coupé fait au plus 12 petits bonds par panne chez les trois autres réunis (0 dans 19 cas sur 28, quatre parties), de 32 px au plus,
pour un seuil à 24. Aucune connexion fermée, et tout le monde reste visible.

## 11. Deux limites acceptées

Décidées le 23 décembre 2026, en connaissance de cause.

1. **TheStick, gel de 0,5 s : 27 à 40 % des coups vus ne comptent pas** (27 % à 100 ms d'aller-retour, 36 % à 200, 40 % à 300). L'objectif était 30 %. L'ancien réseau en perdait 50 à 57 %. Aller plus loin
   voudrait dire frapper l'autre là où il était une demi-seconde plus tôt.
2. **TheHeist, à 300 ms, un voleur qui coupe juste avant de courir à découvert garde un avantage** : touché 9 à 13 fois sur 20 dans le pire cas, contre 19 sans couper. À 100 et 200 ms il n'en a pas. La règle d'abri, qui
   refuse un tir sur quelqu'un de caché depuis un quart de seconde, reste telle quelle : elle protège aussi les joueurs honnêtes.

## 12. Paquets fabriqués

`pnpm antilag:assaut stick|heist` : un vrai serveur, deux joueurs honnêtes, et un attaquant qui envoie des paquets extrêmes, déformés ou au hasard, et revient chaque fois qu'il est expulsé. Le module d'avant la seconde relecture
tombe en quelques secondes. L'ancien réseau, lui, n'avait pas ce défaut : ses numéros tiennent sur deux octets.

### Troisième relecture, par un agent neuf

254 000 paquets au hasard sur les deux moteurs : aucune exception, les voisins jouent au même rythme. Quatre défauts trouvés ailleurs, tous reproduits, corrigés, avec un essai chacun :
- **En arrivant** (entrée, page rechargée, nouvelle manche de TheStick), l'attente du premier geste comptait comme un retard : sur un lien très lent ou après un gel, les coups restaient sans effet 3 à 5 s.
- **TheStick** : se taire allongeait la protection du retour en jeu, de 1,65 à 4,1 s. Elle suit maintenant l'horloge du serveur.
- **Après une pause**, l'horloge du joueur restait fausse une seconde.
- **Onglet caché** : les événements s'accumulaient, puis sortaient tous ensemble.

Ces quatre corrections ont été relues à leur tour par un autre agent neuf : rien de grave, 90 000 paquets au hasard sans exception. Il restait, corrigé aussi : à plus de 500 ms d'aller-retour, des coups sans effet jusqu'à une seconde après
une pause ; un compte à rebours faux pendant deux ou trois images ; une pause passée tout entière pendant un gel ; trois ticks de protection perdus en rattrapant.

Le parcours de TheHeist en a montré un dernier : pendant le chargement, les premiers gestes arrivent d'un bloc et les plus vieux sont jetés, dont parfois le choix du personnage (3 fois sur 28, machine chargée). Un geste
jeté passe maintenant son appui unique au suivant (`carry`) : 56 essais sur 56.

## 13. Ce que ressent un joueur de TheStick, avant et après

`pnpm antilag:ressenti` : 144 images par seconde, la vraie minuterie des gestes, 9 combats d'une minute par case. Avant : `f53e8ce`, l'ancien réseau. Après : la réunion.

| Ligne | Mon geste à l'écran (95 % des cas) | Accord de mon coup (médiane) | Corrections de plus de 5 px, par minute | Coups refusés à tort | Sauts de l'autre, par minute |
|---|---|---|---|---|---|
| 40 ms | 6 → 4 ms | 63 → 69 ms | 0,2 → 0,6 | 6 → 8 % | 0 → 0,4 |
| 150 ms | 6 → 6 ms | 188 → 191 ms | 1,6 → 2,2 | 11 → 12 % | 8,1 → 0 |
| 300 ms | 4 → 5 ms | 334 → 368 ms | 3,2 → 3,9 | 11 → 9 % | 0,9 → 0,4 |
| 560 ms | 6 → 6 ms | 602 → 613 ms | 21 → 20 | 53 → 43 % | 12 → 6,7 |
| 40 ms, 1 % de pertes | 4 → 4 ms | 73 → 104 ms | 0,5 → 1,5 | 14 → 9 % | 14 → 11 |
| 150 ms, 1 % de pertes | 5 → 6 ms | 195 → 215 ms | 3,6 → 5,0 | 18 → 17 % | 19 → 13 |
| 300 ms, 1 % de pertes | 4 → 6 ms | 370 → 370 ms | 40 → 11 | 42 → 18 % | 29 → 15 |
| 560 ms, 1 % de pertes | 6 → 86 ms | 618 → 610 ms | 100 → 45 | 65 → 52 % | 23 → 25 |

- **Sur une bonne ligne, l'avant et l'après se valent.** Le geste est à l'écran à l'image suivante dans les deux cas. Si on y sent un retard, il ne vient pas du réseau mesuré ici. À regarder : l'arrêt à l'impact, voulu, et le grand choc,
  qui attend l'accord du serveur, soit un aller-retour et 30 ms.
- **Le gain est sur les lignes qui perdent des paquets, et de loin.** À 560 ms, un coup sur deux reste refusé : seul un serveur ou un hôte plus proche y changera quelque chose.
- Un défaut du module, trouvé pendant la réunion par les essais de fluidité : à ping presque nul, ma course avançait par à-coups, jusqu'à 8 px. Corrigé.
- La réunion a été relue par un agent neuf : aucun secret de TheHeist ne sort de plus qu'avant, aucune protection du serveur n'a sauté. Deux défauts d'image corrigés : mon bonhomme tremblait pendant un gel ; au changement de manche de TheHeist, les
  équipiers restaient un instant à leur ancienne place.

## 14. Ce qui n'est pas vérifié

- Aucun essai sur un vrai wifi. Le navigateur et le TCP sont vrais (§ 8), le réseau entre les deux est simulé sur une seule machine.
- Les deux jeux sur le module n'ont été joués que par des robots : à deux et à quatre. Ni pause de l'hôte pendant un gel, ni ressenti d'un humain.
- Aucun joueur humain. La grâce de 0,5 s, la prolongation de 0,2 s et les seuils d'alerte sont des choix à essayer à la main.
- Au banc, TheStick et TheHeist n'ont été mesurés qu'à deux, un seul avec des pics. Les objets et événements de TheStick sont coupés, et le voleur du banc de
  TheHeist ne tombe jamais.
- Les tricheurs du banc suivent une recette simple. Une vraie personne peut trouver mieux.
- « Injuste » se juge à l'écran de la victime, avec la même tolérance que le banc de TheHeist (0,32 s plus l'aller-retour).
- Le défaut de TheStick est reproduit sur le serveur de match, pas dans une vraie partie. L'expulsion est calculée avec le vrai limiteur, pas
  constatée sur un vrai serveur.
- Pas de latence mesurée depuis la Nouvelle-Calédonie : je n'ai rien trouvé de publié vers la France.
- L'état des proxys face à WebTransport repose sur un seul billet, sans page officielle.
- Les articles marqués « résumé » ou « rapporté » n'ont pas été lus en entier.

[bernier]: https://www.gamedevs.org/uploads/latency-compensation-in-client-server-protocols.pdf
[mauve]: https://www.scienceopen.com/document?vid=73beb0e9-0b6f-4651-90a7-7f642789d58d
[pantel]: https://dl.acm.org/doi/10.1145/566500.566512
[claypool]: https://web.cs.wpi.edu/~claypool/papers/precision-deadline/final.pdf
[csgo]: https://web.cs.wpi.edu/~claypool/papers/csgo-net-22/paper.pdf
[savery10]: https://equis.cs.queensu.ca/~equis/pubs/2010/savery-group-10.pdf
[savery14]: https://dl.acm.org/doi/abs/10.1145/2658537.2658539
[survey]: https://ftp.cs.wpi.edu/pub/techreports/pdf/21-06.pdf
[thesis]: https://theses.lib.polyu.edu.hk/bitstream/200/9783/1/991022186259703411.pdf
[peek]: https://web.cs.wpi.edu/~claypool/papers/peeker-fdg-24/paper.pdf
[cronin]: https://www.cs.ubc.ca/~krasic/cpsc538a-2005/papers/adcog03-cheat.pdf
[gutwin]: https://dl.acm.org/doi/10.1145/985692.985756
[gambetta]: https://www.gabrielgambetta.com/entity-interpolation.html
[fiedler1]: https://gafferongames.com/post/snapshot_interpolation/
[fiedler2]: https://gafferongames.com/post/state_synchronization/
[overwatch]: https://www.mo4tech.com/overwatchs-architecture-is-designed-to-synchronize-with-the-web.html
[rocket]: https://media.gdcvault.com/gdc2018/presentations/Cone_Jared_It_Is_Rocket.pdf
[ggpo]: https://github.com/pond3r/ggpo/blob/master/src/include/ggponet.h
[mk]: https://www.gdcvault.com/play/1025471/8-Frames-in-16ms-Rollback
[valorant]: https://www.riotgames.com/en/news/peeking-valorants-netcode
[halo]: http://www.gdcvault.com/play/1014345/I-Shot-You-First-Networking
[wow]: https://maxroll.gg/wow/resources/spell-queue-window
[iqp]: http://web.cs.wpi.edu/~claypool/iqp/delay-jitter-cloud-26/final-report.pdf
[rfc]: https://www.rfc-editor.org/rfc/rfc6298
[diva]: https://www.diva-portal.org/smash/get/diva2:1876796/FULLTEXT01.pdf
[browser]: https://aaron.gember-jacobson.com/docs/nsdi2025browser-networking.pdf
[mdn]: https://developer.mozilla.org/en-US/docs/Web/API/WebTransport
[fails]: https://github.com/fails-components/webtransport
[lupyd]: https://blogs.lupyd.com/blog/the-state-of-webtransport-and-the-proxy-problem/
[pei]: http://ieeexplore.ieee.org/document/7524396/
[zhuge]: https://zilimeng.com/papers/zhuge-sigcomm22.pdf
[blade]: https://arxiv.org/html/2603.16119
[starlink]: https://arxiv.org/pdf/2310.09242
