import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'

assert.ok(process.argv.slice(2).every(arg => arg === '--mutate-hash'))
const mutate = process.argv.includes('--mutate-hash')
const root = resolve('scripts/ocr-sdk-build'), directory = resolve('output/ocr-sdk-build', mutate ? 'red' : 'tests')
mkdirSync(directory, { recursive: true })
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const before = hash(root + '/common.py')
for (const name of ['common.py','prepare.py','test_build.py']) copyFileSync(root + '/' + name, directory + '/' + name)
copyFileSync('docs/contracts/ocr-v2/sdk-source-build.json', directory + '/profile.json')
copyFileSync(root + '/testdata/prior-compiled-deps.txt',directory + '/prior-compiled-deps.txt')
copyFileSync(root + '/testdata/prior-system-openjpeg-deps.txt',directory + '/prior-system-openjpeg-deps.txt')
if (mutate) {
  const path = directory + '/common.py', code = readFileSync(path, 'utf8')
  const guard = " or digest(path) != item['sha256']"
  assert.equal(code.split(guard).length, 2)
  writeFileSync(path, code.replace(guard, ''))
}
const tc = JSON.parse(readFileSync('scripts/toolchain.json'))
const child = spawnSync('docker', ['run','--rm','--network','none','--read-only','--user','65532:65532',
  '--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32',
  '--tmpfs','/tmp:rw,noexec,nosuid,size=64m','--mount',`type=bind,source=${directory},target=/input,readonly`,
  '--workdir','/tmp','--entrypoint','sh',tc.documentPythonImage,'-c',
  'cp /input/*.py /input/profile.json /input/*-deps.txt /tmp/ && python -B test_build.py' + (mutate ? ' BuildTests.test_hash_and_length_reject_same_size_corruption' : '')],
  { encoding: 'utf8', timeout: 30000, maxBuffer: 1 << 20 })
const text = (child.stdout ?? '') + (child.stderr ?? '')
writeFileSync(directory + '/tests.txt', text)
assert.equal(hash(root + '/common.py'), before)
writeFileSync(directory + '/results.json', JSON.stringify({ exit_code: child.status === 0 ? 0 : 1,
  child_exit_code: child.status, scope: 'DI-SC-19 isolated SDK build guards only, not SDK compile or runtime audit',
  tests: mutate ? 1 : 13, mutation: mutate, original_source_unchanged: true, image: tc.documentPythonImage,
  sources: ['common.py','prepare.py','build.py','font.py','test_build.py','Builder.Dockerfile'].map(name => ({ path:'scripts/ocr-sdk-build/'+name,sha256:hash(root+'/'+name) })),
  profile_sha256:hash('docs/contracts/ocr-v2/sdk-source-build.json'), test_output_sha256:hash(directory+'/tests.txt') },null,2)+'\n')
assert.equal(child.status, 0, 'SDK build guard tests failed; see output/ocr-sdk-build')
assert.match(text,/Ran 13 tests/); assert.match(text,/\nOK\s*$/)
console.log('DI-SC-19: thirteen SDK input/extraction/isolation guards passed; no SDK runtime activation')
