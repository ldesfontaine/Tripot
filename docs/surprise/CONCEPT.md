# Jeu surprise : choix du concept

Ne pas montrer à Lucas avant la sortie.

## Trois concepts

| | **A. Les Bernards** | **B. L'Auberge qui marche** | **C. Brocante de nuit** |
|---|---|---|---|
| L'idée | Des bernard-l'ermite d'égout, sans coquille, cambriolent une ville de nuit. Ta coquille, c'est l'objet que tu voles : casserole, télé, cuvette de WC, voiture de patrouille. | Une auberge posée sur le dos d'une bête géante. Chacun court d'un poste à l'autre : gouvernail, cuisine, chaudière, canon à soupe. | Une boutique d'objets maudits, une règle par objet (« ne pas lui tourner le dos »). On les trouve, on les transporte, on les vend. |
| D'où vient le rire | Du corps : un frigo qui trottine sur six pattes, un passant assis sur toi qui ne remarque rien, un vigile qui trébuche sur ton copain. | De la panique : tout brûle, personne n'est au bon poste. | De la peur et des règles oubliées. |
| Seul, dès la première minute | Oui : une casserole, un humain, trois secondes pour comprendre. | Non : un équipage d'une personne passe son temps à courir. | Moyen : la peur seul est moins drôle que la peur des autres. |
| Meilleur à plusieurs | Oui : faire diversion, porter à deux, servir de croche-pied. | Oui, c'est tout son intérêt. | Oui, mais surtout avec la voix. |
| Relancer | Quartiers, objets, événements et mues tirés à chaque partie ; 32 objets à découvrir. | Pannes tirées au sort, mais les gestes restent les mêmes. | Beaucoup, à condition d'écrire énormément d'objets. |
| À 300 ms | Bon : on ne touche que son propre crabe. Les humains sont lents et préviennent. | Moyen : postes et objets partagés, tout le monde se dispute la même poêle. | Moyen : « ne regarde pas » se joue à la fraction de seconde. |
| Différent des trois jeux | 3D en temps réel, coopération, infiltration. | Temps réel, coopération. | Proche d'un jeu d'horreur connu. |

**Choix : A.** C'est le seul où la situation est drôle sans aucun texte, seul comme à six, et où la
latence ne crée pas d'injustice. L'idée du bernard-l'ermite qui s'habille d'un déchet existe ailleurs
(dans un jeu de combat) ; se cacher en objet aussi (en duel). Ici c'est un cambriolage coopératif où
**l'objet est à la fois le déguisement, l'outil, le butin et le fardeau**.

## Recadrage après les précisions de Lucas

Première version : une plage et un camping. Abandonnée : pas d'île, pas de tropiques. La mécanique ne
dépendait pas du lieu ; la ville de nuit la sert mieux. Un objet de rue a une raison d'être là, des gens
qui ont une raison de passer, et la montée en taille finit par ce qu'on a tous envie de voler dans une
ville : une voiture. L'univers (la Basse-Ville, ses vigiles, ses enseignes) est inventé.

## La boucle

1. Sortir tout nu de l'égout : rapide, mais tout le monde voit un crabe.
2. S'installer dans un objet. Plus il est gros, plus il rapporte, plus il est lent.
3. Rentrer à l'égout. Un humain regarde ? On se rentre dedans : c'est un objet, il passe.
4. L'objet loge des familles. Assez de familles : tout le monde grandit et porte plus gros.

De la casserole à la voiture de patrouille en trois nuits, du marché au casino. À l'aube, ce qui n'est pas rentré est perdu.

## Pourquoi ça produit des situations

Peu de règles, qui s'appliquent à tout le monde, y compris aux humains entre eux :

- Un humain qui court ne regarde pas ses pieds : il trébuche sur tout ce qui traîne. Toi compris.
- Un humain fatigué s'assied sur ce qui a un siège. Toi compris. S'il est bien installé, on peut l'emmener.
- Un humain tire dans les ballons, respecte les cônes, suit une télé allumée, danse quand il y a de la musique.
- Un objet qui n'est pas à sa place, l'agent d'entretien le range. Avec toi dedans.
- Pris ? On te lance dans le canal. Trois secondes de vol plané, et on recommence.

Pas de mort, pas d'attente : l'échec est la partie la plus drôle.

## Choix entre les nuits

La mue : trois transformations tirées au sort, chacun garde la sienne jusqu'à la fin.

## Latence

- Mon crabe est prédit : réaction à l'image suivante.
- Être vu ou attrapé se juge **avec l'humain tel que je le voyais**, pas tel qu'il est sur le serveur.
- Tout danger est annoncé : le regard se remplit avant la course, le bras se lève avant la prise.

## Ce que le prototype doit prouver

Avec des formes simples, avant tout décor : que voler est tentant, que se figer sauve, que se faire
prendre coûte du temps et pas l'envie, et qu'il se passe quelque chose toutes les dix secondes.
Si non : concept B, avec un équipage de robots en solo.

## Ce qu'il a prouvé

Des robots ont joué des parties entières avec le vrai moteur, avant tout décor (`scripts/bernards/pace.ts`).

- Première mesure : personne ne se faisait jamais attraper. Prise, foule et progression refaites.
- Ensuite : un événement toutes les 3 à 14 s seul, plus à plusieurs ; de la casserole à la voiture en trois nuits.
- À six, la rue était vide en trois minutes et tout le monde attendait : elle se regarnit maintenant.

## Nom et ton

Affiché : **Shell Heist** (l'identifiant interne reste `bernards`). Ton de casse nocturne, vocabulaire de jeu simple :
butin, planque, objectif, niveau, amélioration, alerte, repéré. Le comique vient de ce qu'on voit, jamais des textes.
Les noms de travail de ce document (familles, mue, caprice) ont disparu de l'interface.

| Nom envisagé | Recherche du 22 décembre 2026 (Steam, itch.io, web) |
|---|---|
| **Shell Heist** | Aucun jeu trouvé sous ce nom. Retenu. |
| Night Haul | Déjà pris sur itch.io |
| Dead Weight | Plusieurs jeux |
| Undershell | Petits jeux existants |
| Hide and Loot | Libre, mais ne dit rien du jeu |

Le concept est gardé. Les robots disent que ça marche et que ça bouge, pas que c'est drôle.
