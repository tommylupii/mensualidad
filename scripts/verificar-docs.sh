#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
npx vite build --outDir "$tmp" --emptyOutDir --logLevel error
if ! diff -rq "$tmp" docs > /dev/null; then
  echo "La carpeta docs/ no coincide con el código actual." >&2
  diff -rq "$tmp" docs >&2 || true
  echo "Corré 'npm run build' y commiteá el resultado en un commit 'build:'." >&2
  exit 1
fi
echo "docs/ está al día."
