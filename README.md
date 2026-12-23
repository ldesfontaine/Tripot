# Tripot

Plateforme privée de jeux multijoueur, **sur PC uniquement** : un administrateur ouvre une salle, envoie son lien,
et les autres jouent avec un simple pseudo. Quatre jeux :

- **MonoFlop** : le tour du Caillou, terrain par terrain. Plateau 3D, 2 à 6 joueurs.
- **Jour de paie** : un mois de courrier, d'affaires et de tuiles sur la table de la cuisine. 2 à 6 joueurs.
- **TheStick** : baston de bonshommes bâtons en temps réel. 2 à 4 joueurs.
- **TheHeist** : cambriolage en 3D, dans le noir. Des voleurs sortent une cible, des vigiles les cherchent à la lampe torche. 1 à 6 joueurs.

## En images

### La porte, le lobby, la salle

![La page de connexion : la porte du Tripot, et son judas](docs/showcase/porte.png)

| Le lobby | La salle d'attente |
|---|---|
| ![Le lobby](docs/showcase/lobby.png) | ![La salle d'attente](docs/showcase/salle.png) |

### MonoFlop

![Un tour de MonoFlop](docs/showcase/monoflop.gif)

### Jour de paie

![Un tour de Jour de paie](docs/showcase/jour-de-paie.gif)

### TheStick

Onze arènes, chacune avec sa façon de circuler et ses deux événements.

| Le Train | Les Pistes |
|---|---|
| ![Le Train](docs/showcase/thestick-train.gif) | ![Les Pistes](docs/showcase/thestick-pistes.gif) |
| **Le Chantier** | **L'Hôtel** |
| ![Le Chantier](docs/showcase/thestick-chantier.gif) | ![L'Hôtel](docs/showcase/thestick-hotel.gif) |
| **Les Nuages** | **La Grande Roue** |
| ![Les Nuages](docs/showcase/thestick-nuages.gif) | ![La Grande Roue](docs/showcase/thestick-roue.gif) |
| **La mêlée de près** | **Les objets** |
| ![La mêlée](docs/showcase/thestick-melee.gif) | ![Les objets](docs/showcase/thestick-objets.gif) |

### TheHeist (bêta)

Des voleurs dans le noir, des vigiles avec une lampe, une seule cible. On ne voit que ce qui est éclairé.

Voleur : passer dans le dos du vigile, puis prendre la caisse de jetons.

![Un voleur assomme un vigile par derrière et prend la caisse du casino](docs/showcase/theheist-dos.gif)

Vigile : la torche trouve le porteur dans la ruelle.

![La lampe d'un vigile balaie une ruelle sombre et révèle un voleur, qui s'enfuit](docs/showcase/theheist-torche.gif)

Une valise de plus parmi les valises, le temps que le faisceau passe.

![Un voleur se change en valise sur le quai, un vigile l'éclaire et s'éloigne](docs/showcase/theheist-valise.gif)

Toutes les captures : [`docs/showcase/`](docs/showcase/README.md).

## Lancer

Node ≥ 20.11 et pnpm 9 (`corepack enable pnpm`).

```sh
pnpm install && pnpm build
pnpm start                    # http://127.0.0.1:8787, le lien du compte d'hôte s'affiche dans la console
scripts/docker-run.sh         # ou en conteneur, sur http://127.0.0.1:8790
scripts/try-tag.sh v0.7.3     # ou une version précise, dans un dossier à part (port 8790)
```

Au premier démarrage, ouvre le lien affiché et crée ton compte d'hôte. Ensuite, ouvre une salle et envoie son lien :
tes potes cliquent, choisissent un pseudo, et ils sont à table. **Ils n'ont pas besoin de compte**, et le même lien
sert à tous.

- **Coupé, page rechargée, navigateur fermé** : on rouvre Tripot dans le même navigateur, et on retrouve sa place.
  Depuis un autre navigateur, on reprend le lien et on demande sa place ; l'hôte accepte d'un clic.
- **Arrivé en pleine partie** : on attend dans la salle, et on joue la suivante.
- **Le lien vit aussi longtemps que la salle.** L'hôte peut le changer, fermer la porte aux nouveaux, expulser, ou
  fermer la salle. Une salle déserte se ferme seule : au bout de douze heures, ou de sept jours si une partie est en
  cours ou en pause.
- **Seul un administrateur ouvre et mène une salle.** S'il s'absente, la partie continue sans lui.

Pour donner l'administration à quelqu'un : « Administration », son prénom, « Créer un lien ». Les parties de plateau
survivent à un redémarrage du serveur et reviennent en pause.

En console, si besoin :

```sh
pnpm invite host              # mot de passe d'hôte perdu : lien pour en choisir un autre
pnpm invite create Bob --admin    # compte d'administrateur (sans --admin : compte ordinaire, qui n'ouvre pas de salle)
pnpm invite reset Bob         # lien de nouveau mot de passe
pnpm invite list; pnpm invite revoke <id>
```

Tu viens d'une version sans comptes ? Rien à préparer : ouvre Tripot comme d'habitude, il te demande un mot
de passe et tu gardes ta place. Détails dans [`SECURITY.md`](docs/SECURITY.md).

## Héberger

Tripot est fait pour un petit groupe, derrière un VPN ou un proxy HTTPS ; il n'écoute que sur la machine tant
qu'on ne lui dit rien d'autre.

1. **Lancer**, avec l'adresse que verront les joueurs et le proxy à croire :

   ```sh
   TRIPOT_PUBLIC_URL=https://jeux.example.org TRIPOT_TRUSTED_PROXIES=passerelle scripts/docker-run.sh
   ```

   `TRIPOT_PUBLIC_URL` compose les liens d'invitation et réserve les cookies à HTTPS. `TRIPOT_TRUSTED_PROXIES`
   dit de quel proxy lire l'adresse des joueurs : `passerelle` pour un proxy installé sur la machine devant le
   conteneur, `127.0.0.1` sans conteneur (les autres cas : [`SECURITY.md`](docs/SECURITY.md#derrière-un-proxy-https)).
2. **Mettre HTTPS devant.** Avec Caddy, deux lignes suffisent, WebSocket compris ; le certificat vient tout seul :

   ```
   jeux.example.org {
       reverse_proxy 127.0.0.1:8790
   }
   ```

3. **Entrer le premier** : ouvre le lien affiché au démarrage (`docker logs tripot-8790`), il crée le compte d'hôte.
   Il sert une fois, pendant 24 heures ; un redémarrage en donne un autre tant que personne ne l'a utilisé.
4. **Jouer** : ouvre une salle et envoie son lien, en privé : qui l'a peut entrer. Pour un second administrateur,
   « Administration », un prénom, « Créer un lien ».
5. **Accès perdu** : `docker exec tripot-8790 /nodejs/bin/node apps/server/dist/invite-cli.js host` (sans
   conteneur, `pnpm invite host`) donne un lien d'une heure pour choisir un nouveau mot de passe d'hôte.
6. **Sauvegarder** le dossier de données, serveur arrêté de préférence : comptes, invitations et parties en cours y
   sont. C'est `data/`, ou le volume `tripot-data` en conteneur :

   ```sh
   docker run --rm -v tripot-data:/data:ro -v "$PWD":/copie alpine tar czf /copie/tripot-data.tgz -C /data .
   ```

   Garde cette copie en lieu sûr : les mots de passe y sont hachés, mais les pseudos et les liens de salle y sont
   lisibles.

## Développer

```sh
pnpm dev                      # serveur et Vite (http://127.0.0.1:5173)
pnpm typecheck && pnpm test
pnpm e2e:comptes              # la porte : invitation, connexion, coupure, migration
pnpm e2e:invites              # jouer avec un simple lien : entrée, coupures, reprise, expulsion
pnpm e2e:reprise              # un invité coupé en pleine partie, dans les quatre jeux
pnpm e2e:proxy                # l'image Docker derrière un vrai proxy HTTPS
pnpm e2e; pnpm e2e:jdp; pnpm e2e:thestick; pnpm e2e:theheist    # parties complètes dans Chromium, après pnpm build
pnpm soak                     # endurance : trois heures de jeu accélérées
pnpm soak:server              # endurance du serveur, dans Docker et sous limite mémoire
pnpm balance; pnpm balance:jdp               # équilibrage mesuré
pnpm art; pnpm showcase       # affiches du lobby, captures et films
```

En jeu, **F2** affiche les mesures de rendu ; en développement, **F8** simule un mauvais réseau.

| Document | Sujet |
|---|---|
| [`ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Code, protocole, jeux, budgets de rendu |
| [`SECURITY.md`](docs/SECURITY.md) | Ce qui est protégé, et comment c'est vérifié |
| [`ADDING_A_GAME.md`](docs/ADDING_A_GAME.md) | Ajouter un jeu |
| [`PLAYTEST.md`](docs/PLAYTEST.md) | Faire jouer des agents ; rapports dans `docs/playtests/` |
| [`CREDITS.md`](docs/CREDITS.md) | Origine des contenus, licences |

Configuration : variables d'environnement, toutes optionnelles, décrites dans [`.env.example`](.env.example).
