# Les lieux de TheHeist : étude, critique, choix

23 décembre 2026. Demande du propriétaire : « améliorer, retravailler, diversifier et rendre plus cohérentes les maps », avec *Of Guards and Thieves* (OGAT)
comme inspiration. Cette note dit ce que font les autres, ce qui ne va pas chez nous, mesuré, et ce qu'on fait. Avant et après : en fin de note.

## 1. Ce que font les autres

| Ce qu'on regarde | OGAT | Jeux proches | Ce qu'on en garde |
|---|---|---|---|
| **Boucles** | Un couloir de chaque côté, un ou deux qui les relient, aucun cul-de-sac [1]. Une pièce a au moins deux portes [2] | Une à trois voies au plus : au-delà, on s'y perd et l'on ne se croise plus [3] | Trois routes franches par cible, pas dix |
| **Passages obligés** | Une zone centrale en sablier, 3 à 4 entrées pour les voleurs, et une voie directe pour les gardes [1] | « Impossible de tout couvrir d'un seul point » [4] | La règle mesurée : aucun vigile immobile ne tient toutes les routes |
| **Longues vues** | Couloirs courts : trop longs, ils deviennent un stand de tir [1] | | Couper les lignes de plus de 40 m |
| **Conduits** | Un ou deux par carte, prévus dès le premier tracé [1]. Une grille se voit au mur [2] | *Intruder* : réseaux courts et séparés, on doit ressortir ; en sortir fait du bruit [5]. Une mise à jour a donné deux sorties à un conduit qui n'en avait qu'une [6]. *Splinter Cell* : les gardes piègent la sortie des conduits [7] | Un réseau par lieu, plusieurs sorties, et chaque sortie laisse une trace |
| **Hauteurs** | Aucune : vue de dessus | *Intruder* : les hauteurs restent sombres pour s'y cacher [5] | Les toits de la rue, sous une seule lampe |
| **Lumière** | Un interrupteur par pièce, près de la porte [2] ; deux ou trois circuits par couloir [1] | *Intruder* : le disjoncteur est loin de ce qu'il éclaire, pour faire bouger les gardes [5] | Une lampe à part par lieu, que tout le monde connaît |
| **Sorties** | Peintes au sol, en grand, avec leur lettre [2] | | Déjà nommées chez nous |
| **Lisibilité** | Le nom de chaque pièce est écrit sur ses murs, et chaque pièce sert : bureau, sanitaires, réserve [2] | | Un usage par pièce, un nom par pièce |

Non lu, l'accès automatique étant refusé : le wiki d'OGAT, les guides Steam, GameFAQs. Ce que j'en savais par des extraits de recherche n'est pas compté ici.
OGAT se joue vu de dessus : ses cachettes tiennent au noir, les nôtres aussi aux murs et aux couverts.

## 2. Nos trois plans, mesurés

`scripts/theheist/critique.ts` regarde **chaque** vitrine, pas seulement la première :

