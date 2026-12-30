// Cómo se prende el núcleo en cada sistema: node --test test/core.mjs
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const { withPython } = createRequire(import.meta.url)('../extension/core.js')

test('en Mac y Linux el Python del proyecto va primero', () => {
  assert.deepEqual(withPython({ PATH: '/usr/bin', A: '1' }, '/p/.venv', 'linux'), { PATH: '/p/.venv/bin:/usr/bin', A: '1', VIRTUAL_ENV: '/p/.venv' })
})

test('en Windows también, sin dejar dos variables', () => {
  assert.deepEqual(withPython({ Path: 'C:\\Windows' }, 'C:\\p\\.venv', 'win32'), { Path: 'C:\\p\\.venv\\Scripts;C:\\Windows', VIRTUAL_ENV: 'C:\\p\\.venv' })
})

test('sin PATH no queda un lugar vacío, que sería la carpeta actual', () => {
  assert.equal(withPython({}, '/p/.venv', 'darwin').PATH, '/p/.venv/bin')
})
