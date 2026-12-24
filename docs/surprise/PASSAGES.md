# TheHeist : passages et cohérence des lieux

Retour du propriétaire sur la version 0.8.0-beta.6 : « J'ai ouvert une trappe, il n'y avait rien en dessous, pas d'échelle, rien. J'ai ouvert une aération, il y avait
des blocs derrière, je ne pouvais pas passer. »

## Les causes

**La trappe sans échelle.** Les trous dans les planchers étaient pensés comme des chutes à sens unique : on tombe de 3,40 à 3,60 m, on ne remonte pas. Il y en a
quatre : la trappe des combles et les deux puits du balcon au casino, la verrière de la bijouterie dans la rue. L'atelier avait livré un modèle d'échelle et son
animation ; aucune règle ne s'en servait. Celle du propriétaire est très
probablement la trappe des combles : on y arrive en ouvrant une grille, et elle donne sur le vide. Je ne peux pas l'affirmer : il y avait aussi de fausses trappes,
voir plus bas.

**L'aération bouchée.** Deux causes, sans pouvoir dire laquelle le propriétaire a rencontrée :

- *Les objets semés.* À chaque manche, 84 objets sont posés au hasard, surtout contre les murs. Le semis évitait les départs, les sorties et les vitrines, mais ne
  connaissait ni les grilles, ni les portes, ni les fenêtres. Une caisse ou une machine à sous pouvait se trouver juste derrière une bouche. N'importe laquelle, une manche
  sur plusieurs : c'est ce qui rend le défaut difficile à revoir.
- *Un meuble fixe.* Au métro, la bouche de la salle des billets (20,25 ; 6,15) débouche à 90 cm d'une armoire. On en sort seulement de côté.

**Les faux passages.** Le décor dessinait des grilles et des trappes qui n'en sont pas : quatre bouches au mur et quatre trappes **au sol** dans le couloir de service du casino,
trois dans la ruelle, sept dans le couloir et les locaux du métro. Une des fausses trappes était à un mètre cinquante d'une vraie grille.

## Inventaire

État de la bêta 6, avant les passages dominants (plus bas). « Deux sens » : par la main du joueur. Les vigiles ne passent pas par les grilles.

| Lieu | Passage | De, vers | Derrière, à l'ouverture | Avant | Maintenant |
|---|---|---|---|---|---|
| Rue | Vitrine de BIJOUX, 6,2 ; 13,2 | rue, boutique | un paravent à 1,10 m | deux sens | inchangé |
| Rue | Grille 3,2 ; 17,3 | impasse, BIJOUX | la boutique | semis | dégagée |
| Rue | Grilles 11,9 et 14,7 ; 19,3 | BIJOUX, passage, DISQUES | l'autre boutique | semis | dégagées |
| Rue | Grilles 22,9 et 25,7 ; 19,3 | DISQUES, passage, BAR | l'autre boutique | semis | dégagées |
| Rue | Grilles 33,9 et 36,2 ; 19,3 | BAR, passage, OCCASION | l'autre boutique | semis | dégagées |
| Rue | Verrière 10 ; 21,6 | toit, BIJOUX | la boutique, 3,40 m plus bas | chute, sens unique | échelle, deux sens |
| Casino | Grilles 9,8, 17,3 et 36,8 ; 8 | entrée, machines, salle, bar | la salle | semis | dégagées |
| Casino | Grilles 9,3, 22,3 et 37,3 ; 28 | machines, salle, bar, couloir de service | le couloir | semis | dégagées |
| Casino | Grilles 12 et 34 ; 17,8 | machines, salle, bar | un îlot à 1,45 m | semis | dégagées |
| Casino | Grille 17 ; 38,3 | réserve, coffre | le coffre | semis | dégagée |
| Casino | Grille 28,3 ; 31,1, à l'étage | balcon, combles | les combles, la trappe au fond | semis | dégagée |
| Casino | Trappe 27 ; 38,4 | combles, coffre | un vide de 3,60 m | chute, sens unique | échelle, deux sens |
| Casino | Puits 5 ; 5 et 41 ; 5 | balcon, entrée | un vide de 3,60 m | chute, sens unique | échelles, deux sens |
| Casino | Portes 12 ; 23 et 34 ; 13 | machines, salle, bar | la pièce | semis | dégagées |
| Casino | Passe-plat 34 ; 20,3 | salle, bar | la pièce | semis | dégagé |
| Métro | Grille 20,3 ; 6,2 | billets, quai | une armoire à 90 cm | bloquée tout droit | armoire déplacée |
| Métro | Grille 35,3 ; 6,2 | billets, quai | le quai | semis | dégagée |
| Métro | Grilles 12,3, 33,3 et 49,8 ; 25,2 | quai, couloir de service | le couloir | semis | dégagées |
| Métro | Grilles 10,3 et 40,3 ; 28,7 | couloir, locaux | le local | semis | dégagées |
| Métro | Tunnel 22,3 ; 13,9 | voie, guichets | un boyau sombre, puis deux marches de 55 cm | deux sens, en sautant | conduit de tôle, rampe |

Aucun passage n'a été retiré : chacun relie deux pièces. Seuls les faux ont disparu.

## Ce qui empêche que ça revienne

`passages.test.ts` traverse chaque passage avec le vrai corps du jeu, ses collisions et dix semis d'objets, dans les deux sens, et doit déboucher à 1,05 m du mur. Il cherche
lui-même les trous des planchers et refuse ceux qui n'ont pas d'échelle, puis monte et descend chacune, voleur et vigile, sans jamais tomber. Un plancher ne peut plus se percer dans
le code sans son échelle.

