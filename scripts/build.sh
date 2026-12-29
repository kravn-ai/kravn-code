#!/bin/bash
# Arma dist/kravn-code-darwin-arm64.vsix con lo que compila ../kravn-core.
set -euo pipefail
cd "$(dirname "$0")/.."
CORE=../kravn-core
OUT=dist/extension

# SKIP_CORE=1: usar lo que ya está compilado.
[ -n "${SKIP_CORE:-}" ] || "$CORE/scripts/build.sh"

rm -rf "$OUT"
mkdir -p "$OUT"
# Solo lo propio de la extensión: la carpeta puede tener memoria privada o archivos de trabajo.
(cd extension && cp -R package.json main.js editor.js i18n.js update.js blake2b.js README.md THIRD_PARTY_NOTICES.md media "../$OUT/")
cp -Rc "$CORE/dist/bin" "$CORE/dist/locales" "$OUT/"
cp -R "$CORE/dist/web/" "$OUT/media/"
python3 "$CORE/scripts/i18n/manifest.py" "$OUT"
(cd "$OUT" && npx --yes @vscode/vsce package --target darwin-arm64 --no-dependencies --allow-missing-repository --skip-license -o ../kravn-code-darwin-arm64.vsix)
