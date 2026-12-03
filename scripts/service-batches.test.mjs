import test, { after } from 'node:test'
import {expandApplicationChecks} from './check-application-batch.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runtimeSource } from './runtime-source.mjs'
import { validateClassroomServiceBatch } from './classroom-service-batch.mjs'
import { loadBatchInputs, validateBatch, validateRuntimeEvidence, evidencePaths, runtimeSteps, auditedImageServices, retainedImageTags, validateLocalBatchGate,
  assignmentTests, assignmentRecoverySteps, assignmentHTTPSPhases,ocrHTTPSPhases,semanticHTTPSPhases } from './service-batches.mjs'

// Frozen in service-check-input-schedule.json: verify the full disk/context
// inputs before and after this group; each mutation gets its own deep copy.
// The production loader and its complete context checks remain unchanged.
const originalInputs = loadBatchInputs()
const inputs = () => structuredClone(originalInputs)
after(() => assert.deepEqual(loadBatchInputs(), originalInputs, 'Service inputs changed during unit checks'))

test('DO-SC-11/13 classroom service batch binds dependencies, contracts, runtime images and private configuration', () => {
  assert.equal(validateClassroomServiceBatch().services.length, 8)
  const reject = (file, before, after) => {
    const original = readFileSync(file, 'utf8')
    const changed = original.replace(before, after)
    assert.notEqual(changed, original, 'Expected classroom negative-case source')
    assert.throws(() => validateClassroomServiceBatch(name => name === file ? changed : readFileSync(name, 'utf8')),
      { name: 'AssertionError' })
  }
  reject('deploy/classroom-service-batch.json', '"MCP_TOKEN": ""', '"MCP_TOKEN": "nonempty"')
  reject('deploy/classroom-service-batch.json', '"depends_on": ["01", "07B"]', '"depends_on": ["01"]')
  reject('deploy/classroom-service-batch.json', '/rubric.schema.json"', '/unlisted.schema.json"')
  reject('reports/changes/10/A/g3-verification-2026-11-07.json', '"protected": true', '"protected": false')
  reject('reports/changes/10/B/classroom-credential-boundary-20261124.json',
    /"frontend": "sha256:[a-f0-9]{64}"/, '"frontend": "sha256:' + 'b'.repeat(64) + '"')
  reject('compose.classroom-tools.yaml', '    read_only: true', '    ports: ["127.0.0.1:18000:8080"]\n    read_only: true')
  reject('compose.classroom-tools.yaml', '    internal: true', '    internal: false')
  reject('backend/Dockerfile.mcp', '--timeout=3s', '--timeout=4s')
})

test('DO-SC-13 runtime evidence binds removed and new inputs while excluding ignored files', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'campus-runtime-stamp-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = args => execFileSync('git', args, { cwd, stdio: 'ignore' })
  const file = (name, contents) => writeFileSync(join(cwd, name), contents)
  git(['init', '--quiet'])
  file('.gitignore', 'local.env\n')
  file('old-build.js', 'old')
  git(['add', '.gitignore', 'old-build.js'])
  git(['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false',
    'commit', '--quiet', '--no-verify', '-m', 'fixture inputs'])
  const pristine = runtimeSource(cwd)
  assert.equal(pristine.dirty, false)
  unlinkSync(join(cwd, 'old-build.js'))
  const deleted = runtimeSource(cwd)
  assert.notEqual(deleted.fingerprint, pristine.fingerprint)
  file('new-build.js', 'new')
  const replaced = runtimeSource(cwd)
  assert.notEqual(replaced.fingerprint, deleted.fingerprint)
  file('local.env', 'private test fixture')
  assert.deepEqual(runtimeSource(cwd), replaced)
  file('new-build.js', 'changed mid-run')
  assert.notEqual(runtimeSource(cwd).fingerprint, replaced.fingerprint)
})

