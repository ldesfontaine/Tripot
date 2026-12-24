# TheHeist : concept et choix

Deux équipes, une cible, et la lumière entre les deux. Les voleurs prennent la cible et la sortent par la seule issue ouverte ;
les vigiles tiennent jusqu'au bout. **On ne voit que ce qui est éclairé.**

## D'où il vient

La première version était un casse coopératif vu de dessus, la deuxième un cache-cache où des voleurs déguisés vidaient des
vitrines. L'auteur a joué à la deuxième : trop de robots, trop d'aides à l'écran, un objectif dilué. Sa demande : une équipe vole
**une** chose et l'extrait, la métamorphose devient un pouvoir de temps en temps, la lumière compte, des classes des deux côtés.
Le corps, le réseau, le secret, les lieux et les modèles ont servi à nouveau ; les règles et les robots ont été refaits.

## Une manche

Dix minutes au plus. Tous les chiffres qui la rythment sont dans `rythme.ts`, chacun changeable ou désactivable seul ; pourquoi ceux-là :
[`etudes/rythme-heist.md`](../etudes/rythme-heist.md).

1. **Douze secondes de préparation.** On choisit sa classe, on lit le plan. Les voleurs y voient trois pièces hachurées, les vigiles la bonne.
2. **Arriver.** Les voleurs partent d'un fourgon, dehors, à huit secondes de course de la première porte. Elles ne s'ouvrent que de l'extérieur. Les vigiles partent d'une autre
   pièce que l'objet, et y sont de six à dix secondes avant eux.
3. **Trouver.** Une seule des trois vitrines est pleine. Un voleur le sait en la voyant, et tout son camp avec lui.
4. **Voler** : quatre secondes de travail, deux à deux. Le porteur est plus lent. S'il court, la cible tinte et brille : on le voit à moins de huit mètres, même dans le noir. Au pas ou
   immobile, elle se tait. Il ne peut plus se métamorphoser, mais il peut la lancer à un équipier.
5. **Disparaître**, une minute. Puis les trois sorties se forcent, du même geste, et les voleurs ouvrent celle qu'ils veulent. Une seule est ouverte à la fois ; tout le monde apprend laquelle.
6. Un vigile qui touche la cible au sol la renvoie à sa place deux secondes plus tard.

**Une serrure a trois voyants.** Un voleur les allume en forçant. Un vigile qui reste devant les allume aussi, avec son badge : deux au plus, et la serrure cède alors en un tiers du temps. Il
s'en va, ils s'éteignent. Voir [`etudes/departs-heist.md`](../etudes/departs-heist.md).

Les vigiles gagnent au temps. Personne n'est éliminé : un voleur assommé revient en huit secondes, dehors, au pied du mur, mais sa chute retire du temps à
l'équipe, 40 secondes s'il est seul, 28 à deux, 22 à trois, 18 à quatre. Un vigile assommé revient en quatre secondes. Un coup dans
le dos vaut une fois et demie, pour les deux camps.

## La lumière

| | Voit un adversaire |
|---|---|
| **Vigile** | en vue directe, s'il est éclairé (lampe torche, lampe du lieu, éclair de tir, fusée), ou de tout près : 1,3 m si le voleur ne bouge pas, 2,6 m s'il marche, 7 m s'il court |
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
| **Toits, balcons, combles** | On voit de haut, on descend où l'on veut | On se découpe, et chaque échelle s'entend |
| **Galerie, gaine** | Plusieurs sorties, hors de vue | On y rampe : six à dix secondes sans rien voir |

**Bouger** : on enjambe en courant ce qui arrive à la taille, on grimpe un rebord de deux mètres avec Espace, on rampe sous un mètre. Rien
de tout cela n'attend le serveur. Un jeton lancé tinte où il tombe.

**Les vigiles sont forts parce qu'ils lisent les traces**, pas parce qu'ils voient tout : une porte ouverte, une grille déplacée, un pas, un
bruit. Ce qu'ils n'ont pas revu, ils ne le savent pas : leur écran garde le dernier état vu.

