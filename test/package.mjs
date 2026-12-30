// Prueba un paquete terminado, sin el editor: node test/package.mjs dist/kravn-code-linux-x64.vsix
//
// Lo abre en una carpeta temporal, con espacio y acento, y prende el núcleo igual que main.js. No toca los datos del
// usuario ni usa sus cuentas: el modelo es simulado y la carpeta personal, una vacía.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { ANSWER, MODEL, WINDOWS, fakeOllama, unzip, until, world } from './world.mjs'

const require = createRequire(import.meta.url)
const [file, inside] = process.argv.slice(2)
if (!file) {
  console.error('Uso: node test/package.mjs paquete.vsix')
  process.exit(2)
}
/** Una pantalla conectada al núcleo. */
class Screen {
  constructor(child) {
    this.child = child
    this.events = []
    createInterface({ input: child.stdout }).on('line', (line) => this.events.push(JSON.parse(line)))
    child.on('error', (e) => (this.failure = e))
    child.stdin.on('error', () => {})
  }

  say(message) {
    this.child.stdin.write(JSON.stringify(message) + '\n')
  }

  /** El primer mensaje de ese tipo desde el anterior que se esperó. */
  async sees(type, fits = () => true) {
    let found
    await until(`que llegue ${type}. Llegó: ${this.events.map((e) => e.type)}`, () => {
      if (this.failure) throw this.failure
      const wrong = this.events.find((e) => e.type === 'error')
      assert.ok(!wrong, wrong?.message)
      found = this.events.findIndex((e) => e.type === type && fits(e))
      return found >= 0
    })
    return this.events.splice(0, found + 1)
  }

  async close() {
    this.child.stdin.end()
    await until('que se cierre el núcleo', () => this.child.exitCode !== null || this.child.signalCode !== null, 20)
  }
}

const said = (events) => events.filter((e) => e.type === 'text').map((e) => e.delta).join('').trim()

async function main() {
  const ollama = await fakeOllama()
  const w = world(ollama.url)
  const extension = path.join(w.root, 'extensión', 'extension')
  const ok = (what) => console.log(`ok ${what}`)
  const send = (screen, chat, text) =>
    screen.say({ type: 'send', chat, provider: 'ollama', model: MODEL, mode: 'ask', effort: null, ultracode: false, cwd: w.project, text, attachments: [], command: null })
  const saved = async (screen, chat) => {
    screen.say({ type: 'open_chat', cwd: w.project, chat })
    const history = (await screen.sees('history', (e) => e.chat === chat)).at(-1)
    return { ...history, asked: history.entries.filter((e) => e.kind === 'user').map((e) => e.text), text: said(history.entries.map((e) => e.event ?? {})) }
  }
  let good = false
  try {
    unzip(path.resolve(file), path.dirname(extension))
    const { start } = require(path.join(extension, 'core.js'))
    const open = () => new Screen(start(extension, w.env))
    if (!WINDOWS) for (const f of ['bin/kravn-core', 'bin/engine/bin/codex-app-server', 'bin/engine/codex-path/rg']) fs.accessSync(path.join(extension, f), fs.constants.X_OK)

    let screen = open()
    await screen.sees('connected')
    assert.ok(w.running().some((p) => / agent\s*$/.test(p.command)), 'el agente es otro proceso')
    ok('se conecta')

    screen.say({ type: 'list_models', cwd: w.project })
    const { status } = (await screen.sees('provider', (e) => e.status.provider === 'ollama')).at(-1)
    assert.ok(status.available, status.reason)
    assert.deepEqual(status.models.map((m) => [m.id, m.tools]), [[MODEL, true]])
    ok('lista el modelo local')

    send(screen, 'uno', 'hola ñandú')
    const answer = await screen.sees('done', (e) => e.chat === 'uno')
    assert.equal(said(answer), ANSWER)
    assert.ok(answer.filter((e) => e.type === 'text').length > 1, 'llega por partes')
    assert.equal(answer.find((e) => e.type === 'ended').outcome, 'completed')
    // Es lo que pide el motor que viene en el paquete.
    assert.ok(ollama.asked.some((a) => a.url === '/v1/responses' && a.text.includes('hola ñandú')))
    ok('el motor del paquete contesta')
    await screen.close()

    screen = open()
    await screen.sees('connected')
    screen.say({ type: 'list_chats', cwd: w.project })
    const { chats } = (await screen.sees('chats')).at(-1)
    assert.deepEqual(chats.map((c) => c.id), ['uno'])
    const first = await saved(screen, 'uno')
    assert.deepEqual([first.asked, first.text], [['hola ñandú'], ANSWER])
    ok('al volver está en el historial')
    await screen.close()

    const editor = new Screen(spawn(process.execPath, [fileURLToPath(import.meta.url), '--editor', extension], { env: w.env, stdio: ['pipe', 'pipe', 'inherit'] }))
    await editor.sees('connected')
    send(editor, 'dos', 'contestá lento')
    await editor.sees('text')
    assert.deepEqual(w.consoles(), [], 'ninguna ventana de consola a la vista')
    editor.child.kill('SIGKILL')
    await until('que se cierre', () => editor.child.exitCode !== null || editor.child.signalCode !== null, 10)
    screen = open()
    await screen.sees('connected')
    const second = await until('que termine lo que estaba en curso', async () => {
      const chat = await saved(screen, 'dos')
      return !chat.running && chat
    })
    assert.equal(second.text, ANSWER)
    ok('con el editor cortado, el agente termina la respuesta')

    screen.say({ type: 'quit' })
    await screen.close()
    await until('que no quede nada en marcha', () => !w.running().length, 20)
    ok('se apaga entero')
    good = true
  } finally {
    ollama.close()
    const left = await w.end()
    if (!good && left.length) console.error('Quedó en marcha:', left)
  }
}

// Hace de editor en otro proceso, para poder cortarlo.
if (file === '--editor') {
  const core = require(path.join(inside, 'core.js')).start(inside, process.env)
  process.stdin.pipe(core.stdin)
  core.stdout.pipe(process.stdout)
} else await main()
