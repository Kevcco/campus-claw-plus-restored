import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { validateApplicationScan } from './application-image-report.mjs'
import { auditCache, databaseArgs, scanner } from './verify-image-audits.mjs'
import {prepareRuntimeContext} from './ocr-runtime-context.mjs'
import {prepareDefaultGatewayContext} from './model-gateway-context.mjs'
import {validateFrontendInventory} from './frontend-maintenance-current.mjs'

// IDF-SC-14/17/18: scan exact production Dockerfiles before runtime acceptance.
const id = 'campus-app-audit-' + randomBytes(6).toString('hex')
const parent = resolve('output/application-image-verify')
const directory = resolve(parent, id)
if (dirname(directory) !== parent) throw new Error('Invalid audit directory')
mkdirSync(directory, { recursive: true })
for (const name of ['results', 'backend', 'admin', 'frontend', 'document-parser','document-ocr','model-gateway']) rmSync(resolve(parent, name + '.json'), { force: true })
const { volume: cacheVolume, owned: ownsCache } = auditCache(id)
const results = [], images = [], summaries = []
const retainImages = process.argv.includes('--retain-images')
let failed = false
function run(label, args, timeout = 180000) {
  const child = spawnSync('docker', args, { encoding: 'utf8', timeout, maxBuffer: 8 * 1024 * 1024 })
  results.push({ label, exit_code: child.status, output: ((child.stdout ?? '') + (child.stderr ?? '')).replaceAll(directory, '<audit-directory>') })
  console.log(`${label}: exit ${child.status}`)
  if (child.status !== 0) throw new Error(`${label} failed; inspect output/application-image-verify/results.json`)
  return child.stdout ?? ''
}
const inputs = [
  { service: 'backend', context: 'backend', dockerfile: 'backend/Dockerfile', args: [] },
  { service: 'admin', context: 'backend', dockerfile: 'backend/Dockerfile.identity', args: ['--target', 'admin'] },
  { service: 'frontend', context: 'frontend', dockerfile: 'frontend/Dockerfile', args: [] },
  { service: 'document-parser', context: 'document-parser', dockerfile: 'document-parser/Dockerfile', args: [] },
]
try {
  const context=prepareRuntimeContext({checkOnly:true}).context
  inputs.push({service:'document-ocr',context,dockerfile:context+'/Dockerfile',args:[]})
  const model=prepareDefaultGatewayContext({checkOnly:true})
  inputs.push({service:'model-gateway',context:model.relative,dockerfile:model.relative+'/Dockerfile',args:[]})
  for (const { service, context, dockerfile, args } of inputs) {
    const image = id + '-' + service + ':verification'
    images.push(image)
    let baseContexts = []
    if (process.platform === 'win32') {
      const prepared = spawnSync('python', ['-B', 'scripts/pinned_build_contexts.py', dockerfile], {
        encoding: 'utf8', timeout: 240000, maxBuffer: 1 << 20,
      })
      if (prepared.error || prepared.status !== 0) throw new Error('Pinned base preparation failed for ' + service)
      baseContexts = JSON.parse(prepared.stdout)
    }
    run(`build production ${service}`, ['build', '--tag', image, '--file', dockerfile, ...baseContexts, ...args, context])
    const imageId = run(`record immutable ${service} artifact`, ['image', 'inspect', '--format', '{{.Id}}', image]).trim()
    if (!/^sha256:[a-f0-9]{64}$/.test(imageId)) throw new Error('Image digest unavailable')
    if(service==='model-gateway'){
      const code="import sys,ssl,os,json,pathlib;assert os.getpid()==1;print(json.dumps({'python':sys.version.split()[0],'openssl':ssl.OPENSSL_VERSION,'uid':os.getuid(),'files':sorted(p.name for p in pathlib.Path('/app').iterdir())}))"
      const actual=JSON.parse(run('verify exact gateway runtime and public-only files',['run','--rm','--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32','--entrypoint','python',imageId,'-I','-B','-c',code]))
      if(actual.python!=='3.14.10'||actual.uid!==65532||!actual.openssl.startsWith('OpenSSL 3.5.10 ')||JSON.stringify(actual.files)!==JSON.stringify(model.sources.map(s=>s.name).filter(n=>n!=='Dockerfile').sort()))throw new Error('Gateway actual runtime/file boundary drift')
    }
    if(service==='document-ocr') {
      // Isolated Python deliberately ignores PYTHONPATH. Add only the image's
      // fixed, read-only installed wrapper directory, as the service does.
      const probeCode="import sys,runpy;sys.path.insert(0,'/opt/pdfium');sys.argv=['/tools/runtime_inside.py','verify'];runpy.run_path(sys.argv[0],run_name='__main__')"
      const probe=JSON.parse(run('verify exact OCR SDK code and native payload',['run','--rm','--network','none','--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','512m','--memory-swap','512m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=64m','--entrypoint','python',imageId,'-B','-I','-c',probeCode]))
      if(probe.exit_code!==0||probe.code_files!==12||probe.native_payload_files!==33)throw new Error('OCR immutable payload probe incomplete')
    }
    run(`export ${service} without scanner Docker socket`, ['image', 'save', '--output', resolve(directory, 'image.tar'), image])
    const filename = service + '.json'
    try {
      run(`Trivy HIGH/CRITICAL ${service}`, ['run', '--rm', '--name', id + '-scanner',
        '--mount', `type=bind,source=${directory},target=/reports`, '-v', `${cacheVolume}:/root/.cache/trivy`, scanner,
        'image', '--input', '/reports/image.tar', ...databaseArgs, '--cache-backend', 'memory',
        '--scanners', 'vuln', '--severity', 'HIGH,CRITICAL', '--exit-code', '1',
        '--list-all-pkgs', '--no-progress', '--timeout', '3m', '--format', 'json', '--output', '/reports/' + filename], 210000)
    } finally {
      try { writeFileSync(resolve(parent, filename), readFileSync(resolve(directory, filename))) } catch {}
    }
    const raw = readFileSync(resolve(directory, filename))
    const counts = validateApplicationScan(JSON.parse(raw), service)
    if(service==='frontend')validateFrontendInventory(JSON.parse(raw))
    summaries.push({ service, image_id: imageId, dockerfile_sha256: createHash('sha256').update(readFileSync(dockerfile)).digest('hex'),
      raw_sha256: createHash('sha256').update(raw).digest('hex'), ...counts })
  }
  const database = JSON.parse(run('record actual vulnerability database', ['run', '--rm', '--network', 'none',
    '-v', `${cacheVolume}:/root/.cache/trivy`, '--entrypoint', 'cat', scanner, '/root/.cache/trivy/db/metadata.json']))
  summaries.push({ vulnerability_database: database })
} catch (error) {
  failed = true
  console.error(error.message)
} finally {
  for (const [label, args, absent] of [
    ['remove own scanner if timed out', ['rm', '-f', id + '-scanner'], 'No such container'],
    ...(!retainImages || failed ? images.map(image => ['remove own image tag', ['image', 'rm', image], 'No such image']) : []),
    ...(ownsCache ? [['remove own scanner cache', ['volume', 'rm', cacheVolume], 'no such volume']] : []),
  ]) {
    const child = spawnSync('docker', args, { encoding: 'utf8', timeout: 30000 })
    results.push({ label, exit_code: child.status })
    if (child.status !== 0 && !(child.stderr ?? '').includes(absent)) failed = true
  }
  rmSync(directory, { recursive: true, force: true })
  writeFileSync(resolve(parent, 'results.json'), JSON.stringify({ time: new Date().toISOString(), scanner, results, summaries,
    retained_tags: retainImages && !failed ? images : [], exit_code: failed ? 1 : 0 }, null, 2) + '\n')
}
process.exitCode = failed ? 1 : 0
