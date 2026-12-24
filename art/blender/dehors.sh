#!/bin/sh
# Le dehors des trois lieux : sh art/blender/dehors.sh [casino|metro|rue…] [options]   (voir dehors/kit.py)
# Même bac à sable que atelier.sh. Photos libres : ~/.cache/tripot-sources/salle, liste et sommes dans salle/SOURCES.md.
set -eu
cd "$(dirname "$0")/../.."
images=apps/client/src/games/common/matter/rue
mkdir -p "$images" art/blender/sortie/dehors
coeurs=$(sed -n 's/^Cpus_allowed_list:[[:space:]]*//p' /proc/self/status)
for l in casino metro rue; do npx tsx scripts/theheist/volumes.ts $l > art/blender/sortie/dehors/$l.json; done
# rue/kit.py, dont on reprend les façades, lit le plan de la rue.
cp art/blender/sortie/dehors/rue.json art/blender/sortie/dehors/volumes.json
exec nice docker run --rm --init --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
  --user "$(id -u):$(id -g)" --cpuset-cpus "$coeurs" --cpus "${ATELIER_COEURS:-4}" --memory 5g --pids-limit 256 \
  --tmpfs /tmp:rw,noexec,nosuid,size=512m \
  -v "${TRIPOT_SOURCES:-$HOME/.cache/tripot-sources}/salle:/atelier/photos:ro" -v "$PWD/art/blender:/atelier/sources:ro" \
  -v "$PWD/$images:/atelier/images:rw" -v "$PWD/apps/client/public/models:/atelier/models:rw" -v "$PWD/apps/client/src/games/common/matter/salle:/atelier/salle:ro" -v "$PWD/art/blender/sortie/dehors:/atelier/sortie:rw" \
  tripot-atelier:5.2.6 --python "/atelier/sources/dehors/kit.py" -- "$@"