// Evidence mutations each get an independent copy of the same validated inventory.
const originalInventory = validateBatch(inputs())
const valid = () => {
  const inventory = structuredClone(originalInventory)
  const reports = Object.fromEntries(evidencePaths.map(path => [path, { time: new Date(2000).toISOString(), exit_code: 0, results: [{ label: 'run', exit_code: 0 }] }]))
  const id = 'sha256:' + 'a'.repeat(64)
  reports[evidencePaths[0]].source_dockerfile_sha256 = inventory.sources.find(s => s.service === 'mysql').dockerfile_sha256
  reports[evidencePaths[0]].summary = { image_id: id, HIGH: 0, CRITICAL: 0 }
  reports[evidencePaths[1]].summaries = inventory.sources.filter(s => s.service !== 'mysql').map(s => ({ service: s.service, image_id: id,
    dockerfile_sha256: s.dockerfile_sha256, HIGH: 0, CRITICAL: 0 }))
  reports[evidencePaths[2]].errors = []
  reports[evidencePaths[2]].results = ['IDF-SC-18 actual host loopback HTTPS, CA/SAN and anonymous denial',
    'real database-down health 503 and login 503 without credentials', 'account and class persist after database restart',
    'same account and original password after full container recreation',
    'DO-SC-12 DB-down host503 and independent static homepage200'].map(label => ({ label, exit_code: 0 }))
  reports[evidencePaths[2]].results.push({ label: 'DO-SC-13 actual runtime images and frontend exclude generated credentials', exit_code: 0,
    images: ['mysql', 'backend', 'frontend', 'document-parser','document-ocr','model-gateway'].map(service => ({ service, image_id: id })) })
  reports[evidencePaths[3]].results = ['real MySQL identity scenarios', 'real consistent v3 mysqldump',
    'actual old artifact rejection and restored identities'].map(label => ({ label, exit_code: 0 }))
  // These reports only exercise the validator. Real05 output is still produced by the original Docker programs.
  const passed = names => names.map(name => `--- PASS: ${name} (0.01s)`).join('\n')
  reports[evidencePaths[3]].results[0].output = passed(assignmentTests)
  reports[evidencePaths[3]].results.push(...assignmentRecoverySteps.map(label => ({ label, exit_code: 0,
    output: label === assignmentRecoverySteps.at(-1) ? passed(['TestATBackupRestoreAndActualTargetMatrix']) : '' })))
  for (const label of assignmentHTTPSPhases) {
    const step = reports[evidencePaths[2]].results.find(s => s.label === label)
    const result = { label, exit_code: 0, output: passed(['TestIDFWiring']) +
      '\nAT-SC-01..08/21 default HTTPS authorization, durable 202 and genuine pending persistence passed' }
    if (step) Object.assign(step, result)
    else reports[evidencePaths[2]].results.push(result)
  }
  reports[evidencePaths[2]].results.push({label:'DI-SC-19 actual OCR service isolation',exit_code:0,ocr_image:id,backend_image:id,
    network_members:['backend','document-ocr'],internal:true,nonroot:true,readonly:true,host_ports:false,database_secrets:false,egress:false,memory_bytes:536870912,cpus:1,pids:32})
  for(const phase of ocrHTTPSPhases)reports[evidencePaths[2]].results.push({label:'DI default OCR '+phase,exit_code:0,
    output:passed(['TestOCRRuntimeProduction'])+'\nDI-SC-16..19 default HTTPS native OCR, reviewed revision2, original replay, immutable source and class-bound Unicode citation passed: '+phase})
  reports[evidencePaths[2]].results.push({label:'DI-SC-23/24 actual synthetic gateway isolation',exit_code:0,image_id:id,backend_image:id,
    internal_model_members:['backend','model-gateway'],egress_members:['model-gateway'],fixture_egress_internal:true,host_ports:false,metadata_readonly:true,
    backend_model_inputs:2,gateway_model_inputs:7,project_wallet_mounted:false,provider_calls:0})
  reports[evidencePaths[2]].results.push({label:'DI-SC-24 synthetic wallet retained through default restart without model calls',exit_code:0,charged:0,held:0,attempts:0})
  for(const phase of semanticHTTPSPhases)reports[evidencePaths[2]].results.push({label:'DI default semantic '+phase,exit_code:0,
    output:passed(['TestSemanticDefaultProduction'])+'\nDI-SC-20/23/24 default HTTPS empty index rebuild, original receipt, role/class isolation and persistence passed: '+phase})
  return { inventory, reports }
}

test('DO-SC-11/13 current batch covers only real approved services/configuration and pinned sources', () => {
  const batch = validateBatch(inputs())
  assert.equal(batch.sources.length, 7)
  assert.ok(['pending_local_validation', 'reviewed'].includes(batch.review_status))
  assert.equal(batch.sources.find(s => s.service === 'backend').from.at(-1), 'scratch')
  assert.ok(inputs().registry.services.find(s => s.name === 'frontend').changes.includes('06'))
})

