// Actualizaciones, sin red externa: node --test test/update.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, test } from 'node:test'

const require = createRequire(import.meta.url)
const update = require('../extension/update.js')
const blake2b = require('../extension/blake2b.js')

const root = fs.mkdtempSync(path.join(tmpdir(), 'kravn-update-'))
const PLATFORM = `${process.platform}-${process.arch}`
const PACKAGE = randomBytes(300_000)
const say = (text, ...values) => text.replace(/\{\}/g, () => values.shift())
const until = async (ready) => {
  for (let i = 0; i < 300 && !ready(); i++) await new Promise((r) => setTimeout(r, 10))
  assert.ok(ready(), 'no pasó a tiempo')
}
const settle = () => new Promise((r) => setTimeout(r, 120))

// ---- Claves y firmas de prueba, con la misma herramienta que usa la publicación

// En Windows, `npx` es un archivo de comandos y Node no lo puede iniciar: se usa el programa que llama.
const NPX = process.platform === 'win32' ? [process.execPath, path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npx-cli.js')] : ['npx']
const TAURI = spawnSync('cargo', ['tauri', '--version']).status === 0 ? ['cargo', 'tauri'] : [...NPX, '--yes', '@tauri-apps/cli@2']
function tauri(...args) {
  const { TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PATH, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, ...env } = process.env
  execFileSync(TAURI[0], [...TAURI.slice(1), 'signer', ...args], { env, stdio: 'pipe' })
}
const newKey = (name) => {
  const file = path.join(root, name)
  tauri('generate', '--ci', '-p', '', '-w', file)
  return { file, public: fs.readFileSync(`${file}.pub`, 'utf8').trim() }
}
const sign = (key, version) => {
  const file = path.join(root, `package-${path.basename(key.file)}-${version}.vsix`)
  fs.writeFileSync(file, PACKAGE)
  tauri('sign', '-f', key.file, '-p', '', '--app-version', version, file)
  return fs.readFileSync(`${file}.sig`, 'utf8').trim()
}
const edit = (signature, change) => Buffer.from(change(Buffer.from(signature, 'base64').toString())).toString('base64')

let mine, other, good
let server, releases
/** Lo que sirve el servidor en cada prueba, y lo que le pidieron. */
let site, asked

before(async () => {
  mine = newKey('mine.key')
  other = newKey('other.key')
  good = sign(mine, '0.2.0')
  server = createServer(async (request, response) => {
    asked.push(request.url)
    const [status, body] = request.url.endsWith('/latest.json') ? [site.status ?? 200, site.raw ?? JSON.stringify(site.manifest)] : [200, site.file]
    if (site.slow) await new Promise((r) => setTimeout(r, site.slow))
    response.writeHead(status, { 'content-length': Buffer.byteLength(body) }).end(body)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  releases = `http://127.0.0.1:${server.address().port}/releases/`
})
after(() => {
  server.closeAllConnections()
  server.close()
  fs.rmSync(root, { recursive: true })
})

beforeEach(() => {
  delete process.env.KRAVN_AUTO_UPDATE
  asked = []
  publish('0.2.0', good)
})
function publish(version, signature, more = {}) {
  const url = `${releases}download/v${version}/kravn-code-${PLATFORM}.vsix`
  site = { file: PACKAGE, manifest: { version, notes: '', pub_date: '', platforms: { [PLATFORM]: { url, signature } } }, ...more }
}

// ---- El editor simulado

let count = 0
const newFolder = () => path.join(root, `storage-${count++}`)

function open(t, { version = '0.1.0', folder = newFolder(), state = new Map(), answers = {}, autoUpdate = true, mode = 1, source, manual = false, ...options } = {}) {
  const w = { folder, state, shown: [], ran: [], opened: [], installed: [], progress: [], bar: undefined, commands: {} }
  const message = (kind) => async (text, ...buttons) => {
    w.shown.push({ kind, text, buttons })
    return answers[text] ?? buttons.find((b) => b === answers.any)
  }
  const vscode = {
    ExtensionMode: { Production: 1, Development: 2, Test: 3 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    ProgressLocation: { Notification: 15 },
    Uri: { file: (fsPath) => ({ fsPath }), parse: (text) => text },
    env: { openExternal: (url) => w.opened.push(url) },
    workspace: { getConfiguration: () => ({ get: () => autoUpdate }) },
    window: {
      showInformationMessage: message('info'),
      showWarningMessage: message('warning'),
      showErrorMessage: message('error'),
      createStatusBarItem: () => (w.bar = { show: () => (w.bar.visible = true), dispose() {} }),
      withProgress: (_, task) => task({ report: (step) => w.progress.push(step) }),
    },
    commands: {
      registerCommand: (id, run) => ((w.commands[id] = run), { dispose() {} }),
      executeCommand: async (id, uri) => {
        w.ran.push(id)
        if (id !== 'workbench.extensions.installExtension') return
        if (options.broken) throw new Error('el editor no pudo')
        w.installed.push(createHash('sha256').update(fs.readFileSync(uri.fsPath)).digest('hex'))
      },
    },
  }
  const extensions = newFolder()
  const name = `kravn.kravn-code-${version}`
  fs.mkdirSync(extensions)
  if (source) fs.writeFileSync(path.join(extensions, 'extensions.json'), JSON.stringify([{ relativeLocation: 'otra', metadata: {} }, { relativeLocation: name, metadata: { source } }]))
  const context = {
    extensionPath: path.join(extensions, name),
    extension: { packageJSON: { version } },
    extensionMode: mode,
    globalStorageUri: { fsPath: folder },
    globalState: { get: (k, d) => state.get(k) ?? d, update: async (k, v) => void state.set(k, v) },
    subscriptions: [],
  }
  update.start(context, { vscode, say, releases, key: mine.public, first: manual ? 1e8 : 0, every: 1e8, ...options })
  w.search = () => w.commands['kravn-code.update']()
  w.texts = () => w.shown.map((s) => s.text)
  w.close = () => context.subscriptions.forEach((s) => s.dispose())
  t.after(w.close)
  return w
}
const files = (w) => fs.readdirSync(w.folder).filter((f) => f.endsWith('.vsix') || f.endsWith('.lock'))
const READY = 'La versión 0.2.0 de Kravn está lista. Recargá la ventana para usarla.'
const LATEST = 'Ya tenés la última versión.'
const UNKNOWN = 'No se pudo buscar actualizaciones. Probá más tarde.'
const FAILED = 'No se pudo instalar la versión 0.2.0 de Kravn. Probá más tarde.'
const NEW = 'Hay una versión nueva de Kravn: 0.2.0.'
const PACKAGE_HASH = createHash('sha256').update(PACKAGE).digest('hex')
/** La búsqueda de fondo terminó: soltó el candado. */
const finished = async (w, requests) => {
  await until(() => asked.length >= requests && !files(w).length)
  await settle()
}

test('BLAKE2b da lo mismo que OpenSSL', { skip: !!process.versions.electron && 'este crypto no lo trae' }, () => {
  for (const size of [0, 1, 127, 128, 129, 255, 256, 257, 100_001]) {
    const data = randomBytes(size)
    const cut = Math.floor(size / 3)
    assert.deepEqual(blake2b().update(data.subarray(0, cut)).update(data.subarray(cut)).digest(), createHash('blake2b512').update(data).digest())
  }
})

test('compara versiones, con prelanzamientos', () => {
  const order = ['0.9.9', '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0', '1.0.1', '1.2.0', '1.10.0']
  order.forEach((a, i) => order.forEach((b, j) => assert.equal(update.newer(a, b), i > j, `${a} y ${b}`)))
  assert.equal(update.newer('1.0.0+b', '1.0.0+a'), false)
  assert.equal(update.newer('../../x', '0.1.0'), false)
})

test('una versión nueva se baja, se verifica, se instala y ofrece recargar una vez', async (t) => {
  const w = open(t)
  await until(() => w.shown.length)
  await settle()
  assert.deepEqual(w.installed, [PACKAGE_HASH])
  assert.deepEqual(w.shown, [{ kind: 'info', text: READY, buttons: ['Recargar ventana'] }])
  assert.equal(w.bar.text, '$(sync) Recargar para actualizar')
  assert.equal(w.bar.command, 'workbench.action.reloadWindow')
  assert.ok(w.bar.visible)
  assert.ok(!w.ran.includes('workbench.action.reloadWindow'), 'nunca recarga sola')
  assert.deepEqual(files(w), [])
})

test('recarga solo si se toca el botón', async (t) => {
  const w = open(t, { answers: { any: 'Recargar ventana' } })
  await until(() => w.ran.includes('workbench.action.reloadWindow'))
})

const rejected = {
  'archivo alterado': () => publish('0.2.0', good, { file: Buffer.concat([PACKAGE.subarray(1), Buffer.from('x')]) }),
  'firma de otra clave': () => publish('0.2.0', sign(other, '0.2.0')),
  'comentario alterado': () => publish('0.2.0', edit(sign(mine, '0.1.9'), (s) => s.replace('version:0.1.9', 'version:0.2.0'))),
  'versión distinta a la firmada': () => publish('0.2.0', sign(mine, '0.1.9')),
  'firma ilegible': () => publish('0.2.0', 'bm8='),
  'dirección de otro sitio': () => {
    publish('0.2.0', good)
    site.manifest.platforms[PLATFORM].url = 'https://example.com/kravn-code.vsix'
  },
  'dirección que se sale con «..»': () => {
    publish('0.2.0', good)
    site.manifest.platforms[PLATFORM].url = `${releases}../other/kravn-code.vsix`
  },
}
for (const [name, prepare] of Object.entries(rejected)) {
  test(`${name}: no instala y borra`, async (t) => {
    prepare()
    const quiet = open(t)
    await finished(quiet, name.startsWith('dirección') ? 1 : 2)
    assert.deepEqual(quiet.shown, [])
    const w = open(t, { manual: true })
    await w.search()
    assert.deepEqual(w.texts(), [FAILED])
    for (const each of [quiet, w]) {
      assert.deepEqual(each.installed, [])
      assert.deepEqual(files(each), [])
      assert.ok(!fs.existsSync(path.join(each.folder, 'ready.json')))
    }
    if (name.startsWith('dirección')) assert.deepEqual(new Set(asked), new Set(['/releases/latest/download/latest.json']))
  })
}

test('igual o anterior: nada, y a mano dice que está al día', async (t) => {
  for (const version of ['0.2.0', '0.3.0']) {
    asked = []
    const quiet = open(t, { version })
    await finished(quiet, 1)
    assert.deepEqual(quiet.shown, [])
    const w = open(t, { version, manual: true })
    await w.search()
    assert.deepEqual(w.texts(), [LATEST])
    assert.equal(asked.length, 2)
  }
})

const absent = {
  404: () => (site.status = 404),
  500: () => (site.status = 500),
  'respuesta que no es JSON': () => (site.raw = '<html>'),
}
for (const [name, prepare] of Object.entries(absent)) {
  test(`${name}: callado de fondo, y a mano dice que no pudo`, async (t) => {
    prepare()
    const quiet = open(t)
    await finished(quiet, 1)
    assert.deepEqual(quiet.shown, [])
    const w = open(t, { manual: true })
    await w.search()
    assert.deepEqual(w.texts(), [UNKNOWN])
  })
}

test('de todas las plataformas, baja la de esta computadora', async (t) => {
  const all = ['darwin-arm64', 'darwin-x64', 'linux-x64', 'linux-arm64', 'win32-x64', 'win32-arm64']
  const { platforms } = site.manifest
  site.manifest.platforms = Object.fromEntries([...all.map((p) => [p, { url: `${releases}download/v0.2.0/kravn-code-${p}.vsix`, signature: 'bm8=' }]), [PLATFORM, platforms[PLATFORM]]])
  const w = open(t, { manual: true })
  await w.search()
  assert.deepEqual(w.texts(), [READY])
  assert.deepEqual(asked.filter((u) => u.endsWith('.vsix')), [`/releases/download/v0.2.0/kravn-code-${PLATFORM}.vsix`])
})

test('una versión que no salió para esta computadora: no avisa, y a mano dice que está al día', async (t) => {
  site.manifest.platforms = { 'plan9-mips': site.manifest.platforms[PLATFORM] }
  const quiet = open(t)
  await finished(quiet, 1)
  assert.deepEqual(quiet.shown, [])
  const w = open(t, { manual: true })
  await w.search()
  assert.deepEqual(w.texts(), [LATEST])
  assert.ok(!asked.some((u) => u.endsWith('.vsix')))
})

test('un servidor que no responde se corta', async (t) => {
  site.slow = 400
  const w = open(t, { manual: true, idle: 50 })
  await w.search()
  assert.deepEqual(w.texts(), [UNKNOWN])
})

test('un archivo demasiado grande se descarta', async (t) => {
  const w = open(t, { manual: true, largest: 1000 })
  await w.search()
  assert.deepEqual(w.texts(), [FAILED])
  assert.deepEqual(files(w), [])
})

test('si el editor no la puede instalar, no queda como lista', async (t) => {
  const w = open(t, { manual: true, broken: true })
  await w.search()
  assert.deepEqual(w.texts(), [FAILED])
  assert.equal(w.bar, undefined)
})

test('dos ventanas a la vez: una consulta, una descarga y las dos ofrecen recargar', async (t) => {
  site.slow = 50
  const folder = newFolder()
  // Cada una con su estado: el peor caso, cuando el editor todavía no lo compartió.
  const both = [open(t, { folder }), open(t, { folder })]
  await until(() => both.every((w) => w.shown.length))
  await settle()
  assert.equal(asked.length, 2, asked.join())
  assert.equal(both.flatMap((w) => w.installed).length, 1)
  for (const w of both) assert.deepEqual(w.texts(), [READY])
})

test('a mano mientras otra ventana la baja: espera y contesta', async (t) => {
  site.slow = 80
  const folder = newFolder()
  const first = open(t, { folder })
  await until(() => asked.length)
  const w = open(t, { folder, manual: true })
  await w.search()
  await settle()
  assert.deepEqual(w.texts(), [READY])
  assert.deepEqual(first.texts(), [READY])
  assert.equal(asked.filter((u) => u.endsWith('.vsix')).length, 1)
})

test('no vuelve a buscar antes de tiempo', async (t) => {
  const state = new Map([['update.lastCheck', Date.now() - 1000]])
  const w = open(t, { state })
  await settle()
  assert.deepEqual(asked, [])
  // Un reloj adelantado no la frena para siempre.
  state.set('update.lastCheck', Date.now() + 1e9)
  open(t, { state, folder: w.folder })
  await until(() => asked.length)
})

test('el candado de un proceso muerto no estorba, y el de uno vivo sí', async (t) => {
  const locked = (text) => {
    const folder = newFolder()
    fs.mkdirSync(folder)
    fs.writeFileSync(path.join(folder, 'update.lock'), text)
    return open(t, { folder })
  }
  const dead = Number(execFileSync(process.execPath, ['-e', 'console.log(process.pid)'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }))
  locked(`${process.pid} 1`)
  await settle()
  assert.deepEqual(asked, [])
  const w = locked(`${dead} 1`)
  await until(() => w.shown.length)
  assert.deepEqual(w.texts(), [READY])
})

for (const value of ['0', 'False', 'OFF', 'no', 'autoUpdate']) {
  test(`apagado (${value}): avisa y no baja nada hasta que se acepta`, async (t) => {
    if (value !== 'autoUpdate') process.env.KRAVN_AUTO_UPDATE = value
    const autoUpdate = value !== 'autoUpdate'
    const w = open(t, { autoUpdate })
    await until(() => w.shown.length)
    await settle()
    assert.deepEqual(w.shown, [{ kind: 'info', text: NEW, buttons: ['Actualizar Kravn', 'Más tarde'] }])
    assert.deepEqual(w.installed, [])
    assert.equal(asked.length, 1)
    const yes = open(t, { manual: true, autoUpdate, answers: { any: 'Actualizar Kravn' } })
    await yes.search()
    assert.deepEqual(yes.texts(), [NEW, READY])
    assert.deepEqual(yes.installed, [PACKAGE_HASH])
  })
}

test('otro valor de la variable la deja encendida', async (t) => {
  process.env.KRAVN_AUTO_UPDATE = '1'
  const w = open(t)
  await until(() => w.installed.length)
})

test('la que se instaló desde la tienda la actualiza la tienda, pero a mano busca', async (t) => {
  const w = open(t, { source: 'gallery' })
  await settle()
  assert.deepEqual(asked, [])
  await w.search()
  assert.equal(w.installed.length, 1)
})

test('la que se instaló desde un archivo se actualiza sola', async (t) => {
  const w = open(t, { source: 'vsix' })
  await until(() => w.installed.length)
})

test('en desarrollo no busca sola, pero a mano sí', async (t) => {
  const w = open(t, { mode: 2 })
  await settle()
  assert.deepEqual(asked, [])
  await w.search()
  assert.deepEqual(w.texts(), [NEW])
})

test('a mano: muestra el avance, y repite que está lista si se vuelve a preguntar', async (t) => {
  const w = open(t, { manual: true })
  await w.search()
  assert.deepEqual(w.texts(), [READY])
  assert.equal(w.progress[0].message, 'Descargando Kravn 0.2.0…')
  assert.ok(Math.abs(w.progress.reduce((sum, p) => sum + p.increment, 0) - 100) < 0.01)
  await w.search()
  assert.deepEqual(w.texts(), [READY, READY])
  assert.equal(w.installed.length, 1)
  // Sin red, la que ya está instalada sigue lista.
  site.status = 500
  await w.search()
  assert.equal(w.texts().at(-1), READY)
})

test('una más nueva reemplaza a la que esperaba', async (t) => {
  const w = open(t, { manual: true })
  await w.search()
  publish('0.2.1', sign(mine, '0.2.1'))
  await w.search()
  assert.deepEqual(w.texts(), [READY, READY.replace('0.2.0', '0.2.1')])
})

test('al recargar no queda nada pendiente', async (t) => {
  const w = open(t, { manual: true })
  await w.search()
  // La ventana nueva arranca después de instalar; si siguiera en la vieja, no promete lo que no pasó.
  for (const version of ['0.1.0', '0.2.0']) {
    const next = open(t, { version, folder: w.folder, manual: true, started: Date.now() + 1 })
    fs.utimesSync(path.join(w.folder, 'ready.json'), new Date(), new Date())
    await settle()
    assert.deepEqual([next.shown, next.bar], [[], undefined])
  }
})

test('después de actualizarse avisa una sola ventana, y en una instalación nueva ninguna', async (t) => {
  const folder = newFolder()
  const fresh = open(t, { folder, manual: true })
  await settle()
  assert.deepEqual(fresh.shown, [])
  const answers = { any: 'Ver novedades' }
  const states = [new Map(fresh.state), new Map(fresh.state)]
  const both = states.map((state) => open(t, { version: '0.2.0', folder, state, manual: true, answers }))
  await settle()
  assert.deepEqual(both.flatMap((w) => w.shown), [{ kind: 'info', text: 'Kravn se actualizó a la versión 0.2.0.', buttons: ['Ver novedades'] }])
  assert.deepEqual(both.flatMap((w) => w.opened), ['https://github.com/kravn-ai/kravn-code/releases/tag/v0.2.0'])
  const again = open(t, { version: '0.2.0', folder, state: states[0], manual: true })
  await settle()
  assert.deepEqual(again.shown, [])
})
