import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { validateInstallation } from './local-system.mjs'

// IDF-SC-18 / DI-SC-14: never resume an arbitrary project/path/origin.
const directory = resolve('output/local-system')
const info = () => ({ version: 1, id: 'campus-local-0123456789ab', directory, port: 8443, url: 'https://campus.test:8443' })
test('local installation accepts its own saved scope', () => assert.equal(validateInstallation(info()).port, 8443))
test('local installation rejects other project, path, and origin', () => {
  for (const value of [{ id: 'campusclaw-zwh' }, { directory: resolve('output/other-project') }, { url: 'http://campus.test:8443' }, { url: 'https://example.com:8443' }]) assert.throws(() => validateInstallation({ ...info(), ...value }))
})
test('local installation rejects invalid ports and schema versions', () => {
  for (const value of [{ port: 0 }, { port: 65536 }, { port: '8443' }, { version: 2 }]) assert.throws(() => validateInstallation({ ...info(), ...value }))
})
