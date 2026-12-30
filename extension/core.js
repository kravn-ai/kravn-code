// Cómo se prende el núcleo en cada sistema. No usa `vscode`: test/package.mjs prueba esto mismo.
const { spawn } = require('node:child_process')
const path = require('node:path')

/** El núcleo de la extensión que está en `folder`. */
function start(folder, env) {
  const windows = process.platform === 'win32'
  // Al cerrar el editor, lo que está en curso sigue en el agente, que es otro proceso. En Mac y Linux, `detached` evita
  // que las señales del editor lleguen a todos. En Windows no va: el núcleo quedaría sin consola y cada programa que
  // abriera mostraría la suya. Sin él hay una sola, oculta, que comparten todos; al cerrarse el editor, Windows cierra
  // solo este proceso y no los que inició.
  return spawn(path.join(folder, 'bin', windows ? 'kravn-core.exe' : 'kravn-core'), [], { stdio: ['pipe', 'pipe', 'ignore'], detached: !windows, windowsHide: true, env })
}

/** `env` con el entorno de Python de `folder` por delante. */
function withPython(env, folder, platform = process.platform) {
  const windows = platform === 'win32'
  const { delimiter, join } = windows ? path.win32 : path.posix
  // Windows no distingue mayúsculas y suele llamarla `Path`: agregar otra dejaría dos.
  const name = (windows && Object.keys(env).find((k) => k.toUpperCase() === 'PATH')) || 'PATH'
  return { ...env, VIRTUAL_ENV: folder, [name]: [join(folder, windows ? 'Scripts' : 'bin'), env[name]].filter(Boolean).join(delimiter) }
}

module.exports = { start, withPython }
