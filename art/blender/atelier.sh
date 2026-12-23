#!/bin/sh
# Fabrique les modèles 3D : pnpm modeles [famille…] [--planche] [--rapide]
# Blender tourne dans un conteneur sans réseau, sans droits, qui ne voit que les sources (lecture seule)
# et son dossier de sortie. Les fichiers produits sont versionnés : le jeu n'a jamais besoin de Blender.
set -eu
cd "$(dirname "$0")/../.."
image=tripot-atelier:5.2.6
docker image inspect "$image" >/dev/null 2>&1 || docker build -t "$image" art/blender
sortie=${ATELIER_SORTIE:-art/blender/sortie}
mkdir -p "$sortie" apps/client/public/models
# Le conteneur ne suit pas l'appelant : on lui passe les cœurs auxquels celui-ci a droit.
coeurs=$(sed -n 's/^Cpus_allowed_list:[[:space:]]*//p' /proc/self/status)
exec nice docker run --rm --init --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
  --user "$(id -u):$(id -g)" --cpuset-cpus "$coeurs" --cpus "${ATELIER_COEURS:-3}" --memory 4g --pids-limit 256 \
  -e ATELIER_CORPS="${ATELIER_CORPS:-}" \
  --tmpfs /tmp:rw,noexec,nosuid,size=512m \
  -v "$PWD/art/blender:/atelier/sources:ro" \
  -v "$PWD/apps/client/public/models:/atelier/models:rw" \
  -v "$(realpath "$sortie"):/atelier/sortie:rw" \
  "$image" --python /atelier/sources/fabrique.py -- "$@"
