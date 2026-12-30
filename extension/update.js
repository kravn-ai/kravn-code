// Kravn se actualiza solo: busca la versión nueva, la baja, comprueba la firma y la instala. Recargar lo decide el usuario.
const { createPublicKey, verify: check } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Readable } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const blake2b = require('./blake2b')

const MINUTE = 60_000
const RELEASES = 'https://github.com/kravn-ai/kravn-code/releases/'
/** Lo que las pruebas cambian por parámetro. A propósito, nada de esto sale del entorno. */
const DEFAULTS = {
  releases: RELEASES,
  key: 'dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDkzN0JGRTg1NTMxNjZENEEKUldSS2JSWlRoZjU3azdtU1V5RzZ1eUszVHVCSU1oSWRhaVRobytNczJ2OGJYeVFwdDdKRm0rWUQK',
  first: 10_000,
  every: 360 * MINUTE,
  // Si pasa este tiempo sin recibir nada, se corta.
  idle: MINUTE,
  longest: 60 * MINUTE,
  // Según el sistema, pesa entre 140 y 190 MB.
  largest: 500 * 1024 * 1024,
  /** Cuándo arrancó este proceso: lo instalado antes de eso ya tendría que estar en uso. */
  started: Date.now() - process.uptime() * 1000,
}
/** Ningún candado vale más que esto, aunque otro programa haya heredado el número de proceso. */
const LOCK_LIFE = 90 * MINUTE
const LAST_CHECK = 'update.lastCheck'
const LAST_VERSION = 'update.version'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- Versiones

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/

/** Si `a` es más nueva que `b`. Un prelanzamiento va antes que su versión final. */
function newer(a, b) {
  const [x, y] = [SEMVER.exec(a), SEMVER.exec(b)]
  if (!x || !y) return false
  for (let i = 1; i < 4; i++) if (+x[i] !== +y[i]) return +x[i] > +y[i]
  if (!x[4] || !y[4]) return !x[4] && !!y[4]
  const [p, q] = [x[4].split('.'), y[4].split('.')]
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === q[i]) continue
    if (p[i] === undefined || q[i] === undefined) return q[i] === undefined
    const [n, m] = [/^\d+$/.test(p[i]), /^\d+$/.test(q[i])]
    if (n && m) return +p[i] > +q[i]
    return n === m ? p[i] > q[i] : m
  }
  return false
}

// ---- Firma (minisign)

const base64 = (text, length) => {
  const bytes = Buffer.from(text ?? '', 'base64')
  if (bytes.length !== length) throw new Error('la firma o la clave no tienen el formato esperado')
  return bytes
}

/** Lanza si `file` no es exactamente lo que se firmó con `key` para `version`. */
async function verify(file, signature, key, version) {
  const known = base64(Buffer.from(key, 'base64').toString().split('\n')[1], 42)
  const [, first, comment, last] = Buffer.from(signature, 'base64').toString().split('\n')
  const signed = base64(first, 74)
  const whole = base64(last, 64)
  const mark = 'trusted comment: '
  if (known.toString('latin1', 0, 2) !== 'Ed' || signed.toString('latin1', 0, 2) !== 'ED' || !comment.startsWith(mark)) throw new Error('la firma no es del tipo esperado')
  if (!known.subarray(2, 10).equals(signed.subarray(2, 10))) throw new Error('está firmado con otra clave')
  const publicKey = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), known.subarray(10)]), format: 'der', type: 'spki' })
  const hash = blake2b()
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  const sign = signed.subarray(10)
  if (!check(null, hash.digest(), publicKey, sign)) throw new Error('el archivo no es el que se firmó')
  const trusted = comment.slice(mark.length)
  if (!check(null, Buffer.concat([sign, Buffer.from(trusted)]), publicKey, whole)) throw new Error('el comentario de la firma está alterado')
  const versions = trusted.split('\t').filter((f) => f.startsWith('version:'))
  if (versions.length !== 1 || versions[0] !== `version:${version}`) throw new Error('la firma es de otra versión')
}

