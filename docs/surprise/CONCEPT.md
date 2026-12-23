# TheHeist : concept et choix

Deux équipes, une cible, et la lumière entre les deux. Les voleurs prennent la cible et la sortent par la seule issue ouverte ;
les vigiles tiennent jusqu'au bout. **On ne voit que ce qui est éclairé.**

## D'où il vient

La première version était un casse coopératif vu de dessus, la deuxième un cache-cache où des voleurs déguisés vidaient des
vitrines. L'auteur a joué à la deuxième : trop de robots, trop d'aides à l'écran, un objectif dilué. Sa demande : une équipe vole
**une** chose et l'extrait, la métamorphose devient un pouvoir de temps en temps, la lumière compte, des classes des deux côtés.
Le corps, le réseau, le secret, les lieux et les modèles ont servi à nouveau ; les règles et les robots ont été refaits.

## Une manche

1. **Neuf secondes de préparation.** On choisit sa classe, personne ne bouge. Les vigiles survolent le lieu.
2. **Voler** la cible, dans sa vitrine : trois secondes de travail, deux pour un Technicien.
3. **Sortir.** Une des deux issues s'ouvre, tirée au sort, annoncée à tout le monde. Vingt secondes plus tard, l'autre s'ouvre aussi, à
   l'opposé : camper devant la première ne suffit pas. Le porteur est plus lent, et la cible brille : on le voit à moins de huit
   mètres, même dans le noir. Il ne peut plus se métamorphoser, mais il peut la lancer à un équipier.
4. Un vigile qui touche la cible au sol la renvoie à sa place deux secondes plus tard.

Les vigiles gagnent au temps, ou quand il ne reste ni voleur debout ni retour. Assommé, on revient vite et loin de l'adversaire ; seuls
les retours des voleurs sont comptés. Personne n'attend plus de quinze secondes.

## La lumière

| | Voit un adversaire |
|---|---|
| **Vigile** | en vue directe, s'il est éclairé (lampe torche, lampe du lieu, éclair de tir, fusée), ou à moins de 2,6 m |
| **Voleur** | en vue directe, dans sa vision de nuit (17 ou 13 m), ou plus loin si le vigile est éclairé ou sa lampe allumée |

Tout se joue là-dessus : interrupteurs, disjoncteur, lampes qu'une balle casse, impulsion du Technicien, fusée du Tireur. Un tir éclaire
celui qui tire. Une lampe torche trouve les voleurs et trahit son porteur ; on peut l'éteindre. Ce qui paraît sombre l'est
vraiment : l'image et les règles font le même calcul.

## Se cacher, passer, laisser des traces

Le propriétaire : « j'ai peur qu'on puisse pas se cacher ou se déplacer plus de deux secondes en discret ». Les lieux ont été redessinés pour cela :
au moins trois routes vers chaque cible, qui ne se touchent pas, et aucun endroit d'où un vigile immobile les voit toutes. La cible est
prise dans une cloison et se sert des deux côtés : on ne peut en garder qu'un.

| Passage | Pour | Contre |
|---|---|---|
| **Grille** | Réservée aux voleurs, à plat ventre, hors de vue | Il faut la dégager ; elle reste ouverte, et cela se voit |
| **Porte** | Fermée, elle cache ; la pousser l'ouvre | En courant, elle claque ; un vigile peut en verrouiller une |
| **Volet, vitrine** | On passe au travers en sautant | Tout le monde l'entend |
| **Toits, balcons, combles** | On voit de haut, on tombe où l'on veut | On se découpe, et on ne remonte pas toujours |

**Bouger** : on enjambe en courant ce qui arrive à la taille, on grimpe un rebord de deux mètres avec Espace, on rampe sous un mètre. Rien
de tout cela n'attend le serveur. Un jeton lancé tinte où il tombe.

**Les vigiles sont forts parce qu'ils lisent les traces**, pas parce qu'ils voient tout : une porte ouverte, une grille déplacée, un pas, un
bruit. Ce qu'ils n'ont pas revu, ils ne le savent pas : leur écran garde le dernier état vu.