- **les routes** qui ne se touchent pas (2,5 m d'écart), depuis les arrivées que le jeu garde quand elle est pleine ;
- **les places d'où un vigile immobile ferme tout** : on retire du lieu ce qu'il voit (100°, 11 m, hors des trois derniers mètres) et l'on cherche s'il reste un chemin
  raisonnable. Une place sur deux est essayée, dans douze directions, soit un millier de places par vitrine.

En défaut : moins de trois routes, ou au moins une place qui ferme tout.

| Lieu, zone | En défaut, avant | La pire | Vue moyenne, la plus longue |
|---|---|---|---:|
| Rue, petite | 3 sur 8 : HÔTEL, GALERIE, CHANTIER | HÔTEL, 7,9 % des places | 22 m, 46 m |
| Rue, grande | 5 sur 10 : HÔTEL, GALERIE, COUR, OCCASION, CHANTIER | HÔTEL, 7,8 % | 23 m, 46 m |
| Casino, petite | 5 sur 7 : COFFRE, VESTIAIRE, MACHINES, RÉSERVE, LIVRAISON | LIVRAISON, 9,2 % | 23 m, 44 m |
| Casino, grande | 5 sur 7 : COFFRE, MACHINES, RÉSERVE, LIVRAISON, BAR | LIVRAISON, 7,9 % | 23 m, 45 m |
| Métro, petite | 6 sur 8 : CONSIGNE, CAFÉ, TERMINUS, KIOSQUE, HORAIRES, BUFFET | HORAIRES, 14,7 % | 32 m, 55 m |
| Métro, grande | 7 sur 8 : toutes sauf BAGAGES | ATELIER, 9,2 % | 33 m, 56 m |

- **Rue.** Quatre toits, deux reliés. On y monte par un seul endroit, on en descend par un seul. Le trottoir et la ruelle s'enfilent du regard sur 46 m. L'IMPASSE est ouverte aux
  deux bouts. L'édicule de la terrasse a une porte peinte sur un bloc plein. L'HÔTEL est une façade : les robots n'en ont sorti aucun objet en 26 tirages.
- **Métro.** Le plus faible. Une halle ouverte de 55 m : d'un quai, on voit tout l'autre. Le tunnel va d'un point à un seul autre. L'autre quai n'a aucun passage à lui.
- **Casino.** La grande salle tient bien. Ce sont les pièces de service qui pèchent. Les grilles traversent des murs de 30 cm : aucun conduit n'en est un.

Une première version de cette mesure comptait les routes qu'un vigile *aperçoit*, et trouvait 21 vitrines en défaut. Elle dépendait trop des chemins les plus courts : un voleur
choisit le sien. Elle est toujours dans le tableau de l'outil, à titre d'indice.

## 3. Les choix

Une phrase par lieu, la même pour les deux camps.

### Rue : « ça passe par les toits »

| Quoi | Pourquoi c'est crédible | Pour qui |
|---|---|---|
| Une planche de plus de chaque côté du BAR : quatre toits d'un seul tenant | Le chantier a laissé ses planches | Voleur : traverser sans la rue |
| L'édicule s'ouvre : son échelle descend derrière le comptoir du BAR | C'est la sortie de toit du bar | Les deux |
| L'IMPASSE en devient une : un mur au fond, et une échelle vers le toit | Une échelle de secours | Voleur poursuivi ; le vigile sait où il ressort |
| L'HÔTEL a un hall : deux portes sur la rue, une sur la GALERIE | Les façades de l'atelier avaient déjà une ouverture de porte | Une boucle de plus, à l'abri de la rue |
| Une échelle de secours derrière OCCASION, une trappe dans son toit (grande zone) | Idem | Les deux |
| En petite zone, le BAR entre dans le jeu | Il était dessiné, on ne pouvait qu'y ramper | Une boucle de plus, une vitrine de plus |
| Souches, pigeonnier, réservoir ; colonnes d'affiches ; palissades plus longues dans la ruelle | Ce qu'on trouve sur un toit et dans une rue | Couper les 46 m |

**La lampe à soi : l'enseigne.** Un grand panneau à ampoules, debout sur le toit de DISQUES. Il éclaire les deux planches et le milieu de la rue. Un jeton dessus : noir pendant
vingt-cinq secondes, puis elle grésille et revient. Le vigile y gagne des toits éclairés gratis, et quand elle tombe, il sait qu'un voleur est à moins de 13 m.

### Métro : « ça passe par le dessous »

| Quoi | Pourquoi c'est crédible | Pour qui |
|---|---|---|
| Le tunnel devient une galerie de câbles : trois sorties côté billets et quai A | Elle dessert les deux kiosques et les portiques | Voleur : choisir son côté de la consigne |
| En face, de l'autre côté de la voie, la même bouche : quatre sorties, les deux bouts du quai, VESTIAIRE et ATELIER | La galerie passe sous les deux quais | Voleur : l'autre quai a enfin sa route |
| Un platelage de bois entre les deux bouches | Le passage des agents, comme dans une vraie station | On lit d'un coup d'œil que ça continue |
| Des trappes de visite dans les quais, fermées au départ | On y descend réparer | Ouverte, elle dit au vigile qui est passé |
| Des panneaux qui coupent les quais et masquent les vitrines du quai d'en face | Plans et publicité | Couper les 55 m |

**La lampe à soi : la rame.** Une seule règle : *là où est la rame, il fait clair.* Ses phares sortent du tunnel trois secondes avant elle, l'éclairage avance avec elle,
reste tant qu'elle est à quai, puis repart. Vigile : une lumière qu'il suffit d'attendre, et que le disjoncteur ne coupe pas. Voleur : un horaire à lire, et un mur entre les deux quais.

### Casino : « ça passe par les murs »

Six gaines de tôle : deux dans l'entrée, une aux machines, une au bar, une à chaque bout du couloir de service. À chaque fois un coude, et trois bouches.
**Ni les murs ni les meubles de la grande salle ne bougent** : l'atelier la refait. Les gaines sont de l'autre côté de ses murs, et prolongent ses grilles.
**La lampe à soi : le lustre.** Son câble se largue une fois, depuis le treuil du balcon : fracas, la salle au noir, et qui est dessous est sonné.

## 4. Avant, après

Les deux colonnes sont mesurées avec les mêmes outils, la première sur la version d'avant (`559ac35`).

| Vitrines en défaut | Avant | Maintenant |
|---|---:|---:|
| Rue, petite et grande | 3 sur 8, 5 sur 10 | 1 sur 7, 1 sur 10 |
| Casino, petite et grande | 5 sur 7, 5 sur 7 | 0, 0 |
| Métro, petite et grande | 6 sur 8, 7 sur 8 | 0, 0 |
| **Total** | **31 sur 48** | **2 sur 47** |
| Places d'où un vigile ferme tout, sur 60 000 essayées | 945 | 2 |

Toutes les vitrines ont au moins trois routes. Les deux places qui restent sont l'embrasure de la porte du BAR (petite zone) et un point de la rue devant l'HÔTEL (grande zone).
Vue moyenne au sol : rue 22 → 17 m, casino 23 → 21 m, métro 32 → 29 m. **Les plus longues diagonales restent** : 44 m dans l'entrée du casino, 55 m au métro, par-dessus la voie.

| Voleurs gagnants, joueurs | 2 | 3 | 4 | 5 | 6 | Manches de moins de 25 s, à 6 |
|---|---:|---:|---:|---:|---:|---|
| Rue | 48 % | 60 % | 48 % | 54 % | 50 % | 16 → 3 % |
| Casino | 53 % | 61 % | 49 % | 43 % | 60 % | 27 → 22 % |
| Métro | 55 % | 54 % | 52 % | 57 % | 49 % | 16 → 11 % |

Robots « vifs », 64 à 128 manches par case dans la rue, 128 au métro, 256 au casino : cinq points d'écart ne veulent rien dire. Six cas ont été recentrés (`HARD`, dans `sim.ts`) ; le casino à six était à 80 %, le métro à quatre à 39 %.

Temps médian avant d'être vu, voleur prudent, à 2, 4 et 6 joueurs (20 parties par case, donc un ordre de grandeur) : rue 32, 30, 27 → 45, 24, 33 s ; casino 38, 40, 42 → 60, 45, 62 s ;
métro 49, 17, 31 → 31, 32, 29 s. Le cas le plus faible, le métro à quatre, passe de 17 à 32 s ; la rue à quatre et le métro à deux perdent un peu.

**Ce que les robots empruntent**, en 80 manches par lieu : toits et échelles de la rue 284 fois, hall de l'HÔTEL 116, galeries du métro 175, gaines du casino 228. Chaque passage
neuf a servi au moins une fois. L'enseigne s'éteint une fois par manche environ, le lustre tombe dans une manche sur neuf.

**Ce que ça coûte à la caméra.** Le serveur retrouve la caméra du joueur à partir de sa visée. Il se trompe de plus de 30 cm dans 11,4 % des poses dans la petite rue, contre 8,8 %
avant : il y a plus d'intérieurs, et l'écart y a toujours été plus fréquent. L'essai qui le borne passe, sans avoir été touché.

**Ce que ça coûte à l'image.** Cran bas, six joueurs, la vue la plus lourde cherchée dans tout le lieu (`charge.ts`) ; plafond : 100 appels, 260 000 triangles.

| Lieu | Vue médiane, triangles | La pire, triangles | Le plus d'appels de dessin |
|---|---:|---:|---:|
| Rue | 90 800 → 90 600 | 158 000 → 170 000 | 93 → 97 |
| Casino | 103 200 → 97 300 | 188 000 → 198 000 | 93 → 97 |
| Métro | 83 600 → 80 300 | 133 000 → 137 000 | 86 → 88 |

Un premier état montait à 126 000 triangles la vue médiane du casino : une grille en compte 1 300, et toutes se dessinaient, même derrière un mur. On ne dessine plus
que celles qu'on voit. Vérifié : mêmes images avec et sans ce tri à 0,001 % des points près, aucune apparition en retard sur 3 600 images. Rien n'est dit des images par
seconde : il n'y a pas de carte graphique ici.

**La rame.** Ses bouts étaient dessinés pleins et laissés ouverts par les règles : on y passait, on tirait au travers. Ils sont pleins pour tout le monde. C'est ce que montre le
modèle, et cela coupe l'enfilade de 48 m d'un bout à l'autre du train. Montants et fenêtres ont été relevés sur le modèle ; un essai compare les deux tous les 20 cm.

### Les plans

![Rue, avant et maintenant](../surprise/captures/lieux-rue.jpg)
![Casino, avant et maintenant](../surprise/captures/lieux-casino.jpg)
![Métro, avant et maintenant](../surprise/captures/lieux-metro.jpg)

### En jeu

![Mêmes places, avant et maintenant](../surprise/captures/lieux-avant-maintenant.jpg)
![Les passages neufs](../surprise/captures/lieux-neufs.jpg)

- L'enseigne s'éteint d'un jeton : ![Enseigne](../surprise/captures/lieux-enseigne.gif)
- La rame éclaire le quai : ![Rame](../surprise/captures/lieux-rame.gif)
- Le grand lustre tombe : ![Lustre](../surprise/captures/lieux-lustre.gif)
- La galerie du métro : ![Galerie](../surprise/captures/lieux-galerie.gif)

## Sources

1. Guide de création de cartes d'OGAT, repris par GamePretty : <https://gamepretty.com/of-guards-and-thieves-map-making-guide/>
2. Images officielles d'OGAT, regardées une à une, page du magasin : <https://store.steampowered.com/app/302590/>
3. *The Level Design Book*, circulation : <https://book.leveldesignbook.com/process/layout/flow/circulation>
4. *The Level Design Book*, équilibre : <https://book.leveldesignbook.com/process/combat/balance>
5. *Arkham Intruder*, notes d'un créateur de carte pour *Intruder* : <http://www.baerett.net/arkhamintruder.html>
6. *Intruder*, notes de mise à jour du studio, lues en extrait de recherche : <https://steamcommunity.com/app/518150>
7. *Splinter Cell Blacklist*, Spies vs. Mercs, bases : <https://www.toptiertactics.com/19579/splinter-cell-blacklist-spies-vs-mercs-basics/>
