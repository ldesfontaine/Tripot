# TheHeist : des objets à voler qui changent de place

Demande du propriétaire du 23 décembre 2026 : plusieurs objets selon le nombre de joueurs, jamais deux fois au même endroit d'une manche à l'autre.
Deux règles ont été essayées. **Le propriétaire a choisi « tous bons »** : en sortir un seul suffit. « Un seul vrai », où les voleurs savaient lequel comptait, est retiré.

## La règle

- **Un objet, trois pièces possibles**, à tout effectif. Les voleurs connaissent les trois, les vigiles la bonne. Un voleur apprend ce qu'il y a dans une vitrine en la voyant, à moins de douze mètres ; elle s'efface
  alors du plan de tout son camp si elle est vide. Les deux nombres sont dans `rythme.ts`.
- **Rien ne trahit la bonne** : enseigne, lampe et voyants sont les mêmes aux trois, et le serveur envoie les mêmes octets aux voleurs tant qu'aucun ne l'a vue.
- Un vol s'annonce à tous, puis l'objet tinte toutes les cinq secondes si son porteur court ; au pas, il se tait.
- **Une vitrine se force en quatre secondes, deux à deux**, comme une sortie. Le Technicien gagne un cinquième du temps.
- **Un sac, un objet.** Assommé, on lâche tout. Un objet lancé se pose toujours là où quelqu'un peut aller le reprendre.
- **Le bruit.** Un voleur qui court s'entend à 18 m, un vigile à 13. Forcer une vitrine s'entend à 22 m ; en tenant « marcher sans bruit », à 7 m, et il faut un cinquième de temps en plus.
- **En sortir un suffit.** Le voleur choisit selon ce qu'il voit, le vigile court au dernier bruit.

## Les places

Une réserve par lieu et par zone : 7 au casino, 8 ou 10 dans la rue, 8 au métro. Toutes les vitrines restent dans le décor, vides ou pleines ; seules
celles de la manche ont leur enseigne et leur lampe allumées. La lampe est sur le circuit de la pièce : elle se coupe et se casse.

- Le nom d'une place est écrit sur place, et repris de la grande enseigne du coin quand il y en a une : JACKPOT, HÔTEL, CAFÉ. L'objectif dit
  « au JACKPOT ou à la RÉSERVE ». Pas de flèche.
- Les sorties aussi portent un nom qu'on lit sur place : « par le JARDIN », « par la TERRASSE », « par la GALERIE ».
- Un plan du lieu s'affiche à la préparation, puis tant qu'on garde Tab : vitrines pleines, sorties, passages, soi et son camp. Jamais l'adversaire.
- Le tirage prend trois pièces différentes, puis la bonne au hasard, sans lien avec la manche d'avant : ne jamais la revoir au même endroit en éliminerait une.
- Trois sorties par lieu, à l'étage pour l'une au casino et dans la rue.
- D'une vitrine, on va et on revient debout vers les vigiles et vers les trois sorties. Un test le garde. Il a fait rouvrir des portes au casino en
  petite zone : quatre vitrines sur sept y étaient dans des pièces d'où l'on ne ressortait qu'à plat ventre.

Outils : `scripts/theheist/emplacements.ts` note les pans de mur, `arrivees.ts` propose des arrivées et donne toutes les distances.

## Mesures

Robots « vifs » à toutes les places, 192 manches par cas, sur des tirages qui n'ont pas servi au réglage : compter 4 points de hasard, parfois plus.
Tous les cas sont entre 46 et 56 %. Avant ce réglage : de 38 à 65 %, et jusqu'à 31 % de manches de moins de 25 secondes.

| Lieu | Joueurs | Voleurs | Durée | Moins de 25 s | Voleurs à terre, par vigile et par manche |
|---|---:|---:|---:|---:|---:|
| Casino | 2 | 51 % | 118 s | 0 % | 4,0 |
| Casino | 3 | 50 % | 63 s | 0 % | 2,9 |
| Casino | 4 | 46 % | 88 s | 0 % | 3,2 |
| Casino | 5 | 56 % | 67 s | 0 % | 3,2 |
| Casino | 6 | 54 % | 45 s | 2 % | |
| Rue | 2 | 51 % | 83 s | 0 % | 3,3 |
| Rue | 3 | 48 % | 52 s | 2 % | 3,2 |
| Rue | 4 | 50 % | 68 s | 0 % | 3,4 |
| Rue | 5 | 48 % | 54 s | 0 % | 3,4 |
| Rue | 6 | 54 % | 44 s | 1 % | |
| Métro | 2 | 50 % | 116 s | 0 % | 3,9 |
| Métro | 3 | 50 % | 57 s | 2 % | 3,1 |
| Métro | 4 | 51 % | 87 s | 0 % | 3,8 |
| Métro | 5 | 50 % | 62 s | 0 % | 3,4 |
| Métro | 6 | 52 % | 58 s | 0 % | |

À six, chiffres refaits sans la ronde de robot, qui a été retirée du jeu (96 manches au métro).

**Ce qui a fait disparaître les manches éclair.** Elles avaient toutes la même forme : vitrine vidée vers 13 s, sortie à 20 ou 30 m, manche finie avant que les
vigiles n'arrivent. Aucune sortie ne s'ouvre plus avant trente secondes. Les voleurs y perdent aussi 5 à 7 points : les vigiles ont vraiment le temps de venir.

