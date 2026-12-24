# Déplacements et caméras

Demande du propriétaire, après une partie : « le feeling quand tu te déplaces n'est pas bon », « sauter, s'accroupir, ça me donne un feeling
bizarre », et à la première personne « on voit trop notre corps en premier plan ». Références demandées : Fortnite, PUBG, Call of Duty.

Toutes nos valeurs sont dans [`allure.ts`](../../packages/shared/src/games/theheist/allure.ts), avec celles d'avant en commentaire. Les vitesses de course, qui font
l'équilibre des camps, restent dans `classes.ts` et n'ont pas bougé.

## 1. Ce qui n'allait pas

Mesuré avec `scripts/theheist/ressenti.ts` (vrai client, vrai hôte, vraie caméra, images à 60 par seconde) et `mouvement.ts`.

| Ce qu'on ressent | Cause | Avant |
|---|---|---|
| Ça répond mou | La caméra traînait derrière le corps | 25 cm parcourus à l'image en 142 ms ; 22 cm de retard en course |
| Le saut est bizarre | Il flottait, et la vue n'en suivait que la moitié, en retard | 0,72 s en l'air ; la vue monte de 0,54 m pour un saut de 0,96 m, sommet 83 ms trop tard |
| S'accroupir est bizarre | Le corps se baissait d'un coup, la vue descendait lentement ; ensuite on rampait | 0,28 s pour la vue ; 1,8 m/s, un tiers de la course |
| On ne dirige pas son personnage | Un voleur se tournait vers sa course au lieu de regarder devant lui | 167 ms pour tourner, à chaque touche |
| On glisse sur le sol | Même vitesse de côté et en reculant ; pieds qui patinent aux départs et aux arrêts | 100 % partout ; pied posé à 1,2 m/s en moyenne au départ, 5,4 au pire |
| Changer de sens est lourd | Le demi-tour freinait puis repartait à la même allure | 200 à 233 ms |

**Ce n'est pas le réseau.** Mon personnage part exactement au même instant à 0, 150 et 300 ms d'aller-retour. **Ce n'est pas l'élan non plus** : 90 % de la vitesse en
100 à 117 ms, c'est déjà plus vif que les réglages d'origine d'Unreal.

## 2. Ce que font les autres

### Sourcé

« Joueurs » : mesuré ou relevé par des joueurs, pas par le studio. Les unités de Call of Duty 4 sont comptées en pouces.

| | Fortnite | PUBG | Call of Duty | Autres repères |
|---|---|---|---|---|
| Course devant | non trouvé | 4,7 m/s [2, joueurs] | 4,7 m/s [3, joueurs] ; 4,8 dans CoD 4 [4, joueurs] | |
| Course rapide | 7,4 m/s [1, joueurs] | 6,3 m/s [2] | 5,9 puis 7,5 m/s [3] | |
| Au pas | non trouvé | 1,7 m/s [2] | non trouvé | |
| Accroupi | 4,2 m/s, lent 2 [1] | 3,4 m/s, soit 72 % de la course [2] | non trouvé | Quake III : 25 % [5] |
| De côté | plus rapide depuis fin 2023 [6] | non trouvé | 73 % de l'avant [3] ; 80 % dans CoD 4 [4] | |
| En reculant | plus rapide depuis fin 2023 [6] | non trouvé | 70 % dans CoD 4 [4] | |
| Hauteur de saut | non trouvée | non trouvée | 0,99 m dans CoD 4 [4] | Unreal d'origine : 0,90 m [7] |
| Temps en l'air | non trouvé | non trouvé | 0,62 s, calculé [4] | Unreal d'origine 0,86 s ; Quake III 0,68 s, calculés [5, 7] |
| Départ, 90 % | non trouvé | non trouvé | non trouvé | Quake III 0,13 s ; Source 0,11 s ; Unreal 0,26 s, calculés [5, 7, 8] |
| Arrêt | non trouvé | non trouvé | non trouvé | Quake III 0,36 s ; Unreal 0,11 s, calculés [5, 7] |
| Debout, accroupi | non trouvé | non trouvé | non trouvé | Source : 0,2 ou 0,4 s pour se baisser selon le jeu, 0,2 s pour se relever [8] |
| Saut permis après le bord | non trouvé | non trouvé | non trouvé | Celeste : 0,1 s [9] |
| Champ de vision, première personne | 80° en hauteur [10, amateurs] | 80 à 103° en largeur [11, amateurs] | 80° d'origine, 60 à 120 [12, amateurs] | |
| Caméra à l'épaule | non trouvée | choix de l'épaule gauche ou droite en visant [13, studio] | sans objet | caméras d'exemple : 3 m de recul, 35 à 60 cm de côté [14] |

