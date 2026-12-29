// Lo que se hace desde el código: comparar cambios, preguntar por la selección y pedir arreglos.
const vscode = require('vscode')
const { say } = require('./i18n')
const path = require('node:path')
const { existsSync } = require('node:fs')

const SCHEME = 'kravn'

/** Contenidos que se muestran en el comparador sin estar en el disco. */
const texts = new Map()
/** Comparaciones de un permiso que espera respuesta: identificador del contenido → { permission, window }. */
const deciding = new Map()
let count = 0

function virtual(file, text, permission) {
  const id = String(++count)
  texts.set(id, text)
  if (permission) deciding.set(id, permission)
  return vscode.Uri.file(file).with({ scheme: SCHEME, query: id })
}

function open(title, pairs) {
  if (pairs.length === 1) {
    const [{ file, left, right }] = pairs
    return vscode.commands.executeCommand('vscode.diff', left, right, `${path.basename(file)} (${title})`, { preview: true })
  }
  return vscode.commands.executeCommand('vscode.changes', `Kravn: ${title}`, pairs.map((p) => [vscode.Uri.file(p.file), p.left, p.right]))
}

/** Cambios ya hechos: a la derecha queda el archivo real, así que se puede editar o volver atrás por partes. */
exports.compare = (files) => {
  const pairs = files.map(({ path: file, before }) => ({
    file,
    left: virtual(file, before),
    right: existsSync(file) ? vscode.Uri.file(file) : virtual(file, ''),
  }))
  return open(say('Cambios de Kravn'), pairs)
}

/** Cambios que esperan permiso: todavía no están en el disco. */
exports.preview = (files, permission) => {
  const pairs = files.map((f) => ({ file: f.path, left: virtual(f.path, f.before), right: virtual(f.path, f.after, permission) }))
  return open('propuesta', pairs)
}

const waiting = (uri) => (uri?.scheme === SCHEME ? deciding.get(uri.query) : undefined)
const modified = (tab) => tab?.input?.modified

/** El permiso ya se contestó: cerrar su comparación. */
exports.decided = (matches) => {
  const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => {
    const p = waiting(modified(t))
    return p && matches(p)
  })
  for (const [id, p] of deciding) if (matches(p)) deciding.delete(id)
  if (tabs.length) vscode.window.tabGroups.close(tabs)
}

const place = (uri, range) => `\`${vscode.workspace.asRelativePath(uri)}${range ? `:${range.start.line + 1}` : ''}\``

function problem(uri, diagnostics) {
  const list = diagnostics.map((d) => `- ${say('Línea {}: {}', d.range.start.line + 1, d.message)}${d.source ? ` (${d.source})` : ''}`)
  return `${say(list.length === 1 ? 'Arreglá este problema de {}:' : 'Arreglá estos problemas de {}:', place(uri))}\n${list.join('\n')}`
}

const plain = (m) => (typeof m === 'string' ? m : m?.value ?? '')

