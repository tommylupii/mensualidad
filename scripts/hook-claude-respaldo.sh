#!/usr/bin/env bash
set -uo pipefail
comando="$(jq -r '.tool_input.command // empty')"
if ! printf '%s' "$comando" | grep -Eq '(^|[;&|([:space:]])git[^;&|]*[[:space:]]merge([[:space:]]|$)'; then
  exit 0
fi
if printf '%s' "$comando" | grep -Eq 'merge[[:space:]]+--(abort|continue|quit)'; then
  exit 0
fi
cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}"
bash scripts/exigir-respaldo.sh || exit 2
