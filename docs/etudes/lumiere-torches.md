# Lampes torches, ombre et noir : étude

Demande du propriétaire : une vraie lampe torche, mieux diffusée et surtout optimisée ; et des voleurs qui voient un peu mieux dans le noir que les vigiles.
Un testeur neuf ajoute deux gênes : on ne sent jamais qu'on est caché (G1), et des endroits sont trop noirs pour jouer (G4).

**En une phrase :** je conseille la direction 2. La lampe garde le cône des règles, le mur frappé éclaire la pièce, et le faisceau dans l'air se calcule une
seule fois, sur une image quatre fois plus petite.

## Ce que font les autres (sourcé)

| Sujet | Ce qu'on en sait | Source |
|---|---|---|
| Place de la lampe | *Left 4 Dead* : fixée à l'arme, « juste un peu décentrée », pour des ombres plus vives. Elle quitte la cible quand on recharge ou pousse | [Valve, blog de L4D](https://www.l4d.com/blog/post.php?id=2129) |
| Lisibilité du noir | Aux essais, les joueurs étaient surpris sans comprendre. Valve a mis une brume claire au fond pour détacher les silhouettes, et réduit le nombre de lampes | même source |
| Lumière rebondie | *The Last of Us* : la torche rebondit pour de vrai, à partir de deux images de 256 × 256 vues depuis la lampe | [Ke Xu, Optics & Photonics News, 2013](https://opn-web-afd-d3bfbkd5bcc5asbs.z02.azurefd.net/opn/media/images/pdf/2013/1013/20-22-engineering-oct.pdf?t=638452566006964889) |
| Forme du faisceau | Une vraie lampe a trois zones : un cœur, une couronne où la lumière chute vite, une lueur large presque plate | [forum CandlePower](https://www.candlepowerforums.com/threads/reflector-design-thoughts-and-input.122997/) (passionnés, pas de norme) |
| Distance | Affaiblissement au carré, ramené doucement à zéro à la portée : la forme de Frostbite, reprise par Filament | [Filament](https://google.github.io/filament/Filament.md.html) |
| Faisceau dans l'air | *Killzone Shadow Fall* : calcul sur une image réduite, un pas décalé à chaque pixel, puis un flou qui respecte les contours | [Guerrilla](https://www.guerrilla-games.com/media/News/Files/Valient_Killzone_Shadow_Fall_Demo_Postmortem.pdf) (vu en extraits) |
| Son coût dans un navigateur | Même méthode, 1920 × 1080, puce Intel UHD 630 : 5 ms avant, 1,9 ms après. Le nombre de points baissait aussi, de 16 à 8 | [cesium-helpers, n° 231](https://github.com/geoblocks/cesium-helpers/pull/231) |
| Ombres | Garder l'ombre du décor fixe en mémoire, n'y ajouter que ce qui bouge | [idTech](https://idstudio.idsoftware.com/lighting-and-rendering/shadows) |
| Suis-je caché ? | *Mark of the Ninja* : tout ou rien, et c'est le personnage qui le dit. Éclairé, il reprend ses couleurs | [entretien avec Nels Anderson](https://www.destructoid.com/interview-defining-2d-stealth-in-mark-of-the-ninja/) |
| Trop de réalisme | Le directeur de *Splinter Cell Chaos Theory* : avec les lumières réalistes, « très dur de dire ce qui est lumière, ombre ou noir » | [FRVR, 2026](https://frvr.com/blog/news/splinter-cell-designer-says-one-of-the-difficulties-with-modern-stealth-games-is-realistic-lighting/) |
| Nuits trop noires | *Hunt: Showdown*, *Dead by Daylight* : des joueurs poussent le gamma ou des filtres, puis se disputent sur la triche | [Hunt](https://steamcommunity.com/app/594650/discussions/8/4851029895192892106), [DbD](https://forums.bhvr.com/dead-by-daylight/discussion/388390/) (joueurs, pas les studios) |
| Écran au jour | Reflet = éclairement × part renvoyée ÷ π. À 500 lux et 4 %, le noir vaut déjà 6,4 nits | [formule](https://ips-displays.com/blogs/luminance-vs-illuminance-nits-lux/) ; les 4 % sont mon hypothèse |

Pas trouvé : une explication de Remedy sur la lampe d'*Alan Wake*, ni un chiffre de Guerrilla en millisecondes.

## Ce qui n'allait pas chez nous (mesuré)

Mesures faites ici, sans carte graphique : ce sont des comptes, jamais des images par seconde.

- **Une tache plate.** Le cône était presque uni, coupé net, et n'éclairait rien autour.
- **Un faisceau en tranches.** Dans l'air, 9 images transparentes par torche au cran moyen. Elles repassent **2,4 à 6,3 fois sur chaque pixel** pour une
  seule torche, avec jusqu'à quatre lectures d'ombre à chaque passage, sur l'image entière et lissée quatre fois. On en voyait les bords. Sur une puce intégrée, c'est
  le premier poste à réduire.
- **Trop noir.** Sur un portable en plein jour (250 nits, 6,4 nits de reflets), un vigile sans lampe ne distingue du relief que sur 46 à 54 % de l'image.

## Trois directions, la même scène

![Les trois directions](lumiere-torches/directions.jpg)

| | Aujourd'hui | 1. Nette | **2. La pièce s'éclaire** | 3. Cinéma |
|---|---|---|---|---|
| Faisceau | tache plate | cœur, couronne, lueur large, reflets du verre | comme 1 | comme 1 |
| Mur frappé | presque rien | presque rien | **éclaire la pièce, de son côté seulement** | comme 2 |
| Dans l'air | 9 tranches | 9 tranches | **une passe, image quatre fois plus petite** | comme 2, brume deux fois plus forte |
| Ombres | 4 lectures | 4 lectures | 4 lectures | 8 lectures, plus douces au loin |
| Dessins par image | 30 à 60 | pareil | 1 de plus | 1 de plus |
| Triangles | 100 000 à 352 000 | pareil | 82 de moins | pareil que 2 |
| Passes d'écran | 6 | 6 | 8, les deux nouvelles sur un quart des pixels | 8 |
| Lectures d'ombre dans l'air, au pire, par pixel de l'image et par torche | 10 à 25 | 10 à 25 | **2 au plus** | 2 au plus |
| Mémoire en plus, à 2,6 millions de pixels | - | 0 | 10 Mo | 10 Mo |

Le flou de la passe 2 ajoute 8 lectures par pixel de l'image, quel que soit le nombre de torches. Le gain grandit donc avec elles.

**Mon avis : la 2.** C'est elle qui change le plus l'image, et la seule qui allège aussi la carte. La 3 se distingue à peine de la 2 et lit deux fois plus
d'ombres. La 1 est sans risque, mais laisse le poste le plus lourd.

Les règles ne bougent pas : même cône, même portée, mêmes ombres. La lueur et le rebond ne
sont que de l'image : un voleur au bord de la tache peut paraître éclairé sans que le vigile le voie. C'est son propre corps qui lui donne la réponse, plus bas.

## Voir dans le noir, et savoir qu'on est caché

![Vigile, voleur caché, voleur éclairé](lumiere-torches/noir.jpg)

| Relief lisible sur un portable en plein jour | Rue | Casino | Métro |
|---|---|---|---|
| Vigile sans lampe | 54 % | 48 % | 46 % |
| Voleur | 89 % | 92 % | 95 % |

- **Le voleur** distingue murs et obstacles jusqu'à une douzaine de mètres, sur son écran seulement. Le serveur n'envoie rien de plus : un joueur caché n'est
  toujours pas dans les messages, donc pas à l'image. Rien ne change pour le vigile.
- **Mon corps répond à « suis-je caché ? »** Sombre et froid quand je le suis, franchement éclairé de l'épaule quand je ne le suis pas. La réponse est la mesure
  du serveur, avec son seuil, pas une estimation de l'écran. Ni texte, ni contour ajouté. L'idée vient de *Mark of the Ninja*.

## Comparer sur une vraie carte graphique

1. Ouvrir le jeu avec `?torches=0` au bout de l'adresse, puis `?torches=2`. Le chiffre va de 0 (aujourd'hui) à 3.
2. « S'entraîner » depuis la salle, vigile, au même endroit, devant un mur.
3. F2, jouer une minute, « Copier le relevé ». La ligne qui compte : **carte graphique par image**.

Le programme de mesure le fait tout seul : `--plus=torches=2 --vues=trois-torches,face-torche`.

## Pas vérifié

- Le temps réel sur une carte graphique : à mesurer sur une vraie carte avant de trancher.
- Le ressenti en partie, et la vue à la première personne.
- Les 250 nits et les 4 % de reflet sont des hypothèses, pas la mesure d'un écran précis.
