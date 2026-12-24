# Des manches de quatre minutes : étude du rythme de TheHeist

24 décembre 2026. Demande du propriétaire : « J'aimerais que les manches durent plus, genre 2-10 min, peut-être agrandir les maps ou permettre plus de mouvement
latéral, horizontal. Dans OGAT on se cachait pour faire croire au vigile qu'on était pas là, on était patient. »
Elle suit [l'étude des sorties](sorties-heist.md). Elle vaut pour des parties de deux à six vrais joueurs, sans aucun robot dans le lieu.

**Suite donnée, le même jour** : les six règles sont dans le jeu, à essayer entre joueurs. Les chiffres se changent dans
`packages/shared/src/games/theheist/rythme.ts`, un par un, et chaque règle s'y coupe seule. Ce que le code a changé par rapport à l'étude est au chapitre 12. Après son premier essai, le propriétaire a revu trois règles
(le coup de face, le nombre d'objets, la sortie tirée au sort) : la suite est dans [departs-heist.md](departs-heist.md).

## En deux minutes

**Nos manches sont courtes parce que les règles punissent la patience, plus que parce que les lieux sont petits.**

- Une manche s'arrête à trois minutes, quoi qu'on fasse.
- Tomber ne coûte presque rien : on revient en quelques secondes, donc on refonce.
- L'objet volé interdit de se cacher. Il tinte à 28 m, même si l'on ne bouge plus : **on l'entend d'un tiers du casino, et des deux tiers du métro**.
- Le vol annonce la sortie à tout le monde. Il ne reste qu'à courir.

**Agrandir seul n'y change rien.** En courant, on va de son arrivée à la vitrine en six secondes, puis à la sortie en sept. Un lieu deux fois plus grand ajouterait une dizaine de
secondes.

**Je propose six règles, à essayer ensemble**

1. **Une montre à la place des vies.** Dix minutes. Un voleur assommé revient toujours, quatorze secondes plus tard, mais son équipe perd du temps. Plus personne n'est éliminé.
2. **Après le vol, une minute pour disparaître.** Une sortie s'ouvrira ; laquelle, personne ne le sait avant.
3. **Doucement, on n'existe pas.** Au pas ou immobile, l'objet se tait et ne brille plus, et l'on se laisse frôler. En courant, on se voit et on s'entend de plus loin.
4. **Plus d'objets que de vigiles** : deux à deux et trois joueurs, trois dès quatre. Les vigiles doivent tourner, donc ils laissent des trous. En sortir un seul suffit toujours.
5. **On assomme un vigile dans le dos, plus de face.** Et il se relève vite.
6. **La taille suit vraiment le nombre**, et l'on peut contourner un vigile. Petite zone à deux et trois, tout le lieu dès quatre.

**Plus de mouvement de côté : tu as raison.** Passer derrière un vigile, debout et au même étage, n'est possible que 17 fois sur 100 au métro et 31 au casino, contre 63 dans la rue. Un rideau à
enlever et cinq portes à percer règlent presque tout.

**Ce que je ne sais pas, et que seule une soirée dira** : si c'est amusant, et si quatre minutes viennent toutes seules. Des robots l'ont fait, c'est un indice, pas une preuve. **Chaque chiffre
sera donc dans un seul fichier**, à changer d'une partie à l'autre.

**Ce que j'attends de toi** : ton accord pour coder ces six règles et les essayer. Elles marchent avec les sorties d'aujourd'hui comme avec le système A.

---

Quatre étiquettes : **[source]**, page citée en bas ; **[mesuré]**, sur nos plans et nos règles, sans robot ; **[indice]**, vu avec des robots ; **[avis]**, mon jugement.

## 1. Pourquoi nos manches sont si courtes

### Les trajets sont courts, mais ce n'est pas le fond **[mesuré]**

| Lieu | Arrivée → vitrine | Vitrine → sortie | Le tout en courant | Le tout sans bruit |
|---|---:|---:|---:|---:|
| Rue, petite et grande zone | 23 et 31 m | 21 et 24 m | 9 et 12 s | 19 et 23 s |
| Casino | 34 et 34 m | 29 et 35 m | 13 et 14 s | 28 et 30 s |
| Métro | 30 et 35 m | 30 et 31 m | 13 et 13 s | 26 et 28 s |

### Les vigiles entendent presque tout **[mesuré]**

Deux personnes au hasard dans le lieu : combien de fois l'une entend-elle l'autre ?

| Bruit | Portée | Rue, petite | Rue, grande | Casino | Métro |
|---|---:|---:|---:|---:|---:|
| Un voleur court | 13 m | 29 % | 18 % | 13 % | 22 % |
| On force une vitrine, deux objets en jeu | 22 m | 55 % | 38 % | 27 % | 48 % |
| **L'objet volé tinte**, toutes les cinq secondes | 28 m | **66 %** | **51 %** | **37 %** | **65 %** |

Et l'objet brille : son porteur se voit à 8 m dans le noir complet, même immobile. **Une fois l'objet pris, se cacher ne sert plus à rien.** Or c'est le moment le plus fort de la manche.

### Ce qui coupe la manche, lu dans les règles

1. **La limite de trois minutes.** Qui attend perd.
2. **Tomber ne coûte presque rien, puis d'un coup tout** : retour en trois à neuf secondes, jusqu'à ce que les vies s'épuisent. Là, on est dehors jusqu'à la fin.
3. **Le vol donne la sortie**, à tous, par son nom.
4. **Un seul objet à deux joueurs** : le vigile n'a aucune raison de bouger.

**[indice]** Des robots qui foncent, aujourd'hui : vus à 4 secondes, objet pris à 32, manche finie à 76. Ils tombent 5,8 fois, une fois toutes les treize secondes. C'est un jeu d'action.

## 2. Ce que font Of Guards and Thieves et les autres

| Jeu | Durée | Ce qui y rend la patience payante |
|---|---|---|
| **Of Guards and Thieves** | Cinq minutes au plus par manche [1, 2] | Le vigile ne voit **rien** dans le noir ; le voleur y voit toujours [2, 3]. Fourrés et conduits pour se cacher, lumières qu'on éteint [3]. Cinq objets sur six sont des leurres [1] |
| **Spies vs. Mercs** (Splinter Cell) | Deux manches de dix minutes, à deux contre deux [4] | On lance un piratage, **puis il faut survivre**, caché : l'action risquée ouvre un temps de cachette |
| **Prop Hunt** (Call of Duty) | Environ quatre minutes [5] | Se cacher est tout le jeu. Un sifflement forcé toutes les 20 à 30 secondes évite qu'on s'y installe |
| **Intruder** | Non trouvée | Aucun retour après la mort. Un critique dit être resté une dizaine de minutes à regarder un allié perdu [6] : le danger exact des manches longues |

- **La taille d'OGAT.** Son guide de création conseille des couloirs de 4 à 5 cases et une zone de 100 × 100 cases, dont 10 à 25 restent vides à chaque bord [7]. En prenant nos couloirs de trois mètres pour ses 4
  à 5 cases, sa grande carte ferait 35 à 50 m de côté : **la taille des nôtres**. C'est une déduction.
- **Le même guide demande de ne pas laisser de coins sombres** : les voleurs s'y cacheraient et en profiteraient [7]. Là-bas, se cacher marche si bien qu'il faut le freiner.
- **À retenir [avis]** : quatre minutes, c'est la durée de ces jeux. La patience y vient de deux choses qui nous manquent. Dans le noir on n'existe pas ; et le moment fort ouvre un temps de cachette au
  lieu de finir la manche.

## 3. Les six règles, en chiffres

Des valeurs de départ, à changer après un essai. **Aucune ne ralentit une vitrine ni n'allonge une course.**

| Réglage | Aujourd'hui | Départ proposé | Si, en jouant… | …alors |
|---|---|---|---|---|
| Durée | 3 min | 10 min | tout finit au temps | 12, ou baisser la ligne suivante |
| Ce que coûte une chute | une vie | 40 s à un voleur, 28 à deux, 22 à trois, 18 à quatre | on n'ose plus rien tenter | 25 s |
| Retour d'un voleur | 3 à 9 s | 14 s | on s'ennuie à terre | 10 s |
| Sortie après le vol | tout de suite, nommée | 60 s plus tard, nommée à l'ouverture ; l'autre vingt secondes après | on attend sans rien faire | 40 s |
| L'objet tinte et brille | toujours | seulement si l'on dépasse le pas | les vigiles ne trouvent jamais personne | un tintement faible au pas |
| Vu de près sans lumière | 2,6 m | 1,3 m immobile, 2,6 au pas, 7 en courant | on se marche dessus sans se voir | 1,8 m immobile |
| Course d'un voleur, entendue à | 13 m | 18 m | on n'ose plus courir | 15 m |
| Objets | 1 à deux joueurs, 2 ensuite | 2 à deux et trois joueurs, 3 dès quatre | le vigile seul est dépassé | 1 à deux joueurs |
| Coup de face sur un vigile | plein | un tiers | les voleurs se sentent désarmés | la moitié |
| Retour d'un vigile | 3 à 15 s | 4 s | l'assommer ne sert à rien | 8 s |

Tout tient dans un seul fichier, `rythme.ts`, lu par le serveur au début de chaque manche. Rien n'est écrit ailleurs.

## 4. La taille suit le nombre **[mesuré]**

**Ce que donne déjà la grande zone, réservée à six** : elle n'agrandit que la rue.

| Lieu | Petite zone | Grande zone | À deux, par joueur |
|---|---:|---:|---:|
| Rue | 745 m² | 1 336 m² | 372 m² |
| Casino | **2 141 m²** | 2 148 m² | **1 071 m²** |
| Métro | 1 353 m² | 1 359 m² | 676 m² |

Au casino et au métro, la petite zone ferme des portes sans rien enlever. Sans aucun robot dans le lieu, deux joueurs au casino auraient chacun trois fois la place qu'ils ont dans la rue.

**Je propose deux vraies tailles, et un seuil plus bas** : petite à deux et trois, tout le lieu dès quatre.

| Lieu | À deux et trois | Par joueur | Dès quatre | Par joueur, à quatre, cinq, six |
|---|---|---:|---|---:|
| Rue | la moitié ouest, comme aujourd'hui : 745 m² | 372, 248 m² | toute la rue : 1 336 m² | 334, 267, 223 m² |
| Casino | sans les coulisses : 1 716 m² | 858, 572 m² | tout : 2 148 m² | 537, 430, 358 m² |
| Métro | sans le couloir ni les locaux : 1 089 m² | 545, 363 m² | tout : 1 359 m² | 340, 272, 227 m² |

- **Le casino reste grand à deux** : son balcon compte pour beaucoup. Fermer aussi le bar le ramènerait à 1 241 m², mais il ne resterait qu'une sortie.
- **Sans les coulisses, il reste quatre vitrines** au casino. C'est juste assez pour deux objets sans reprendre une place de la manche d'avant.
- **Agrandir encore ?** Pas maintenant. Une voie de garage derrière les locaux du métro donnerait 1 770 m². À six, ce serait 295 m² par joueur au lieu de 227 : rien ne dit qu'il les faut.
- **[indice]** À deux, dans toute la rue, des robots mettaient 34 secondes à se croiser au lieu de 15. À quatre, les voleurs y gagnaient moins souvent. À vérifier en jouant : le seuil est un réglage comme les autres.

## 5. Bouger de côté, se cacher **[mesuré]**

J'ai mis un vigile face à un voleur, à une dizaine de mètres, 260 fois par plan. Le voleur peut-il passer derrière lui sans traverser son regard ?

| Plan | Debout, au même étage | Par tous les passages |
|---|---:|---:|
| Rue, petite et grande zone | 63 et 71 % | 96 et 93 % |
| Casino, petite zone d'aujourd'hui | **31 %** | 82 % |
| Casino, entrée rouverte | **73 %** | 92 % |
| Casino à deux et trois, entrée rouverte, sans coulisses | 59 % | 74 % |
| Métro, petite et grande zone d'aujourd'hui | **17 et 30 %** | 95 % |
| Métro, tout ouvert et cinq portes | **48 %** | 93 % |
| Métro à deux et trois, deux portes au sud | 31 % | 71 % |

- **Nos passages montent et rampent, ils ne contournent pas.** C'est vrai au métro, et au casino en petite zone.
- **Les cachettes ne manquent pas.** Un coin noir, vu de moins d'un endroit sur cinq autour, d'où l'on voit passer quelqu'un : il y en a un à un à trois mètres de presque partout. Ce sont les règles qui
  empêchaient de s'en servir.

### Les plans

Rien de ce qui existe ne bouge. En violet, ce qui se ferme à deux et trois joueurs. En bleu, ce qu'on rouvre à tous. En jaune, ce qu'on perce.

![Rue](rythme/rue.svg)

![Casino](rythme/casino.svg)

![Métro](rythme/metro.svg)

**Pour le portable** : aucune pièce ajoutée. À six, le casino et la rue sont ceux d'aujourd'hui, et la vue la plus lourde se mesure déjà là, tout ouvert. Restent les cinq portes du métro, à repasser dans `charge.ts`. À
deux et trois, on dessine plutôt moins.

## 6. Les quatre dangers des manches longues

| Danger | Réponse, sans rien ajouter à l'écran |
|---|---|
| **Le joueur éliminé qui attend** | Il n'y a plus d'éliminé. Tout le monde revient, et chaque chute fait sauter l'horloge, déjà affichée. Les vies disparaissent : un élément de moins à l'écran |
| **Le vigile qui s'ennuie** | Plus d'objets que de vigiles : il a une vraie ronde à faire. Et ce qui existe déjà : après 35 secondes sans voir personne, les lampes faiblissent près d'un objet, et les deux camps le savent |
| **Le voleur planqué qui bloque** | La montre joue pour les vigiles : ne rien faire, c'est perdre. Aucune manche ne dépasse dix minutes. En réserve : l'objet tinte une fois si son porteur ne bouge plus depuis trente secondes, comme le sifflet de Prop Hunt |
| **Le vigile qui campe** | Il y a plus d'objets que de vigiles, et la sortie reste secrète une minute. Planté, il en laisse au moins un sans garde |

**Le vrai risque [avis]** : un débutant fonce. Il pourrait passer près de la moitié de la manche à terre avant de comprendre. Trois phrases, dites une fois au bon moment par l'aide qui existe : « Doucement, on ne t'entend
pas », « Disparais, une sortie s'ouvre dans une minute », « Dans le dos ».

## 7. L'indice des robots

Avant la décision de se passer d'eux, j'avais fait jouer des robots dans une copie jetable : l'un fonce, l'autre marche, attend et se cache. **Ils ne prouvent rien sur le plaisir**, et leur équilibre n'est pas celui de joueurs. Ils disent
seulement ce que les règles permettent.

| | Le patient gagne | Sa manche médiane | Entre 2 et 10 min | Le fonceur gagne | Sa manche médiane |
|---|---:|---:|---:|---:|---:|
| Aujourd'hui | **3 %** | 3 min, coupée | | 61 % | 1 min 06 |
| Les six règles, sorties d'aujourd'hui | **39 %** | **4 min 36** | 97 % | 55 % | 2 min 46 |
| Les six règles, système A | **35 %** | **4 min 31** | 97 % | 42 % | 3 min 00 |

72 manches par case aujourd'hui, 240 avec les six règles, 120 avec le système A : 12, 6 et 9 points de hasard. Petite zone jusqu'à cinq, casino et métro rouverts.

- **Aucune règle ne marche seule.** Essayées une par une à quatre joueurs, elles ne font jamais gagner le patient plus de 21 fois sur 100. Dix minutes sans rien d'autre : 10 %.
- **La grande zone seule** fait passer le fonceur de 1 min 13 à 1 min 19.
- **La montre seule aide le fonceur** : elle lui donne plus d'essais. Ces règles se tiennent, il ne faut pas en prendre une ou deux.
- **Une scène, dans la rue** : le voleur vide BIJOUX, monte à l'échelle, s'accroupit dans le noir sur le toit. Le vigile fouille dessous, passe à quatre mètres, s'éloigne. Personne ne l'a écrite.

## 8. Les idées écartées hier, revues

L'étude des sorties en écartait plusieurs parce que nos manches étaient courtes. Cette raison tombe.

| Idée | Hier | Aujourd'hui |
|---|---|---|
| **L'appel** : prévenir un complice et se cacher en attendant | Écartée, douze secondes trop longues | **Reprise, en mieux.** C'est la minute pour disparaître : le vol lui-même fait l'appel, et la sortie reste secrète, donc le vigile ne peut pas l'attendre au bon endroit |
| **Le compte à rebours de fin** | Inutile, la manche en avait un | **Repris** : c'est la montre, que chaque chute raccourcit |
| **Générateurs, fusibles, clés** | Trop long | Toujours non. Le temps serait là, mais ce sont des choses à apprendre. La longueur viendrait du bricolage, pas de la tension |
| **La trappe du dernier voleur** | Trop de hasard | Sans objet : il n'y a plus de dernier voleur |
| **Préparer la sortie avant le vol** | Aucun gain | À réessayer entre joueurs si le système A est choisi |
| **Le cadenas du vigile** | Ramène à deux sorties | Toujours non |

## 9. Ce que seule une partie dira

Une soirée à deux, une à quatre. Cinq questions, et le réglage à tourner.

| Question à poser après | Si non |
|---|---|
| « As-tu cru, une fois, que le voleur était parti alors qu'il était là ? » | Baisser la distance où l'on se laisse frôler |
| « As-tu attendu en tremblant, ou en t'ennuyant ? » | Raccourcir la minute, ou le temps à terre |
| « Vigile, avais-tu toujours quelque chose à faire ? » | Un objet de plus, ou une zone plus petite |
| « As-tu cherché l'autre trop longtemps ? » | Zone plus petite à cet effectif |
| « As-tu compris pourquoi tu t'es fait voir ? » | Revoir les trois phrases d'aide |

Le jeu peut noter tout seul, dans le journal du serveur et sans rien afficher : durée, heure du premier vol, chutes, fin. De quoi comparer deux réglages.

## 10. Ce que je recommande

**Les six règles ensemble, sans agrandir les lieux.** Dans cet ordre, du plus utile au moins utile :

| Rang | Quoi | Où | Pourquoi à ce rang |
|---:|---|---|---|
| **1** | Montre, minute secrète, doucement on n'existe pas, plus d'objets que de vigiles, dans le dos ; tous les chiffres dans `rythme.ts` | `rythme.ts`, `sim.ts`, `net.ts`, `screen.ts`, `guide.ts` | Toute la durée vient de là. Aucune image à refaire |
| **2** | Rouvrir l'entrée du casino, percer cinq portes au métro | `maps.ts` | Pour contourner. Des données ; le modèle du métro suit tout seul |
| **3** | Les vraies petites zones à deux et trois, tout le lieu dès quatre | `maps.ts` | Pour ne pas se chercher. Au casino, il faut aussi fermer les gaines et la trappe des coulisses |
| 4 | Le système A des sorties, si c'est oui | voir l'étude des sorties | Il s'ajoute sans rien défaire |
| 5 | Poser l'objet dans un coin sombre sans qu'il brille ni reparte tout seul | `sim.ts` | Une vraie feinte, à juger entre humains |
| — | Agrandir le métro | | Pas avant qu'une partie à six le réclame |

**Le premier lot : les rangs 1 à 3.** Il se juge en une soirée.

La sortie secrète doit l'être aussi dans ce qu'on envoie : avant l'ouverture, le serveur ne dit à personne laquelle ce sera. Un essai le vérifiera.

## 11. Méthode et limites

**Mesuré sans robot** : surfaces, trajets, portées et contournements sont calculés sur nos plans, avec les vraies règles de vue et de bruit du jeu.

**L'indice des robots** : environ 4 900 manches dans une copie jetable, hors du dépôt, avec une ronde à six joueurs qui n'existe plus. Trois erreurs ont été trouvées et les séries refaites : le fonceur attendait devant une sortie
qu'il n'était pas censé connaître, la minute ne s'appliquait pas au système A, et les deux sorties s'ouvraient ensemble.

**Ce que rien ici ne dit** : si c'est drôle.

## 12. Ce que le code a changé

- **La sortie secrète se tire à pile ou face.** L'ancienne règle écartait la sortie la plus proche. Avec elle, quatre vitrines sur dix donnaient toujours la même sortie : il suffisait de
  savoir laquelle était vide. Un essai le vérifie, vitrine par vitrine.
- **Elle n'est tirée qu'en s'ouvrant.** Quand la partie est portée par le navigateur d'un joueur, il n'y a rien à y lire avant.
- **Une chute ne vide jamais la montre d'un coup** : il reste au moins dix secondes, si on les avait.
- **De côté compte comme de face.** Le dos, c'est le même angle que pour l'Ombre. Un vigile sonné prend le coup entier.
- **La porte de l'est, au mur des guichets, est à 36 m et non 37,4** : elle donnait dans le trou de la galerie.
- **En petite zone, plus aucun refuge réservé aux voleurs** : les gaines et la trappe des coulisses, les bouches et la galerie du métro sont condamnées avec le reste. Au métro, les vitrines
  des pièces fermées ne servent donc plus à deux et trois.
- **Un point faible gardé** : au casino en petite zone, JACKPOT se surveille tout entier depuis 29 places sur 1 166, soit 2,5 %. Le corriger demande de déplacer les meubles de la grande salle.

## Sources

1. Of Guards and Thieves, modes de jeu, *extrait de recherche* : <https://ogat.fandom.com/wiki/GameMode>, <https://ogat.fandom.com/wiki/GameMode/GaT>
2. Avis de joueurs sur OGAT, lus : des manches de cinq minutes au plus, des gardes qui « ne voient pas du tout dans le noir » : <https://steamcommunity.com/app/302590/reviews/?browsefilter=toprated>
3. Stately Play, décembre 2016, lu : <https://statelyplay.com/2016/12/12/short-cuts-of-guards-and-thieves/>
4. Splinter Cell Blacklist, Spies vs. Mercs classique, *extraits* : <https://gamesbeat.com/splinter-cell-blacklist-sneaks-in-new-and-classic-spies-vs-mercs-modes-preview/>, <https://www.newgamenetwork.com/article/915/splinter-cell-blacklist-review/>
5. Prop Hunt, *extraits* : <https://www.callofduty.com/blog/2020/12/black-ops-cold-war-prop-hunt-mode-spotlight-guide>, <https://callofduty.fandom.com/wiki/Prop_Hunt>
6. Intruder, *extraits* : <https://www.pcgamer.com/intruder-first-look-a-promising-tactical-shooter-that-demands-a-thoughtful-approach/>, <https://literallytheworstblog.wordpress.com/2017/08/30/thoughts-on-intruder/>
7. Guide de création de cartes d'OGAT, lu : <https://gamepretty.com/of-guards-and-thieves-map-making-guide/>