test('DO-SC-11/13 retained local receipt covers every gate phase and its documented service set', () => {
  const local = JSON.parse(readFileSync('reports/changes/10/C/local-public-audit-gate/gate15-success.json'))
  assert.equal(validateLocalBatchGate(local).imageCount, 7)
  for (const change of [
    x => x.gate.stages.pop(),
    x => x.gate.stages[0].durationMs = 600001,
    x => x.gate.stages[2].exitCode = 1,
    x => x.gate.images[0].service = x.gate.images[1].service,
    x => x.gate.images[0].HIGH = 1,
    x => x.database.ddl_boundaries = 11,
    x => x.recovery.saved_sessions = 1,
    x => x.paid_model_calls = 1,
  ]) {
    const invalid = structuredClone(local)
    change(invalid)
    assert.throws(() => validateLocalBatchGate(invalid))
  }
})

test('DO-SC-11 unregistered services, wrong build target/network and inactive keys block check', () => {
  const cases = [
    x => { x.compose.services.mcp = structuredClone(x.compose.services.backend) },
    x => { x.registry.services[1].build.target = 'preview' },
    x => { x.compose.services.backend.networks.push('ingress') },
    x => { x.registry.services[0].config_keys.push('MODEL_TOKEN') },
    x => { x.registry.services[0].required_dependencies.push('mcp') },
    x => { x.registry.services[0].changes = ['05'] },
    x => { x.registry.services.find(s => s.name === 'admin').changes = ['01', '04'] },
    x => { x.registry.services.find(s => s.name === 'frontend').changes = ['01', '02'] },
    x => { x.registry.services.find(s => s.name === 'admin').config_keys = ['MYSQL_CA_FILE', 'IDENTITY_STATE_DIR'] },
  ]
  for (const mutate of cases) { const x = inputs(); mutate(x); assert.throws(() => validateBatch(x)) }
})

test('DO-SC-11 required runtime dependencies and Compose startup dependencies stay distinct', () => {
  for (const service of ['admin', 'backend', 'frontend']) {
    const x = inputs()
    x.registry.services.find(s => s.name === service).required_dependencies = []
    assert.throws(() => validateBatch(x), /Required runtime dependencies/)
  }
  const x = inputs()
  x.compose.services.mysql.depends_on = ['frontend']
  assert.throws(() => validateBatch(x), /Startup cannot require/)
  const y = inputs()
  y.compose.services.frontend.depends_on.backend.condition = 'service_started'
  assert.throws(() => validateBatch(y), /healthy backend/)
})

test('DO-SC-12 exactly3s probes pass while4s/image drift and unpinned base fail', () => {
  for (const timeout of ['3000ms', '3s']) { const x = inputs(); x.compose.services.backend.healthcheck.timeout = timeout; validateBatch(x) }
  for (const mutate of [
    x => { x.compose.services.backend.healthcheck.timeout = '3001ms' },
    x => { x.dockerfiles['backend/Dockerfile'] = x.dockerfiles['backend/Dockerfile'].replace('--timeout=3s', '--timeout=4s') },
    x => { x.dockerfiles['frontend/Dockerfile'] = x.dockerfiles['frontend/Dockerfile'].replace(/nginx@sha256:[a-f0-9]{64}/, 'nginx:latest') },
  ]) { const x = inputs(); mutate(x); assert.throws(() => validateBatch(x)) }
})

test('DI-SC-14 private parser cannot gain ports, DB secrets, public network, extra resources or startup dependency',()=>{
  for(const mutate of [
    x=>x.compose.services['document-parser'].ports=['8091:8091'],
    x=>x.compose.services['document-parser'].environment.MYSQL_DSN='forbidden',
    x=>x.compose.services['document-parser'].env_file=['backend.env'],
    x=>x.compose.services['document-parser'].volumes=['./private:/secrets:ro'],
    x=>x.compose.services['document-parser'].networks.push('data'),
    x=>x.compose.networks.document_parse.internal=false,
    x=>x.compose.services['document-parser'].cpus=2,
    x=>x.compose.services['document-parser'].memswap_limit='1g',
    x=>x.compose.services['document-parser'].read_only=false,
    x=>x.compose.services.backend.depends_on={'document-parser':{condition:'service_healthy'}},
  ]) {const x=inputs();mutate(x);assert.throws(()=>validateBatch(x))}
})

