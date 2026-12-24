# Le menu et les réglages : ce que font les vrais jeux

24 décembre 2026. D'abord les faits, avec leur source ; ensuite mon avis et ce qu'on fait. Rien n'est copié : ni image, ni code.

## En bref

- Les six jeux rangent pareil : **des onglets, des groupes titrés, une ligne par réglage**, le nom à gauche, la valeur à droite.
- Les noms sont courts et toujours les mêmes d'un jeu à l'autre : « Sensibilité », « Champ de vision », « Limite d'images », « Volume général ».
- **Échap ne peut pas être repris tout de suite** par une page web : Chrome refuse la souris pendant 1,25 s. Une reprise propre doit s'en occuper.

## 1. Faits sourcés

### Les onglets

| Jeu | Onglets, dans l'ordre donné par la source | Source |
|---|---|---|
| Fortnite | Video, Game, Game UI, Mouse And Keyboard, Controller Options, Audio, Keyboard Controls, Wireless Controller, Account And Privacy | [wiki][fn], qui garde des entrées anciennes |
| Valorant | General, Controls, Crosshair, Video, Audio | [Dignitas, 2021][va], [d'après les textes de Riot, 2026][vb] |
| Counter-Strike 2 | Video, Audio, Game, Keyboard / Mouse | [guide Steam des options][cs] |
| PUBG | Graphics, Sound, Voice, Mouse, Key input | [guide Steam][pu], retiré depuis par Steam : à prendre avec prudence |
| Call of Duty (Black Ops 6, Warzone) | Graphics (Display, Quality, View), Keyboard & Mouse, Audio, Interface | [ONE Esports][cod] |
| Minecraft Java | Music & Sounds, Video Settings, Controls (Mouse Settings, Key Binds), Accessibility Settings, et d'autres | [wiki][mc] |

### Ce qu'on y trouve

| Sujet | Ce que font les jeux |
|---|---|
| Image | Fortnite : mode de fenêtre, définition, limite d'images de 30 à 360 puis « Unlimited », luminosité, puis la qualité à part [[fn]][fn]. CS2 : mode, format, définition, luminosité, puis « Maximum FPS In Game » et « In Menus » [[cs]][cs]. Valorant : une limite d'images à part sur batterie, dans les menus et en arrière-plan [[va]][va]. |
| Souris | Un nombre, pas un pourcentage : 0,1 à 8 dans CS2 [[cs]][cs]. PUBG a un multiplicateur vertical et « Invert Mouse » [[pu]][pu]. Minecraft sépare l'inversion sur X et sur Y [[mc]][mc]. |
| Champ de vision | Un nombre en degrés : 30 à 110 dans Minecraft, 70 au départ [[mc]][mc] ; 100 à 120 conseillés dans Warzone [[cod]][cod]. |
| Touches | Rangées par genre : Movement, Combat, Building… [[fn]][fn] ; Movement, Equipment, Communication, Interface [[va]][va]. Fortnite donne une ou deux touches par action [[fn]][fn]. Minecraft signale les touches en double depuis 2023 [[mc]][mc]. |
| Maintenir ou basculer | CS2 : « Duck Mode » et « Walk Mode », Hold ou Toggle [[cs]][cs]. Minecraft : Sneak et Sprint [[mc]][mc]. |
| Son | Toujours un volume général d'abord. Fortnite : Music, Sound Effects, Dialogue, Voice Chat [[fn]][fn]. Call of Duty : Master, Music, Dialogue, Effects [[cod]][cod]. Minecraft : Master, Music, Weather, Players, Ambient, UI… [[mc]][mc] |
| Fenêtre quittée | CS2 : « Play Audio When Game In Background », oui ou non [[cs]][cs]. Call of Duty : « Mute Game When Minimized » [[cod]][cod]. Fortnite a trois choix : Off, Notifications Only, All Sounds [[fn]][fn]. |
| Interface | Taille : « HUD Scale » de 0,9 à 1,1 dans CS2 [[cs]][cs]. Mesures affichées (images par seconde, ping) : jamais, si ça va mal, toujours [[cs]][cs]. Taille du texte des menus et du chat dans Call of Duty [[cod]][cod]. |
| Mouvement | Call of Duty : « Motion Reduction », mouvement de caméra réglable [[cod]][cod]. Minecraft : View Bobbing, Distortion Effects, FOV Effects [[mc]][mc]. |
| Valeurs d'origine | PUBG : un bouton « Default » par onglet [[pu]][pu]. Je n'ai pas trouvé de source écrite pour les autres. |

Les règles d'accessibilité des jeux demandent, au premier niveau : touches modifiables, sensibilité réglable, réglages gardés, aucune information par la
couleur seule ; des volumes séparés pour effets, voix et musique ; au deuxième niveau, un champ de vision réglable ([Game Accessibility Guidelines][gag]).

### Le menu de pause

Minecraft : « Back to Game » en premier, « Options… », et la sortie en dernier, « Save and Quit » seul ou « Disconnect » en ligne ([wiki][gm]).

### Échap dans un navigateur

| Fait | Source |
|---|---|
| Souris capturée, Échap la libère : c'est le navigateur qui l'exige. La page n'est prévenue que par le changement de capture. | [norme][pl] |
| Chrome refuse ensuite de la reprendre pendant **1,25 s**. Si c'est la page qui a rendu la souris (`exitPointerLock`), pas d'attente. En plein écran, pas d'attente non plus. | [mesures de C. Sarkosh][esc] |
| Redemander en boucle aggrave : au bout de 0,3 s, le navigateur répond « trop de demandes ». | [même source][esc] |
| Échap ne compte pas comme un geste du joueur, une autre touche ou un clic, si. La norme de 2021 exige un tel geste. | [norme][pl] |
| En plein écran, Chrome et Edge peuvent donner Échap à la page (`keyboard.lock`), avec un appui long pour sortir. Ni Firefox, ni Safari. Il faut HTTPS. | [Chrome][kl], [tableau][klt] |

## 2. Mon avis

- **Ce qui faisait « IA » chez nous** : une petite fenêtre centrée, une phrase sous chaque réglage, des réglages éparpillés dans quatre endroits (Réglages, Affichage,
  Commandes, volet du son), des mots à nous (« Économe », « Matières : nouvelles, avant »). Un vrai jeu a un seul écran, des mots connus et presque pas de phrases.
- **Trois formes suffisent** : deux ou trois choix côte à côte, une valeur entre deux flèches s'il y en a plus, un curseur avec son nombre pour le reste.
- **L'aide** : une seule ligne, en bas, pour le réglage survolé, et seulement s'il y a quelque chose à dire.
- **L'aperçu** : c'est la partie elle-même. Le menu tient à gauche, le jeu reste visible à droite : champ de vision, vue et luminosité se règlent en regardant.
- **Pas de réglage pour faire bien** : pas de définition d'écran (le navigateur ne la donne pas), pas de musique (il n'y en a pas), pas de voix.