// ---- Red

/** Lo que responde `url`, por partes. `onTotal` recibe el tamaño, si el servidor lo dice. */
async function* receive(url, { largest, idle, longest, signal, onTotal }) {
  const silent = new AbortController()
  let timer
  const wait = () => {
    clearTimeout(timer)
    timer = setTimeout(() => silent.abort(new Error('el servidor dejó de responder')), idle)
  }
  try {
    wait()
    const answer = await fetch(url, { cache: 'no-store', signal: AbortSignal.any([signal, silent.signal, AbortSignal.timeout(longest)]) })
    if (!answer.ok) {
      await answer.body?.cancel()
      throw Object.assign(new Error(`el servidor respondió ${answer.status}`), { status: answer.status })
    }
    const total = Number(answer.headers.get('content-length'))
    if (total) onTotal?.(total)
    let got = 0
    for await (const chunk of answer.body) {
      wait()
      got += chunk.length
      if (Math.max(got, total) > largest) throw new Error('el archivo es demasiado grande')
      yield chunk
    }
  } finally {
    clearTimeout(timer)
  }
}

// ---- Candado entre ventanas

/** Quién lo tiene, si sigue vigente. */
function holder(file) {
  try {
    const text = fs.readFileSync(file, 'utf8')
    const age = Date.now() - fs.statSync(file).mtimeMs
    let alive = true
    try {
      // Vacío: recién creado, todavía sin escribir.
      if (text) process.kill(parseInt(text), 0)
    } catch (e) {
      alive = e.code === 'EPERM'
    }
    return { text, valid: alive && age < LOCK_LIFE }
  } catch {
    return undefined
  }
}

/** Toma el candado y devuelve cómo soltarlo, o nada si lo tiene otra ventana. */
function lock(file) {
  const mine = `${process.pid} ${Math.random()}`
  const old = holder(file)
  if (old?.valid) return undefined
  if (old) {
    // Se aparta y se mira qué se apartó: otra ventana pudo haberlo renovado recién.
    const aside = `${file}.${mine}`
    try {
      fs.renameSync(file, aside)
      if (fs.readFileSync(aside, 'utf8') !== old.text) fs.linkSync(aside, file)
    } catch {
      // Otra ventana se adelantó.
    }
    fs.rmSync(aside, { force: true })
  }
  try {
    fs.writeFileSync(file, mine, { flag: 'wx' })
  } catch (e) {
    if (e.code === 'EEXIST') return undefined
    throw e
  }
  return () => holder(file)?.text === mine && fs.rmSync(file, { force: true })
}

// ---- En el editor

/** Si se instaló desde la tienda del editor. A esa copia la actualiza la tienda. */
function fromStore(extension) {
  try {
    const all = JSON.parse(fs.readFileSync(path.join(extension, '..', 'extensions.json'), 'utf8'))
    return all.find((e) => e.relativeLocation === path.basename(extension))?.metadata?.source === 'gallery'
  } catch {
    return false
  }
}

