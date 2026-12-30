#!/bin/bash
# Firma los dist/kravn-code-<plataforma>.vsix y deja al lado un .sig de cada uno, latest.json, que es lo que lee
# extension/update.js, y SHA256SUMS.
# Uso: scripts/release.sh [plataforma…]. Sin nombres tienen que estar las seis; con nombres, solo esas.
# Se firman los archivos que se publican: los que armó GitHub hay que bajarlos a dist/ antes. Otro armado no es idéntico.
#
# La clave sale de TAURI_SIGNING_PRIVATE_KEY y TAURI_SIGNING_PRIVATE_KEY_PASSWORD, como en GitHub; si faltan,
# de ~/.tauri/kravn-updater.key y del llavero. Nunca se muestran ni van como argumento.
set -euo pipefail
cd "$(dirname "$0")/.."
[ $# -gt 0 ] || set -- darwin-arm64 darwin-x64 linux-x64 linux-arm64 win32-x64 win32-arm64

rm -f dist/*.vsix.sig dist/latest.json dist/SHA256SUMS
VERSION=$(node -p "require('./extension/package.json').version")
for p in "$@"; do
  FILE=dist/kravn-code-$p.vsix
  [ -f "$FILE" ] || { echo "Falta $FILE: armalo con PLATFORM=$p scripts/build.sh o bajalo de GitHub." >&2; exit 1; }
  INSIDE=$(unzip -p "$FILE" extension/package.json | node -p "JSON.parse(require('fs').readFileSync(0)).version")
  [ "$INSIDE" = "$VERSION" ] || { echo "$FILE es la $INSIDE y package.json dice $VERSION." >&2; exit 1; }
  unzip -p "$FILE" extension.vsixmanifest | grep "TargetPlatform=\"$p\"" >/dev/null || { echo "$FILE no es para $p." >&2; exit 1; }
done

if [ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
  unset TAURI_SIGNING_PRIVATE_KEY
  export TAURI_SIGNING_PRIVATE_KEY_PATH=~/.tauri/kravn-updater.key
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD=$(security find-generic-password -a kravn -s kravn-updater -w)
fi
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD
TAURI=(cargo tauri)
cargo tauri --version >/dev/null 2>&1 || TAURI=(npx --yes @tauri-apps/cli@2)
# Si algo falla no queda ninguna firma a medias.
trap 'rm -f dist/*.vsix.sig dist/latest.json' ERR
for p in "$@"; do "${TAURI[@]}" signer sign --app-version "$VERSION" "dist/kravn-code-$p.vsix" >/dev/null; done
unset TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD

node - "$VERSION" "$@" <<'JS'
const fs = require('node:fs')
const { verify, key } = require('./extension/update.js')
const [version, ...names] = process.argv.slice(2)

async function main() {
  const lines = fs.readFileSync('CHANGELOG.md', 'utf8').split('\n')
  const from = lines.findIndex((l) => l.startsWith(`## [${version}]`))
  if (from < 0) throw new Error(`CHANGELOG.md no tiene la sección de ${version}`)
  const size = lines.slice(from + 1).findIndex((l) => l.startsWith('## '))
  const notes = lines.slice(from + 1, size < 0 ? undefined : from + 1 + size).join('\n').trim()
  const platforms = {}
  for (const name of names) {
    const file = `kravn-code-${name}.vsix`
    const signature = fs.readFileSync(`dist/${file}.sig`, 'utf8').trim()
    await verify(`dist/${file}`, signature, key, version)
    platforms[name] = { url: `https://github.com/kravn-ai/kravn-code/releases/download/v${version}/${file}`, signature }
  }
  fs.writeFileSync('dist/latest.json', JSON.stringify({ version, notes, pub_date: new Date().toISOString(), platforms }, null, 2) + '\n')
  console.log(`Firmado y verificado, versión ${version}: ${names.join(', ')}.`)
}
main().catch((e) => {
  console.error(`No se pudo preparar la versión: ${e.message}`)
  process.exit(1)
})
JS
cd dist
FILES=("${@/#/kravn-code-}")
shasum -a 256 "${FILES[@]/%/.vsix}" latest.json > SHA256SUMS
