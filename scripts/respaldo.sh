#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
if [ -z "${RESPALDOS:-}" ] && [ -f .env ]; then RESPALDOS="$(sed -n 's/^RESPALDOS=//p' .env | tail -n 1)"; fi
carpeta="${RESPALDOS:-$(dirname "$PWD")/mensualidad-respaldos}"
mkdir -p "$carpeta"
archivo="$carpeta/respaldo-$(date +%Y%m%d-%H%M%S).bundle"
git bundle create "$archivo" --all 2>/dev/null
git bundle verify "$archivo" >/dev/null 2>&1
ls -1t "$carpeta"/respaldo-*.bundle | tail -n +11 | xargs -r rm --
echo "Respaldo guardado en $archivo"