**Les gardes robots gênent, ils ne gagnent pas la manche** : une ronde connue, des arrêts où la tête balaie avant le corps, un détour vers un
bruit, quelques secondes de recherche, et un coup de sifflet plutôt qu'un tir juste.

`scripts/theheist/discretion.ts` mesure tout cela : routes distinctes, et part des voleurs qui prennent la cible sans avoir été vus.

**Suis-je caché ?** L'écran du voleur répond en quatre paliers : « Dans l'ombre », « Pénombre, encore caché », « Caché de justesse », puis « Dans la
lumière ». « On te voit » s'ajoute quand un vigile qu'il voit lui fait face, ou après un coup. Dans la pénombre, le lieu paraît clair : sans ce mot,
plusieurs joueurs neufs ne croyaient plus l'écran.

**Quand rien ne se passe** : après 35 secondes sans qu'un vigile ait vu un voleur, les lampes autour de la cible clignotent, puis lâchent
douze secondes. Les deux camps l'apprennent ensemble : l'un a une occasion, l'autre une raison d'y retourner.

## Quatre classes

| Classe | En une ligne | Arme | Pouvoir |
|---|---|---|---|
| **Tireur** | Précis de loin | Fusil, trois touches | Fusée éclairante |
| **Costaud** | Redoutable de près | Canon à air, une touche à moins de 3 m | Charge |
| **Ombre** | Frappe dans le dos | Matraque : un coup par derrière, deux de face | Métamorphose, dix secondes |
| **Technicien** | Fait tomber la nuit | Pistolet, quatre touches | Impulsion qui éteint les lampes |

**Contre le vigile planté devant la cible** : il ne voit que devant sa lampe, il s'entend approcher, et un coup dans le dos l'assomme.
Rester immobile est la pire façon de garder quelque chose.

## Ce qui a disparu, et pourquoi

- Les robots qui complétaient les équipes : dès que chaque camp a un joueur, il n'y a plus que des joueurs. Une ronde lente gêne les
  voleurs dans les grandes zones, réglable.
- Le chemin au sol, les étiquettes, les conseils à répétition : on se repère par le lieu et la lumière.
- Le second mode : un seul, bien fini.

## Trois lieux, deux tailles

Jusqu'à quatre joueurs, des accès sont fermés, la cible et les sorties sont plus proches : personne ne se cherche longtemps.

| Lieu | Cible | Événement |
|---|---|---|
| **Casino** | La caisse de jetons, sur le podium ou dans le coffre | Jackpot : le vacarme couvre les pas |
| **Rue marchande**, le soir | Le collier de la bijouterie | Averse : elle couvre les pas |
| **Station de métro** | La mallette, au guichet ou au local technique | La rame : à quai, on la traverse ; en marche, elle balaie la voie |

## Juste à distance

- **Rien de ce qu'on ne voit pas n'est envoyé.** Un test compare les octets reçus par un vigile : un voleur qui passe dans le noir devant lui
  donne les mêmes messages qu'une pièce vide ; déguisé et éclairé, les mêmes qu'un vrai objet.
- **Un tir se juge avec ce que montrait l'écran du tireur**, quatre dixièmes de seconde en arrière au plus, et jamais sur quelqu'un à l'abri
  depuis plus d'un quart de seconde.
- **Une main rapide n'a pas de passe-droit** : garder le clic tire aussi vite que le marteler, et ni la glissade ni les sauts répétés ne font
  courir plus vite. À l'inverse, une touche pressée un peu trop tôt n'est jamais perdue.

## Caméra : derrière l'épaule

Comparée à une vue du dessus avec les mêmes règles ([épaule](captures/camera-epaule.png), [dessus](captures/camera-dessus.png)). De
derrière, éclairer un côté c'est tourner le dos à l'autre, une façade se lit d'instinct, et l'on vise ce qu'on soupçonne. La vue
du dessus sert encore au survol des vigiles pendant la préparation.
