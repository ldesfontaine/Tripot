#!/bin/sh
# Personnages réalistes : sh art/blender/perso.sh <classe> tissus | forme | cuire … | emballe   (voir perso/perso.py)
# Même bac à sable que atelier.sh, plus les données de corps (perso/sources.sh, lancé avant), en lecture seule.
set -eu
cd "$(dirname "$0")/../.."
mkdir -p art/blender/sortie/perso apps/client/public/models/theheist
coeurs=$(sed -n 's/^Cpus_allowed_list:[[:space:]]*//p' /proc/self/status)
exec nice docker run --rm --init --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
  --user "$(id -u):$(id -g)" --cpuset-cpus "$coeurs" --cpus "${ATELIER_COEURS:-4}" --memory 5g --pids-limit 256 -e ATELIER_CORPS=vrai \
  --tmpfs /tmp:rw,noexec,nosuid,size=512m \
  -v "${TRIPOT_SOURCES:-$HOME/.cache/tripot-sources}:/atelier/corps:ro" \
  -v "$PWD/art/blender:/atelier/sources:ro" -v "$PWD/apps/client/public/models:/atelier/models:rw" -v "$PWD/art/blender/sortie:/atelier/sortie:rw" \
  tripot-atelier:5.2.6 --python /atelier/sources/perso/perso.py -- "$@"
