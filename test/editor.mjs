// Prueba un paquete en Visual Studio Code: node test/editor.mjs paquete.vsix carpeta-de-VS-Code
//
// Abre una ventana aparte, con sus propios datos y extensiones: no toca las que ya están abiertas. La maneja por el
// puerto de depuración, como ../kravn-local/test/editor.py. En Linux sin pantalla, con `xvfb-run -a` adelante.
import assert from 'node:assert/strict'
import { execSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import { createServer } from 'node:net'
import path from 'node:path'
import { ANSWER, MODEL, WINDOWS, fakeOllama, until, world } from './world.mjs'

const [vsix, place] = process.argv.slice(2).map((p) => path.resolve(p))
if (!place) {
  console.error('Uso: node test/editor.mjs paquete.vsix carpeta-de-VS-Code')
  process.exit(2)
}
const [program, cli] = {
  darwin: ['Contents/MacOS/Code', 'Contents/Resources/app/bin/code'],
  linux: ['code', 'bin/code'],
  win32: ['Code.exe', 'bin/code.cmd'],
}[process.platform].map((f) => path.join(place, f))

const port = await new Promise((r) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address()
    s.close(() => r(port))
  })
})

/** Ejecuta algo en la ventana del editor (`page`) o en el chat, donde `c` es su documento. Nada si todavía no está. */
async function js(kind, code) {
  const all = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => [])
  const one = all.find((t) => (kind === 'page' ? t.type === 'page' : t.type === 'iframe' && /kravn/i.test(t.url)))
  if (!one) return
  const socket = new WebSocket(one.webSocketDebuggerUrl)
  try {
    return await new Promise((resolve, reject) => {
      setTimeout(resolve, 10_000).unref()
      socket.onerror = reject
      socket.onmessage = (m) => resolve(JSON.parse(m.data).result?.result?.value)
      // El chat está en un marco adentro de otro.
      const expression = `var c = document.querySelector('iframe')?.contentDocument ?? document; ${code}`
      socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }))
    })
  } catch {
    // Se cerró mientras cargaba.
  } finally {
    socket.close()
  }
}

const ollama = await fakeOllama()
const w = world(ollama.url)
const own = ['--user-data-dir', path.join(w.root, 'c'), '--extensions-dir', path.join(w.root, 'extensiones')]
if (process.platform === 'linux') own.push('--no-sandbox')
fs.mkdirSync(path.join(w.root, 'c/User'), { recursive: true })
fs.writeFileSync(path.join(w.root, 'c/User/settings.json'), JSON.stringify({ 'security.workspace.trust.enabled': false, 'workbench.startupEditor': 'none', 'kravn-code.language': 'es', 'telemetry.telemetryLevel': 'off', 'update.mode': 'none' }))
let editor
let good = false
try {
  // Con comillas y no como lista: en Windows es un archivo de comandos.
  execSync([cli, ...own, '--install-extension', vsix, '--force'].map((a) => `"${a}"`).join(' '), { env: w.env, stdio: 'pipe', timeout: 180_000 })
  console.log('ok se instala')

  editor = spawn(program, [...own, `--remote-debugging-port=${port}`, '--disable-gpu', '--use-mock-keychain', '--password-store=basic', '--skip-welcome', '--new-window', w.project], { env: w.env, stdio: 'ignore' })
  const button = `document.querySelector('.action-label[aria-label="Kravn Code"]')`
  await until('que se abra el editor', () => js('page', `!!${button}`), 120)
  await js('page', `for (const e of ['mousedown', 'mouseup', 'click']) ${button}.dispatchEvent(new MouseEvent(e, { bubbles: true }))`)
  const name = MODEL.split(':')[0]
  await until('que se vea el chat con el modelo local', () => js('chat', `!!c.querySelector('.composer textarea') && c.querySelector('.composer').innerText.includes('${name}')`), 120)
  assert.ok(w.running().some((p) => / agent\s*$/.test(p.command)), 'el agente es otro proceso')
  console.log('ok el panel se conecta y muestra el modelo')

  await js('chat', `var t = c.querySelector('textarea'); t.value = 'hola'; t.dispatchEvent(new Event('input', { bubbles: true })); setTimeout(() => c.querySelector('.send').click(), 200)`)
  await until('que conteste', () => js('chat', `c.body.innerText.includes(${JSON.stringify(ANSWER)})`))
  assert.deepEqual(w.consoles(), [], 'ninguna ventana de consola a la vista')
  console.log('ok contesta')
  good = true
} finally {
  if (!good) console.error('El chat dice:', await js('chat', 'c.body.innerText.slice(-800)'))
  editor?.kill()
  ollama.close()
  // El agente queda prendido a propósito cuando se cierra el editor: acá se cierra con todo lo demás.
  if (editor) await until('que se cierre el editor', () => editor.exitCode !== null || editor.signalCode !== null, WINDOWS ? 5 : 20).catch(() => {})
  await w.end()
}
