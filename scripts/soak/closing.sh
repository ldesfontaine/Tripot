#!/usr/bin/env bash
# Dernier mot du service d'endurance (ExecStopPost). Un processus tué net (mémoire, arrêt de la
# machine, systemctl stop) n'a pas pu écrire sa fin : son relevé ne doit pas rester « En cours ».
#   closing.sh <relevé.md>, avec SERVICE_RESULT et EXIT_STATUS donnés par systemd
set -euo pipefail
case "$(head -c 8 "$1" 2>/dev/null)" in
  "En cours") sed -i "1s/^En cours/Planté le $(date -u '+%Y-%m-%d %H:%M') UTC, processus arrêté de l'extérieur (${SERVICE_RESULT:-inconnu}, ${EXIT_STATUS:-?}). Dernier état : en cours/" "$1" ;;
esac