/** `target` devuelve una ventana lista para recibir; `act` le manda lo que el usuario pidió. */
exports.register = ({ target, act }) => {
  const send = async (text) => act(await target(true), { kind: 'send', text })

  // Se lee antes de abrir Kravn, que se queda con el foco.
  function selection(uri) {
    const editor = vscode.window.activeTextEditor
    if (uri && uri.toString() !== editor?.document.uri.toString()) return { type: 'attach', paths: [uri.fsPath] }
    if (editor?.document.uri.scheme !== 'file') return
    const s = editor.selection
    const lines = s.isEmpty ? {} : { from: s.start.line + 1, to: s.end.line + 1 }
    return { type: 'attach', paths: [editor.document.uri.fsPath], ...lines }
  }

  async function add(uri, all) {
    const chosen = Array.isArray(all) && all.length ? { type: 'attach', paths: all.map((u) => u.fsPath) } : selection(uri)
    if (!chosen) return
    const w = await target()
    w?.toPanel(JSON.stringify(chosen))
    act(w, { kind: 'focus' })
  }

  // El formato de un notebook mezcla código y resultados: se manda solo la celda.
  async function addCell(cell) {
    cell ??= vscode.window.activeNotebookEditor?.notebook.cellAt(vscode.window.activeNotebookEditor.selection.start)
    if (!cell) return
    const code = cell.document.getText()
    const fence = '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1)))
    act(await target(), { kind: 'write', text: `${say('Celda {} de {}:', cell.index + 1, place(cell.notebook.uri))}\n${fence}${cell.document.languageId}\n${code}\n${fence}\n` })
  }

  async function ask() {
    const chosen = selection()
    if (!chosen) return
    const text = await vscode.window.showInputBox({ title: say('Preguntar a Kravn'), placeHolder: say('¿Qué querés saber o cambiar de este código?') })
    if (!text?.trim()) return
    const w = await target(true)
    w?.toPanel(JSON.stringify(chosen))
    act(w, { kind: 'send', text })
  }

  function decide(decision) {
    const found = waiting(modified(vscode.window.tabGroups.activeTabGroup.activeTab))
    if (found) act(found.window, { kind: 'decide', permission: found.id, decision })
  }

  function test(arg) {
    const item = arg?.test ?? arg
    if (!item?.label) return
    const at = item.uri && place(item.uri, item.range)
    const why = plain(arg?.message?.message)
    return send(`${at ? say('La prueba «{}» de {} no pasa. Encontrá la causa, arreglala y volvé a correrla.', item.label, at) : say('La prueba «{}» no pasa. Encontrá la causa, arreglala y volvé a correrla.', item.label)}${why ? `\n\n${why}` : ''}`)
  }

  const command = (name, f) => vscode.commands.registerCommand(`kravn-code.${name}`, f)
  return [
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, {
      provideTextDocumentContent: (uri) => texts.get(uri.query) ?? say('Esta comparación ya no está disponible. Abrila de nuevo desde Kravn.'),
    }),
    vscode.workspace.onDidCloseTextDocument((d) => d.uri.scheme === SCHEME && texts.delete(d.uri.query)),
    vscode.window.tabGroups.onDidChangeTabs(() => mark()),
    vscode.window.tabGroups.onDidChangeTabGroups(() => mark()),
    command('add', add),
    command('ask', ask),
    command('addCell', addCell),
    command('allow', () => decide('allow')),
    command('deny', () => decide('deny')),
    command('fix', send),
    command('fixTest', test),
    command('conflicts', (r) => {
      return send(r?.resourceUri ? say('Resolvé los conflictos de git de {} conservando la intención de las dos partes. Explicame cada decisión y no hagas commit.', place(r.resourceUri)) : say('Resolvé los conflictos de git del proyecto conservando la intención de las dos partes. Explicame cada decisión y no hagas commit.'))
    }),
    command('review', async () => act(await target(), { kind: 'review' })),
    command('newChat', async () => act(await target(), { kind: 'new' })),
    vscode.languages.registerCodeActionsProvider({ scheme: 'file' }, {
      provideCodeActions(document, range, { diagnostics }) {
        const make = (title, text, kind) => Object.assign(new vscode.CodeAction(title, kind), { command: { command: 'kravn-code.fix', title, arguments: [text] } })
        const actions = []
        if (diagnostics.length) {
          const fix = make(say('Arreglar con Kravn'), problem(document.uri, diagnostics), vscode.CodeActionKind.QuickFix)
          fix.diagnostics = [...diagnostics]
          actions.push(fix)
        }
        const line = document.lineAt(range.start.line)
        if (/\b(TODO|FIXME)\b/.test(line.text)) {
          actions.push(make(say('Resolver este pendiente con Kravn'), `${say('Resolvé este pendiente y borrá el comentario: {}', place(document.uri, line.range))}\n${line.text.trim()}`, vscode.CodeActionKind.QuickFix))
        }
        return actions
      },
    }, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
  ]
}

// Los botones de aprobar solo tienen sentido mientras el permiso espera.
const mark = () => vscode.commands.executeCommand('setContext', 'kravn-code.deciding', Boolean(waiting(modified(vscode.window.tabGroups.activeTabGroup.activeTab))))
