#!/usr/bin/env bash
# Endurance en durée réelle, détachée de la session qui la lance : une version taguée, copiée et
# construite à part, tourne dans son propre service systemd utilisateur. (nohup ne suffit pas : fermer
# une session supprime tous les processus de son groupe systemd.)
#   scripts/soak/detached.sh v0.6.1 [heures]
# Résultat, réécrit après chaque partie : ~/tripot-endurance/<version>/e2e-out/soak-reel.md
# Mémoire du serveur, une ligne par minute : soak-reel-serveur.jsonl, à côté.
set -euo pipefail

TAG="${1:?usage : scripts/soak/detached.sh <version> [heures]}"
HOURS="${2:-3}"
DEST="${TRIPOT_SOAK_DIR:-$HOME/tripot-endurance}/$TAG"
UNIT="tripot-endurance-${TAG//./-}"
SRC="$(git -C "$(dirname "$0")" rev-parse --path-format=absolute --git-common-dir)"

if [ ! -d "$DEST/.git" ]; then
  mkdir -p "$(dirname "$DEST")"
  git clone -q --depth 1 --branch "$TAG" "file://$SRC" "$DEST"
fi
cd "$DEST"
corepack pnpm install --frozen-lockfile --silent
corepack pnpm build >/dev/null
mkdir -p e2e-out
systemctl --user reset-failed "$UNIT" 2>/dev/null || true
systemd-run --user --quiet --unit "$UNIT" --description "Tripot $TAG, endurance ${HOURS} h" \
  --working-directory "$DEST" \
  --setenv "PATH=$PATH" --setenv "HOME=$HOME" ${LD_LIBRARY_PATH:+--setenv "LD_LIBRARY_PATH=$LD_LIBRARY_PATH"} \
  --property "ExecStopPost=$DEST/scripts/soak/closing.sh $DEST/e2e-out/soak-reel.md" \
  --property "StandardOutput=append:$DEST/e2e-out/soak-reel.log" --property "StandardError=append:$DEST/e2e-out/soak-reel.log" \
  node_modules/.bin/tsx scripts/soak/run.ts --real "--hours=$HOURS"
echo "Lancé : systemctl --user status $UNIT"
echo "Résultat : $DEST/e2e-out/soak-reel.md"
