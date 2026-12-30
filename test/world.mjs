// Lo que comparten package.mjs y editor.mjs: una carpeta personal vacía, un Ollama simulado y el .vsix abierto.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { inflateRawSync } from 'node:zlib'

export const WINDOWS = process.platform === 'win32'
export const MODEL = 'kravn-prueba:latest'
export const pause = (ms) => new Promise((r) => setTimeout(r, ms))

/** Espera a que `ready` devuelva algo. */
export async function until(what, ready, seconds = 60) {
  const end = Date.now() + seconds * 1000
  for (;;) {
    const value = await ready()
    if (value) return value
    assert.ok(Date.now() < end, `no pasó en ${seconds} segundos: ${what}`)
    await pause(100)
  }
}

/** Carpeta temporal con espacio y acento, y un entorno que solo lleva a ella. */
export function world(ollama) {
  // En Mac, la ruta de un socket no puede pasar de 104 letras, y la carpeta temporal del usuario ya usa la mitad.
  const root = fs.mkdtempSync(path.join(fs.realpathSync.native(WINDOWS ? tmpdir() : '/tmp'), 'k ó-'))
  const home = path.join(root, 'h')
  const project = path.join(root, 'mi proyecto')
  const [local, roaming] = ['Local', 'Roaming'].map((d) => path.join(home, 'AppData', d))
  for (const d of [local, roaming, project]) fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(project, 'nota.txt'), 'hola\n')

  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(KRAVN|CLAUDE|ANTHROPIC|CODEX|OPENAI|OLLAMA|XDG|VSCODE|ELECTRON|NODE)_|^PATH$/i.test(k)))
  // Con la carpeta vacía, los programas de verdad no tienen sesión: mejor que no los encuentre.
  const real = (dir) => ['claude', 'codex'].some((n) => ['', '.exe', '.cmd'].some((e) => fs.existsSync(path.join(dir, n + e))))
  const name = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH')
  env[name] = process.env[name].split(path.delimiter).filter((d) => d && !real(d)).join(path.delimiter)
  Object.assign(env, { HOME: home, USERPROFILE: home, LOCALAPPDATA: local, APPDATA: roaming, KRAVN_OLLAMA_URL: ollama, CODEX_OSS_BASE_URL: `${ollama}/v1` })
  for (const d of ['CONFIG', 'DATA', 'STATE', 'CACHE']) env[`XDG_${d}_HOME`] = path.join(home, `.${d.toLowerCase()}`)

  const mark = path.basename(root).slice(-6)
  const windows = () => processes().filter((p) => p.window && (/WindowsTerminal|OpenConsole|conhost/i.test(p.command) || (p.command.includes(mark) && /kravn-core|codex-/.test(p.command))))
  // La máquina puede tener una consola abierta desde antes: cuentan solo las que aparecen durante la prueba.
  const before = new Set(WINDOWS ? windows().map((p) => p.pid) : [])
  if (before.size) console.log(`  consolas abiertas desde antes: ${[...before].join(', ')}`)
  return {
    root, project, env,
    running: () => processes().filter((p) => p.command.includes(mark) && p.pid !== process.pid),
    /** Las ventanas de consola que abrió un programa de Kravn: no tiene que haber ninguna. */
    consoles: () => windows().filter((p) => !before.has(p.pid)),
    /** Borra todo. Si quedó algo andando es una falla, y se cierra solo lo que se abrió acá. */
    async end() {
      const left = this.running()
      for (const p of left) try { process.kill(p.pid, 'SIGKILL') } catch { /* Ya terminó. */ }
      // Windows tarda un momento en soltar los archivos de un programa que se cerró.
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
      return left
    },
  }
}

/** Lo que está en marcha, con su línea de comando. En Windows, también si tiene una ventana a la vista. */
function processes() {
  if (!WINDOWS) {
    const lines = execFileSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n')
    return lines.map((l) => /^\s*(\d+) (.*)$/.exec(l)).filter(Boolean).map(([, pid, command]) => ({ pid: +pid, command }))
  }
  const ask = `
    $seen = @{}
    Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { $seen[[int]$_.Id] = $true }
    ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | ForEach-Object { @{ pid = $_.ProcessId; command = "$($_.ExecutablePath) $($_.CommandLine)"; window = [bool]$seen[[int]$_.ProcessId]; parent = $_.ParentProcessId; since = "$($_.CreationDate)" } })`
  return JSON.parse(execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ask], { encoding: 'utf8', maxBuffer: 1 << 26, windowsHide: true }))
}

/** Ollama con un modelo que usa herramientas. Contesta de a una palabra; si le piden «lento», con pausas. */
export async function fakeOllama() {
  const asked = []
  const server = createServer(async (request, response) => {
    let text = ''
    for await (const chunk of request) text += chunk
    asked.push({ url: request.url, text })
    const json = (value, status = 200) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    if (request.url === '/api/tags') return json({ models: [{ name: MODEL, model: MODEL, digest: 'd1', size: 1, details: { family: 'prueba', parameter_size: '30B' } }] })
    if (request.url === '/api/show') return json({ capabilities: ['completion', 'tools'], details: { parameter_size: '30B' }, model_info: {} })
    if (request.url === '/api/version') return json({ version: '0.99.0' })
    if (request.url !== '/v1/responses') return json({ error: 'no existe' }, 404)
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (type, value) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`)
    const item = (content) => ({ type: 'message', role: 'assistant', id: 'm1', content })
    send('response.created', { response: { id: 'r1' } })
    send('response.output_item.added', { output_index: 0, item: item([]) })
    for (const delta of ANSWER.split(/(?<= )/)) {
      send('response.output_text.delta', { item_id: 'm1', output_index: 0, content_index: 0, delta })
      await pause(text.includes('lento') ? 500 : 5)
    }
    send('response.output_item.done', { output_index: 0, item: item([{ type: 'output_text', text: ANSWER }]) })
    send('response.completed', { response: { id: 'r1', usage: { input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2 } } })
    response.end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${server.address().port}`, asked, close: () => (server.closeAllConnections(), server.close()) }
}
export const ANSWER = 'Hola desde el modelo simulado: ñandú, 日本 y fin.'

/** Abre un .vsix (es un zip) con los permisos que trae cada archivo, como hace el editor. */
export function unzip(file, to) {
  const zip = fs.readFileSync(file)
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06'))
  let at = zip.readUInt32LE(end + 16)
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const [method, packed, size, name, extra, comment] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20), zip.readUInt32LE(at + 24), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32)]
    const mode = zip.readUInt32LE(at + 38) >>> 16
    const from = zip.readUInt32LE(at + 42)
    const target = path.join(to, zip.toString('utf8', at + 46, at + 46 + name))
    assert.ok(target.startsWith(to + path.sep), target)
    at += 46 + name + extra + comment
    if (target.endsWith(path.sep)) continue
    const start = from + 30 + zip.readUInt16LE(from + 26) + zip.readUInt16LE(from + 28)
    const data = zip.subarray(start, start + packed)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, method ? inflateRawSync(data) : data, { mode: mode & 0o777 || 0o644 })
    assert.equal(fs.statSync(target).size, size, target)
  }
}