- **Réponse.** Mick West a filmé manette et écran : les jeux à 60 images par seconde répondent en 67 ms environ, ceux à 30 en 133 ms ou plus [15]. Steve Swink place à
  100 ms la limite au-delà de laquelle une commande cesse de paraître immédiate [16]. Ces temps comptent l'écran ; les nôtres non.
- **Fortnite a déjà fait notre erreur.** Fin 2023, Epic a ralenti la course et l'accroupi et refait les gestes. Les joueurs ont protesté ; deux semaines plus tard, un correctif
  accélérait de nouveau les deux et calmait la caméra du sprint [6].
- **Saut.** Kyle Pittman (GDC 2016) règle un saut par sa hauteur et sa durée, et donne à la chute sa propre pesanteur [17]. C'est ce que fait maintenant `allure.ts`.
- **L'arme n'est pas collée à la caméra.** Chez Infinity Ward, la tête part la première et l'arme suit ; à l'arrêt, elle bouge à peine, « comme des muscles » [18].
- **L'arme ne traverse pas les murs.** Unreal rétrécit bras et arme vers la caméra, avec leur propre champ de vision, et garde un corps à part pour l'ombre [19].

### Mon avis

- Les trois jeux ont en commun ce qu'aucun chiffre ne dit : **le personnage regarde toujours où regarde la caméra**. Q et D le décalent, ils ne le retournent pas.
- Notre course (4,7 à 5,6 m/s) est la course normale de PUBG et de Call of Duty. Il ne manque pas de vitesse. Un sprint changerait l'équilibre : je ne l'ajoute pas.
- Reculer à pleine vitesse est ce qui se remarque le plus à l'œil. Call of Duty va jusqu'à 70 % ; je prends 80 %, parce qu'un vigile doit pouvoir reculer en tirant.
- L'accroupi de Fortnite et PUBG, à 60 % ou plus de la course, ferait trop de bruit ici : au-delà de 2,6 m/s, on s'entend. Je monte à 2,5.

## 3. Nos valeurs

| | Avant | Maintenant | Repère |
|---|---:|---:|---|
| De côté | 100 % | 92 % | 73 à 80 % |
| En reculant | 100 % | 80 % | 70 % |
| Au pas, sans bruit | 2,3 m/s | 2,4 m/s | 1,7 |
| Accroupi, sans bruit | 1,8 m/s | 2,5 m/s | 3,4 à 4,2 |
| Départ, 90 % | 100 à 117 ms | 83 à 100 ms | 110 à 260 ms |
| Arrêt | 100 à 117 ms, 18 à 26 cm | 83 à 100 ms, 14 à 21 cm | 110 à 360 ms |
| Demi-tour | 200 à 233 ms | 117 à 150 ms | |
| Corps d'un voleur | vers sa course | vers le regard | vers le regard |
| Saut, hauteur | 0,96 m | 1,00 m | 0,90 à 0,99 m |
| Saut, temps en l'air | 717 ms | 650 ms | 620 à 860 ms |
| Saut permis après le bord, ou demandé avant le sol | 117 ms | inchangé | 100 ms |
| Glissade | 0,7 s, 4 m | inchangée | non trouvé |
| Caméra, retard en course | 22 cm | 5 cm | |
| Caméra, part du saut suivie | 56 %, sommet 83 ms plus tard | 88 %, 33 ms plus tard | |
| Se baisser, à l'image | 283 ms | 150 ms | 200 à 400 ms |

### De la touche à l'image

Milieu de 24 essais, la touche tombant n'importe quand dans l'image. Identique à 0, 150 et 300 ms d'aller-retour, avec 2 % de pertes. S'y ajoutent, comme dans tous les jeux, le
clavier, la carte graphique et l'écran, que cette machine ne peut pas mesurer.

| Touche | La caméra bouge : avant | maintenant | Elle a fait 25 cm : avant | maintenant |
|---|---:|---:|---:|---:|
| Avancer | 58 ms | 42 ms | 142 ms | 108 ms |
| Sauter | 42 ms | 25 ms | 175 ms | 92 ms |
| S'accroupir | 13 ms | 13 ms | 79 ms | 46 ms |

