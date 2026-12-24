#!/usr/bin/env bash
# Construit l'image de production et la lance, visible de cette machine seulement (127.0.0.1).
#   scripts/docker-run.sh           → http://127.0.0.1:8790, données dans le volume « tripot-data »
# Mot de passe d'hôte perdu : docker exec tripot-8790 /nodejs/bin/node apps/server/dist/invite-cli.js host
# Derrière un proxy HTTPS de cette machine :
#   TRIPOT_PUBLIC_URL=https://jeux.example.org TRIPOT_TRUSTED_PROXIES=passerelle scripts/docker-run.sh
# Le journal du conteneur est borné (deux fichiers de 5 Mo).
# Docker relance le serveur s'il tombe, et au démarrage de la machine. La commande reste au premier plan :
#   Ctrl+C ou `docker stop tripot-8790`  → arrêt, sans relance ;
#   terminal fermé                       → le serveur continue ;
#   serveur tombé                        → relance en arrière-plan, la commande rend la main (`docker logs -f tripot-8790`).
# Relancer ce script met à jour : il reconstruit l'image, puis remplace le conteneur. Le volume n'est pas touché.
# Variables : TRIPOT_PORT (8790 par défaut), TRIPOT_MEMORY (384m par défaut), et les deux ci-dessus. Pour les parties portées par
# un joueur, TRIPOT_STUN et TRIPOT_TURN_* (docs/ARCHITECTURE.md, § 6 bis) : données par leur nom, elles ne passent que si elles existent.
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${TRIPOT_PORT:-8790}"
NAME="tripot-$PORT"
# La construction d'abord : si elle échoue, le serveur en place continue.
docker build --pull -q -t tripot:local . >/dev/null
# Un conteneur arrêté reste là. Arrêt propre avant de le retirer : le serveur enregistre les parties.
if docker container inspect "$NAME" >/dev/null 2>&1; then
  echo "Remplacement du conteneur $NAME (les données restent dans le volume tripot-data)."
  docker stop "$NAME" >/dev/null
  # Lancé par une version précédente avec --rm, il se retire tout seul : on attend que le nom soit libre.
  docker rm "$NAME" >/dev/null 2>&1 || true
  for _ in $(seq 100); do
    docker container inspect "$NAME" >/dev/null 2>&1 || break
    sleep 0.1
  done
fi
# Détaché : au premier plan, docker relaie au conteneur les signaux du terminal. Fermer la fenêtre tuait le serveur,
# la redimensionner suffisait à lui retirer sa relance.
docker run -d --restart unless-stopped --name "$NAME" --init \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  --memory "${TRIPOT_MEMORY:-384m}" --pids-limit 64 \
  --log-opt max-size=5m --log-opt max-file=2 \
  -p "127.0.0.1:$PORT:8787" -v tripot-data:/data \
  -e "TRIPOT_PUBLIC_URL=${TRIPOT_PUBLIC_URL:-http://127.0.0.1:$PORT}" \
  -e "TRIPOT_TRUSTED_PROXIES=${TRIPOT_TRUSTED_PROXIES:-}" \
  -e TRIPOT_STUN -e TRIPOT_TURN_KEY_ID -e TRIPOT_TURN_KEY_TOKEN tripot:local >/dev/null
trap 'docker stop "$NAME" >/dev/null; wait; exit 0' INT TERM
docker logs -f "$NAME" &
wait $!
