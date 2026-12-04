import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { validateInstallation,installationRuntimePlan } from './local-system.mjs'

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


test('DI-SC-15/19 existing schema6 installations retain their Compose and cannot be silently upgraded by start',()=>{
 for(const action of ['open','open-firefox','status','stop'])assert.deepEqual(installationRuntimePlan(info(),action),{target:6,compose:'deploy/identity/compose-schema6.yaml'})
 for(const action of ['start','start-manual'])assert.throws(()=>installationRuntimePlan(info(),action),/consistent backup and explicit upgrade/)
 for(const schema_target of [0,7,9,'8'])assert.throws(()=>validateInstallation({...info(),schema_target}))
})

test('DI-SC-15 existing schema8 controls use retained Compose and start refuses current schema9', () => {
  const schema8 = validateInstallation({...info(),schema_target:8})
  for (const action of ['open','open-firefox','status','stop']) {
    assert.deepEqual(installationRuntimePlan(schema8,action), {target:8,compose:'deploy/identity/compose-schema8.yaml'})
  }
  for (const action of ['start','start-manual']) {
    assert.throws(() => installationRuntimePlan(schema8,action), /expects schema 8, but this checkout builds schema 9/)
  }
  assert.throws(() => installationRuntimePlan({schema_target:8},'start'), /expects schema 8, but this checkout builds schema 9/)
})