`scripts/theheist/discretion.ts` mesure tout cela : routes distinctes, et part des voleurs qui prennent la cible sans avoir été vus.

**Suis-je caché ?** Aucun mot ne le dit : ce sont les bords de l'écran du voleur. Sombres dans le noir, à moitié dans la pénombre, dégagés en pleine
lumière, chauds quand un vigile qu'il voit lui fait face, ou après un coup.

**L'écran ne garde que l'utile du moment.** Toujours là : le temps, petit, et le viseur. L'objectif se dit quand il change ; le temps qu'une chute
coûte, quand elle arrive ; la santé, quand elle a baissé ; une commande, quand elle se recharge ou peut servir. L'état d'un équipier s'affiche s'il est assommé, porte
le butin ou force une vitrine. Le reste (classe, capacités, équipe, points) est avec le plan, tant qu'on tient la touche. Le coin en haut à gauche
reste libre.

**Le plan est simplifié** : les pièces et leur nom, les gros murs, les pièces où l'objet peut être, hachurées en entier, les sorties, et un petit point pour soi, tourné vers son regard.
Jamais un adversaire : ni dessiné, ni envoyé.

**On apprend en jouant** (`guide.ts`) : chaque règle se dit au moment où elle sert, en une phrase, une seule fois. Les réglages les coupent.

**Quand rien ne se passe** : après 35 secondes sans qu'un vigile ait vu un voleur, les lampes autour d'une des trois vitrines clignotent, puis lâchent
douze secondes. Les deux camps l'apprennent ensemble : l'un a une occasion, l'autre une raison d'y retourner.

## Quatre classes

| Classe | En une ligne | Arme | Pouvoir |
|---|---|---|---|
| **Tireur** | Précis de loin | Fusil, trois touches | Fusée éclairante |
| **Costaud** | Redoutable de près | Canon à air, une touche à moins de 3 m, deux à 5 m | Charge |
| **Ombre** | Frappe dans le dos | Petit pistolet, 18 m, le plus faible ; tout près, le même clic frappe à la matraque : un coup par derrière, quatre de face | Métamorphose, dix secondes |
| **Technicien** | Fait tomber la nuit | Pistolet, neuf touches | Impulsion qui éteint les lampes |

**De face, à même distance, le vigile gagne** : il abat un voleur en 1,1 s, le voleur en met au moins 1,5. `scripts/theheist/duels.ts` donne tout le tableau.

**Contre le vigile planté devant la cible** : il ne voit que devant sa lampe, il s'entend approcher, et un coup dans le dos l'assomme.
Rester immobile est la pire façon de garder quelque chose.

## Ce qui a disparu, et pourquoi

- Les robots, tous, à la demande du propriétaire : ni adversaire quand on est seul, ni ronde, ni remplaçant. On joue à deux au moins. Un camp vide perd la
  manche ; s'il ne reste qu'une personne, la partie s'arrête. Ils ne servent plus qu'aux mesures et aux essais.
- Le chemin au sol, les étiquettes, les conseils à répétition : on se repère par le lieu et la lumière.
- Le second mode : un seul, bien fini.

## Trois lieux, deux tailles

À deux et trois joueurs, une partie du lieu est condamnée, pour tout le monde : personne ne se cherche longtemps. Dès quatre, tout est ouvert.

| Lieu | On y passe | Sa lampe à soi | Événement |
|---|---|---|---|
| **Casino** | par les murs : des gaines coudées | Le grand lustre, qu'on lâche une fois du balcon | Jackpot : le vacarme couvre les pas |
| **Rue marchande**, le soir | par les toits | L'enseigne de DISQUES, qu'un jeton éteint 25 s | Averse : elle couvre les pas |
| **Station de métro** | par le dessous : une galerie, deux quais | La rame : là où elle est, il fait clair | La rame : à quai, on la traverse ; en marche, elle balaie la voie et couvre les pas |

Détail dans [`PASSAGES.md`](PASSAGES.md).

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
