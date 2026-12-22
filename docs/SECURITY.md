# Sécurité

Modèle : quelques amis, chacun son compte, un site privé derrière un VPN, un serveur autoritaire. Le client
n'est jamais cru. Le VPN est la première barrière, le compte la seconde : elle doit tenir même si quelqu'un
entre dans le VPN. Relecture complète faite pour la 0.6.0, comptes et sessions relus pour la 0.7.3 ; la
colonne « Vérifié par » dit comment.

## Comptes et sessions

| Surface | Mesure | Vérifié par |
|---|---|---|
| Entrée | Aucune inscription libre. Un compte se crée avec un lien à usage unique (256 bits, 7 jours), dans le fragment d'URL, effacé de l'adresse et de l'historique dès l'arrivée. Le serveur n'en garde que le SHA-256. Un lien de salle ne donne accès à rien sans compte. | `accounts/api.test.ts` (lien réutilisé, expiré, annulé, trois demandes simultanées), `pnpm e2e:comptes` |
| Mot de passe | scrypt (N = 2¹⁵, r = 8, p = 3 : réglage OWASP à 32 Mo), sel unique, réglages inscrits dans l'empreinte et mis à jour à la connexion. 10 caractères au moins ; refus de 17 000 mots de passe et mots courants, français compris, des suites de touches, du pseudo et du nom du site. Liste locale, aucun service extérieur. | `accounts/units.test.ts` |
| Calcul | Dans un fil à part, un à la fois, file bornée : les parties ne l'attendent pas, la mémoire non plus. | `accounts/units.test.ts` (retard de la boucle mesuré pendant quatre calculs) |
| Session | Jeton de 256 bits, haché sur disque, neuf à chaque connexion. Cookie `HttpOnly`, `SameSite=Strict`, `Secure` et préfixe `__Host-` en HTTPS, un nom par port. « Rester connecté » : 30 jours sans visite, 180 au plus ; sinon 12 heures et 7 jours. | `accounts/*.test.ts` (fixation, attributs, expiration) |
| Vol de cookie | Le jeton change chaque jour. Un ancien jeton présenté après coup coupe toute la session, celle du voleur comme celle du joueur, et s'inscrit au journal. | `accounts/sessions.test.ts` |
| Coupure | Déconnexion, mot de passe changé, compte désactivé, session expirée : les WebSocket ouverts tombent aussitôt, y compris ceux qui ne se sont pas encore présentés. | `accounts/sessions.test.ts`, `pnpm e2e:comptes` |
| Autre site | `Origin` exigé et comparé à l'hôte (ou à une liste) sur chaque demande HTTP qui change quelque chose et sur le WebSocket ; JSON obligatoire ; `Sec-Fetch-Site` vérifié. | `accounts/api.test.ts`, `server.test.ts` |
| Essais répétés | Ralentir sans fermer : voir plus bas. Même réponse et même durée que le pseudo existe ou non. | `accounts/units.test.ts`, `accounts/api.test.ts` (durées comparées) |
| Administration | Réservée aux comptes administrateurs, confirmée à l'écran, journalisée (`data/audit.log`). Les liens créés ne vont qu'à la personne qui les demande. Un administrateur ne peut toucher à un autre qu'en console. | `accounts/sessions.test.ts` (chaque action essayée par un compte normal) |
| Secrets | Ni mot de passe ni jeton dans les journaux, les fichiers ou les URL. Un pseudo inconnu n'est pas journalisé : on y tape parfois son mot de passe. | `accounts/api.test.ts` (recherche dans tous les fichiers et journaux) |

### Essais de mot de passe

Derrière un VPN ou un proxy, plusieurs joueurs peuvent partager une adresse : bloquer une adresse ou un
compte reviendrait à offrir ce blocage à n'importe qui.

- Un navigateur déjà connecté à ce compte garde un second cookie, qui n'ouvre rien mais lui donne sa **propre
  file d'essais** : personne ne peut l'épuiser à sa place, même depuis la même adresse.
- Sinon : cinq essais d'affilée par pseudo et par adresse, puis un toutes les dix secondes.
- Par adresse, tous pseudos confondus : trente d'affilée, puis un toutes les deux secondes.
- Par pseudo, toutes adresses confondues : après vingt échecs en un quart d'heure, chaque essai attend jusqu'à
  trois secondes. Il n'est jamais refusé.
- Les connexions WebSocket sont comptées par compte pour les joueurs connectés, par adresse pour les autres.

## Le reste de la plateforme

