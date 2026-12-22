#!/usr/bin/env bash
# Essayer une version taguée dans un dossier à part, sans toucher au worktree de développement.
#   scripts/try-tag.sh            → dernière étiquette (ex. v0.3.0)
#   scripts/try-tag.sh v0.2.1     → une version précise
# Chaque version a ses propres comptes et ses propres cookies : elle ne déconnecte pas de l'instance en service.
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
if [ ! -f apps/server/src/accounts/accounts.ts ]; then
  # Versions d'avant les comptes : le lien d'hôte se demande à chaque lancement.
  echo "→ Lien d'hôte (données propres à ce dossier) :"
  node apps/server/dist/invite-cli.js host
elif [ -f data/accounts.json ]; then
  echo "→ Ton compte d'essai existe déjà (données propres à ce dossier). Mot de passe perdu :"
  echo "    cd $DEST && TRIPOT_DATA_DIR=$DEST/data TRIPOT_PUBLIC_URL=$TRIPOT_PUBLIC_URL node apps/server/dist/invite-cli.js host"
else
  echo "→ Premier lancement : le lien pour créer ton compte d'essai s'affiche ci-dessous."
fi
echo "→ Serveur $TAG sur http://127.0.0.1:$PORT (Ctrl+C pour arrêter)"
exec node apps/server/dist/index.js
