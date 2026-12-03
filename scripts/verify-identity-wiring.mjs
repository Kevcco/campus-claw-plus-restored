import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { resolve,dirname } from 'node:path'
import { randomBytes } from 'node:crypto'
import { parseEnv } from 'node:util'
import { validateWiringInputs } from './identity-compose.mjs'
import { hostRequest, verifyHostIngress } from './identity-host-ingress.mjs'
import { verificationSubnets } from './verification-subnets.mjs'
import { auditedImageServices, validateBatch, loadBatchInputs } from './service-batches.mjs'
import { wiringTestClient } from './wiring-test-client.mjs'
import { verifyDocumentRuntime } from './document-runtime.mjs'
import {verifyOCRRuntime} from './ocr-runtime.mjs'
import {verifyOCRDefaultBrowser} from './ocr-default-browser.mjs'
import {addSemanticFixture,verifySemanticKeyword} from './semantic-keyword-baseline.mjs'
import {prepareSemanticWiringFixture,cleanupSemanticWiringFixture,verifySemanticWiringIsolation,verifySemanticWiringBudget} from './semantic-wiring-fixture.mjs'
import {validateFormalPreparationParent,validateCorpusContinuationParent,captureFormalPreparation} from './semantic-formal-preparation.mjs'
import {verifySemanticFormalCorpus} from './semantic-formal-corpus.mjs'
import {verifySchema8HTTPS} from './schema8-https-runtime.mjs'
import {prepareSemanticBrowserFixture,verifySemanticBrowserIsolation,verifySemanticDefaultBrowser} from './semantic-default-browser.mjs'

const useAuditedImages = process.argv.includes('--audited-images')
const separateRollback8 = process.argv.includes('--separate-rollback8')
const browserProof=process.argv.includes('--browser-proof')
const keywordProof=process.argv.includes('--keyword-proof')
const formalPreparationFlags=['--formal-preparation','--formal-preparation-v2'].filter(x=>process.argv.includes(x));assert.ok(formalPreparationFlags.length<=1)
const formalPreparation=formalPreparationFlags.length===1,formalPreparationVersion=process.argv.includes('--formal-preparation-v2')?2:1
const semanticFlags=['--semantic-browser-proof','--semantic-browser-proof-v2','--semantic-browser-proof-v3','--semantic-browser-proof-v4','--semantic-browser-proof-v5','--semantic-browser-proof-v6','--semantic-browser-proof-v7'].filter(f=>process.argv.includes(f))
assert.ok(semanticFlags.length<=1)
const semanticBrowserVersion=semanticFlags[0]?.endsWith('v7')?7:semanticFlags[0]?.endsWith('v6')?6:semanticFlags[0]?.endsWith('v5')?5:semanticFlags[0]?.endsWith('v4')?4:semanticFlags[0]?.endsWith('v3')?3:semanticFlags[0]?.endsWith('v2')?2:1
const semanticBrowserProof=semanticFlags.length===1
assert.ok(process.argv.slice(2).every(a=>['--audited-images','--separate-rollback8','--browser-proof','--keyword-proof','--formal-preparation','--formal-preparation-v2','--semantic-browser-proof','--semantic-browser-proof-v2','--semantic-browser-proof-v3','--semantic-browser-proof-v4','--semantic-browser-proof-v5','--semantic-browser-proof-v6','--semantic-browser-proof-v7'].includes(a)))
assert.ok(!separateRollback8 || useAuditedImages && process.argv.length === 4, 'Separate rollback applies only to the default audited suite')
assert.ok(!semanticBrowserProof || useAuditedImages && !browserProof && !keywordProof,'Real semantic browser requires its audited one-shot runner')

assert.ok(!formalPreparation||useAuditedImages&&keywordProof&&!browserProof&&!semanticBrowserProof)
if(formalPreparation)(formalPreparationVersion===2?validateCorpusContinuationParent:validateFormalPreparationParent)()

