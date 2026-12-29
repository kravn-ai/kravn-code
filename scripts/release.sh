#!/bin/bash
# Firma dist/kravn-code-darwin-arm64.vsix y deja al lado su .sig y latest.json, lo que lee extension/update.js.
# Se firma el archivo que se publica: si lo armó GitHub, hay que bajarlo a dist/ antes. Otro armado no es idéntico.
#
# La clave sale de TAURI_SIGNING_PRIVATE_KEY y TAURI_SIGNING_PRIVATE_KEY_PASSWORD, como en GitHub; si faltan,
# de ~/.tauri/kravn-updater.key y del llavero. Nunca se muestran ni van como argumento.
set -euo pipefail
cd "$(dirname "$0")/.."
NAME=kravn-code-darwin-arm64.vsix
FILE=dist/$NAME

rm -f "$FILE.sig" dist/latest.json
[ -f "$FILE" ] || { echo "Falta $FILE: armalo con scripts/build.sh." >&2; exit 1; }
VERSION=$(node -p "require('./extension/package.json').version")
INSIDE=$(unzip -p "$FILE" extension/package.json | node -p "JSON.parse(require('fs').readFileSync(0)).version")
[ "$INSIDE" = "$VERSION" ] || { echo "$FILE es la $INSIDE y package.json dice $VERSION." >&2; exit 1; }

if [ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
  unset TAURI_SIGNING_PRIVATE_KEY
  export TAURI_SIGNING_PRIVATE_KEY_PATH=~/.tauri/kravn-updater.key
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD=$(security find-generic-password -a kravn -s kravn-updater -w)
fi
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD
TAURI=(cargo tauri)
cargo tauri --version >/dev/null 2>&1 || TAURI=(npx --yes @tauri-apps/cli@2)
"${TAURI[@]}" signer sign --app-version "$VERSION" "$FILE" >/dev/null
unset TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD

node - "$VERSION" "$NAME" <<'JS' || { rm -f "$FILE.sig"; exit 1; }
const fs = require('node:fs')
const { verify, key } = require('./extension/update.js')
const [version, name] = process.argv.slice(2)

async function main() {
  const lines = fs.readFileSync('CHANGELOG.md', 'utf8').split('\n')
  const from = lines.findIndex((l) => l.startsWith(`## [${version}]`))
  if (from < 0) throw new Error(`CHANGELOG.md no tiene la sección de ${version}`)
  const size = lines.slice(from + 1).findIndex((l) => l.startsWith('## '))
  const notes = lines.slice(from + 1, size < 0 ? undefined : from + 1 + size).join('\n').trim()
  const signature = fs.readFileSync(`dist/${name}.sig`, 'utf8').trim()
  await verify(`dist/${name}`, signature, key, version)
  const url = `https://github.com/kravn-ai/kravn-code/releases/download/v${version}/${name}`
  const manifest = { version, notes, pub_date: new Date().toISOString(), platforms: { 'darwin-arm64': { url, signature } } }
  fs.writeFileSync('dist/latest.json', JSON.stringify(manifest, null, 2) + '\n')
  console.log(`Firmado y verificado: dist/${name}.sig y dist/latest.json, versión ${version}.`)
}
main().catch((e) => {
  console.error(`No se pudo preparar la versión: ${e.message}`)
  process.exit(1)
})
JS
