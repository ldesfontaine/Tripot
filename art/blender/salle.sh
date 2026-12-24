#!/bin/sh
# Grande salle du casino : sh art/blender/salle.sh matieres [feuille…] | kit   (voir salle/matieres.py et salle/kit.py)
# Même bac à sable que atelier.sh. Photos libres : ~/.cache/tripot-sources/salle, liste et sommes dans salle/SOURCES.md.
set -eu
cd "$(dirname "$0")/../.."
quoi=$1; shift
images=apps/client/src/games/common/matter/salle
mkdir -p "$images" art/blender/sortie/salle
coeurs=$(sed -n 's/^Cpus_allowed_list:[[:space:]]*//p' /proc/self/status)
# VOLUMES=<fichier> : essayer un plan qui n'est pas encore dans maps.ts.
if [ -n "${VOLUMES:-}" ]; then cp "$VOLUMES" art/blender/sortie/salle/volumes.json; else npx tsx scripts/theheist/volumes.ts casino > art/blender/sortie/salle/volumes.json; fi
exec nice docker run --rm --init --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
  --user "$(id -u):$(id -g)" --cpuset-cpus "$coeurs" --cpus "${ATELIER_COEURS:-4}" --memory 5g --pids-limit 256 \
  --tmpfs /tmp:rw,noexec,nosuid,size=512m \
  -v "${TRIPOT_SOURCES:-$HOME/.cache/tripot-sources}/salle:/atelier/photos:ro" -v "$PWD/art/blender:/atelier/sources:ro" \
  -v "$PWD/$images:/atelier/images:rw" -v "$PWD/apps/client/public/models:/atelier/models:rw" -v "$PWD/art/blender/sortie/salle:/atelier/sortie:rw" \
  tripot-atelier:5.2.6 --python "/atelier/sources/salle/$quoi.py" -- "$@"