### Les passages

`scripts/theheist/sauts.ts` court vers chaque bord des trois lieux, dans seize directions, et saute. Un saut porte maintenant à 3,54 m en course, contre 3,92.

- **Rue** : un seul saut perdu, à 4,3 m, au bord extrême d'un étage. **Métro** : un, à 4,3 m, dans les deux sens. **Casino** : quelques bonds de table en table ou de comptoir en
  comptoir. Aucun n'est un chemin : on fait le tour, ou l'on descend et remonte.
- Tous les chemins des lieux se font sans franchir plus d'un mètre de vide. Portes, volets, fenêtres, échelles, trappes et tunnel repassent leurs essais, dans les deux sens.
- Trouvé en chemin : un vigile qui grimpait un volet de côté ou à reculons était renvoyé en arrière une fois en haut. Le corps garde maintenant sa direction pendant qu'il franchit.

## 4. Les pieds

Un pied qui se pose reste où il est tant qu'il porte ; la jambe se plie pour l'atteindre. À l'arrêt, un petit pas ramène les pieds sous le corps
([`feet.ts`](../../apps/client/src/games/common/models/feet.ts)). Au-delà de 16 m, on ne corrige plus. Coût : 5 µs de processeur par personnage et par image.

Vitesse moyenne du pied qui porte, qui devrait être nulle (`mouvement.ts`) :

| | Gestes seuls | Pieds tenus |
|---|---:|---:|
| Départ | 117 cm/s | 37 |
| Arrêt | 74 cm/s | 22 |
| Demi-tour en course | 268 cm/s | 108 |
| Zigzag | 133 cm/s | 86 |
| Tour sur place | 47 cm/s | 18 |
| Course établie | 26 à 32 cm/s | 37 à 44 |

En course établie, c'est un peu moins bon : le pied tient par sa boule, et le talon tourne autour. À cette vitesse, je ne le vois pas à l'image.

## 5. La première personne

Avant, on regardait par les yeux du corps entier : l'arme touchait presque l'œil, s'étirait avec le grand angle, traversait les murs, et le buste apparaissait dès qu'on
baissait les yeux. Maintenant ([`hands.ts`](../../apps/client/src/games/theheist/hands.ts)) :

- **les avant-bras, les mains et l'arme seulement** ; ni buste, ni jambes, ni tête. L'ombre au sol reste celle du corps entier ;
- **ils tiennent à la caméra** : même cadrage en regardant devant, en l'air ou à ses pieds. L'Ombre tient sa matraque devant elle ; on ne lui voyait pas de mains ;
- **leur propre champ de vision**, 48° en hauteur : à 80, 92 ou 110° de vue, l'arme garde exactement la même taille ;
- **jamais dans un mur** : leur profondeur est ramenée devant tout le décor ;
- l'arme suit la tête avec un léger retard, se balance de 9 mm en course, et s'enfonce un peu à la réception. « Réduire les animations » coupe tout cela ;
- grimper, fouiller, monter à l'échelle : ces gestes mènent les mains, qu'on voit se poser au bon endroit.

La caméra reste sur l'axe du corps, à 1,55 m : tourner sur soi ne la déplace pas, et elle est toujours à 32 cm au moins d'un mur. Le champ de vision va de 80 à 110°.

## 6. Trop près de la caméra d'épaule

Deux remarques d'un joueur qui découvrait le jeu.

- **Mon corps, près d'un mur**, devenait un semis de points. Il est entier, ou il a disparu : le passage dure 0,14 s.
- **Un adversaire collé à la caméra** remplissait un tiers de l'écran. À moins d'un mètre de l'œil, il devient une silhouette translucide : on sait qu'il est là, et l'on voit
  derrière lui. À la première personne, il reste entier. Dans l'ombre, il n'a pas de silhouette : rien ne trahit quelqu'un que la lumière ne montre pas.

## 7. À décider en jouant

- La vitesse en reculant (`recul`), la hauteur du saut (`saut`), et la part du saut que suit la caméra (`camera.suitSaut`).
- La place de chaque arme à l'écran (`HOLD`, dans `hands.ts`).
- **Pas fait, à demander si l'on en veut** : un sprint, et le changement d'épaule.

