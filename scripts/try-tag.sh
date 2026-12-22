#!/usr/bin/env bash
# Essayer une version taguée dans un dossier à part, sans toucher au worktree de développement.
#   scripts/try-tag.sh            → dernière étiquette (ex. v0.3.0)
#   scripts/try-tag.sh v0.2.1     → une version précise
# Variables : TRIPOT_PORT (8790 par défaut), TRIPOT_TRY_DIR (~/tripot-try par défaut).
set -euo pipefail

TAG="${1:-$(git -C "$(dirname "$0")" describe --tags --abbrev=0)}"
PORT="${TRIPOT_PORT:-8790}"
ROOT="${TRIPOT_TRY_DIR:-$HOME/tripot-try}"
DEST="$ROOT/$TAG"
SRC="$(git -C "$(dirname "$0")" rev-parse --path-format=absolute --git-common-dir)"

if [ ! -d "$DEST/.git" ]; then
  echo "→ Copie de $TAG dans $DEST"
  mkdir -p "$ROOT"
  git clone -q --depth 1 --branch "$TAG" "file://$SRC" "$DEST"
fi
cd "$DEST"
echo "→ Installation et build ($TAG)"
corepack pnpm install --frozen-lockfile --silent
corepack pnpm build >/dev/null
export TRIPOT_PORT="$PORT" TRIPOT_PUBLIC_URL="http://127.0.0.1:$PORT" TRIPOT_DATA_DIR="$DEST/data"
echo "→ Lien d'hôte (données propres à ce dossier) :"
node apps/server/dist/invite-cli.js host
echo "→ Serveur $TAG sur http://127.0.0.1:$PORT (Ctrl+C pour arrêter)"
exec node apps/server/dist/index.js
