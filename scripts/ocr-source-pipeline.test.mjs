import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { validateSourceService, loadSourcePipeline } from './ocr-source-pipeline.mjs'

const profile = JSON.parse(readFileSync('docs/contracts/ocr-v2/source-runtime.json'))
function service() {
  return [
    { User: '65532:65532', WorkingDir: '/app' },
    { NetworkMode: 'owned-net', ReadonlyRootfs: true, Memory: 536870912,
      MemorySwap: 536870912, NanoCpus: 1e9, PidsLimit: 32, CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges'], Binds: null, PortBindings: {},
      Tmpfs: { '/tmp': 'rw,noexec,nosuid,size=64m' } },
    [],
    { exit_code: 0, uid: 65532, sdk_sha256: profile.sdk_library_sha256,
      sdk_version: profile.sdk_version, freetype_version: profile.font_version,
      wrapper_version: '5.15.2', code_files: 12, native_payload_files: 33 },
    profile, 'owned-net'
  ]
}

test('DI-SC-16/19 exact image-owned probe and isolated service are accepted', () => {
  assert.doesNotThrow(() => validateSourceService(...service()))
})

test('DI-SC-19 host code, corpus, ports and relaxed resources cannot masquerade as image-owned', async t => {
  const attacks = {
    'host code overlay': value => value[2].push({ Type: 'bind', Destination: '/app/ocr_v2' }),
    'host corpus mount': value => value[1].Binds = ['/host:/inputs:ro'],
    'published HTTP port': value => value[1].PortBindings = { '8092/tcp': [{ HostPort: '18092' }] },
    'root identity': value => value[0].User = '0',
    'wrong working directory': value => value[0].WorkingDir = '/engine',
    'external network': value => value[1].NetworkMode = 'bridge',
    'writable root': value => value[1].ReadonlyRootfs = false,
    'unbounded memory': value => value[1].Memory = 0,
    'swap expansion': value => value[1].MemorySwap = 1073741824,
    'extra CPU': value => value[1].NanoCpus = 2e9,
    'unbounded processes': value => value[1].PidsLimit = 0,
    'missing capability removal': value => value[1].CapDrop = [],
    'privilege escalation': value => value[1].SecurityOpt = [],
    'large scratch space': value => value[1].Tmpfs['/tmp'] = 'size=1g',
    'substituted SDK': value => value[3].sdk_sha256 = '0'.repeat(64),
    'old font': value => value[3].freetype_version = '2.14.3',
    'unverified implementation': value => value[3].code_files = 9,
    'missing model payload': value => value[3].native_payload_files = 32,
    'failed probe': value => value[3].exit_code = 1
  }
  for (const [name, attack] of Object.entries(attacks)) await t.test(name, () => {
    const value = service(); attack(value)
    assert.throws(() => validateSourceService(...value), { name: 'AssertionError' })
  })
})

test('DI-SC-16 wrong source candidate is rejected before loading live build/audit evidence', () => {
  assert.throws(() => loadSourcePipeline('sha256:' + '0'.repeat(64)), { name: 'AssertionError' })
})

test('DI-SC-16 legacy selected mode still refuses the new source runtime candidate', () => {
  const source = JSON.parse(readFileSync('docs/contracts/ocr-v2/source-pipeline.json'))
  const legacy = JSON.parse(readFileSync('docs/contracts/ocr-quality/v2/candidate.json'))
  assert.notEqual(source.image_id, legacy.image_id)
  const result = spawnSync(process.execPath,
    ['scripts/check-ocr-revisions.mjs', source.image_id, '--selected'],
    { encoding: 'utf8', timeout: 10000 })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /AssertionError/)
  assert.ok(!result.stdout.includes('build pinned MySQL probe'))
})
