# Des voleurs qui arrivent de dehors : plans, trois pièces, et le vigile qui campe

24 décembre 2026. Suite des essais du propriétaire : « La partie commence trop trop vite. Ce serait bien que les voleurs spawnent loin, à l'extérieur de la map. Ils ont 3 spots où ils peuvent avoir le truc à voler,
et ils cherchent c'est dans lequel. Les vigiles doivent aller défendre l'objet. » Et : « si un mec campe la sortie c'est compliqué pour les voleurs, donc il faut trouver un petit truc. »

**Validé et codé le même jour**, avec quatre corrections : un départ plus loin, un retour au pied du mur, un badge qui ne se contourne pas, et une piste pour la quatrième pièce du casino. Cette page décrit ce qui est dans le
jeu. Les chiffres se changent dans `rythme.ts`, les rues et les portes dans `outside.ts`.

## En une minute

1. **Les voleurs partent dehors**, d'un fourgon au bout d'une rue. Un coin à tourner, la façade, et ils choisissent leur porte : quatre à deux et trois joueurs, six dès quatre. La plus proche est à
   **huit secondes de course**. Ces portes ne s'ouvrent que de l'extérieur et se referment derrière eux. Un vigile ne va donc jamais les cueillir à leur départ : c'est une plainte des joueurs d'OGAT. **[source 1]**
2. **Trois pièces hachurées sur leur plan, une seule bonne.** Ils l'apprennent en voyant la vitrine. Quand l'un d'eux en voit une vide, elle s'efface du plan de toute l'équipe.
3. **Les vigiles voient la bonne**, partent d'une autre pièce, et y sont **6 à 9 secondes avant** le voleur le plus rapide qui aurait deviné juste. S'ils traînent, il peut encore
   arriver le premier.
4. **Le petit truc contre celui qui campe : son badge ouvre les serrures.** Voir plus bas.
5. **La même serrure partout** : vitrines et sorties se forcent pareil, quatre secondes seul, deux à deux, trois voyants. Un seul geste à apprendre pour toute la partie.

## Le badge

Chaque serrure, vitrine ou sortie, a **trois voyants**. Forcer les allume. **Mais un vigile qui reste à côté les allume aussi, avec son badge** : un après dix secondes, deux après vingt, avec un bip à chaque fois. Il s'éloigne,
ils s'éteignent un à un.

| La serrure | Temps pour la forcer, seul | À deux |
|---|---:|---:|
| Personne n'est resté devant | 4 s | 2 s |
| Un voyant allumé par le badge | 2,7 s | 1,3 s |
| Deux voyants, le maximum | **1,3 s** | 0,7 s |

- **Ça se comprend sans un mot** : le vigile voit et entend la serrure céder devant lui. Il s'en va, elle se referme.
- **La même règle vaut pour la sortie et pour l'objet.** Une seule chose à apprendre, et elle répond aussi à « qu'est-ce qui empêche les vigiles de s'asseoir dessus ? ».
- **Ça ne punit pas de passer**, ni de rôder autour : seulement de rester.

### Et le vigile malin, un pas trop loin ? **[mesuré]**

Ma première version comptait six mètres. Il suffisait de se mettre à sept, la vitrine dans sa lampe. Voici ce que donne chaque règle, sur les 42 vitrines :

| Le badge compte… | Places d'où l'on voit les mains du voleur sans que le badge compte | Part du sol où il compte |
|---|---:|---:|
| à 12 m, s'il voit la serrure | 40 % | 8 % |
| à 12 m, s'il voit la serrure ou les mains | 37 % | 8 % |
| **à 4 s de course (20 m), s'il voit la serrure ou les mains** | **11 %** | **11 %** |

Quatre secondes, c'est le temps de forcer la serrure : plus loin, il n'arriverait pas à temps, donc il ne la garde plus. **Il reste 89 % du sol pour patrouiller.**

- **Deux vigiles qui se relaient** ne gagnent rien : la serrure compte leur présence, pas qui est présent.
- **Seul contre un voleur**, il peut passer six dixièmes de son temps devant sans qu'aucun voyant tienne, s'il ne reste jamais plus de dix secondes d'affilée. Un voyant s'éteint en six secondes, il en met dix à s'allumer.
- **Une vitrine vide s'allume comme la bonne** : un vigile peut mentir, en gardant la mauvaise.

`scripts/theheist/badge.ts` refait ces mesures.

**Pourquoi pas l'autre idée, « planté près d'une sortie, il fait avancer les autres » ?** Elle marche, mais l'effet se produit ailleurs, là où il n'est pas : il perdrait sans comprendre pourquoi. Et elle ne dit rien de
l'objet.