test('DI-SC-19 local OCR extension binds provenance, exclusive network, independent credentials and fixed limits',()=>{
  for(const mutate of [
    x=>x.registry.changes.find(c=>c.id==='04E').local_extension.status='reviewed',
    x=>delete x.registry.changes.find(c=>c.id==='04E').local_extension,
    x=>x.compose.services['document-ocr'].ports=['8092:8092'],
    x=>x.compose.services['document-ocr'].environment.DOCUMENT_PARSER_TOKEN='forbidden',
    x=>x.compose.services['document-ocr'].environment.MYSQL_DSN='forbidden',
    x=>x.compose.services['document-ocr'].entrypoint=['python','/app/other.py'],
    x=>x.compose.services['document-ocr'].volumes=['./.env:/secrets'],
    x=>x.compose.services['document-ocr'].networks.push('data'),
    x=>x.compose.services.mysql.networks.push('document_ocr'),
    x=>x.compose.networks.document_ocr.internal=false,
    x=>x.compose.services['document-ocr'].mem_limit='1g',
    x=>x.compose.services['document-ocr'].pids_limit=64,
    x=>x.compose.services['document-ocr'].healthcheck.timeout='2s',
    x=>x.compose.services['document-ocr'].read_only=false,
    x=>x.compose.services.backend.depends_on={'document-ocr':{condition:'service_healthy'}},
  ]){const x=inputs();mutate(x);assert.throws(()=>validateBatch(x))}
})

test('DI-SC-19 every real default OCR phase and exact running image is mandatory',()=>{
  for(const phase of ocrHTTPSPhases)for(const change of ['missing','failed','empty','duplicate']) {
    const {reports,inventory}=valid(),steps=reports[evidencePaths[2]].results
    const step=steps.find(s=>s.label==='DI default OCR '+phase)
    if(change==='missing')steps.splice(steps.indexOf(step),1)
    if(change==='failed')step.exit_code=1
    if(change==='empty')step.output=''
    if(change==='duplicate')steps.push(structuredClone(step))
    assert.throws(()=>validateRuntimeEvidence(reports,1000,3000,inventory))
  }
  for(const mutate of [s=>s.ocr_image='sha256:'+'b'.repeat(64),s=>s.database_secrets=true,s=>s.network_members.push('mysql'),s=>s.memory_bytes*=2]) {
    const {reports,inventory}=valid();mutate(reports[evidencePaths[2]].results.find(s=>s.label==='DI-SC-19 actual OCR service isolation'))
    assert.throws(()=>validateRuntimeEvidence(reports,1000,3000,inventory))
  }
})

test('DI-SC-23/24 model gateway cannot expose keys, the wallet, SQL or public access to the backend',()=>{
  for(const mutate of [
    x=>x.compose.services['model-gateway'].ports=['8093:8093'],
    x=>x.compose.services['model-gateway'].environment={EMBEDDING_API_KEY:'forbidden'},
    x=>x.compose.services['model-gateway'].networks.push('data'),
    x=>x.compose.services.backend.networks.push('semantic_egress'),
    x=>x.compose.services.mysql.networks.push('semantic_model'),
    x=>x.compose.networks.semantic_model.internal=false,
    x=>x.compose.services.backend.env_file.push('${IDENTITY_STATE_DIR:?Provide IDENTITY_STATE_DIR}/model-gateway.env'),
    x=>x.compose.services['model-gateway'].volumes[1].read_only=false,
    x=>x.compose.volumes['model-budget'].name='replacement-wallet',
    x=>x.compose.volumes['model-binding'].external=false,
    x=>x.compose.services['model-gateway'].mem_limit='256m',
    x=>x.compose.services['model-gateway'].read_only=false,
    x=>x.compose.services.backend.depends_on={'model-gateway':{condition:'service_healthy'}},
  ]){const x=inputs();mutate(x);assert.throws(()=>validateBatch(x))}
})

test('DO-SC-11/12 the actual gateway image must match its same-round audit',()=>{
  for(const change of ['missing','changed']){
    const {reports,inventory}=valid(),images=reports[evidencePaths[2]].results.find(s=>s.images).images
    const index=images.findIndex(s=>s.service==='model-gateway')
    if(change==='missing')images.splice(index,1)
    else images[index].image_id='sha256:'+'b'.repeat(64)
    assert.throws(()=>validateRuntimeEvidence(reports,1000,3000,inventory))
  }
})