/** Registra el comando y deja andando la búsqueda. `options` es solo para las pruebas. */
function start(context, { vscode, say, ...options }) {
  const { releases, key, first, every, idle, longest, largest, started } = { ...DEFAULTS, ...options }
  const current = context.extension.packageJSON.version
  const production = context.extensionMode === vscode.ExtensionMode.Production
  const folder = context.globalStorageUri.fsPath
  const inFolder = (name) => path.join(folder, name)
  const stop = new AbortController()
  const { window } = vscode
  const note = (e) => stop.signal.aborted || console.warn(`Kravn: no se pudo actualizar: ${e.message}`)

  /** La última versión de la que esta ventana ya avisó. */
  let offered
  let announced
  let button
  /** Búsquedas de esta ventana en curso: cada una avisa al terminar. */
  let busy = 0

  const automatic = () =>
    production &&
    !/^\s*(0|false|off|no)\s*$/i.test(process.env.KRAVN_AUTO_UPDATE ?? '') &&
    vscode.workspace.getConfiguration('extensions').get('autoUpdate') !== false

  /** La versión ya instalada, por esta ventana u otra, que espera la recarga. */
  function pending() {
    try {
      const { version, at } = JSON.parse(fs.readFileSync(inFolder('ready.json'), 'utf8'))
      return at >= started && newer(version, current) ? version : undefined
    } catch {
      return undefined
    }
  }

  async function show() {
    const version = pending()
    if (!version || stop.signal.aborted) return
    const text = say('La versión {} de Kravn está lista. Recargá la ventana para usarla.', version)
    if (!button) {
      button = window.createStatusBarItem('kravn-code.update', vscode.StatusBarAlignment.Right)
      context.subscriptions.push(button)
      button.name = 'Kravn Code'
      button.text = `$(sync) ${say('Recargar para actualizar')}`
      button.command = 'workbench.action.reloadWindow'
      button.show()
    }
    button.tooltip = text
    if (offered === version) return
    offered = version
    if ((await window.showInformationMessage(text, say('Recargar ventana'))) === say('Recargar ventana')) vscode.commands.executeCommand('workbench.action.reloadWindow')
  }

  /** Lo publicado, o nada si todavía no hay nada. Sin `url` si no salió para esta computadora. */
  async function latest() {
    let text = ''
    try {
      const decoder = new TextDecoder()
      for await (const chunk of receive(`${releases}latest/download/latest.json`, { largest: 1024 * 1024, idle: Math.min(idle, 15_000), longest: 30_000, signal: stop.signal })) text += decoder.decode(chunk, { stream: true })
    } catch (e) {
      if (e.status === 404) return undefined
      throw e
    }
    const { version, platforms } = JSON.parse(text)
    if (!SEMVER.test(version)) throw new Error('la versión publicada no se entiende')
    return { version, ...platforms?.[`${process.platform}-${process.arch}`] }
  }

  async function install({ version, url, signature }, report) {
    // Normalizada, para que «..» no la saque del sitio.
    const address = new URL(url).href
    if (!address.startsWith(releases)) throw new Error('la dirección no es de Kravn')
    if (typeof signature !== 'string') throw new Error('falta la firma')
    // Lo que haya quedado de una descarga cortada.
    for (const name of fs.readdirSync(folder)) if (name.endsWith('.vsix')) fs.rmSync(inFolder(name), { force: true })
    const file = inFolder(`kravn-code-${version}-${process.pid}.vsix`)
    try {
      let total
      const parts = receive(address, { largest, idle, longest, signal: stop.signal, onTotal: (n) => (total = n) })
      const counted = async function* () {
        for await (const chunk of parts) {
          report?.(version, total ? (chunk.length / total) * 100 : undefined)
          yield chunk
        }
      }
      await pipeline(Readable.from(counted()), fs.createWriteStream(file, { mode: 0o600 }))
      await verify(file, signature, key, version)
      stop.signal.throwIfAborted()
      await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(file))
      const ready = inFolder('ready.json')
      fs.writeFileSync(`${ready}.new`, JSON.stringify({ version, at: Date.now() }))
      fs.renameSync(`${ready}.new`, ready)
    } finally {
      fs.rmSync(file, { force: true })
    }
  }

  /** Una búsqueda. Con `manual` espera a la ventana que esté en eso; sin él, le deja el trabajo. */
  async function run({ manual, download, report }) {
    fs.mkdirSync(folder, { recursive: true })
    let unlock
    while (!(unlock = lock(inFolder('update.lock')))) {
      if (!manual) return {}
      await sleep(300)
      stop.signal.throwIfAborted()
    }
    try {
      // Un poco menos del período, para que el reloj de otra ventana no la saltee.
      const since = Date.now() - context.globalState.get(LAST_CHECK, 0)
      if (!manual && since >= 0 && since < every * 0.97) return {}
      const found = await latest()
      await context.globalState.update(LAST_CHECK, Date.now())
      if (!found) return { missing: true }
      if (!newer(found.version, pending() ?? current)) return {}
      // Salió para otros sistemas: acá sigue siendo la última.
      if (!found.url) return {}
      if (!download) return { available: found.version }
      try {
        await install(found, report)
      } catch (e) {
        throw Object.assign(new Error(e.message, { cause: e }), { version: found.version })
      }
      return {}
    } finally {
      unlock()
    }
  }

  async function offer(version) {
    const now = say('Actualizar Kravn')
    if ((await window.showInformationMessage(say('Hay una versión nueva de Kravn: {}.', version), now, say('Más tarde'))) === now) await search(true)
  }

  /** La búsqueda de fondo: si falla, no muestra nada. */
  async function look() {
    if (fromStore(context.extensionPath)) return
    busy++
    const result = await run({ download: automatic() }).catch(note)
    busy--
    show()
    if (!result?.available || announced === result.available) return
    announced = result.available
    offer(result.available)
  }

  /** La que pide el usuario: siempre contesta. `accepted`: ya dijo que quiere actualizar. */
  async function search(accepted = false) {
    const before = offered
    let failure
    busy++
    const result = await window
      .withProgress({ location: vscode.ProgressLocation.Notification, title: say('Buscando actualizaciones…') }, (progress) =>
        run({
          manual: true,
          download: accepted || automatic(),
          report: (version, increment) => progress.report({ message: say('Descargando {}…', `Kravn ${version}`), increment }),
        }),
      )
      .catch((e) => note((failure = e)))
    busy--
    if (stop.signal.aborted) return
    if (failure?.version) return window.showErrorMessage(say('No se pudo instalar la versión {} de Kravn. Probá más tarde.', failure.version))
    if (result?.available) return offer(result.available)
    if (pending()) {
      // Se repite aunque ya se haya avisado, salvo que el aviso haya salido recién.
      if (offered === before) offered = undefined
      return show()
    }
    if (failure || result.missing) return window.showWarningMessage(say('No se pudo buscar actualizaciones. Probá más tarde.'))
    window.showInformationMessage(say('Ya tenés la última versión.'))
  }

  /** Después de actualizarse, avisa una sola ventana. En una instalación nueva, ninguna. */
  async function welcome() {
    const before = context.globalState.get(LAST_VERSION)
    if (before === current) return
    await context.globalState.update(LAST_VERSION, current)
    if (!before || !newer(current, before)) return
    try {
      fs.mkdirSync(folder, { recursive: true })
      const told = `told-${current}`
      fs.writeFileSync(inFolder(told), '', { flag: 'wx' })
      for (const name of fs.readdirSync(folder)) if (name.startsWith('told-') && name !== told) fs.rmSync(inFolder(name), { force: true })
    } catch {
      return
    }
    const news = say('Ver novedades')
    if ((await window.showInformationMessage(say('Kravn se actualizó a la versión {}.', current), news)) === news) vscode.env.openExternal(vscode.Uri.parse(`${RELEASES}tag/v${current}`))
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('kravn-code.update', () => search()),
    { dispose: () => stop.abort() },
  )
  // Desde el código del proyecto no se busca sola ni se da por usada la versión.
  if (!production) return
  welcome().catch(note)
  const timers = [setTimeout(look, first), setInterval(look, every)]
  context.subscriptions.push({ dispose: () => timers.forEach(clearTimeout) })
  try {
    // Así se entera de lo que instaló otra ventana.
    fs.mkdirSync(folder, { recursive: true })
    const watcher = fs.watch(folder, (_, name) => (!name || name === 'ready.json') && !busy && show())
    watcher.on('error', () => watcher.close())
    context.subscriptions.push({ dispose: () => watcher.close() })
  } catch (e) {
    note(e)
  }
}

module.exports = { start, verify, newer, key: DEFAULTS.key }
