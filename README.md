# Tripot

Plateforme privée de jeux multijoueur, **sur PC uniquement**. Trois jeux, et un quatrième en bêta :

- **MonoFlop** : le tour du Caillou, terrain par terrain. Plateau 3D, 2 à 6 joueurs.
- **Jour de paie** : un mois de courrier, d'affaires et de tuiles sur la table de la cuisine. 2 à 6 joueurs.
- **TheStick** : baston de bonshommes bâtons en temps réel. 2 à 4 joueurs.
- **TheHeist** (bêta) : cambriolage en 3D, dans le noir. Des voleurs sortent une cible, des vigiles les cherchent
  à la lampe torche. 1 à 6 joueurs.

## En images

Images de la version bêta (branche `beta`). Celles marquées « bientôt » montrent ce qui arrive ensuite.

![L'accueil et ses quatre jeux](docs/vitrine/lobby.png)

### TheHeist

Des voleurs dans le noir, des vigiles avec une lampe, une cible à sortir. On ne voit que ce qui est éclairé.

![Un voleur ouvre une grille d'aération, rampe sous la scène du casino, prend la caisse de jetons et repart](docs/vitrine/theheist-aeration.gif)

![Un vigile balaie une ruelle sombre à la lampe, y surprend un voleur et l'assomme](docs/vitrine/theheist-torche.gif)

**Bientôt** : hors des lampes, il fait vraiment noir. À gauche avant, au milieu le voleur, à droite le vigile.

![La nouvelle lumière dans la rue, le casino et le métro](docs/vitrine/theheist-noir.jpg)

### MonoFlop

![Le plateau de MonoFlop, sa mer et ses dauphins](docs/vitrine/monoflop-eau.gif)

**Bientôt** : de vraies cartes de propriété, qui se retournent à l'achat.

![L'achat d'un terrain : la carte arrive, se retourne et rejoint la main](docs/vitrine/monoflop-carte.gif)

![Des cartes de propriété, recto et dos](docs/vitrine/monoflop-cartes.png)

### TheStick

Une vie par manche, un terrain neuf à chaque fois, et on repart tout de suite.

| Les terrains | Les objets | Les événements |
|---|---|---|
| ![Des terrains tirés à la suite](docs/vitrine/stick-terrains.gif) | ![Les objets](docs/vitrine/thestick-objets.gif) | ![Les événements](docs/vitrine/thestick-evenements.gif) |

### Jour de paie

| Un tour | La loterie |
|---|---|
| ![Un tour de Jour de paie](docs/vitrine/jour-de-paie.gif) | ![La loterie](docs/vitrine/jour-de-paie-loterie.gif) |

Toutes les captures : [`docs/showcase/`](docs/showcase/README.md).

## Lancer

Node ≥ 20.11 et pnpm 9 (`corepack enable pnpm`).

```sh
pnpm install && pnpm build
pnpm start                    # http://127.0.0.1:8787, le lien du compte d'hôte s'affiche dans la console
scripts/docker-run.sh         # ou en conteneur, sur http://127.0.0.1:8790
scripts/try-tag.sh v0.7.3     # ou une version précise, dans un dossier à part (port 8790)
```

Au premier démarrage, ouvre le lien affiché et crée ton compte d'hôte. Ensuite, invite tes potes depuis
« Administration » : chacun reçoit un lien à usage unique, choisit son pseudo et son mot de passe, et c'est
tout. Le lien d'une salle amène directement à table qui a un compte. Les parties survivent à un redémarrage
du serveur et reviennent en pause ; chacun retrouve la sienne depuis n'importe quel PC.

En console, si besoin :

```sh
pnpm invite host              # mot de passe d'hôte perdu : lien pour en choisir un autre
pnpm invite create Bob        # invitation (--admin pour donner l'administration)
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
4. **Inviter** : « Administration », un prénom, « Créer un lien », et envoie-le en privé. Un lien par personne.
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
pnpm e2e:proxy                # l'image Docker derrière un vrai proxy HTTPS
pnpm e2e; pnpm e2e:jdp; pnpm e2e:thestick    # parties complètes dans Chromium, après pnpm build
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
