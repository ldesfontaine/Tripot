#!/usr/bin/env bash
# Construit l'image de production et la lance, visible de cette machine seulement (127.0.0.1).
#   scripts/docker-run.sh           → http://127.0.0.1:8790, données dans le volume « tripot-data »
# Mot de passe d'hôte perdu : docker exec tripot-8790 /nodejs/bin/node apps/server/dist/invite-cli.js host
# Variables : TRIPOT_PORT (8790 par défaut), TRIPOT_MEMORY (160m par défaut).
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${TRIPOT_PORT:-8790}"
docker build -q -t tripot:local . >/dev/null
exec docker run --rm --name "tripot-$PORT" --init \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  --memory "${TRIPOT_MEMORY:-160m}" --pids-limit 64 \
  -p "127.0.0.1:$PORT:8787" -v tripot-data:/data \
  -e "TRIPOT_PUBLIC_URL=http://127.0.0.1:$PORT" tripot:local