**Ce n'est pas une invention.** Dead by Daylight a la même parade contre le tueur qui campe : une jauge se remplit tant qu'il reste à moins de 16 m, plus vite de près, deux fois plus vite après dix secondes et quatre fois après
vingt ; pleine, elle libère le survivant. **[source 2]**

**Et le système A fait déjà le gros du travail** : trois sorties, et jamais plus de deux vigiles, même à six. Il y en a toujours une sans personne.

## Ce qui empêche les vigiles de s'asseoir sur l'objet

| | |
|---|---|
| **Rester, c'est le montrer** | Un vigile planté dans une des trois pièces donne la réponse aux voleurs, qui le voient de 13 à 17 m dans le noir |
| **Rester, c'est l'ouvrir** | Le badge : au bout de vingt secondes, 1,3 s suffit pour le prendre |
| **Il n'éclaire qu'une tranche** | Sa lampe couvre 28° pour le Tireur, 60° pour le Costaud. Pour 37 vitrines sur 42, aucune place ne surveille toutes les approches **[mesuré]** |
| **On peut l'user de loin** | Chaque voleur tire plus loin que ne porte sa lampe : il bouge, ou il tombe |
| **On peut lui couper la lumière** | Le courant coupé, il ne lui reste que sa lampe de tête. Hors d'elle, il devine un voleur immobile à 1,3 m, au pas à 2,6 m |

### Un vigile planté devant l'objet : on l'use de loin

Décision du propriétaire : « Il suffit que le voleur ait une arme à distance qui fait moins de dégâts que celles des vigiles, il lui spamme des dégâts pendant un moment, il va mourir ou bouger. »

- **Les deux voleurs tirent.** Le Technicien porte plus loin qu'avant, 20 m au lieu de 14. L'Ombre a un petit pistolet, 18 m, deux fois plus faible que celui du Technicien.
- **Le même clic frappe tout près.** À moins de 2,6 m devant elle, l'Ombre lève sa matraque au lieu de tirer : le viseur rougit et le mot change. Un clic donné un pas trop tôt brasse l'air sans bruit.
- **Sa vie ne remonte pas entre deux chargeurs.** Elle revient après six secondes sans être touché, et recharger en prend une et demie.
- **Tirer se paie.** Le coup s'entend à 26 m, et l'éclair montre le tireur 0,12 s. Le vigile sait aussi de quel côté vient le coup. S'il répond de face, il abat le premier.

Un vigile qui ne bouge pas, dans le noir, face au tireur **[mesuré, `scripts/theheist/usure.ts`]** :

| Qui tire | Sur qui | À 10 m | À 15 m | Ce que voit le vigile, à 15 m |
|---|---|---:|---:|---|
| Ombre | Tireur | 5,4 s | 7,5 s | un éclair par coup, 23 % du temps |
| Ombre | Costaud | 8,2 s | 10,9 s | 22 % du temps |
| Technicien | Tireur | 2,3 s | 3,8 s | 26 % du temps |
| Technicien | Costaud | 4,3 s | 4,8 s | 29 % du temps |

De dos, une fois et demie plus vite environ. **À 10 m, on est encore dans la lampe du Tireur**, qui porte à 12 m : il voit tout. C'est à 13 m et plus qu'on ne voit que les éclairs. L'arme du Costaud, elle, ne porte qu'à 8 m.

Avant cette arme, `scripts/theheist/planton.ts` avait cherché les autres moyens d'un voleur seul : courant coupé, puis forcer le dernier voyant du badge. Devant une vitrine à deux faces, du côté que le vigile ne voit pas, cela
marchait à tous les coups, objet pris à 32 à 34 s. Devant une seule face et un Tireur dos au mur, 11 places sur 26.

`scripts/theheist/course.ts` fait courir de vrais corps de la rue aux vitrines, avec les allures d'`allure.ts` : le vigile a **6,0 à 9,9 s** d'avance, la première porte se passe **8,1 à 8,4 s** après le départ au plus tôt.

## De deux à six joueurs

| Joueurs | Voleurs, vigiles | Ce qui se passe |
|---:|---|---|
| 2 | 1 contre 1 | Il visite deux pièces en moyenne. L'autre ne peut pas à la fois garder et chercher |
| 3 | 2 contre 1 | L'un attire, l'autre force : ou les deux forcent, en deux secondes |
| 4 | 2 contre 2 | Tout le lieu. L'un des vigiles peut rester près, l'autre chasse |
| 5 | 3 contre 2 | Une pièce chacun : la bonne se trouve à la première vague |
| 6 | 4 contre 2 | Pareil. Si cela va trop vite, quatre pièces au lieu de trois : un chiffre |

**En courant tout droit**, la bonne pièce est trouvée, en moyenne sur tous les tirages possibles, 11 à 17 secondes après le départ des vigiles **[mesuré]** :

