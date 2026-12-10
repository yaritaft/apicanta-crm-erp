#!/bin/bash
# Carga en Vercel el token de Meta que está en el portapapeles, sólo si tiene todo lo que necesita la app
# (ver scripts/meta/meta-token.mts). Borra el portapapeles en cuanto lo lee.
set -euo pipefail
cd "$(dirname "$0")/.."
T=$(pbpaste); printf '' | pbcopy
printf '%s' "$T" | node --no-warnings --import ./pruebas/registrar.mjs scripts/meta/meta-token.mts
