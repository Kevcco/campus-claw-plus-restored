import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync, chmodSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { execFile, spawnSync } from 'node:child_process'

assert.equal(process.argv.length, 2, 'No runtime/model options are accepted')
const tc = JSON.parse(readFileSync('scripts/toolchain.json'))
const contract = JSON.parse(readFileSync('docs/contracts/semantic-corpus/embedding-component.json'))
assert.equal(contract.runtime_activation, false)
assert.equal(contract.paid_model_calls_authorized_by_this_component_alone, false)
assert.equal(contract.money.shared_limit_micro_cny, 20_000_000)
assert.equal(contract.money.maximum_embedding_input_cny_per_million_tokens, '10.00')
assert.equal(contract.origin, 'https://openrouter.ai')
assert.equal(contract.dimensions, 4096)
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const files = ['budget.py', 'embeddings.py', 'test_budget.py', 'test_budget_binding.py', 'test_embeddings.py', 'test_embedding_transport.py', 'google_embeddings.py', 'test_google_transport.py', 'test_embedding_identity.py', 'test_embedding_price.py', 'transport_pool.py', 'test_transport_pool.py', 'test_pool_transport.py', 'test_query_wait.py', 'test_document_wait.py']
const sources = [...files.map(file => 'model-service/' + file), 'scripts/fixtures/embedding-tls.go',
  'docs/contracts/model-budget/binding-v1.json', 'docs/contracts/semantic-corpus/embedding-component.json', 'docs/contracts/model-budget/dns-v2.json', 'docs/contracts/model-budget/embedding-response-identity.json', 'docs/contracts/semantic-v1/receipt-price-v1.json', 'docs/contracts/semantic-v1/transport-pool-v1.json', 'docs/contracts/semantic-v1/query-latency-v2.json', 'docs/contracts/semantic-v1/query-latency-v3.json', 'scripts/check-embedding-component.mjs']
const before = sources.map(path => ({ path, sha256: hash(path) }))
const name = 'campus-embedding-component-' + randomBytes(6).toString('hex')
const output = resolve('output/embedding-component/' + name)
const input = resolve(output, 'input'), fixtures = resolve(output, 'fixtures')
mkdirSync(input, { recursive: true }); mkdirSync(fixtures)
// Linux bind mounts retain ownership. The capability-free compiler needs to
// write here, while generated private fixtures must belong to the native tester.
chmodSync(fixtures,0o777)
const fixtureUser=process.platform==='linux' && process.getuid()!==0?`${process.getuid()}:${process.getgid()}`:'65532:65532'
for (const file of files) copyFileSync('model-service/' + file, input + '/' + file)
for (const source of sources) {
  const target = resolve(output, 'sources', source)
  mkdirSync(resolve(target, '..'), { recursive: true })
  copyFileSync(source, target)
}
const results = []
const ownedContainers = []
const security = ['--network', 'none', '--user', fixtureUser, '--read-only', '--cap-drop', 'ALL',
  '--security-opt', 'no-new-privileges', '--pids-limit', '32', '--cpus', '1']
function execute(command, args, options) {
  return new Promise(resolve => execFile(command, args, options, (error, stdout, stderr) => {
    resolve({ status: error ? (Number.isInteger(error.code) ? error.code : null) : 0, signal: error?.signal ?? null, stdout, stderr })
  }))
}