const { goImage } = JSON.parse(readFileSync('scripts/toolchain.json', 'utf8'))
const id = 'campus-wiring-' + randomBytes(6).toString('hex')
const directory = resolve('output/identity-wiring', id)
assert.equal(dirname(directory),resolve('output/identity-wiring'))
mkdirSync(directory, { recursive: true, mode: 0o700 })
const evidence = []
const errors = []
let validContainer, repeatPassword, modelFixtureAttempted=false
let secrets = [], failed = false, configured = false, createdNetwork = false, env = {}
const redact = text => secrets.reduce((out, s) => out.split(s).join('<redacted>'), text).replaceAll(directory, '<fixture-directory>')
function run(label, args, { input, expected = 0, timeout = 300000, environment, sensitiveOutput=false } = {}) {
  const started = performance.now()
  const result = spawnSync('docker', args, { encoding: 'utf8', timeout, input, env: environment ?? process.env, maxBuffer: 8*1024*1024 })
  evidence.push({ label, exit_code: result.status, expected, duration_ms: Math.round(performance.now()-started), output: sensitiveOutput?'Private fixture output omitted':redact((result.stdout ?? '') + (result.stderr ?? '')) })
  if (expected === 'nonzero' ? result.status === 0 || result.status === null : result.status !== expected) throw new Error(`${label}: unexpected exit status; sanitized evidence saved`)
  console.log(`${label}: PASS (exit ${result.status})`)
  return result.stdout ?? ''
}
const goArgs = ['run', '--rm', '-e', 'GOTOOLCHAIN=local', '-v', 'campus-claw-plus-go-modules:/go/pkg/mod', '-v', 'campus-claw-plus-go-cache:/root/.cache/go-build', '--mount', `type=bind,source=${resolve('backend')},target=/src,readonly`, '-w', '/src']
const composeArgs = ['compose', '--project-name', id, '--env-file', resolve(directory, 'compose.env'), '--file', 'compose.yaml', '--file', resolve(directory,'network-override.json')]
const compose = (label, args, options = {}) => run(label, [...composeArgs,
  ...(useAuditedImages && args[0] === 'up' ? ['up', '--no-build', '--pull', 'never', ...args.slice(1)] : args)],
  { ...options, environment: { ...process.env, ...env, ...options.overrides } })
