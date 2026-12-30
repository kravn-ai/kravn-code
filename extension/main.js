// Arranque de Kravn Code. Inicia el núcleo en Rust y reenvía mensajes; no decide nada.
const vscode = require('vscode')
const path = require('node:path')
const { existsSync } = require('node:fs')
const { spawn } = require('node:child_process')
const { createInterface } = require('node:readline')
const editor = require('./editor')
const update = require('./update')
const { say, language, catalog } = require('./i18n')

const NAME = 'Kravn Code'
const PREFERENCES = 'preferencias'

/** Ventanas abiertas: la barra lateral y las pestañas. Cada una tiene su propio núcleo y sus conversaciones. */
const windows = new Set()
/** La última que se usó: ahí va lo que se pide desde el código. */
let last
/** Conversaciones de las pestañas cerradas, para reabrirlas. */
const closed = []

const ASIDE = 'aside-'

const setting = (name) => vscode.workspace.getConfiguration('kravn-code').get(name)

const error = (message, chat = null) => JSON.stringify({ type: 'error', chat, message })

// Al pasar el foco a una pestaña de Kravn ya no hay editor activo: se recuerda el último mientras siga abierto.
let lastEditor

function currentEditor() {
  const active = vscode.window.activeTextEditor
  if (active?.document.uri.scheme === 'file') lastEditor = active
  const uri = lastEditor?.document.uri.toString()
  const open = vscode.window.tabGroups.all.some((g) => g.tabs.some((t) => t.input?.uri?.toString() === uri))
  return open ? lastEditor : undefined
}

function projectFolder() {
  const uri = currentEditor()?.document.uri
  return (uri && vscode.workspace.getWorkspaceFolder(uri)) ?? vscode.workspace.workspaceFolders?.[0]
}

// Archivo abierto y líneas seleccionadas, para ofrecerlos como contexto.
function editorEvent() {
  const editor = currentEditor()
  const s = editor?.selection
  const lines = s && !s.isEmpty ? { from: s.start.line + 1, to: s.end.line + 1 } : { from: null, to: null }
  return JSON.stringify({ type: 'editor', path: editor?.document.uri.fsPath ?? null, ...lines })
}

/** Entorno de Python que eligió el usuario para el proyecto. */
let python

async function findPython() {
  const before = python
  python = undefined
  const root = vscode.workspace.workspaceFolders?.[0]?.uri
  const extension = vscode.extensions.getExtension('ms-python.python')
  let file
  if (extension) {
    const api = await extension.activate().catch(() => undefined)
    file = api?.environments?.getActiveEnvironmentPath(root)?.path
    if (api && !findPython.watching) findPython.watching = api.environments.onDidChangeActiveEnvironmentPath(findPython)
  }
  const folders = [file && path.dirname(path.dirname(file)), file, ...(root ? ['.venv', 'venv'].map((d) => path.join(root.fsPath, d)) : [])]
  python = folders.find((d) => d && existsSync(path.join(d, 'pyvenv.cfg')))
  if (python !== before) for (const w of windows) w.restart()
}

function environment() {
  const env = { ...process.env, KRAVN_ARCHIVE_DAYS: String(setting('archiveAfterDays')) }
  if (setting('suggestions')) env.KRAVN_SUGGESTIONS = '1'
  if (python && setting('usePythonEnvironment')) Object.assign(env, { VIRTUAL_ENV: python, PATH: `${path.join(python, 'bin')}:${env.PATH}` })
  return env
}

function html(webview, media, preferences) {
  const uri = (f) => webview.asWebviewUri(vscode.Uri.joinPath(media, f))
  const src = webview.cspSource
  const saved = JSON.stringify(preferences).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  return `<!DOCTYPE html><html lang="${language().tag}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${src} 'wasm-unsafe-eval'; style-src ${src}; img-src data:; connect-src ${src}">
<link rel="stylesheet" href="${uri('panel.css')}"></head>
<body data-preferences="${saved}"><script type="module" src="${uri('boot.js')}"></script></body></html>`
}

/** Lo que cambia si la conversación está trabajando. */
const STATE = new Set(['started', 'asked', 'permission', 'question', 'settled', 'done'])

/**
 * Conecta un webview con un núcleo propio. `host` es la vista lateral o la pestaña que lo contiene.
 * Solo la barra lateral recuerda su conversación en el proyecto: cada pestaña guarda la suya en su estado.
 */
