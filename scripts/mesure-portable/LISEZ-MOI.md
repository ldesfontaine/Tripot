# Mesurer Tripot sur une vraie carte graphique

Trois petits fichiers, à lire avant de lancer : `mesure.mjs` (le programme), `vues.mjs` (où l'on regarde), `image.mjs` (la recherche de taches).
Rien à installer : Node 20 et un navigateur de la famille de Chromium (Brave, Chromium).

## Ce qu'il fait
- Il ouvre **une fenêtre à part**, avec un profil neuf rangé dans ce dossier (`profil-…`) et effacé à la fin. Le profil habituel n'est ni lu ni touché.
- Il n'atteint **qu'une adresse**, celle donnée au lancement. Elle doit être en chiffres et sur le réseau privé. Le navigateur refuse toutes les autres :
  aucun autre nom ne se résout, et chaque demande de la page est vérifiée.
- Il lui faut un **lien d'invitation** tout neuf. Il le demande au clavier et ne l'écrit nulle part. Le mot de passe du compte d'essai est tiré au hasard,
  jamais montré ni gardé.
- Il ne ferme que ce qu'il a ouvert : les processus lancés avec son propre profil, reconnus à ce chemin tiré au hasard. Jamais le navigateur habituel.
- Il écrit seulement dans `releves/`, à côté de lui : une image par vue et `releve.json`.
- Le débogage du navigateur n'écoute que sur cette machine, le temps de la mesure.

## Sur le serveur
Avec des données neuves, `TRIPOT_PUBLIC_URL` étant l'adresse donnée au programme. Un lien par lancement :

    node apps/server/dist/invite-cli.js create Mesure --admin

## Sur la machine à mesurer
Copier ce dossier sous `~/tripot-mesures`. Sur secteur, les autres fenêtres fermées. Puis :

    cd ~/tripot-mesures
    node --experimental-websocket mesure.mjs http://ADRESSE:PORT --nom=avec

Cinq minutes environ. **Ne pas toucher à la fenêtre, ne pas la réduire.** Son titre dit que c'est une mesure. Une seconde fenêtre, rangée aussitôt dans la
barre, sert de second joueur aux plateaux. Tout se ferme seul, en fin de mesure comme avec Ctrl+C. Options :

| Option | Effet |
|---|---|
| `--nom=sans` | nom du dossier du relevé |
| `--vues=escalier,rue` | seulement celles-là : `escalier`, `verriere`, `balcon`, `rue`, `face-torche`, `quai`, `trois-torches`, `thestick`, `monoflop`, `jour-de-paie` ; `entree` seulement si on la demande |
| `--taille=1920x1200x1.5` | largeur, hauteur et densité de l'écran imité ; par défaut 2880 × 1800 pixels |
| `--cran=moyenne,haute` | qualités mesurées, dans l'ordre : `auto`, `haute`, `moyenne`, `basse`. La première sert partout, les autres sur quatre vues |
| `--torches` | en plus, l'ancien et le nouveau rendu des torches aux mêmes places, deux fois chacun (versions qui connaissent `?torches=`) |
| `--plus=rendu=essai` | un réglage d'essai du jeu, ajouté à l'adresse |
| `--debride` | l'écran n'impose plus son rythme. À garder pour un essai court : la carte peut prendre du retard et la fenêtre ne plus répondre |
| `--navigateur=/chemin` | un autre navigateur |

## Ce qu'on lit
« Sans limite » veut dire sans plafond dans le jeu : l'écran garde son rythme, donc pas mieux que 8,3 ms à 120 Hz. C'est le temps de la carte graphique
qui dit la marge.

Par vue et par qualité : une image et le nombre de **taches** (petits traits noirs au milieu d'un halo lisse), puis le temps entre deux images vraiment
dessinées (médiane, pire 1 %, et les à-coups de plus de 28 ms avec leur moment), le temps de la carte graphique s'il est donné, celui du processeur, les pixels
calculés. Un changement de qualité est suivi d'un repos : il ne compte pas dans la mesure. Les températures viennent de `sensors`, avant, après et à chaque vue.

MonoFlop est mesuré deux fois : immobile, où les plateaux ralentissent exprès, puis avec le pion et les dés en mouvement.

Brave brouille parfois ce que la page lit de l'écran : les images sont donc prises par le navigateur lui-même, pas par la page.