const runWiringTest = wiringTestClient({directory,goArgs,goImage,run})
const documentHTTPClient = phase => {
  const path=resolve(directory,'document-http-proof.json')
  if(!existsSync(path))writeFileSync(path,'{}',{flag:'wx',mode:0o600})
  // Separate real test-client source from the original ten-login/IP regression.
  // No forged forwarding headers and no rate-limit reset or relaxed threshold.
  const parts=env.IDENTITY_PROXY_IP.split('.');parts[3]=String(Number(parts[3])-1)
  runWiringTest('DI public HTTPS '+phase,'documents',['--network',id,'--ip',parts.join('.'),'-e','DOCUMENT_HTTP_STAGE='+phase,
    '--mount',`type=bind,source=${directory},target=/fixtures`,
    '--mount',`type=bind,source=${resolve('document-parser/testdata/acceptance-v1')},target=/corpus,readonly`])
}
const ocrHTTPClient = phase => {
  const path=resolve(directory,'ocr-runtime-proof.json')
  if(!existsSync(path))writeFileSync(path,'{}',{flag:'wx',mode:0o600})
  const parts=env.IDENTITY_PROXY_IP.split('.');parts[3]=String(Number(parts[3])-2)
  runWiringTest('DI default OCR '+phase,'ocr',['--network',id,'--ip',parts.join('.'),'-e','OCR_RUNTIME_STAGE='+phase,
    '--mount',`type=bind,source=${directory},target=/fixtures`,
    '--mount',`type=bind,source=${resolve('document-parser/testdata/ocr-v1/development-positive')},target=/ocr-input,readonly`],110000)
}
const semanticHTTPClient = phase => {
  const path=resolve(directory,'semantic-default-proof.json')
  if(!existsSync(path))writeFileSync(path,'{}',{flag:'wx',mode:0o600})
  const parts=env.IDENTITY_PROXY_IP.split('.');parts[3]=String(Number(parts[3])-3)
  runWiringTest('DI default semantic '+phase,'semantic',['--network',id,'--ip',parts.join('.'),'-e','SEMANTIC_DEFAULT_STAGE='+phase,
    '--mount',`type=bind,source=${directory},target=/fixtures`],45000)
}
const client = (phase, label) => {
  runWiringTest(label, 'identity', ['--network', phase==='lookup'?id+'_data':id, '-e', `WIRING_EXPECT=${phase}`, '--mount', `type=bind,source=${directory},target=/fixtures`])
  const proof = resolve(directory, 'credential-proof')
  if (existsSync(proof)) secrets.push(...JSON.parse(readFileSync(proof, 'utf8')))
}
try {
  run('generate disposable wiring credentials/certificates', [...goArgs, '--network', 'none', '--mount', `type=bind,source=${directory},target=/fixtures`, goImage, 'go', 'run', './internal/integration/fixture', '/fixtures'])
  const app = parseEnv(readFileSync(resolve(directory, 'test.env'), 'utf8'))
  secrets = [...Object.values(app).flatMap(s => [...s.matchAll(/idf_(?:app|migration):([^@]+)@/g)].map(m => m[1])), readFileSync(resolve(directory, 'root-password'), 'utf8')]
  assert.ok(app.DOCUMENT_PARSER_TOKEN)
  assert.ok(app.DOCUMENT_OCR_TOKEN && app.DOCUMENT_OCR_TOKEN !== app.DOCUMENT_PARSER_TOKEN)
  secrets.push(app.DOCUMENT_PARSER_TOKEN,app.DOCUMENT_OCR_TOKEN)
  const password = randomBytes(24).toString('hex')
  const secondPassword = randomBytes(24).toString('hex')
  repeatPassword = secondPassword
  secrets.push(password, secondPassword)
  const seed = { classes: [{ key: 'wiring-a', name: 'Wiring A' }, { key: 'wiring-b', name: 'Wiring B' }], users: [{ username: 'wiring-teacher', password, role: 'teacher', class_keys: ['wiring-a', 'wiring-b'] }, ...[['wiring-student-a','student',['wiring-a']],['wiring-student-a2','student',['wiring-a']],['wiring-student-b','student',['wiring-b']],['wiring-teacher-b','teacher',['wiring-b']]].map(([username,role,class_keys])=>{const password=randomBytes(24).toString('hex');secrets.push(password);return {username,password,role,class_keys}})] }
  seed.classes.push({key:'document-a',name:'Document A'},{key:'document-b',name:'Document B'})
  for(const [username,role,class_keys] of [
    ['document-teacher','teacher',['document-a','document-b']],['document-teacher-b','teacher',['document-b']],
    ['document-student-a','student',['document-a']],['document-student-a2','student',['document-a']],['document-student-b','student',['document-b']]]) {
    const password=randomBytes(24).toString('hex');secrets.push(password);seed.users.push({username,role,class_keys,password})
  }
  const documentSeed={classes:seed.classes.splice(2),users:seed.users.splice(5)}
  documentSeed.classes.push({key:'ocr-a',name:'OCR A'},{key:'ocr-b',name:'OCR B'})
  documentSeed.classes.push({key:'semantic-empty-a',name:'Semantic empty A'},{key:'semantic-empty-b',name:'Semantic empty B'})
  for(const [username,role,class_keys]of [['semantic-empty-teacher','teacher',['semantic-empty-a']],['semantic-empty-student','student',['semantic-empty-a']],['semantic-other-teacher','teacher',['semantic-empty-b']]]){
    const password=randomBytes(24).toString('hex');secrets.push(password);documentSeed.users.push({username,role,class_keys,password})
  }
  for(const [username,role,class_keys] of [['ocr-teacher','teacher',['ocr-a','ocr-b']],['ocr-teacher-b','teacher',['ocr-b']],['ocr-student-a','student',['ocr-a']],['ocr-student-b','student',['ocr-b']]]) {
    const password=randomBytes(24).toString('hex');secrets.push(password);documentSeed.users.push({username,role,class_keys,password})
  }
  if(browserProof){
    documentSeed.classes.push({key:'browser-ocr-a',name:'Browser OCR A'},{key:'browser-ocr-b',name:'Browser OCR B'})
    for(const [username,role,class_keys]of [['browser-ocr-teacher','teacher',['browser-ocr-a','browser-ocr-b']],['browser-ocr-student-a','student',['browser-ocr-a']],['browser-ocr-student-b','student',['browser-ocr-b']],['browser-ocr-teacher-b','teacher',['browser-ocr-b']]]){
      const password=randomBytes(24).toString('hex');secrets.push(password);documentSeed.users.push({username,role,class_keys,password})
    }
  }

  if(keywordProof)addSemanticFixture(documentSeed,secrets,()=>randomBytes(24).toString('hex'))
  if(semanticBrowserProof){const password=randomBytes(24).toString('hex');secrets.push(password);documentSeed.users.push({username:'semantic-other-student',password,role:'student',class_keys:['semantic-empty-b']})}
  if(semanticBrowserProof&&semanticBrowserVersion===4){
    documentSeed.classes.push({key:'semantic-control-a',name:'Semantic control A'})
    for(const[username,role]of [['semantic-control-teacher','teacher'],['semantic-control-student','student']]){const password=randomBytes(24).toString('hex');secrets.push(password);documentSeed.users.push({username,role,password,class_keys:['semantic-control-a']})}
  }
  writeFileSync(resolve(directory,'document-seed.json'),JSON.stringify(documentSeed),{mode:0o600})
  writeFileSync(resolve(directory, 'seed.json'), JSON.stringify(seed), { mode: 0o600 })
  // Choose an explicit free subnet even when Docker's automatic pools are full.
  // Inventory only; never remove unrelated networks. A concurrent allocation fails closed.
  const proxyIds=run('inventory existing networks for own proxy',['network','ls','-q']).trim().split(/\s+/)
  const proxyRanges=run('inspect allocated prefixes for own proxy',['network','inspect','--format','{{range .IPAM.Config}}{{.Subnet}} {{end}}',...proxyIds])
  const proxySubnet=verificationSubnets([...proxyRanges.matchAll(/(\d+\.\d+\.\d+\.\d+)\/(\d+)/g)].map(m=>m[0]),1)[0]
  const ipam={Subnet:proxySubnet,Gateway:proxySubnet.replace('.0/24','.1')}
  run('create explicit isolated proxy subnet', ['network', 'create', '--internal', '--subnet', ipam.Subnet, '--gateway', ipam.Gateway, id]); createdNetwork = true
  // Reserve the last usable address. Docker allocates dynamic peers from the
  // start, including preview created before gateway by depends_on.
  const [base, prefix] = ipam.Subnet.split('/')
  const octets = base.split('.').map(Number)
  const start = (octets[0]*2**24 + octets[1]*2**16 + octets[2]*256 + octets[3]) >>> 0
  const address = ((start | (2 ** (32 - Number(prefix)) - 1)) - 1) >>> 0
  const ip = [address>>>24, address>>>16&255, address>>>8&255, address&255].join('.')
  env = { HTTP_PORT: '18080', IDENTITY_STATE_DIR: directory, IDENTITY_PROXY_NETWORK: id, IDENTITY_PROXY_IP: ip, IDENTITY_HTTPS_HOST: 'campus.test', IDENTITY_HTTPS_PORT: '0', HTTPS_CERT_FILE: resolve(directory, 'https.pem'), HTTPS_KEY_FILE: resolve(directory, 'https.key'), DOCUMENT_PARSER_URL: app.DOCUMENT_PARSER_URL, DOCUMENT_PARSER_TOKEN: app.DOCUMENT_PARSER_TOKEN, DOCUMENT_OCR_URL:app.DOCUMENT_OCR_URL, DOCUMENT_OCR_TOKEN:app.DOCUMENT_OCR_TOKEN }
  // A host may have exhausted Docker's automatic pools. Override only this
  // disposable project's internal data subnet; preserve services and policy.
  const ids=spawnSync('docker',['network','ls','-q'],{encoding:'utf8',timeout:30000})
  if(ids.status!==0)throw new Error('Network inventory unavailable')
  const inventory=spawnSync('docker',['network','inspect','--format','{{range .IPAM.Config}}{{.Subnet}} {{end}}',...ids.stdout.trim().split(/\s+/)],{encoding:'utf8',timeout:30000})
  if(inventory.status!==0)throw new Error('Network prefix inventory unavailable')
  const occupied = [...inventory.stdout.matchAll(/(\d+\.\d+\.\d+\.\d+)\/(\d+)/g)].map(m => m[0])
  const [dataSubnet, ingressSubnet, documentSubnet,ocrSubnet,modelSubnet,modelEgressSubnet] = verificationSubnets(occupied,6)
  modelFixtureAttempted=!semanticBrowserProof
  const modelVolumes=semanticBrowserProof?prepareSemanticBrowserFixture({id,directory,secrets,version:semanticBrowserVersion}):prepareSemanticWiringFixture({id,directory,run,secrets})
  writeFileSync(resolve(directory,'network-override.json'),JSON.stringify({volumes:modelVolumes,networks:{
    data:{ipam:{config:[{subnet:dataSubnet}]}},
    ingress:{ipam:{config:[{subnet:ingressSubnet}]}},
    document_parse:{ipam:{config:[{subnet:documentSubnet}]}},
    document_ocr:{ipam:{config:[{subnet:ocrSubnet}]}},
    semantic_model:{ipam:{config:[{subnet:modelSubnet}]}},
    semantic_egress:{internal:!semanticBrowserProof,ipam:{config:[{subnet:modelEgressSubnet}]}},
  }}))
  validateWiringInputs(env, { ephemeral: true })
  const envText = object => Object.entries(object).map(([k,v]) => `${k}=${JSON.stringify(v)}`).join('\n') + '\n'
  writeFileSync(resolve(directory, 'compose.env'), envText(env), { mode: 0o600 })
  writeFileSync(resolve(directory, 'admin.env'), envText(Object.fromEntries(['MYSQL_DSN','MYSQL_MIGRATION_DSN','MYSQL_CA_FILE'].map(k=>[k,app[k]]))), { mode: 0o600 })
  const backend = { MYSQL_DSN: app.MYSQL_DSN, MYSQL_CA_FILE: app.MYSQL_CA_FILE, AUTH_TRUSTED_ORIGIN: 'https://campus.test' }
  writeFileSync(resolve(directory, 'backend.env'), envText(backend), { mode: 0o600 })
  configured = true
  compose('validate explicit candidate compose', ['--profile', 'tools', 'config', '--quiet'])
  compose('SC-09 missing HTTP_PORT is rejected before startup', ['config', '--quiet'], { expected: 'nonzero', overrides: { HTTP_PORT: '' } })
  compose('missing HTTPS key is rejected before startup', [ 'config', '--quiet'], { expected: 'nonzero', overrides: { HTTPS_KEY_FILE: '' } })
  for(const key of ['DOCUMENT_PARSER_URL','DOCUMENT_PARSER_TOKEN','DOCUMENT_OCR_URL','DOCUMENT_OCR_TOKEN']) {
    compose('DI-SC-14 missing '+key+' rejects Compose', ['config','--quiet'], {expected:'nonzero',overrides:{[key]:''}})
  }
} catch (error) {
  failed = true; errors.push(redact(error.message)); console.error(redact(error.message))
}
// Continue below only after fixture/config preparation; all failures still clean up.
try {
  if (failed) throw new Error('Wiring preparation failed')
  if (useAuditedImages) {
    const services = auditedImageServices(JSON.parse(readFileSync('output/mysql-image-verify/results.json')),
      JSON.parse(readFileSync('output/application-image-verify/results.json')), validateBatch(loadBatchInputs()))
    const path = resolve(directory, 'network-override.json')
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path)), services }))
    evidence.push({ label: 'DO-SC-11 exact audited artifacts selected; rebuild/pull disabled for runtime', exit_code: 0, services })
  } else {
    compose('build pinned MySQL, offline admin and production applications', ['--profile', 'tools', 'build', 'mysql', 'admin', 'backend', 'frontend','document-parser','document-ocr','model-gateway'])
  }
  compose('start fresh persistent MySQL', ['up', '-d', '--wait', '--wait-timeout', '120', 'mysql'])
  compose('offline migrations', ['run', '--rm', '-T', 'admin', 'migrate'])
  compose('offline manifest/schema check', ['run', '--rm', '-T', 'admin', 'check'])
  const adminFile = resolve(directory, 'admin.env')
  const originalAdmin = readFileSync(adminFile, 'utf8')
  try {
    // A valid PEM from a different leaf is not the database's trusted CA.
    writeFileSync(adminFile, originalAdmin.replace('/fixtures/ca.pem', '/fixtures/not-the-ca.pem'))
    compose('database CA file missing is rejected', ['run', '--rm', '-T', 'admin', 'check'], { expected: 'nonzero' })
  } finally { writeFileSync(adminFile, originalAdmin) }
  const caFile = resolve(directory, 'ca.pem')
  const originalCA = readFileSync(caFile)
  try {
    // The fixture generator runs as container root. Replace the public CA file
    // through the caller-owned directory rather than requiring host write UID.
    rmSync(caFile)
    writeFileSync(caFile, readFileSync(resolve(directory, 'https.pem')))
    compose('valid but wrong database trust certificate is rejected', ['run', '--rm', '-T', 'admin', 'check'], { expected: 'nonzero' })
  } finally { writeFileSync(caFile, originalCA) }
  const seed = JSON.parse(readFileSync(resolve(directory, 'seed.json'), 'utf8'))
  compose('offline initialize via stdin', ['run', '--rm', '-T', 'admin', 'initialize'], { input: JSON.stringify(seed) })
  seed.users[0].password = repeatPassword
  compose('repeat initialize does not replace existing password', ['run', '--rm', '-T', 'admin', 'initialize'], { input: JSON.stringify(seed) })
  compose('initialize separate public Document actors', ['run','--rm','-T','admin','initialize'], {input:readFileSync(resolve(directory,'document-seed.json'),'utf8')})
  client('lookup', 'trusted fixture class lookup on database-only network')
  compose('start isolated Go and HTTPS frontend', [ 'up', '-d', '--wait', '--wait-timeout', '90', 'backend', 'frontend','document-parser','document-ocr','model-gateway'])
  if(semanticBrowserProof)verifySemanticBrowserIsolation({id,directory,compose,run,evidence})
  else verifySemanticWiringIsolation({id,directory,compose,run,evidence})
  const frontend = compose('resolve only this project HTTPS frontend', ['ps', '-q', 'frontend']).trim()
  assert.match(frontend, /^[a-f0-9]{64}$/)
  const ports = JSON.parse(run('inspect only published HTTPS binding', ['inspect', '--format', '{{json .NetworkSettings.Ports}}', frontend]))
  assert.deepEqual(Object.keys(ports).filter(key => ports[key]?.length), ['443/tcp'])
  assert.equal(ports['443/tcp'].length, 1)
  assert.equal(ports['443/tcp'][0].HostIp, '127.0.0.1')
  const publishedPort = Number(ports['443/tcp'][0].HostPort)
  assert.ok(Number.isInteger(publishedPort) && publishedPort > 0 && publishedPort <= 65535)
  const hostResult = await verifyHostIngress(publishedPort, directory)
  evidence.push({ label: 'IDF-SC-18 actual host loopback HTTPS, CA/SAN and anonymous denial', exit_code: 0, ...hostResult })
  console.log('Actual host published HTTPS and CA/SAN rejection: PASS')
  // Preserve all original process/configuration/HTTP/log/shutdown regression
  // categories on the new default artifact; no skeleton server or alternate health.
  const image = compose('resolve production backend image', ['images', '-q', 'backend']).trim()
  assert.match(image, /^(sha256:)?[a-f0-9]{12,64}$/)
  const runtimeImages = []
  for (const service of ['mysql', 'backend', 'frontend','document-parser','document-ocr','model-gateway']) {
    const container = compose('resolve own ' + service + ' for image validation', ['ps', '-q', service]).trim()
    assert.match(container, /^[a-f0-9]{64}$/)
    const imageId = run('DO-SC-13 record actual ' + service + ' image', ['inspect', '--format', '{{.Image}}', container]).trim()
    assert.match(imageId, /^sha256:[a-f0-9]{64}$/)
    runtimeImages.push({ service, image_id: imageId })
    const config = run('DO-SC-13 inspect ' + service + ' image configuration', ['image', 'inspect', '--format', '{{json .Config}}', imageId])
    const history = run('DO-SC-13 inspect ' + service + ' image history', ['history', '--no-trunc', '--format', '{{.CreatedBy}}', imageId])
    if (secrets.some(secret => config.includes(secret) || history.includes(secret))) throw new Error('Runtime credential found in image metadata')
  }
  const assets = spawnSync('docker', [...composeArgs, 'exec', '-T', 'frontend', 'sh', '-c', 'find /usr/share/nginx/html -type f -exec cat {} +'],
    { encoding: 'utf8', timeout: 15000, env: { ...process.env, ...env }, maxBuffer: 8 * 1024 * 1024 })
  if (assets.status !== 0 || !assets.stdout?.length) throw new Error('Built frontend assets unavailable for private-value check')
  if (secrets.some(secret => assets.stdout.includes(secret)) || /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(assets.stdout)) throw new Error('Private value appeared in built frontend')
  evidence.push({ label: 'DO-SC-13 actual runtime images and frontend exclude generated credentials', exit_code: 0,
    images: runtimeImages, output: 'Image metadata/history and all served asset bytes checked; asset bytes omitted' })
  for (const [name, value] of [['missing', undefined], ['empty', ''], ['whitespace', '   '], ['letters', 'abc'], ['zero', '0'], ['negative', '-1'], ['aboveMaximum', '65536']]) {
    const args = ['run', '--rm', '--network', 'none']
    if(value !== undefined) args.push('-e', 'HTTP_PORT='+value)
    args.push(image)
    const output = run('SC-04/05 production process '+name, args, {expected:'nonzero',timeout:15000})
    const lines = output.trim().split(/\r?\n/).map(x=>JSON.parse(x))
    assert.ok(lines.length && lines.every(x=>x.module==='config' && x.request_id===null))
    assert.match(output,/HTTP_PORT/)
  }
  for(const [key,value] of [['DOCUMENT_PARSER_URL',''],['DOCUMENT_PARSER_URL','http://127.0.0.1:8091'],
    ['DOCUMENT_PARSER_TOKEN',''],['DOCUMENT_PARSER_TOKEN','invalid-private-input'],['DOCUMENT_OCR_URL',''],['DOCUMENT_OCR_URL','http://127.0.0.1:8092'],['DOCUMENT_OCR_TOKEN',''],['DOCUMENT_OCR_TOKEN','invalid-private-input'],['DOCUMENT_OCR_TOKEN',env.DOCUMENT_PARSER_TOKEN]]) {
    const output=compose('DI-SC-14 actual backend invalid '+key+' rejects before listen',
      ['run','--rm','--no-deps','-e',key+'='+value,'backend'],{expected:'nonzero',timeout:15000})
    assert.ok(output.trim().split(/\r?\n/).map(x=>JSON.parse(x)).every(x=>x.module==='config'&&x.request_id===null))
    assert.ok(!output.includes('invalid-private-input'))
  }
  const occupied = compose('SC-07 occupied port rejects second real server', ['exec','-T','backend','/server'], {expected:'nonzero'})
  assert.match(occupied,/HTTP_PORT listen failed/)
  validContainer = compose('SC-06 start real server with trimmed valid port', ['run','-d','--no-deps','-e','HTTP_PORT= 18081 ','backend']).trim()
  assert.match(validContainer,/^[a-f0-9]{64}$/)
  let ready=false
  for(let attempt=0;attempt<20;attempt++){
    const state=run('SC-06 inspect own trimmed-port instance', ['inspect','--format','{{.State.Health.Status}}',validContainer],{timeout:10000}).trim()
    if(state==='healthy'){ready=true;break}
    await new Promise(resolve=>setTimeout(resolve,500))
  }
  assert.ok(ready,'Trimmed-port server never became healthy')
  run('SC-06 active strict probe succeeds', ['exec',validContainer,'/server','--healthcheck'])
  run('remove only trimmed-port test instance', ['rm','-f',validContainer]); validContainer=undefined
  client('up', 'SC-01/02/03 real same-origin HTTPS, unique health, TLS rejection, login and revoked access')
  const logs = compose('capture sanitized Go request logs', ['logs', '--no-color', '--no-log-prefix', 'backend'])
  const rid = readFileSync(resolve(directory, 'request-proof'), 'utf8')
  const parsedLogs=logs.split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s))
  const requestLog=parsedLogs.find(row=>row.request_id===rid && row.path==='/api/v1/auth/login')
  assert.ok(requestLog,'SC-16/17 request id correlation')
  for(const key of ['ts','level','module','message','method','status','duration_ms']) assert.ok(key in requestLog)
  assert.ok(parsedLogs.some(row=>row.message==='server started' && row.request_id===null))
  assert.ok(!logs.includes('untrusted-client-value') && !logs.includes('verification-private'))
  if (secrets.some(secret => logs.includes(secret))) throw new Error('secret appeared in application log')
  const verifyWorkerAfterDatabaseRecovery = await verifyDocumentRuntime({ id, directory, compose, run, client, documentHTTPClient, runWiringTest, evidence })
  await verifyOCRRuntime({id,compose,run,evidence,ocrHTTPClient})
  semanticHTTPClient('main')
  compose('stop database only', ['stop', '--timeout', '15', 'mysql'])
  client('down', 'real database-down health 503 and login 503 without credentials')
  const downProbeStarted = performance.now()
  compose('DO-SC-12 production probe rejects real database outage', ['exec', '-T', 'backend', '/server', '--healthcheck'], { expected: 'nonzero', timeout: 5000 })
  const downHealth = await hostRequest({ port: publishedPort, ca: readFileSync(resolve(directory, 'ca.pem')) })
  assert.equal(downHealth.status, 503)
  assert.deepEqual(JSON.parse(downHealth.body), { status: 'error', dependencies: { mysql: 'down' } })
  assert.match(downHealth.headers['x-request-id'], /^[a-f0-9]{32}$/)
  const staticPage = await hostRequest({ port: publishedPort, ca: readFileSync(resolve(directory, 'ca.pem')), path: '/' })
  assert.equal(staticPage.status, 200)
  assert.match(staticPage.body, /<html[\s>]/i)
  evidence.push({ label: 'DO-SC-12 DB-down host503 and independent static homepage200', exit_code: 0,
    duration_ms: Math.round(performance.now()-downProbeStarted), health_status: downHealth.status, static_status: staticPage.status })
  compose('restore database', ['up', '-d', '--wait', '--wait-timeout', '90', 'mysql'])
  client('persist', 'account and class persist after database restart')
  verifyWorkerAfterDatabaseRecovery()
  ocrHTTPClient('persist')
  semanticHTTPClient('persist')
  compose('remove candidate containers while retaining named data volume', [ 'down', '--timeout', '15'])
  client('stopped', 'SC-10 stopped production HTTP and HTTPS are unreachable')
  await assert.rejects(hostRequest({ port: publishedPort, ca: readFileSync(resolve(directory, 'ca.pem')) }),
    error => ['ECONNREFUSED', 'ECONNRESET'].includes(error.code))
  evidence.push({ label: 'SC-10 stopped host published HTTPS is unreachable', exit_code: 0 })
  compose('recreate MySQL on retained volume', ['up', '-d', '--wait', '--wait-timeout', '90', 'mysql'])
  compose('recreated database migration state unchanged', ['run', '--rm', '-T', 'admin', 'check'])
  compose('recreate isolated HTTPS path', [ 'up', '-d', '--wait', '--wait-timeout', '90', 'backend', 'frontend','document-parser','document-ocr','model-gateway'])
  const recreated = compose('resolve recreated HTTPS frontend', ['ps', '-q', 'frontend']).trim()
  const recreatedPorts = JSON.parse(run('inspect recreated host binding', ['inspect', '--format', '{{json .NetworkSettings.Ports}}', recreated]))
  assert.equal(recreatedPorts['443/tcp'][0].HostIp, '127.0.0.1')
  const recreatedHost = await verifyHostIngress(Number(recreatedPorts['443/tcp'][0].HostPort), directory)
  evidence.push({ label: 'IDF-SC-18 recreated host HTTPS remains reachable', exit_code: 0, ...recreatedHost })
  client('persist', 'same account and original password after full container recreation')
  documentHTTPClient('persist')
  ocrHTTPClient('rebuilt')
  semanticHTTPClient('rebuilt')
  if(browserProof)verifyOCRDefaultBrowser({id,directory,port:Number(recreatedPorts['443/tcp'][0].HostPort),compose,evidence,secrets})
  if(keywordProof){
    (formalPreparation&&formalPreparationVersion===2?verifySemanticFormalCorpus:verifySemanticKeyword)({id,directory,port:Number(recreatedPorts['443/tcp'][0].HostPort),compose,evidence,secrets})
    if(formalPreparation)captureFormalPreparation({id,directory,compose,run,evidence,version:formalPreparationVersion})
  }
  if(semanticBrowserProof)await verifySemanticDefaultBrowser({id,directory,port:Number(recreatedPorts['443/tcp'][0].HostPort),compose,evidence,secrets,version:semanticBrowserVersion})
  else verifySemanticWiringBudget({id,directory,run,evidence})
  const allLogs = compose('check combined logs contain no generated passwords', [ 'logs', '--no-color', '--no-log-prefix'])
  if (secrets.some(secret => allLogs.includes(secret))) throw new Error('secret appeared in service log')
} catch (error) { failed = true; errors.push(redact(error.message)); console.error(redact(error.message)) }
finally {
  if(validContainer) { try { run('cleanup own trimmed-port instance',['rm','-f',validContainer]) } catch {failed=true} }
  if (configured) {
    if (failed) {
      try {
        const privateFile = resolve(directory, 'credential-proof')
        if (existsSync(privateFile)) secrets.push(...JSON.parse(readFileSync(privateFile, 'utf8')))
        compose('failure diagnostics before cleanup', [ 'logs', '--tail', '30', '--no-color', '--no-log-prefix'])
      } catch { /* Original failure and cleanup status still determine exit. */ }
    }
    try { compose('remove only this disposable project and test data volume', ['--profile', 'tools', 'down', '--volumes', '--timeout', '15']) } catch { failed = true }
  }
  if(modelFixtureAttempted){try{cleanupSemanticWiringFixture({id,directory,run,inspect:args=>spawnSync('docker',args,{encoding:'utf8',timeout:15000})})}catch(error){failed=true;errors.push(redact(error.message))}}
  if (createdNetwork) { try { run('remove dedicated proxy network', ['network', 'rm', id]) } catch { failed = true } }
  const output = { time: new Date().toISOString(), scope: 'default production Compose and real cmd/server with disposable credentials/CA; optional explicit native browser and keyword proofs; no operator deployment claim',browser_proof_requested:browserProof,keyword_proof_requested:keywordProof,semantic_browser_proof_requested:semanticBrowserProof, results: evidence, errors, exit_code: failed ? 1 : 0 }
  // Fixtures and all private keys are removed even on failure. Keep sanitized proof only.
  assert.equal(dirname(directory),resolve('output/identity-wiring'))
  if (existsSync(directory)) rmSync(directory, { recursive: true, force: true })
  writeFileSync('output/identity-wiring/results.json', JSON.stringify(output, null, 2) + '\n')
}
if(!failed&&useAuditedImages&&!separateRollback8&&!browserProof&&!keywordProof&&!semanticBrowserProof){
  const path='output/identity-wiring/results.json',report=JSON.parse(readFileSync(path))
  try{report.schema8_https_rollback=await verifySchema8HTTPS()}catch(error){failed=true;report.exit_code=1;report.errors.push(error.message)}
  writeFileSync(path,JSON.stringify(report,null,2)+'\n')
}
process.exitCode = failed ? 1 : 0