test('DI-SC-23/24 all real semantic HTTPS phases must run and remain bound to actual audit and synthetic wallet',()=>{
  for(const phase of semanticHTTPSPhases)for(const change of ['missing','failed','empty','duplicate']){
    const {reports,inventory}=valid(),steps=reports[evidencePaths[2]].results,step=steps.find(s=>s.label==='DI default semantic '+phase)
    if(change==='missing')steps.splice(steps.indexOf(step),1)
    if(change==='failed')step.exit_code=1
    if(change==='empty')step.output=''
    if(change==='duplicate')steps.push(structuredClone(step))
    assert.throws(()=>validateRuntimeEvidence(reports,1000,3000,inventory))
  }
  for(const mutate of [s=>s.project_wallet_mounted=true,s=>s.provider_calls=1,s=>s.fixture_egress_internal=false,s=>s.metadata_readonly=false,s=>s.backend_model_inputs=7,s=>s.image_id='sha256:'+'b'.repeat(64),s=>s.internal_model_members.push('mysql')]){
    const {reports,inventory}=valid();mutate(reports[evidencePaths[2]].results.find(s=>s.label==='DI-SC-23/24 actual synthetic gateway isolation'))
    assert.throws(()=>validateRuntimeEvidence(reports,1000,3000,inventory))
  }
  for(const field of ['charged','held','attempts']){
    const {reports,inventory}=valid();reports[evidencePaths[2]].results.find(s=>s.label==='DI-SC-24 synthetic wallet retained through default restart without model calls')[field]=1
    assert.throws(()=>validateRuntimeEvidence(reports,1000,3000,inventory))
  }
})

test('DO-SC-11/12 current report fixtures require seven immutable artifact IDs; fixtures are structural tests only', () => {
  const { reports, inventory } = valid()
  assert.equal(validateRuntimeEvidence(reports, 1000, 3000, inventory).length, 7)
})

test('DO-SC-11/13 stale/missing/failed evidence, source mismatch and high vulnerabilities block', () => {
  const cases = [
    r => { delete r[evidencePaths[3]] },
    r => { r[evidencePaths[0]].time = new Date(999).toISOString() },
    r => { r[evidencePaths[0]].time = new Date(3001).toISOString() },
    r => { r[evidencePaths[2]].exit_code = 1 },
    r => { r[evidencePaths[2]].errors = ['failure'] },
    r => { r[evidencePaths[0]].source_dockerfile_sha256 = 'wrong' },
    r => { r[evidencePaths[1]].summaries[0].HIGH = 1 },
    r => { r[evidencePaths[1]].summaries[0].image_id = 'mutable:tag' },
    r => { r[evidencePaths[2]].results = r[evidencePaths[2]].results.filter(s => !s.images) },
    r => { r[evidencePaths[2]].results.find(s => s.images).images[0].image_id = 'sha256:' + 'b'.repeat(64) },
    r => { r[evidencePaths[3]].results.pop() },
  ]
  for (const mutate of cases) { const { reports, inventory } = valid(); mutate(reports); assert.throws(() => validateRuntimeEvidence(reports, 1000, 3000, inventory)) }
})

test('DO-SC-11/12 every real05 SQL/worker suite and recovery step is mandatory; zero exit without tests is insufficient', () => {
  for (const name of assignmentTests) {
    for (const replacement of ['', `--- SKIP: ${name} (0.01s)`, `--- FAIL: ${name} (0.01s)`, `--- PASS: ${name}Extra (0.01s)`]) {
      const { reports, inventory } = valid()
      const step = reports[evidencePaths[3]].results[0]
      step.output = step.output.replace(`--- PASS: ${name} (0.01s)`, replacement)
      assert.throws(() => validateRuntimeEvidence(reports, 1000, 3000, inventory), name)
    }
  }
  for (const label of assignmentRecoverySteps) {
    for (const state of ['missing', 'failed', 'duplicate']) {
      const { reports, inventory } = valid()
      const results = reports[evidencePaths[3]].results
      const step = results.find(s => s.label === label)
      if (state === 'missing') results.splice(results.indexOf(step), 1)
      else if (state === 'failed') step.exit_code = 1
      else results.push(structuredClone(step))
      assert.throws(() => validateRuntimeEvidence(reports, 1000, 3000, inventory), label)
    }
  }
})

