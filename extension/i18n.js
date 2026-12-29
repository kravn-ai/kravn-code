// Idioma de Kravn. Los textos se escriben en español, que es la clave; cada idioma tiene su archivo en `locales`.
const vscode = require('vscode')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const read = (name) => JSON.parse(readFileSync(join(__dirname, 'locales', `${name}.json`), 'utf8'))
const languages = read('languages')
const texts = new Map()

/** El de los ajustes o, en automático, el del editor. Si no está entre los nuestros, inglés. */
function language() {
  const chosen = vscode.workspace.getConfiguration('kravn-code').get('language')
  const editor = vscode.env.language.toLowerCase()
  const find = (fits) => languages.find(fits)
  return (
    find((l) => l.code === chosen) ??
    find((l) => l.editor.includes(editor)) ??
    find((l) => l.code === editor.split('-')[0]) ??
    find((l) => l.code === 'en')
  )
}

function catalog() {
  const { code } = language()
  if (!texts.has(code)) texts.set(code, code === 'es' ? {} : read(code))
  return texts.get(code)
}

/** El texto traducido. `{}` toma el valor que sigue y `{2}` el segundo, para los idiomas con otro orden. */
function say(es, ...values) {
  let next = 0
  return (catalog()[es] ?? es).replace(/\{(\d?)\}/g, (_, n) => values[n ? n - 1 : next++] ?? '')
}

module.exports = { say, language, catalog }
