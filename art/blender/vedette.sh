#!/bin/sh
# Objets vedettes : sh art/blender/vedette.sh forme | cuire <image> <passe> | emballe   (voir vedette/vedette.py)
# Même bac à sable que atelier.sh. Les photos de matières viennent de vedette/matieres.sh, lancé avant.
set -eu
cd "$(dirname "$0")/../.."
mkdir -p art/blender/sortie apps/client/public/models/vedette
coeurs=$(sed -n 's/^Cpus_allowed_list:[[:space:]]*//p' /proc/self/status)
exec nice docker run --rm --init --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
  --user "$(id -u):$(id -g)" --cpuset-cpus "$coeurs" --cpus "${ATELIER_COEURS:-4}" --memory 5g --pids-limit 256 \
  --tmpfs /tmp:rw,noexec,nosuid,size=512m \
  -v "$PWD/art/blender:/atelier/sources:ro" -v "$PWD/apps/client/public/models:/atelier/models:rw" -v "$PWD/art/blender/sortie:/atelier/sortie:rw" \
  tripot-atelier:5.2.6 --python /atelier/sources/vedette/vedette.py -- "$@"