test('DO-SC-12 each real HTTPS phase must prove05 pending persistence, without failed/skipped/nested substitute tests', () => {
  for (const label of assignmentHTTPSPhases) {
    for (const mutate of [
      s => { s.exit_code = 1 },
      s => { s.output = '' },
      s => { s.output = s.output.replace('durable 202', 'fake success') },
      s => { s.output = s.output.replace('--- PASS:', '    --- PASS:') },
      s => { s.output += '\n    --- SKIP: TestIDFWiring/persistence (0.01s)' },
    ]) {
      const { reports, inventory } = valid()
      mutate(reports[evidencePaths[2]].results.find(s => s.label === label))
      assert.throws(() => validateRuntimeEvidence(reports, 1000, 3000, inventory), label)
    }
  }
})

test('DO-SC-12 backup success text and duplicate HTTPS phases cannot substitute for real complete evidence', () => {
  for (const mutate of [
    r => { r[evidencePaths[3]].results.find(s => s.label === assignmentRecoverySteps.at(-1)).output = 'command exited zero' },
    r => { r[evidencePaths[2]].results.push(structuredClone(r[evidencePaths[2]].results.find(s => s.label === assignmentHTTPSPhases[0]))) },
  ]) {
    const { reports, inventory } = valid()
    mutate(reports)
    assert.throws(() => validateRuntimeEvidence(reports, 1000, 3000, inventory))
  }
})

test('DO-SC-11/12 repeated required top-level PASS records cannot satisfy unique real05 execution evidence', () => {
  for (const name of assignmentTests) {
    const { reports, inventory } = valid()
    reports[evidencePaths[3]].results[0].output += `\n--- PASS: ${name} (0.02s)`
    assert.throws(() => validateRuntimeEvidence(reports, 1000, 3000, inventory), name)
  }
  for (const label of assignmentHTTPSPhases) {
    const { reports, inventory } = valid()
    reports[evidencePaths[2]].results.find(s => s.label === label).output += '\n--- PASS: TestIDFWiring (0.02s)'
    assert.throws(() => validateRuntimeEvidence(reports, 1000, 3000, inventory), label)
  }
})

test('DO-SC-03/11 npm verify retains the original three real programs and CI retains the new summary', () => {
  assert.deepEqual(runtimeSteps, ['scripts/verify-image-audits.mjs', 'scripts/verify-skeleton.mjs', 'scripts/verify-identity.mjs'])
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  assert.equal(pkg.scripts.verify, 'node scripts/verify-service-batches.mjs')
  assert.ok(expandApplicationChecks(pkg.scripts.check,pkg.scripts).includes('npm run check:service-batches'))
  assert.ok(readFileSync('.github/workflows/check.yml', 'utf8').includes('output/service-batches/results.json'))
})

test('DO-SC-11 exact audited IDs are selected with no pulls; incomplete/unsafe scans cannot start runtime', () => {
  const { reports, inventory } = valid()
  const select = () => auditedImageServices(reports[evidencePaths[0]], reports[evidencePaths[1]], inventory)
  const services = select()
  assert.equal(Object.keys(services).length, 7)
  assert.equal(services.mysql.image, reports[evidencePaths[0]].summary.image_id)
  assert.ok(Object.values(services).every(s => s.pull_policy === 'never'))
  for (const mutate of [
    r => { r[evidencePaths[1]].summaries.pop() },
    r => { r[evidencePaths[0]].summary.image_id = 'mysql:latest' },
    r => { r[evidencePaths[1]].summaries[0].HIGH = 1 },
    r => { r[evidencePaths[0]].exit_code = 1 },
    r => { r[evidencePaths[1]].summaries[0].dockerfile_sha256 = 'wrong' },
  ]) { const x = valid(); mutate(x.reports); assert.throws(() => auditedImageServices(x.reports[evidencePaths[0]], x.reports[evidencePaths[1]], x.inventory)) }
})

test('DO-SC-11 verification cleanup excludes old reports and unrelated image references', () => {
  const { reports } = valid()
  reports[evidencePaths[0]].retained_tags = ['campus-mysql-audit-0123456789ab:verification']
  assert.equal(retainedImageTags(reports, 1000).length, 1)
  assert.deepEqual(retainedImageTags(reports, 3000), [])
  reports[evidencePaths[0]].retained_tags = ['other-project:latest']
  assert.throws(() => retainedImageTags(reports, 1000))
})
