# TheHeist : concept et choix

Quatrième jeu de Tripot. Des voleurs prennent l'apparence d'objets, vident des vitrines et sortent les sacs ; des
vigiles observent, tirent sur ce qui leur paraît louche et courent après ceux qu'ils démasquent.

## D'où il vient

Les bêtas 1 et 2 (Shell Heist) étaient un casse coopératif vu de dessus, avec des crabes. Lucas a gardé l'idée de
l'objet qui sert de cachette et demandé un vrai jeu de cache-cache : plus de mouvement, des humains, plus de crabes, des
lieux vraiment différents. Tout a été refait, sauf ce qui avait fait ses preuves : prédiction locale, instantanés en
delta, jugement avec ce que le joueur voyait, qualité automatique.

## La boucle

**Chasse** : quatre voleurs contre deux vigiles, robots compris. Manches de deux minutes et demie, rôles qui tournent.

1. Dix secondes de préparation. Les vigiles survolent le lieu et le retiennent ; les voleurs entrent et se cachent.
2. Un voleur redevient humain pour vider une vitrine : trois secondes et demie sans bouger, puis l'alarme.
3. Il sort le sac par une des trois issues, plus lent. Cinq à sept sacs selon le lieu, et les voleurs gagnent.
4. Un vigile tire sur ce qui lui paraît louche. Juste : le voleur est démasqué et n'a que quelques secondes pour semer la
   poursuite. Faux : six secondes offertes aux voleurs, et le vigile reste sonné.
5. Pris, on revient trois secondes plus tard par une autre entrée ; l'équipe perd neuf secondes, le butin retourne en vitrine.

**Casse** : tous voleurs, contre des vigiles robots. L'objet qu'on porte est à la fois la cachette et le butin : plus il est
gros, plus il vaut, plus il ralentit. Tout se vend au fourgon.

## Deux modes, et pourquoi les deux restent

La consigne était de renoncer à l'un des deux plutôt que d'en livrer deux moyens. La Chasse est le cœur. Le Casse partage tout
avec elle (lieux, corps, vigiles, outils) et change une seule règle : ce qu'on imite, on l'emporte. C'est ce qui reste quand on
joue seul ou qu'on n'a pas envie de s'affronter. Les mesures des deux sont dans [`RAPPORT.md`](RAPPORT.md).

## Caméra : derrière l'épaule

Les deux vues ont été construites et essayées sur la même map, avec les mêmes règles.

| | Derrière l'épaule | Vue du dessus |
|---|---|---|
| Se cacher | On juge sa cachette avec les yeux du vigile : même hauteur, mêmes angles. | On voit tout, le vigile aussi : une cachette n'existe que par convention. |
| Surveiller | Regarder d'un côté, c'est tourner le dos à l'autre. | Un coup d'œil suffit, la tension disparaît. |
| Lieux | Une rue, un balcon, une passerelle se lisent d'instinct. | Une façade mange la moitié de l'image, un étage cache l'autre. |
| Tirer | On vise ce qu'on soupçonne. | Un clic sur une carte. |

![Derrière l'épaule](captures/camera-epaule.png)
![Vue du dessus](captures/camera-dessus.png)

La vue du dessus sert encore : c'est le survol des vigiles pendant la préparation.

## Trois lieux, trois circulations

| Lieu | On y circule | Événement |
|---|---|---|
| **Rue marchande**, fin d'après-midi | Deux voies parallèles, reliées par quatre boutiques traversantes et une terrasse. On coupe, on contourne. | **Averse** : on voit moins loin, les pas ne s'entendent plus. |
| **Casino**, en soirée | Une grande salle au centre, un balcon qui la surplombe, des coulisses derrière. On est vu d'en haut. | **Jackpot** : tout tremble, un objet qui bouge ne se remarque plus. |
| **Station de métro**, heure creuse | Deux quais séparés par une fosse. On passe par la passerelle, en sautant, ou par la rame. | **Rame** : à quai, on la traverse ; en mouvement, elle balaie la voie. |

Ambiances : [`docs/AMBIANCES.md`](../AMBIANCES.md).

## Ce qui rend la chasse juste

- **Rien ne trahit un voleur caché.** Le serveur envoie au vigile une ligne « objet, position, direction », la même pour un
  vrai carton et pour un joueur. Un test compare les octets : à scène égale, ils sont identiques.
- **Ce qu'on n'a pas vu n'est pas envoyé.** Un objet qui a bougé hors de vue reste à son ancienne place chez le vigile
  jusqu'à ce qu'il la regarde de nouveau.
- **Accuser tout le monde fait perdre.** Trois charges, du temps offert, un vigile sonné : des robots qui tirent sur tout
  laissent gagner les voleurs quatre fois sur cinq.
- **À distance**, un tir se juge avec ce que le vigile voyait, et une prise doit aussi paraître vraie chez le voleur.
- **Pas d'attente** : personne n'est éliminé.

## Nom

Affiché : **TheHeist**, identifiant `theheist`. Interface sobre, phrases courtes, une consigne à la fois.