## Codé ensuite, à la demande du coordinateur

- **Une couleur pour tout ce qui s'ouvre** : une prune passée, écaillée, sur les portes, les grilles, les volets, la vitrine de BIJOUX et les trappes, dans les trois lieux. Un
  test refuse qu'un décor s'en approche. Les portes de sortie ne la portent pas : le joueur ne les ouvre pas, elles ont leur enseigne.
- **La trappe qu'on referme** : une par trou de plancher, fermée au début de la manche. Fermée, elle porte, elle arrête et elle cache. Chacun l'ouvre et la ferme, d'en
  haut comme d'en bas, et rien ne la verrouille : personne ne peut être enfermé. Elle ne se referme pas sur quelqu'un.

## Un passage dominant par lieu

Codé le 23 décembre, d'après l'étude [`lieux-heist.md`](../etudes/lieux-heist.md). Une règle pour les trois : **on choisit sa sortie, et la prendre laisse une trace.**

**Rue : par les toits.** Quatre toits, trois planches. On y monte par l'échafaudage, l'escalier du BAR et deux échelles de secours : au fond de l'IMPASSE, qui en est enfin une, et
derrière OCCASION. On en descend par la verrière de BIJOUX, la cabane du BAR (derrière son comptoir) et la trappe d'OCCASION. En bas, le hall de l'HÔTEL relie la rue à la GALERIE.
En petite zone, le chantier ferme le toit du BAR ; le BAR lui-même entre dans le jeu.

**Métro : par le dessous.** Une bouche de chaque côté de la voie, face à face, un platelage entre les deux. Accroupi, on suit la galerie des câbles :

| Quai de la salle des billets | L'autre quai |
|---|---|
| derrière la PRESSE | bout ouest, vers les HORAIRES |
| sous l'escalier du quai | bout est, vers le BUFFET |
| derrière le CAFÉ | VESTIAIRE et ATELIER des agents |

Cinq sorties sur sept sont des trappes de visite : un mètre de profondeur, une échelle, un couvercle fermé au départ. Un vigile peut les ouvrir et descendre.

**Casino : par les murs.** Des gaines de tôle au sol, un mètre de large, à plat ventre. Aucune n'entre dans la grande salle : elles prolongent ses grilles de l'autre côté du mur.

| Gaine | Ses bouches |
|---|---|
| Entrée, contre la salle | salle ; entrée à l'ouest ; entrée à l'est |
| Entrée, contre le bar | bar ; entrée à l'ouest ; entrée à l'est |
| Machines | salle ; machines au sud ; machines au nord |
| Bar | salle ; bar au sud ; bar au nord |
| Bout ouest du couloir | machines ; couloir ; réserve |
| Bout est du couloir | bar ; couloir ; livraison |

## Une lampe à soi par lieu

| Lieu | La règle | Voleur | Vigile |
|---|---|---|---|
| Rue, **l'enseigne** de DISQUES | Un jeton dessus l'éteint 25 s ; elle grésille, puis revient seule | Passer les planches et le milieu de la rue dans le noir | Des toits éclairés gratis ; quand elle tombe, un voleur est à moins de 13 m |
| Métro, **la rame** | Là où elle est, il fait clair ; ses phares la précèdent de trois secondes. Rien ne la coupe. Quand elle roule, elle couvre les pas | Un horaire à lire, un mur entre les quais | Le bord des quais éclairé onze secondes |
| Casino, **le grand lustre** | Un treuil au balcon sud le lâche, une fois par manche : fracas, noir au milieu de la salle, et qui est dessous est sonné | Une diversion, et du noir pour de bon | Le lâcher sur celui qui force la vitrine du CHANGE |

Les deux camps peuvent lâcher le lustre. L'enseigne ne s'éteint qu'au jeton : un vigile n'en a pas.

## Corrigé en route

- En petite zone, une bouche du BAR donnait dans la moitié fermée de la rue. Elle est murée.
- Des plaques d'égout peintes au sol du métro se seraient prises pour les vraies trappes : retirées.
- Le semis posait des objets sur les meubles (un distributeur sur un banc). Il ne connaît plus que les vrais sols.
- Les robots croyaient pouvoir grimper sur une vitrine, et prenaient toujours au plus court. Un voleur sur deux passe maintenant par un toit, une galerie ou une gaine.
- Les voitures de la rame suivent leur modèle : bouts pleins, montants pleins, quatre fenêtres de chaque côté. On ne passe plus ni ne tire à travers un bout.
- Au treuil du casino, une lampe du balcon tombait devant la caméra. Elle est décalée de trois mètres.
- Près d'un montant étroit, le serveur se trompait de point visé et plaçait mal la caméra du joueur. Il vérifie maintenant que l'épaule voit ce point.

## Essais

`passages.test.ts` suit chaque galerie et chaque gaine d'une bouche à l'autre, dans les deux sens et les deux tailles de zone, les planches de toit en toit, et le hall de l'hôtel.
`usage.ts` compte ce que les robots empruntent. `critique.ts` cherche les places d'où un seul vigile fermerait tout.

## Pas fait

- **La lumière à travers les grilles** : il faudrait que la lumière des règles passe une grille fermée. C'est du ressort de l'éclairage.
- **L'échelle qu'on relève** : toujours écartée.
