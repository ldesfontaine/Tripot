#!/usr/bin/env bash
# Construit l'image de production et la lance, visible de cette machine seulement (127.0.0.1).
#   scripts/docker-run.sh           → http://127.0.0.1:8790, données dans le volume « tripot-data »
# Mot de passe d'hôte perdu : docker exec tripot-8790 /nodejs/bin/node apps/server/dist/invite-cli.js host
# Derrière un proxy HTTPS de cette machine :
#   TRIPOT_PUBLIC_URL=https://jeux.example.org TRIPOT_TRUSTED_PROXIES=passerelle scripts/docker-run.sh
# Le journal du conteneur est borné (deux fichiers de 5 Mo).
# Variables : TRIPOT_PORT (8790 par défaut), TRIPOT_MEMORY (160m par défaut), et les deux ci-dessus.
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${TRIPOT_PORT:-8790}"
docker build --pull -q -t tripot:local . >/dev/null
exec docker run --rm --name "tripot-$PORT" --init \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  --memory "${TRIPOT_MEMORY:-160m}" --pids-limit 64 \
  --log-opt max-size=5m --log-opt max-file=2 \
  -p "127.0.0.1:$PORT:8787" -v tripot-data:/data \
  -e "TRIPOT_PUBLIC_URL=${TRIPOT_PUBLIC_URL:-http://127.0.0.1:$PORT}" \
  -e "TRIPOT_TRUSTED_PROXIES=${TRIPOT_TRUSTED_PROXIES:-}" tripot:local