Le mode « S'entraîner », dans la salle de TheHeist, sert à cela : on y est seul, dans les trois lieux, dans les deux rôles.

## Sources

1. [Fortnite Wiki, Movement](https://fortnite.fandom.com/wiki/Movement), lu en extrait : la page refuse la lecture automatique.
2. [Samurai Gamers, vitesses de PUBG](https://samurai-gamers.com/playerunknowns-battlegrounds-pubg/movement-speed/), moyenne d'essais en jeu, 2017.
3. [Sym.gg, Modern Warfare II, M4](https://sym.gg/legacy/index.html?mw2-loadout=1009), lu en extrait. Ces vitesses changent avec l'arme.
4. [Valeurs de la console de Call of Duty 4](https://nextgenupdate.com/forums/call-duty-4-modern-warfare/459465-all-dvars.html) et
   [guide des mêmes valeurs](https://nextgenupdate.com/forums/modern-warfare-cod4-mods-patches-tutorials/904057-all-cod4-dvars-old.html), forums, lus en extrait.
5. [Quake III Arena, `bg_pmove.c`](https://github.com/id-Software/Quake-III-Arena/blob/master/code/game/bg_pmove.c), code publié par id Software.
6. Fortnite, chapitre 5 : [Charlie Intel](https://www.charlieintel.com/fortnite/fortnite-players-call-out-devs-for-terrible-movement-speed-nerfs-in-chapter-5-289743/),
   [Sportskeeda](https://sportskeeda.com/fortnite/news-fortnite-patch-notes-v28-01-movement-fixed-car-collisions-reduced), lus en extrait.
7. Réglages d'origine d'Unreal : [relevé du code](https://pastebin.com/sWz0T681), ancien et non officiel ;
   [référence d'Epic](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/CharacterMovementComponent), sans les valeurs.
8. [Source SDK 2013](https://github.com/ValveSoftware/source-sdk-2013/tree/master/src/game/shared), `movevars_shared.cpp` et `shareddefs.h`, code publié par Valve.
9. [Celeste, `Player.cs`](https://github.com/NoelFB/Celeste/blob/master/Source/Player/Player.cs), code publié par ses auteurs.
10. [Guide de la caméra première personne de Fortnite](https://www.fortnitefirstperson.wiki/en/guide/fortnite-first-person-how-to-aim), site d'amateurs, lu en extrait.
11. [Champ de vision de PUBG](https://fovcalculatorpro.com/games/pubg-fov/), site d'amateurs ; le minimum varie selon les sources, de 70 à 80.
12. [Champ de vision de Modern Warfare](https://www.esportstales.com/call-of-duty/best-fov-field-of-view-modern-warfare-and-warzone), lu en extrait.
13. [PUBG, notes de la version 0.12 sur console](https://www.pubg.com/en/news/1733), lues en extrait.
14. Guides de caméra pour Unreal : [Generalist Programmer](https://generalistprogrammer.com/tutorials/engines/unreal/third-person-character),
    [Uhiyama Lab](https://uhiyama-lab.com/en/notes/ue/camera-spring-arm-guide/). Des points de départ, pas des mesures de jeux sortis.
15. Mick West, [Measuring Responsiveness in Video Games](https://cowboyprogramming.com/2008/05/30/measuring-responsiveness-in-video-games/), 2008.
16. Steve Swink, *Game Feel*, chapitre 2, repris par [Gustav Dahl](https://gustavdahl.net/other/GameFeel_GustavDahl_Medialogy2015.pdf), lu en extrait.
17. J. Kyle Pittman, [Building a Better Jump](https://media.gdcvault.com/gdc2016/Presentations/Pittman_Kyle_BuildingBetterJump.pdf), GDC 2016.
18. Activision, [animation de Modern Warfare](https://blog.activision.com/call-of-duty/2019-07/Modern-Warfare-Initial-Intel-Detailing-Advancements-in-Animation-and-Authenticity), 2019.
19. Epic, [First Person Rendering](https://dev.epicgames.com/documentation/unreal-engine/first-person-rendering?lang=en-US).

« Non trouvé » veut dire que je n'ai rien vu de fiable. Je n'ai pas joué à ces jeux pour mesurer moi-même : la durée d'un saut de Fortnite ou le recul de sa caméra se
mesureraient sur une vidéo, image par image.
