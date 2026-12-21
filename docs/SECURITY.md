# Sécurité

Modèle : quelques amis, sur invitation, un serveur autoritaire. Le client n'est jamais cru.
Relecture complète faite pour la 0.6.0 ; la colonne « Vérifié par » dit comment.

| Surface | Mesure | Vérifié par |
|---|---|---|
| Entrée | Invitation personnelle (256 bits) ou lien de salle (192 bits), dans le fragment d'URL. Le serveur ne garde que des SHA-256, comparés à temps constant. Le lien d'une salle meurt avec elle ou quand l'hôte en change. | `server.test.ts` (invitation invalide, lien inconnu, lien changé, révocation) |
| Session | Jeton de reprise distinct, haché sur disque, lié à l'invitation d'origine. Une reprise ailleurs coupe l'ancienne connexion. Un invité expulsé ne revient pas. | `server.test.ts`, `pnpm e2e` (coupure de 5 s) |
| Origine | `Origin` exigé et comparé à l'hôte (ou à une liste). | `server.test.ts`, `net.test.ts` |
| Messages | 4 Ko au plus, schémas stricts (clé inconnue refusée), nombres et chaînes bornés, texte nettoyé. | `protocol.test.ts`, trames hostiles dans `server.test.ts` |
| Débit | Seaux par connexion (messages, binaire, chat), connexions par minute et par IP, dix échecs d'authentification par dix minutes, client lent coupé. | `server.test.ts` |
| HTTP | GET et HEAD, chemins enfermés dans le dossier du client, délais courts, connexions bornées. | `net.test.ts` |
| CSP | `default-src 'none'`, tout le reste en `'self'` : ni script en ligne, ni `eval`, ni image ou worker externe. | Parcours réels : la moindre violation fait échouer `pnpm e2e*` |
| XSS | Aucun `innerHTML` ; tout texte passe par `textContent`. | Relecture, `dom.ts` est le seul point d'écriture |
| Triche | Hasard, règles, tours et temps côté serveur. L'ordre des paquets et les choix secrets ne quittent jamais le serveur. En temps réel, seuls des boutons sont reçus. | Tests des moteurs, `lobby.test.ts` |
| Administration | Réservée aux invitations personnelles encore valides, confirmée à l'écran, journalisée (`data/audit.log`). | `server.test.ts` |
| Données | Fichiers en 0600, écriture atomique ; un fichier abîmé est mis de côté, jamais écrasé. Une panne de moteur reste confinée à sa salle. | `lobby.test.ts` |
| Exposition | Écoute sur 127.0.0.1 ; refus de démarrer en clair sur une adresse publique. Conteneur sans privilège, en lecture seule, port publié sur 127.0.0.1 seulement. | `net.test.ts`, `scripts/docker-run.sh` |

## Corrigé dans la 0.6.0

- Une action d'administration réussie était acquittée « réservé aux administrateurs » : l'hôte pouvait
  croire à un refus et recommencer.
- CSP resserrée : `data:` et `blob:` retirés des images, workers interdits.
- Nombre de connexions HTTP borné.
- Salles de parties finies et désertées supprimées après 30 minutes au lieu de 12 heures.

## Limites connues

- Le nom d'un joueur n'est pas une identité : deux personnes peuvent porter le même.
- Pas de protection contre un déni de service venu d'Internet : passer par un VPN ou un proxy TLS.
- `pnpm audit --prod` : aucune vulnérabilité connue au 21 décembre 2026. À relancer avant d'exposer le serveur.