| | Un voleur | Deux | Trois et plus |
|---|---:|---:|---:|
| Casino, petite zone et tout le lieu | 14 et 17 s | 12 et 14 s | 11 et 14 s |
| Métro | 13 et 16 s | 12 et 14 s | 12 et 13 s |
| Rue | 14 et 14 s | 13 et 12 s | 12 et 12 s |

En marchant sans bruit, il faut compter plus du double. **Un objet, trois pièces, partout** : cela remplace « plus d'objets que de vigiles ». Les deux nombres restent réglables.

## Les plans

En orange, les portes, avec le temps pour y courir depuis le fourgon. En jaune, la bonne pièce de cet exemple, que seuls les vigiles voient. Un vigile peut partir de plusieurs endroits : le jeu prend celui qui lui donne la bonne
avance.

### Casino

![Casino](departs/casino.svg)

La rue, le passage entre deux immeubles, le parvis, et une allée de chaque côté.

**Pour une quatrième pièce en petite zone** : il n'y en a que trois à vitrines, donc toujours les mêmes. J'ai essayé trois places au bar, un seul vigile y tenait toutes les approches depuis 7 à 12 % du lieu. Deux pistes : rouvrir au fond le
COFFRE et son couloir, sans la réserve ni la livraison, ou poser une vitrine à l'étage, sur le balcon, où trois escaliers et échelles mènent déjà. La seconde ne demande aucun mur.

### Métro

![Métro](departs/metro.svg)

La rue devant la station, au niveau de la salle des billets, et un passage à chaque bout. Les voies restent murées. Les grandes salles sont coupées en pièces plus petites sur le plan, pour que « la
pièce » veuille dire quelque chose.

### Rue

![Rue](departs/rue.svg)

Le terrain derrière les cours, au nord, et une allée de chaque côté.

## Comment le début se déroule

1. **Préparation**, douze secondes : on choisit sa classe, on lit le plan. Celui des voleurs montre aussi la rue et les portes.
2. **Tout le monde part en même temps.** L'avance des vigiles vient du chemin, pas d'une attente.
3. **Un voleur assommé revient dehors, au pied du mur**, huit secondes plus tard, devant la porte la plus loin des vigiles. De là, il est à deux à six secondes d'une vitrine.

Le jeu choisit d'où partent les vigiles en temps de course, avec les vitesses du moment : si elles changent, l'avance reste de six à dix secondes.

## Le secret

Tant qu'un voleur n'a pas vu une vitrine, à moins de douze mètres et sans mur entre les deux, le serveur lui envoie la même chose pour les trois. Un essai compare les octets reçus, selon laquelle est la bonne : ils sont identiques. Trois choses l'auraient trahie et ont changé : l'enseigne et la
lampe s'allument aux trois ; les lampes qui faiblissent quand il ne se passe rien choisissent l'une des trois au hasard ; et le départ des voleurs ne dépend plus du tirage.

**Une limite déjà connue** : quand un joueur porte la partie sur son ordinateur, son navigateur contient tout, places des adversaires comprises. Un voleur qui l'ouvrirait avec des outils y lirait aussi la bonne
pièce. On ne peut pas l'éviter : les vigiles doivent la connaître dès le début. L'écran le dit à l'administrateur, à côté du choix de l'hôte.

## Pour ne pas alourdir le jeu

- **Dedans, on ne voit pas dehors** : les portes sont pleines. Dehors, on ne voit que la façade. Le jeu dessine l'un ou l'autre, jamais les deux.
- **Le dehors n'entre pas dans le calcul de la lumière** : aucun vigile n'y va, personne n'a besoin d'y être éclairé.
- Une façade par lieu, quelques immeubles, un fourgon : une dizaine de dessins, deux fois moins de triangles que dedans.

## Annexe : cinq vitrines encore faibles, et tous les temps

Avec ces portes, une place permet encore à un seul vigile de voir tout arriver à cinq vitrines : ATELIER (5 % du lieu), JACKPOT en petite zone (2,5 %), RÉSERVE (1,7 %), INFIRMERIE et HÔTEL (moins de 1 %). S'y poster allume les voyants.

Au pas de course, sans détour. Vigile le plus lent contre voleur le plus rapide.

#### Casino, petite zone

| Pièce | Vitrine | Un vigile y est en | Un voleur, au plus vite | Avance du vigile |
|---|---|---:|---:|---:|
| Grande salle | CHANGE | 5,0 s | 12,1 s | 7,1 s |
| Grande salle | JACKPOT | 6,1 s | 14,1 s | 8,0 s |
| Entrée | VESTIAIRE | 3,8 s | 9,9 s | 6,1 s |
| Machines | MACHINES | 3,8 s | 11,2 s | 7,4 s |

#### Casino, tout le lieu