async function run(phase, args, timeout, expected = 0) {
  const started = Date.now()
  const container = name + '-' + phase
  ownedContainers.push(container)
  const child = await execute('docker', ['run', '--rm', '--name', container, '--label', 'campus.embedding.component=' + name, ...security, ...args],
    { encoding: 'utf8', timeout, maxBuffer: 2 << 20 })
  const log = (child.stdout ?? '') + (child.stderr ?? '')
  writeFileSync(output + '/' + phase + '.txt', log)
  if(child.status!==expected && phase==='compile-certificates')console.error(log)
  results.push({ phase, exit_code: child.status, signal: child.signal, started_ms: started, duration_ms: Date.now()-started,
    log_sha256: hash(output + '/' + phase + '.txt') })
  assert.equal(child.status, expected, `Embedding ${phase} failed: ${output}/${phase}.txt`)
  return log
}
// Both paths read the same ephemeral certificates. Each process owns its SQLite
// files and loopback listener, and cleanup waits for both paths to terminate.
async function nativeChecks() {
  const startedDocument = Date.now()
  const winDoc=await execute('python',['-B',input+'/test_document_wait.py',fixtures],{encoding:'utf8',timeout:30000,maxBuffer:1<<20});writeFileSync(output+'/document-wait-windows.txt',(winDoc.stdout??'')+(winDoc.stderr??''));assert.equal(winDoc.status,0)
  results.push({ phase: 'document-wait-windows', exit_code: winDoc.status, started_ms: startedDocument, duration_ms: Date.now()-startedDocument, log_sha256: hash(output+'/document-wait-windows.txt') })
  if (process.platform === 'win32') {
    const started = Date.now()
    const command = "import unittest,subprocess,sys; r=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromNames(['test_budget','test_budget_binding','test_embeddings','test_embedding_identity','test_embedding_price'])); sys.exit(1 if not r.wasSuccessful() else (subprocess.call([sys.executable,'-B','test_embedding_transport.py',sys.argv[1]]) or subprocess.call([sys.executable,'-B','test_google_transport.py',sys.argv[1]]) or subprocess.call([sys.executable,'-B','-m','unittest','test_transport_pool','-v']) or subprocess.call([sys.executable,'-B','test_pool_transport.py',sys.argv[1]]) or subprocess.call([sys.executable,'-B','test_query_wait.py',sys.argv[1]])))"
    const windows = await execute('python', ['-B', '-c', command, fixtures], { cwd: input, encoding: 'utf8', timeout: 45_000, maxBuffer: 2 << 20 })
    const log = (windows.stdout ?? '')+(windows.stderr ?? '')
    writeFileSync(output+'/windows.txt', log)
    results.push({ phase: 'windows', exit_code: windows.status, started_ms: started, duration_ms: Date.now()-started, log_sha256: hash(output+'/windows.txt') })
    assert.equal(windows.status, 0, 'Windows embedding component checks failed')
    assert.match(log, /Ran 33 tests/);assert.match(log, /Ran 10 tests/)
    assert.match(log, /Ran 6 tests/)
    assert.match(log, /Ran 9 tests/)
    assert.match(log, /Ran 2 tests/)
    assert.equal((log.match(/\nOK\s*(?:\n|$)/g) ?? []).length, 6)
    assert.ok(!log.includes('skipped'))
  }
}
let nativeResult
let exitCode = 1
try {
  const certificateStarted=Date.now()
  // Reuse only Go's content-addressed compiler cache. Each test still executes
  // the current helper and generates fresh random certificates without root.
  await run('compile-certificates', ['--user','0:0','--memory', '512m', '--tmpfs', '/tmp:rw,exec,nosuid,size=192m',
    '--mount', `type=bind,source=${resolve('scripts/fixtures/embedding-tls.go')},target=/input/main.go,readonly`,
    '--mount', `type=bind,source=${fixtures},target=/fixtures`,
    '-v','campus-claw-plus-go-cache:/root/.cache/go-build',
    '--env', 'GOCACHE=/root/.cache/go-build','--env','GOMAXPROCS=2', '--env', 'GOPATH=/tmp/go-path', '--env', 'GOTOOLCHAIN=local', '--env', 'CGO_ENABLED=0',
    '--entrypoint', 'go', tc.goImage, 'build','-o','/fixtures/tls-helper','/input/main.go'],60_000)
  const certificateRemaining=60_000-(Date.now()-certificateStarted);assert.ok(certificateRemaining>0,'Original certificate preparation deadline exhausted')
  try { await run('certificates',['--memory','512m','--tmpfs','/tmp:rw,noexec,nosuid,size=16m',
    '--mount',`type=bind,source=${fixtures},target=/fixtures`,
    '--entrypoint','/fixtures/tls-helper',tc.goImage,'/fixtures'],certificateRemaining)
  } finally { unlinkSync(fixtures+'/tls-helper') }
  nativeResult = nativeChecks().then(() => null, error => error)
  const logs = await run('tests', ['--memory', '128m', '--tmpfs', '/tmp:rw,noexec,nosuid,size=32m',
    '--mount', `type=bind,source=${input},target=/input,readonly`,
    '--mount', `type=bind,source=${fixtures},target=/fixtures,readonly`,
    '--workdir', '/tmp', '--entrypoint', 'sh', tc.documentPythonImage, '-c',
    'cp /input/*.py /tmp/ && python -B -m unittest test_budget test_budget_binding test_embeddings test_embedding_identity test_embedding_price -v && python -B test_embedding_transport.py /fixtures && python -B test_google_transport.py /fixtures && python -B -m unittest test_transport_pool -v && python -B test_pool_transport.py /fixtures && python -B test_query_wait.py /fixtures'], 45_000)
  assert.match(logs, /Ran 33 tests/)
  assert.match(logs, /Ran 10 tests/)
  assert.match(logs, /Ran 6 tests/)
  assert.match(logs, /Ran 9 tests/)
  assert.match(logs, /Ran 2 tests/)
  assert.equal((logs.match(/\nOK\s*(?:\n|$)/g) ?? []).length, 6)
  assert.ok(!logs.includes('skipped'))
  const documentLog=await run('document-wait-linux',['--memory','128m','--tmpfs','/tmp:rw,noexec,nosuid,size=32m','--mount',`type=bind,source=${input},target=/input,readonly`,'--mount',`type=bind,source=${fixtures},target=/fixtures,readonly`,'--workdir','/tmp','--entrypoint','sh',tc.documentPythonImage,'-c','cp /input/*.py /tmp/ && python -B test_document_wait.py /fixtures'],30000)
  assert.match(documentLog,/Ran 2 tests/);assert.match(documentLog,/\nOK\s*$/)
  const testsArgs = directory => ['--memory', '128m', '--tmpfs', '/tmp:rw,noexec,nosuid,size=32m',
    '--mount', `type=bind,source=${directory},target=/input,readonly`,
    '--mount', `type=bind,source=${fixtures},target=/fixtures,readonly`,
    '--workdir', '/tmp', '--entrypoint', 'sh', tc.documentPythonImage, '-c']
  const mutations = [
    { name: 'pool-ownership-red', file: 'transport_pool.py',
      from: '    def abort(self):\n        with self._lock:\n            if self._released:\n                return\n            self._invalid = True',
      to: '    def abort(self):\n        with self._lock:\n            self._invalid = True',
      command: 'python -B -m unittest test_transport_pool.PoolTests.test_cancellation_and_late_abort_cannot_cross_request_ownership -v',
      reason: /True is not false/ },
    { name: 'pool-response-red', file: 'transport_pool.py',
      from: 'and response.isclosed() and not response.will_close and response.length in (None, 0)',
      to: 'and response.isclosed() and response.length in (None, 0)',
      command: 'python -B -m unittest test_transport_pool.PoolTests.test_bad_vectors_or_server_close_cannot_be_reused_after_settlement -v',
      reason: /False is not true/ },
    { name: 'receipt-cap-red', file: 'embeddings.py',
      from: 'min(PRICE_USD_PER_TOKEN * prompt,\n                                 INPUT_CNY_PER_MILLION * prompt / MICRO_CNY_PER_USD)',
      to: 'INPUT_CNY_PER_MILLION * prompt / MICRO_CNY_PER_USD',
      command: 'python -B -m unittest test_embedding_price.PriceTests.test_published_price_overrun_below_user_ceiling_still_blocks -v',
      reason: /EmbeddingError not raised/ },
    { name: 'address-red', file: 'embeddings.py',
      from: "require(all(a.is_global and not a.is_multicast and not a.is_reserved\n                and (a.version == 4 or (not a.is_site_local and a.ipv4_mapped is None\n                                        and a.sixtofour is None and a.teredo is None))\n                for a in addresses), 'DNS refused')",
      to: "require(all(a.is_global and not a.is_multicast for a in addresses), 'DNS refused')",
      command: 'python -B -m unittest test_embeddings.ClientTests.test_dns_rejects_non_global_and_mixed_answers -v',
      reason: /EmbeddingError not raised/ },
    { name: 'identity-red', file: 'budget.py',
      from: 'if self.expected_identity is not None and meta[0] != self.expected_identity:', to: 'if False:',
      command: 'python -B -m unittest test_budget_binding.BindingTests.test_identity_is_checked_for_every_transaction -v',
      reason: /BudgetError not raised/ },
    { name: 'price-red', file: 'embeddings.py', from: "force_block=billed['force_block']", to: 'force_block=False',
      command: 'python -B -m unittest test_embeddings.ClientTests.test_price_violation_records_actual_then_blocks_all_future_services -v',
      reason: /EmbeddingError not raised/ },
    { name: 'timer-red', file: 'embeddings.py', from: 'threading.Timer(remaining(deadline), connection.abort)', to: 'threading.Timer(remaining(deadline), lambda: None)',
      command: 'python -B test_embedding_transport.py /fixtures TransportTests.test_real_header_drip_cannot_extend_absolute_deadline',
      reason: /not less than 2/ },
  ]
  for (const mutation of mutations) {
    const directory = resolve(output, mutation.name)
    mkdirSync(directory)
    for (const file of files) copyFileSync(input + '/' + file, directory + '/' + file)
    const path = directory + '/' + mutation.file, original = readFileSync(path, 'utf8')
    assert.equal(original.split(mutation.from).length, 2, 'Mutation must target one exact guard')
    writeFileSync(path, original.replace(mutation.from, mutation.to))
    const red = await run(mutation.name, [...testsArgs(directory), 'cp /input/*.py /tmp/ && ' + mutation.command], 20_000, 1)
    assert.match(red, /FAILED \(failures=1\)/)
    assert.match(red, mutation.reason)
    const green = await run(mutation.name.replace('-red', '-restored'), [...testsArgs(input), 'cp /input/*.py /tmp/ && ' + mutation.command], 20_000)
    assert.match(green, /\nOK\s*$/)
  }
  const nativeFailure = await nativeResult
  if (nativeFailure) throw nativeFailure
  exitCode = 0
} finally {
  await nativeResult
  const cleanup = []
  const listed = spawnSync('docker', ['container', 'ls', '-a', '--filter', 'name=^/' + name + '-', '--format', '{{.Names}}'], { encoding: 'utf8', timeout: 10_000 })
  assert.equal(listed.status, 0, 'Cannot verify owned container cleanup')
  const remaining = new Set(listed.stdout.trim().split(/\s+/).filter(Boolean))
  for (const target of ownedContainers) {
    const present = remaining.delete(target)
    if (present) {
      const inspected = spawnSync('docker', ['inspect', target], { encoding: 'utf8', timeout: 10_000 })
      assert.equal(inspected.status, 0)
      assert.equal(JSON.parse(inspected.stdout)[0].Config.Labels['campus.embedding.component'], name)
      const removed = spawnSync('docker', ['rm', '-f', target], { encoding: 'utf8', timeout: 10_000 })
      assert.equal(removed.status, 0, 'Owned component container cleanup failed')
    }
    cleanup.push({ name: target, action: present ? 'removed' : 'already-absent', exit_code: 0 })
  }
  assert.equal(remaining.size, 0, 'Unexpected component container name')
  // Only the two exact newly generated private-key files in this owned run.
  for (const file of ['server.key', 'wrong.key', 'tls-helper']) {
    const path = resolve(fixtures, file)
    assert.equal(resolve(path, '..'), fixtures)
    if (existsSync(path)) unlinkSync(path)
  }
  const unchanged = before.every(source => hash(source.path) === source.sha256)
  writeFileSync(output + '/results.json', JSON.stringify({ exit_code: exitCode, name,
    scope: 'Explicit components only; simulated prices, real SQLite/process/local TLS; no provider API/private config/default activation',
    tests: exitCode === 0 ? 62 : null, source_unchanged: unchanged, sources: before, results, cleanup,
    python_image: tc.documentPythonImage, go_image: tc.goImage,
    network: 'none', uid: fixtureUser, private_fixture_keys_removed: ['server.key', 'wrong.key'].every(file => !existsSync(fixtures + '/' + file)),
    certificate_compilation_uid:'0:0', certificate_generation_uid:fixtureUser, certificate_preparation_budget_ms:60000,
  }, null, 2)+'\n')
  assert.ok(unchanged, 'Source changed during component test')
}
console.log(`DI-SC-20/23/24:62 real component/fault checks passed; no provider calls. ${output}`)