| Surface | Mesure | Vérifié par |
|---|---|---|
| Messages | 4 Ko au plus, schémas stricts (clé inconnue refusée), nombres et chaînes bornés, texte nettoyé. | `protocol.test.ts`, trames hostiles dans `server.test.ts` |
| Débit | Seaux par connexion (messages, binaire, chat), connexions par minute, client lent coupé. | `server.test.ts` |
| HTTP | GET et HEAD, plus POST sur `/api/` seulement ; chemins enfermés dans le dossier du client, délais courts, connexions bornées. | `net.test.ts`, `accounts/api.test.ts` |
| CSP | `default-src 'none'`, tout le reste en `'self'` : ni script en ligne, ni `eval`, ni image ou worker externe. | Parcours réels : la moindre violation fait échouer `pnpm e2e*` |
| XSS | Aucun `innerHTML` ; tout texte passe par `textContent`. | Relecture, `dom.ts` est le seul point d'écriture |
| Triche | Hasard, règles, tours et temps côté serveur. L'ordre des paquets et les choix secrets ne quittent jamais le serveur. En temps réel, seuls des boutons sont reçus. Une place par compte. | Tests des moteurs, `lobby.test.ts` |
| Données | Dossier en 0700, fichiers en 0600, écriture atomique, verrou entre le serveur et la console. Un fichier de comptes abîmé empêche le démarrage au lieu de repartir de zéro. Une panne de moteur reste confinée à sa salle. | `accounts/units.test.ts`, `lobby.test.ts` |
| Exposition | Écoute sur 127.0.0.1 ; refus de démarrer en clair sur une adresse publique. Conteneur sans privilège, en lecture seule, port publié sur 127.0.0.1 seulement. | `net.test.ts`, `scripts/docker-run.sh` |

Les robots, les parcours et le client texte créent de vrais comptes avec de vraies invitations : il n'existe
ni option, ni variable d'environnement, ni compte d'essai qui saute la connexion.

## Accès perdu

`pnpm invite host` donne un lien, valable une heure, pour choisir un nouveau mot de passe d'hôte. Il marche
serveur allumé ou éteint, et rouvre le compte s'il était désactivé. Qui peut lancer cette commande peut lire
les données : l'accès à la machine reste la clé de tout. En conteneur :
`docker exec <nom> /nodejs/bin/node apps/server/dist/invite-cli.js host`.

## Passage des invitations aux comptes (0.7.3)

Personne n'est enfermé dehors, et rien n'est à préparer :

- une ancienne invitation personnelle reste valable, sans limite de durée, mais sert **une seule fois**, à
  créer le compte. Le navigateur qui l'avait déjà la présente tout seul. L'ancien lien d'hôte crée le compte
  administrateur ;
- tant qu'aucun administrateur n'existe, chaque démarrage affiche en console un lien neuf (24 heures) ;
- dans une partie en cours, chacun retrouve sa place : par son invitation personnelle ou, s'il était venu par
  un lien de salle, par le jeton de place de son onglet, pendant trente jours ;
- `data/avant-comptes/` garde une copie des fichiers d'avant, pour revenir à la 0.7.2 ;
- les invitations personnelles donnaient toutes l'administration ; désormais seul l'hôte l'a. Pour quelqu'un
  d'autre : `pnpm invite create <nom> --admin`.

## Limites connues

- **HTTP sans TLS** : derrière un VPN, le trafic est chiffré entre les machines, mais le cookie n'est pas
  `Secure`. Avec un proxy HTTPS, donner `TRIPOT_PUBLIC_URL=https://…` : seuls les cookies `Secure` sont alors
  acceptés.
- **Cookies et ports** : un cookie ne distingue pas les ports. Un autre service de la même adresse IP, s'il est
  malveillant, reçoit celui de Tripot. Un nom de domaine à part l'évite.
- **Nom de domaine détourné vers le serveur** (« DNS rebinding ») : un site extérieur ouvert par un joueur
  pourrait essayer des mots de passe à travers son navigateur, sous les mêmes limites, sans jamais avoir ses
  cookies. `TRIPOT_ALLOWED_ORIGINS` ferme cette voie.
- **Attaque pendant une première connexion** : sur un PC neuf, à la même adresse qu'un acharné qui vise ce
  pseudo précis, un joueur peut attendre son tour. Un lien de mot de passe de l'hôte passe outre.
- **Session d'administrateur volée** : elle permet d'inviter et de désactiver, sans redemander le mot de passe.
  Elle ne peut rien contre un autre administrateur.
- Pas de second facteur, ni d'alerte lors d'une connexion depuis un nouvel appareil.
- Pas de protection contre un déni de service venu d'Internet : rester derrière le VPN ou un proxy TLS.
- `pnpm audit --prod` : à relancer avant d'exposer le serveur (dernier résultat noté : aucune vulnérabilité
  connue au 21 décembre 2026 ; aucune dépendance ajoutée depuis).
