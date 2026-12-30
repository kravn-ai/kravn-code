#!/bin/bash
# Arma dist/kravn-code-<plataforma>.vsix con lo que compila ../kravn-core.
#
# PLATFORM: para qué sistema, con los nombres de VS Code (están en ../kravn-core/scripts/build.sh). Sin ella, para este.
# SKIP_CORE=1: usar lo que ya está compilado.
set -euo pipefail
cd "$(dirname "$0")/.."
CORE=../kravn-core
FROM="$CORE/dist${PLATFORM:+-$PLATFORM}"
OUT=dist/extension

[ -n "${SKIP_CORE:-}" ] || "$CORE/scripts/build.sh"
FOR="${PLATFORM:-$(node -p 'process.platform + "-" + process.arch')}"

rm -rf "$OUT"
mkdir -p "$OUT"
# Solo lo propio de la extensión: la carpeta puede tener memoria privada o archivos de trabajo.
(cd extension && cp -R package.json main.js core.js editor.js i18n.js update.js blake2b.js README.md THIRD_PARTY_NOTICES.md media "../$OUT/")
# En Mac, sin duplicar los cientos de MB en el disco.
CLONE=
[ "$(uname -s)" != Darwin ] || CLONE=c
cp "-R$CLONE" "$FROM/bin" "$FROM/locales" "$OUT/"
cp -R "$FROM/web/." "$OUT/media/"
# En Windows suele llamarse solo python, y sin esto lee y escribe con la codificación del sistema.
PYTHON=python3
"$PYTHON" -c '' 2>/dev/null || PYTHON=python
PYTHONUTF8=1 "$PYTHON" "$CORE/scripts/i18n/manifest.py" "$OUT"
(cd "$OUT" && npx --yes @vscode/vsce@4.1.1 package --target "$FOR" --no-dependencies --allow-missing-repository --skip-license -o "../kravn-code-$FOR.vsix")