function connect(context, host, setTitle, reopened) {
  const { webview } = host
  const chats = new Set()
  const busy = new Set()
  /** Permisos y preguntas sin responder: mientras haya uno, el trabajo está detenido. */
  const waiting = new Set()
  /** Si se espera que el usuario termine de iniciar sesión en el navegador: cortar la conexión lo cancelaría. */
  let signing = false
  /** Contenidos anteriores pedidos al núcleo para comparar. */
  const comparing = new Map()
  let core
  let current = reopened
  let title = ''
  let unread = false
  let gone = false
  // Lo que se manda antes de que el panel cargue espera acá.
  let early = []

  const toPanel = (line) => (early ? early.push(line) : gone || webview.postMessage(line))

  function showTitle() {
    if (gone) return
    if (setTitle) setTitle(title, unread, busy.size > 0 && !waiting.size)
    else host.badge = unread ? { value: 1, tooltip: say('Kravn tiene novedades') } : undefined
  }

  // Avisa solo de lo que el usuario no está viendo.
  async function notify(what) {
    const seen = !gone && host.visible
    if (seen && vscode.window.state.focused) return
    unread = true
    showTitle()
    if (seen || !setting('notifications')) return
    const name = title.trim().split('\n')[0].slice(0, 60)
    const chat = current
    if ((await vscode.window.showInformationMessage(`${what}${name ? `: ${name}` : ''}`, say('Ver'))) !== say('Ver')) return
    if (!gone) show()
    else if (chat) openWindow(context, chat)
  }

  function read() {
    if (gone || !host.visible || !vscode.window.state.focused) return
    last = self
    if (!unread) return
    unread = false
    showTitle()
  }

  function fromCore(child, line) {
    const type = /^\{"type":"(\w+)"/.exec(line)?.[1]
    if (type === 'diff') {
      const { id, ...file } = JSON.parse(line)
      comparing.get(id)?.(file)
      return comparing.delete(id)
    }
    if (type === 'connected') return
    if (type === 'sign_in') signing = JSON.parse(line).step.kind === 'waiting'
    // La sesión es del programa de cada empresa: vale para todas las ventanas.
    if (type === 'sign_in' && JSON.parse(line).step.kind === 'done') return windows.forEach((w) => w.toPanel(line))
    toPanel(line)
    // Una pregunta aparte se contesta en el momento: no hay nada que avisar.
    if (line.includes(`"chat":"${ASIDE}`)) return
    if (type === 'imported') return openWindow(context, JSON.parse(line).chat)
    if (type === 'started' || type === 'asked') busy.add(JSON.parse(line).chat)
    if (type === 'permission' || type === 'question') waiting.add(JSON.parse(line).id)
    if (type === 'settled') {
      waiting.delete(JSON.parse(line).id)
      editor.decided((p) => p.window === self && p.id === JSON.parse(line).id)
    }
    if (type === 'permission') notify(say('Kravn necesita tu permiso'))
    if (type === 'question') notify(say('Kravn te hizo una pregunta'))
    if (type === 'done') {
      busy.delete(JSON.parse(line).chat)
      waiting.clear()
      editor.decided((p) => p.window === self)
      notify(say('Kravn terminó'))
      if (gone && !busy.size) child.stdin.end()
    }
    if (STATE.has(type)) showTitle()
  }

  async function compare({ chat, files }) {
    const cwd = projectFolder()?.uri.fsPath ?? ''
    const all = files.map((f, i) => new Promise((resolve) => {
      const id = `${Date.now()}-${i}`
      comparing.set(id, resolve)
      toCore({ type: 'show_change', cwd, chat, id, ...f })
    }))
    if (all.length) editor.compare(await Promise.all(all))
    else vscode.window.showInformationMessage(say('Esta conversación todavía no cambió archivos.'))
  }

  function start() {
    const child = spawn(path.join(context.extensionPath, 'bin', 'kravn-core'), [], { stdio: ['pipe', 'pipe', 'ignore'], detached: true, env: environment() })
    createInterface({ input: child.stdout }).on('line', (line) => core === child && fromCore(child, line))
    child.stdin.on('error', () => {})
    const ended = (reason) => {
      if (core !== child) return
      core = undefined
      signing = false
      toPanel(error(say('El núcleo de Kravn se cerró{}. Volvé a enviar el mensaje para reiniciarlo.', reason)))
      for (const chat of chats) toPanel(JSON.stringify({ type: 'done', chat }))
      chats.clear()
      busy.clear()
      waiting.clear()
      showTitle()
    }
    child.on('error', (e) => ended(`: ${e.message}`))
    child.on('exit', () => ended(''))
    return child
  }

  function toCore(message) {
    if (message.type === 'cancel_sign_in') signing = false
    core ??= start()
    core.stdin.write(JSON.stringify(message) + '\n')
  }

  // La configuración nueva vale desde el próximo mensaje: la conversación se retoma sola.
  function restart() {
    if (!core || busy.size || signing) return
    const child = core
    core = undefined
    for (const chat of chats) child.stdin.write(JSON.stringify({ type: 'close', chat }) + '\n')
    chats.clear()
    child.stdin.end()
  }

  async function pickFiles() {
    const picked = await vscode.window.showOpenDialog({ canSelectMany: true, openLabel: 'Adjuntar', defaultUri: projectFolder()?.uri })
    if (picked) toPanel(JSON.stringify({ type: 'attach', paths: picked.map((u) => u.fsPath) }))
  }

  // El modelo lee del disco: sin guardar, trabajaría sobre una versión vieja.
  async function saveFiles(folder) {
    if (!setting('autosave')) return
    const mine = (d) => d.isDirty && d.uri.scheme === 'file' && vscode.workspace.getWorkspaceFolder(d.uri)?.uri.fsPath === folder
    await Promise.all(vscode.workspace.textDocuments.filter(mine).map((d) => d.save()))
  }

  async function onMessage(json) {
    const message = JSON.parse(json)
    if (message.type === 'pick_files') return pickFiles()
    if (message.type === 'restart') return restart()
    if (message.type === 'save') {
      if (message.key === 'chat') {
        current = message.value
        if (setTitle) return
      }
      const all = context.workspaceState.get(PREFERENCES, {})
      return context.workspaceState.update(PREFERENCES, { ...all, [message.key]: message.value })
    }
    if (message.type === 'title') {
      title = message.text
      return showTitle()
    }
    if (message.type === 'compare') return compare(message)
    if (message.type === 'preview') return editor.preview(message.files, { id: message.permission, window: self })
    if (message.type === 'decide') editor.decided((p) => p.window === self && p.id === message.permission)
    if (message.type === 'show_chat') {
      const open = [...windows].find((w) => w.current() === message.chat)
      return open ? open.show() : openWindow(context, message.chat)
    }
    if (message.type === 'open_chat' || message.type === 'delete_chat') {
      // Dos ventanas con la misma conversación la mezclarían: se muestra la que ya la tiene.
      const other = [...windows].find((w) => w !== self && w.current() === message.chat)
      if (other) return other.show()
    }
    if (['list_chats', 'open_chat', 'delete_chat', 'edit_chat', 'fork_chat', 'aside', 'list_outside', 'import', 'search_chats', 'merge', 'restore', 'ready', 'list_sessions'].includes(message.type)) {
      message.cwd = projectFolder()?.uri.fsPath ?? ''
    }
    if (message.type === 'list_models' || message.type === 'find_files') {
      message.cwd = projectFolder()?.uri.fsPath ?? ''
      if (message.type === 'list_models') {
        const waiting = early ?? []
        early = undefined
        ;[editorEvent(), ...waiting].forEach(toPanel)
      } else if (!message.cwd) return
    }
    if (message.type === 'send') {
      const folder = projectFolder()
      if (!folder) {
        toPanel(error(say('Abrí una carpeta para que el modelo pueda trabajar en tu proyecto.'), message.chat))
        toPanel(JSON.stringify({ type: 'done', chat: message.chat }))
        return
      }
      message.cwd = folder.uri.fsPath
      chats.add(message.chat)
      if (!message.chat.startsWith(ASIDE)) busy.add(message.chat)
      showTitle()
      last = self
      await Promise.race([saveFiles(message.cwd), new Promise((r) => setTimeout(r, 3000))])
    } else if (message.type === 'aside') {
      chats.add(message.id)
    } else if (message.type === 'close' && message.chat.startsWith(ASIDE)) {
      chats.delete(message.chat)
    } else if (message.type === 'close') {
      chats.delete(message.chat)
      busy.delete(message.chat)
      waiting.clear()
      title = ''
      showTitle()
    } else if (waiting.delete(message.permission ?? message.question)) showTitle()
    toCore(message)
  }

  // Al cerrar una pestaña, lo que está en curso sigue y avisa cuando termina.
  function close() {
    windows.delete(self)
    gone = true
    early = undefined
    if (setTitle && current) closed.push(current)
    if (!core || !busy.size) return end()
    const child = core
    vscode.window.showInformationMessage(say('Kravn sigue trabajando en la conversación que cerraste.'), say('Ver'), say('Detener')).then((pick) => {
      if (pick === say('Ver')) openWindow(context, current)
      if (pick === say('Detener') && core === child) for (const chat of busy) child.stdin.write(JSON.stringify({ type: 'stop', chat }) + '\n')
    })
  }

  // Se cierra el editor: el agente sigue con lo que está en curso.
  const leave = () => core?.stdin.end()

  const end = () => {
    const child = core
    core = undefined
    // Cerrar rechaza los permisos que hayan quedado sin responder.
    for (const chat of chats) child?.stdin.write(JSON.stringify({ type: 'close', chat }) + '\n')
    chats.clear()
    child?.stdin.end()
  }
  const show = () => (host.reveal ? host.reveal() : host.show())
  const self = { toPanel, leave, restart, show, read, busy: () => busy.size > 0, visible: () => host.visible, current: () => current }
  windows.add(self)
  last = self

  const media = vscode.Uri.joinPath(context.extensionUri, 'media')
  webview.options = { enableScripts: true, localResourceRoots: [media] }
  webview.onDidReceiveMessage(onMessage)
  host.onDidDispose(close)
  ;(host.onDidChangeViewState ?? host.onDidChangeVisibility)(read)
  const { chat, ...preferences } = context.workspaceState.get(PREFERENCES, {})
  webview.html = html(webview, media, { ...preferences, chat: setTitle ? reopened : chat, settings: { language: language().tag, texts: JSON.stringify(catalog()), enter: setting('sendWith'), timestamps: setting('timestamps') ? 'si' : '', suggestions: setting('suggestions') ? 'si' : '' } })
}

/** Pestaña nueva. Si ya se está en una de Kravn, se abre en el mismo grupo; si no, al lado del código. */
function openWindow(context, chat) {
  // Antes de que la pestaña nueva se quede con el foco.
  currentEditor()
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input
  const inKravn = input instanceof vscode.TabInputWebview && input.viewType.endsWith('kravn-code.window')
  const column = inKravn ? vscode.ViewColumn.Active : vscode.ViewColumn.Beside
  const panel = vscode.window.createWebviewPanel('kravn-code.window', NAME, column, { retainContextWhenHidden: true })
  connectTab(context, panel, chat)
}

function connectTab(context, panel, chat) {
  const icon = (name) => (panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'media', name))
  icon('kravn.svg')
  // El anillo que gira dice cuál pestaña está trabajando. Cada cuadro es un archivo:
  // RSCode dibuja quietos los íconos animados.
  let turning
  let closed = false
  const turn = (working) => {
    if (working === !!turning) return
    clearInterval(turning)
    turning = undefined
    if (!working) return icon('kravn.svg')
    let frame = 0
    const next = () => icon(`working-${frame++ % 8}.svg`)
    next()
    turning = setInterval(next, 150)
  }
  panel.onDidDispose(() => {
    closed = true
    clearInterval(turning)
  })
  connect(context, panel, (text, unread, working) => {
    if (closed) return
    turn(working)
    const line = text.trim().split('\n')[0]
    panel.title = (unread ? '● ' : '') + (line.length > 30 ? `${line.slice(0, 29)}…` : line || NAME)
  }, chat)
}