| Pièce | Vitrine | Un vigile y est en | Un voleur, au plus vite | Avance du vigile |
|---|---|---:|---:|---:|
| Coffre | COFFRE | 8,0 s | 16,7 s | 8,7 s |
| Grande salle | CHANGE | 3,7 s | 12,1 s | 8,4 s |
| Grande salle | JACKPOT | 6,1 s | 14,1 s | 8,0 s |
| Machines | MACHINES | 3,8 s | 11,2 s | 7,4 s |
| Réserve | RÉSERVE | 5,9 s | 15,3 s | 9,4 s |
| Livraison | LIVRAISON | 7,5 s | 15,1 s | 7,6 s |
| Bar | BAR | 5,3 s | 12,6 s | 7,3 s |

#### Métro, petite zone

| Pièce | Vitrine | Un vigile y est en | Un voleur, au plus vite | Avance du vigile |
|---|---|---:|---:|---:|
| Billets | CONSIGNE | 4,8 s | 11,7 s | 6,9 s |
| Presse | GUICHET | 2,6 s | 9,2 s | 6,6 s |
| Café | CAFÉ | 3,5 s | 11,7 s | 8,2 s |
| Quai B | TERMINUS | 4,7 s | 12,2 s | 7,5 s |
| Quai B | PHOTOMATON | 4,0 s | 11,6 s | 7,6 s |
| Voie 2 | BAGAGES | 6,4 s | 13,5 s | 7,1 s |

#### Métro, tout le lieu

| Pièce | Vitrine | Un vigile y est en | Un voleur, au plus vite | Avance du vigile |
|---|---|---:|---:|---:|
| Consigne | CONSIGNE | 5,8 s | 15,2 s | 9,4 s |
| Billets | BILLETS | 4,4 s | 11,7 s | 7,3 s |
| Voie 2 | BAGAGES | 6,4 s | 13,5 s | 7,1 s |
| Atelier | ATELIER | 6,3 s | 13,8 s | 7,5 s |
| Vestiaire | VESTIAIRE | 5,5 s | 13,9 s | 8,4 s |
| Couloir | INFIRMERIE | 6,8 s | 14,1 s | 7,2 s |
| Dernière rame | HORAIRES | 4,3 s | 12,2 s | 7,9 s |
| Quai B | TERMINUS | 4,3 s | 12,2 s | 7,8 s |

#### Rue marchande, petite zone

| Pièce | Vitrine | Un vigile y est en | Un voleur, au plus vite | Avance du vigile |
|---|---|---:|---:|---:|
| Bijouterie | BIJOUX | 3,0 s | 11,3 s | 8,3 s |
| Passage | PASSAGE | 2,9 s | 11,7 s | 8,8 s |
| Impasse | IMPASSE | 5,9 s | 14,6 s | 8,6 s |
| Disques | DISQUES | 3,7 s | 12,5 s | 8,8 s |
| Ruelle | RUELLE | 4,1 s | 10,9 s | 6,8 s |
| Bar | BAR | 4,5 s | 12,9 s | 8,4 s |
| Grande rue | CHANTIER | 5,5 s | 13,2 s | 7,7 s |

#### Rue marchande, tout le lieu

| Pièce | Vitrine | Un vigile y est en | Un voleur, au plus vite | Avance du vigile |
|---|---|---:|---:|---:|
| Bijouterie | BIJOUX | 4,4 s | 11,3 s | 6,9 s |
| Passage | PASSAGE | 3,2 s | 11,7 s | 8,5 s |
| Hôtel | HÔTEL | 6,6 s | 14,4 s | 7,8 s |
| Disques | DISQUES | 4,0 s | 12,0 s | 8,1 s |
| Ruelle | RUELLE | 2,4 s | 10,9 s | 8,5 s |
| Galerie | GALERIE | 6,0 s | 13,8 s | 7,8 s |
| Bar | BAR | 3,7 s | 11,0 s | 7,3 s |
| Ruelle | COUR | 1,9 s | 9,8 s | 7,8 s |
| Occasion | OCCASION | 4,1 s | 12,4 s | 8,3 s |
| Grande rue | CHANTIER | 5,1 s | 13,2 s | 8,1 s |

## Sources

1. Avis négatifs les mieux notés d'Of Guards And Thieves, *extrait de recherche* : <https://steamcommunity.com/app/302590/negativereviews/?browsefilter=toprated>. Des vigiles qui poussent jusque dans la zone de départ des voleurs, dont
   les armes sont jugées trop faibles.
2. Dead by Daylight, jauge contre le tueur qui campe, wiki, lu : <https://deadbydaylight.wiki.gg/wiki/Resolve>. L'annonce des développeurs, *extrait* : <https://steamcommunity.com/games/381210/announcements/detail/3716089610967627941>

**[mesuré]** : calculé sur les lieux du jeu, avec les vraies règles de passage. Aucune partie entre joueurs n'a encore eu lieu avec ces règles.