## 3. Ce qu'on fait

### Le menu Échap, le même dans les quatre jeux

Reprendre, Réglages, Commandes, Règles, Salle, Pause, Administration, Quitter. À côté : la salle, qui est là, le ping de chacun, le lien à copier.
Une pression ouvre, dans tous les cas. Une autre recule d'un cran, puis reprend la partie.

Reprise dans TheHeist : le menu se ferme tout de suite et la vue suit déjà la souris, curseur caché, pendant que la page attend de pouvoir la capturer.
La capture se fait à la première touche ou au premier clic permis. Personne ne voit l'attente de Chrome.
En plein écran, Échap ouvre le menu sans quitter le plein écran, là où le navigateur le permet.

### Les cinq onglets

| Onglet | Groupes et réglages |
|---|---|
| **Vidéo** | *Affichage* : mode d'affichage (fenêtre, plein écran), limite d'images, luminosité. *Qualité* : qualité, textures détaillées, mode économie. |
| **Souris et caméra** | *Souris* : sensibilité, sensibilité verticale, inverser l'axe vertical. *Caméra* : vue, champ de vision, distance. *Plateaux* : caméra. |
| **Commandes** | *Déplacement*, *Actions*, *Interface* : touche principale, seconde touche, manette. *Maniement* : marcher et s'accroupir, maintenir ou basculer. |
| **Son** | Volume général, effets, ambiance, interface, battement de cœur, à ton tour ; son en arrière-plan (coupé, à ton tour seulement, tout). |
| **Interface et accessibilité** | *Affichage* : taille du texte, conseils, images par seconde, ping. *Mouvement* : animations réduites, secousses, vitesse des plateaux. |

« Valeurs par défaut » en bas de chaque onglet, pour cet onglet seulement. Les réglages déjà faits par chacun sont gardés.

### Mesuré chez nous

Chromium 161, vraie fenêtre, vraie touche Échap, TheHeist à deux joueurs :

| Geste | Résultat |
|---|---|
| Une pression sur Échap, souris capturée | Le menu est ouvert ; la page n'a vu que la souris libérée, jamais la touche. |
| Clics répétés aussitôt après | Refusés (« Pointer lock cannot be acquired immediately… ») jusqu'à environ 1,25 s, acceptés ensuite. |
| Reprendre 0,5 s après Échap | Le regard suit la souris tout de suite. La capture revient seule 1,3 s après Échap, sans saut. |
| Échap pour ouvrir, Échap pour fermer | La capture revient seule aussi. |
| Échap en plein écran, clavier verrouillé | Le menu s'ouvre, on reste en plein écran. |

### Ce qui reste incertain

Firefox, Safari et Windows ne sont pas essayés. Hors HTTPS, le navigateur garde Échap pour quitter le plein écran : le menu s'ouvre quand même, mais en fenêtre.

[fn]: https://fortnite.weirdgloop.org/w/Settings
[va]: https://dignitas.gg/articles/blogs/Unknown/14317/an-overview-of-all-valorant-settings-in-the-settings-menu
[vb]: https://neuralboost.gg/blog/valorant-settings-and-crosshair-codes-what-riot-documents
[cs]: https://steamcommunity.com/sharedfiles/filedetails/?id=3046217806
[pu]: https://steamcommunity.com/sharedfiles/filedetails/?id=3375218559
[cod]: https://www.oneesports.gg/call-of-duty/best-warzone-settings-bo6-guide/
[mc]: https://minecraft.wiki/w/Options
[gm]: https://minecraft.wiki/w/Game_Menu
[gag]: https://gameaccessibilityguidelines.com/full-list/
[pl]: https://www.w3.org/TR/2021/WD-pointerlock-2-20211117/
[esc]: https://csarko.sh/research/pointer-lock-escape-cooldown
[kl]: https://developer.chrome.com/blog/better-full-screen-mode
[klt]: https://web-platform-dx.github.io/web-features-explorer/features/keyboard-lock/