/** La ventana que recibe algo pedido desde el código. `free`: que no esté ocupada con otra cosa. */
async function target(context, free) {
  let w = windows.has(last) ? last : [...windows].at(-1)
  if (!w) {
    await vscode.commands.executeCommand('kravn-code.chat.focus')
    for (let i = 0; i < 50 && !windows.size; i++) await new Promise((r) => setTimeout(r, 100))
    w = [...windows][0]
  }
  if (free && w?.busy()) {
    openWindow(context)
    w = [...windows].at(-1)
  } else w?.show()
  return w
}

exports.activate = (context) => {
  findPython()
  currentEditor()
  const shareEditor = () => {
    const event = editorEvent()
    for (const w of windows) w.toPanel(event)
  }
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('kravn-code.chat', { resolveWebviewView: (view) => connect(context, view) }, { webviewOptions: { retainContextWhenHidden: true } }),
    // Al volver a abrir el editor, cada pestaña sigue con su conversación.
    vscode.window.registerWebviewPanelSerializer('kravn-code.window', { deserializeWebviewPanel: async (panel) => connectTab(context, panel) }),
    vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('kravn-code') && windows.forEach((w) => w.restart())),
    vscode.commands.registerCommand('kravn-code.walkthrough', () => vscode.commands.executeCommand('workbench.action.openWalkthrough', `${context.extension.id}#kravn`)),
    vscode.window.onDidChangeWindowState(() => windows.forEach((w) => w.read())),
    vscode.window.onDidChangeActiveTextEditor(shareEditor),
    vscode.window.onDidChangeTextEditorSelection(shareEditor),
    vscode.window.tabGroups.onDidChangeTabs((e) => e.closed.length && shareEditor()),
    vscode.commands.registerCommand('kravn-code.open', () => vscode.commands.executeCommand('kravn-code.chat.focus')),
    vscode.commands.registerCommand('kravn-code.newWindow', () => openWindow(context)),
    vscode.commands.registerCommand('kravn-code.reopen', () => {
      const chat = closed.pop()
      if (chat) openWindow(context, chat)
      else vscode.window.showInformationMessage(say('No hay pestañas de Kravn cerradas para reabrir.'))
    }),
    ...editor.register({
      target: (free) => target(context, free),
      act: (w, action) => w?.toPanel(JSON.stringify({ type: 'editing', action })),
    }),
  )
  update.start(context, { vscode, say })
}

exports.deactivate = () => [...windows].forEach((w) => w.leave())
