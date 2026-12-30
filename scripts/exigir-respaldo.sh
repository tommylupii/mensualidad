#!/usr/bin/env bash
set -euo pipefail
carpeta="${RESPALDOS:-$HOME/projects/mensualidad/mensualidad-respaldos}"
minutos="${RESPALDO_MAXIMO_MINUTOS:-30}"
if [ -d "$carpeta" ] && [ -n "$(find "$carpeta" -maxdepth 1 -name 'respaldo-*.bundle' -mmin "-$minutos" -print -quit)" ]; then
  exit 0
fi
echo "Falta el respaldo local: no hay ninguno de los últimos $minutos minutos. Corré 'npm run respaldo' antes de unir a main." >&2
exit 1