**Se cacher ou foncer.** Un robot « discret » s'approche sans bruit et force en douceur, puis court : à quatre, il gagne 43 % des manches au casino, 43 % dans la
rue, 39 % au métro (72 manches chacun). Celui qui fonce : 46, 50 et 51 %. Avant, un robot craintif, donc pas tout à fait comparable, en gagnait 4 à 27 %.

**Un vigile débutant.** Robot lent (deux tiers de seconde pour réagir) à la visée tremblante, à quatre joueurs, qui garde la classe proposée. Contre des voleurs
forts, les voleurs gagnent 63 à 77 % des manches selon le lieu, 67 % en moyenne sur 288 manches ; c'était 75 à 83 %. Entre débutants : 38 à 56 %. Deux raisons : on commence en Costaud, qui pardonne une visée hésitante (environ trois voleurs à terre
par manche contre un pour le Tireur), et la balle du Tireur touche onze centimètres plus large.

**Ce que ces chiffres ne prouvent pas.** Les robots ne parlent pas entre eux, ne bluffent pas, n'apprennent pas d'une manche à l'autre et connaissent déjà le
lieu. Le robot débutant est une supposition. Aucune partie entre humains n'a été mesurée sur cette version : l'équilibre réel est à juger là.

**Personne ne reste coincé.** `coince.ts` note qui veut avancer et n'avance pas. Dans les trois lieux à quatre, 32 manches chacun : 7 secondes au pire pour un
voleur, contre 155 avant. Un joueur pouvait rester pris à une échelle qu'il frôlait : corrigé. Le reste était dans la tête des robots.

**Aucune vitrine ne se garde d'une seule place** (`critique.ts`, trois lieux, petite et grande zone). Dans la rue, BAR, HÔTEL et GALERIE se fermaient seuls.

Discrétion d'un voleur prudent contre des vigiles vifs, temps médian avant d'être vu, à trois puis cinq joueurs : casino 39 et 46 s, métro 28 et 27 s, rue 14 et
19 s. La rue à trois donne 14 s sur un tirage et 23 s sur un autre : elle est au bord des 20 secondes visées, à surveiller. La version d'avant donnait 43 et 23 s.

Ce qui a fait baisser les manches éclair, dans l'ordre : les arrivées éloignées, deux objets au lieu de trois, le vigile posté près d'un objet, la
vitrine entendue de plus loin, deux paires de mains au plus par vitrine.

Sortie retardée : essayée à huit secondes après le vol, sur onze cas. Ni l'équilibre (44 à 72 %) ni les manches éclair (0 à 15 %) ne bougent vraiment :
le porteur met déjà ce temps à arriver. Elle n'est pas gardée ;
c'est l'attente comptée depuis le début de la manche qui marche.

Image, au cran bas, six personnages : 93 dessins au plus au casino, 95 dans la rue, 84 au métro, pour une limite de 100. Avant : 89, 95 et 86.

## Ce qu'en disent les joueurs neufs

Trois parties à quatre au casino, en trois manches : deux agents qui découvrent le jeu, deux automates qui connaissent le lieu, 300 ms d'aller-retour.

| Partie | Règle | Plan | Ce qui s'est passé |
|---|---|---|---|
| 1 | Tous bons | non | En trois manches, une seule caisse trouvée, par hasard. « Aucun repère. » |
| 2 | Un seul vrai | oui | Objets trouvés grâce au plan. Une seule des deux personnes compte vraiment : l'autre a eu l'image figée par une erreur du banc. |
| 3 | Tous bons | oui | Le duo de débutants gagne sa manche de voleurs en 55 secondes, sans se perdre. |

- **Le vigile** dit la même chose dans les deux règles : il garde l'objet près duquel il commence. Avec « un seul vrai », il apprend en plus qu'il a peut-être
  gardé le leurre : « c'était au hasard », « je gardais le leurre ».
- **Le voleur**, avec « un seul vrai », n'a « rien eu à choisir » : l'écran lui désigne sa vitrine. Avec « tous bons », chacun a pris la plus proche, sans se
  parler, et ils se sont partagé le lieu.
- **Commun aux deux, et pas réglé** : les huit manches finies où ces débutants étaient vigiles ont été perdues, en 20 à 30 secondes. Trois d'entre elles
  avaient déjà un premier avertissement. Ces joueurs avancent par petites commandes, face à des automates qui connaissent le lieu et ne s'arrêtent pas : leur
  défaite ne dit pas ce que ferait un vrai débutant. Le jugement revient à un essai avec de vrais joueurs.

Corrigé en chemin, après avoir regardé leurs captures : l'écran nomme la vitrine qu'on force tant que ça dure, même assommé, à 22 m au plus ; l'annonce du vol
ne s'efface plus derrière un coup reçu ; le plan passe derrière les messages ; au contact, un tir viseur sur la tête partait à côté. Seule une partie en a été
rejouée.

**Choix du propriétaire : « tous bons ».** Même règle à tous les effectifs, un vrai choix pour le voleur, pas de pari pour le vigile.

## Les trois reprises de l'étude, faites

1. **Éteindre se remarque** : qui a la zone sous les yeux, ou entend le clic, voit « Lumière éteinte » au bon endroit.
2. **Le jeton éteint** : lancé sur un interrupteur, il l'actionne. À faire avec le premier, sinon mentir ne sert à rien.
3. **Vitrine entamée** : un objet renvoyé se reprend deux fois plus vite.
