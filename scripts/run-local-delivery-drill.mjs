import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync, mkdirSync, writeFileSync, existsSync, unlinkSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { validateRetention, fileSHA } from './verify-semantic-formal.mjs'
import { prepareSemanticWiringFixture, verifySemanticWiringBudget, cleanupSemanticWiringFixture } from './semantic-wiring-fixture.mjs'

import { checkPublicAudit } from './check-local-public-audit.mjs'
import { auditCache, scanner } from './verify-image-audits.mjs'
import { classroomSecurityReceipt } from './classroom-security-receipt.mjs'
import { validateClassroomServiceBatch } from './classroom-service-batch.mjs'
import { ProjectBudget } from './model-budget-project.mjs'
import { chatCredential } from './verify-assistant-live.mjs'

const args = process.argv.slice(2)
const alertDeliveryOnly = args.length === 1 && args[0] === '--alert-delivery-only'
const lifecycleOnly = args.length === 1 && args[0] === '--lifecycle-only'
const identityAuditOnly = args.length === 1 && args[0] === '--identity-audit-only'
const publicAuditOnly = args.length === 1 && args[0] === '--public-audit-only'
const publicAuditRestore = args.length === 1 && args[0] === '--public-audit-restore'
const classroomAcceptance = args.length === 1 && args[0] === '--classroom-acceptance'
const classroomSecurity = classroomAcceptance || (args.length === 1 && args[0] === '--classroom-security')
const gradingFallback = args.length === 1 && args[0] === '--classroom-grading-fallback'
const personalWorkspace = args.length === 1 && args[0] === '--personal-workspace'
const classroomRehearsal = personalWorkspace || args.length === 1 && args[0] === '--classroom-rehearsal'
const classroomLive = args.length === 1 && args[0] === '--classroom-live'
const classroomGeneration = classroomSecurity || gradingFallback || classroomRehearsal || classroomLive || (args.length === 1 && args[0] === '--audited-classroom-generation')
const auditedClassroom = classroomGeneration || (args.length === 1 && args[0] === '--audited-classroom')
const singleSite = alertDeliveryOnly || lifecycleOnly || identityAuditOnly || publicAuditOnly || (auditedClassroom && !classroomSecurity)
assert.ok(!args.length || singleSite || publicAuditRestore || classroomSecurity, 'Unexpected delivery drill option')
const json = path => JSON.parse(readFileSync(path,'utf8'))
const livePurposes = ['error-explanation', 'grading', 'guided-solving', 'materials_question']
const liveClaim = 'output/assistant-test/classroom-live-v1.claim.json'
const liveHold = 4 * 208896
let liveWallet, liveBinding, liveBefore
if (classroomLive) {
  assert.ok(!existsSync(liveClaim), 'Real classroom authorization already claimed')
  assert.ok(existsSync('reports/changes/07B/teaching-review-v2.md'), 'Teaching content review not recorded')
  const formal = json('reports/changes/07B/deepseek-formal-v2.json')
  assert.deepEqual(formal, json('output/assistant-test/teaching-skills-live-v2.results.json'))
  assert.ok(formal.maximum_held_micro_cny + liveHold <= 5000000)
  liveWallet = new ProjectBudget()
  liveBinding = liveWallet.projectBinding()
  liveBefore = liveWallet.status()
  assert.ok(!liveBefore.breached && liveBefore.limit_units === 20000000 && liveBefore.available >= liveHold)
}
if (personalWorkspace) {
  liveWallet = new ProjectBudget()
  liveBinding = liveWallet.projectBinding()
  const wallet = liveWallet.status()
  assert.ok(!wallet.breached && wallet.limit_units === 20000000)
}
const frozen = json('docs/contracts/semantic-v1/formal-execution-v15.json')
const retention = resolve(frozen.retention_directory)
const source = resolve(frozen.prepared_directory)
for (const path of [join(retention,'retention.json'),join(source,'prepared.json')]) {
  const entry = frozen.references.find(item => resolve(item.path) === path)
  assert.equal(fileSHA(path),entry.sha256)
}
const images = validateRetention(json(join(retention,'retention.json')),retention)
const key = randomBytes(6).toString('hex')
const work = resolve('output/local-delivery-drill',key)
mkdirSync(work,{recursive:true})
if (classroomLive) mkdirSync(join(work,'live-slots'),{mode:0o700})
const inspect = args => spawnSync('docker',args,{encoding:'utf8',timeout:120000,maxBuffer:8<<20})
const run = (label,args) => {
  const result=inspect(args)
  assert.equal(result.status,0,label+' failed')
  return result.stdout
}
const fixtures=[], loaded=[]
const classroom = {}
const candidateTag = 'campus-delivery-audit-'+key+':verification'
let candidate
const result={run_id:key,exit_code:1,synthetic_wallets:[],cleanup:[]}

function scanArtifact(tag, image, name, scanners) {
  const archive = join(work,name+'.tar'), reportPath = join(work,name+'.json')
  run('export '+name,['save','--output',archive,tag])
  try {
    run('scan '+name+' offline',['run','--rm','--network','none','-v',auditCache(key,true).volume+':/root/.cache/trivy:ro',
      '--mount','type=bind,source='+work+',target=/report',scanner,'image','--skip-db-update','--offline-scan',
      '--cache-backend','memory','--scanners',scanners,'--severity','HIGH,CRITICAL','--exit-code','1','--format','json',
      '--output','/report/'+name+'.json','--input','/report/'+name+'.tar'])
    const report=json(reportPath)
    assert.equal(spawnSync('python',['-B','scripts/local_delivery_image.py',archive,image,report.Metadata.ImageID]).status,0,
      'Scanned config must belong to the running Linux image')
    assert.ok(report.Results?.length && report.Results.every(r=>!r.Vulnerabilities?.length && !r.Secrets?.length))
    return {image_id:image,linux_config:report.Metadata.ImageID,high_critical:0,report_sha256:fileSHA(reportPath)}
  } finally {
    unlinkSync(archive)
  }
}

let generationContext

function classroomLiveReceipt() {
  const purposes = livePurposes.filter(purpose => existsSync(join(work,'live-slots',purpose)))
  const ids = purposes.map(purpose => readFileSync(join(work,'live-slots',purpose),'ascii'))
  for (const id of ids) assert.match(id,/^[a-f0-9]{32}$/)
  assert.equal(new Set(ids).size,ids.length)
  const wallet = ids.length ? liveWallet.tool('attempts',{identity:liveBinding.identity,attempt_ids:ids}) : {attempts:{},state:liveWallet.status()}
  const attempts = purposes.map((purpose,index)=>({purpose,state:wallet.attempts[ids[index]]?.state??'absent',
    actual_micro_cny:wallet.attempts[ids[index]]?.actual??null, reserved_micro_cny:wallet.attempts[ids[index]]?.reserved??0}))
  return {attempts, charged_delta_micro_cny:wallet.state.charged-liveBefore.charged,
    held_delta_micro_cny:wallet.state.held-liveBefore.held, breached:wallet.state.breached}
}

function verifyAcceptance(exercise) {
  const captures=exercise.demo_captures
  const expected=[
    ['01-login-desktop.png',1440,960], ['02-workspace-desktop.png',1440,960],
    ['03-feedback-narrow.png',390,844], ['04-assistant-desktop.png',1440,960],
  ]
  assert.deepEqual(captures.map(x=>[x.file,x.width,x.height]),expected)
  for (const capture of captures) {
    const path=join(work,'demo-captures',capture.file)
    const png=readFileSync(path)
    assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a')
    assert.equal(png.toString('ascii',12,16),'IHDR')
    assert.equal(png.readUInt32BE(16),capture.width)
    assert.equal(png.readUInt32BE(20),capture.height)
    assert.equal(fileSHA(path),capture.sha256)
  }
  const load=exercise.security_restore.acceptance_read_load
  assert.equal(load.transport,'loopback-https')
  assert.equal(load.concurrent_lanes,6)
  assert.equal(load.warmups,6)
  assert.equal(load.expected_responses,120)
  assert.ok(Number.isFinite(load.wall_ms) && load.wall_ms>0)
  assert.deepEqual(load.cases.map(row=>[row.case,row.expected_http,row.deadline_ms]),[
    ['health',200,3000], ['identity',200,5000], ['published-grade',200,5000],
    ['correction',200,5000], ['keyword-source',200,5000], ['cross-class-denial',404,5000],
  ])
  for (const row of load.cases) {
    assert.equal(row.responses,20)
    assert.equal(row.durations_ms.length,20)
    assert.ok(row.durations_ms.every(ms=>Number.isFinite(ms) && ms>=0 && ms<=row.deadline_ms))
    const ordered=[...row.durations_ms].sort((a,b)=>a-b)
    assert.deepEqual([row.p50_ms,row.p95_ms,row.max_ms],[ordered[9],ordered[18],ordered[19]])
  }
  return {projected_cases:load.cases.length,responses:120,screenshots:captures.length}
}

try {
  if (auditedClassroom) {
    result.classroom_batch = validateClassroomServiceBatch()
    const builds = {
      backend: ['--network','none',resolve('backend')],
      admin: ['--network','none','-f','backend/Dockerfile.identity','--target','admin',resolve('backend')],
      frontend: ['--build-arg','CAMPUS_LEARNING_UI=1',resolve('frontend')],
      mcp: ['--network','none','-f','backend/Dockerfile.mcp',resolve('backend')],
    }
    if (classroomGeneration) {
      const prepared=spawnSync(process.execPath,['scripts/prepare-assistant-gateway.mjs'],{encoding:'utf8',timeout:15000})
      assert.equal(prepared.status,0,'Assistant gateway context preparation failed')
      generationContext=prepared.stdout.trim()
      builds['model-gateway']=['--network','none',generationContext]
    }
    result.classroom_scans={}
    for (const [role, options] of Object.entries(builds)) {
      const tag = 'campus-delivery-classroom-'+key+':'+role
      assert.notEqual(inspect(['image','inspect',tag]).status,0)
      run('build audited classroom '+role,['build','--pull=false','-t',tag,...options])
      classroom[role] = {tag,image:run('identify '+role,['image','inspect','--format','{{.Id}}',tag]).trim()}
      console.log('Auditing exact classroom '+role)
      result.classroom_scans[role]=scanArtifact(tag,classroom[role].image,'classroom-'+role,'vuln,secret')
    }
  }
  if(publicAuditOnly || publicAuditRestore) {
    assert.notEqual(inspect(['image','inspect',candidateTag]).status,0)
    run('build local audit backend',['build','--network','none','--pull=false','-t',candidateTag,resolve('backend')])
    candidate = run('identify audit backend',['image','inspect','--format','{{.Id}}',candidateTag]).trim()
    const {linux_config, ...scan} = scanArtifact(candidateTag,candidate,'audit-image','vuln')
    result.backend_scan=scan
  }
  for(const f of images.files) {
    if(inspect(['image','inspect',f.image_id]).status!==0) {
      const path=join(retention,f.archive)
      const check=spawnSync('python',['-c',"import tarfile,json,sys; t=tarfile.open(sys.argv[1]); m=json.load(t.extractfile('manifest.json')); assert len(m)==1 and not m[0].get('RepoTags')",path])
      assert.equal(check.status,0,'Only untagged retained images may be imported')
      run('load '+f.role,['image','load','--input',path])
      loaded.push(f.image_id)
    }
    assert.equal(run('verify '+f.role,['image','inspect','--format','{{.Id}}',f.image_id]).trim(),f.image_id)
  }
  mkdirSync(resolve('output/identity-wiring'), { recursive: true })
  for(let i=0;i<(singleSite ? 1 : 2);i++){
    const id='campus-wiring-'+randomBytes(6).toString('hex'),directory=resolve('output/identity-wiring',id)
    mkdirSync(directory)
    const fixture={id,directory,run,inspect,secrets:[]}
    fixtures.push(fixture)
    prepareSemanticWiringFixture(fixture)
  }
  const config={work,public_audit_only:publicAuditOnly,public_audit_restore:publicAuditRestore,audit_image:candidate,
    audited_classroom:auditedClassroom ? Object.fromEntries(Object.entries(classroom).map(([role,v])=>[role,v.image])) : null,
    classroom_generation_context:generationContext,classroom_security:classroomSecurity,classroom_acceptance:classroomAcceptance,
    classroom_grading_fallback:gradingFallback,classroom_rehearsal:classroomRehearsal,
    classroom_live:classroomLive,personal_workspace:personalWorkspace,
    identity_audit_only:identityAuditOnly,lifecycle_only:lifecycleOnly,alert_delivery_only:alertDeliveryOnly,ids:fixtures.map(f=>f.id),source,services:images.services}
  writeFileSync(join(work,'config.json'),JSON.stringify(config))
  const env = classroomLive || personalWorkspace ? {...process.env,CLASSROOM_VALIDATION_CHAT_KEY:chatCredential(),
    CLASSROOM_VALIDATION_WALLET:liveBinding.identity} : process.env
  const child=spawnSync('python',['-X','utf8','-B','scripts/local_delivery_drill.py',join(work,'config.json')],{stdio:'inherit',env})
  if (classroomLive) result.live_classroom = classroomLiveReceipt()
  assert.equal(child.status,0,'See the drill result for the failed step')
  if(publicAuditOnly)result.public_contract = checkPublicAudit(json(join(work,'results.json')).public_audit.sample_page)
  if (auditedClassroom) {
    const actual=json(join(work,'results.json'))
    const exercise=actual.audited_classroom
    assert.deepEqual(validateClassroomServiceBatch(),result.classroom_batch)
    for (const [role,scan] of Object.entries(result.classroom_scans)) {
      assert.equal(scan.image_id,role==='admin'?exercise.offline_admin_image:exercise.running_images[role])
    }
    result.retained_unchanged=images.files.filter(f=>!(f.role in classroom)).map(f=>{
      assert.equal(exercise.running_images[f.role],f.image_id)
      return {role:f.role,image_id:f.image_id,report_sha256:f.scan_sha256}
    })
    if (classroomLive) {
      const receipt = result.live_classroom
      assert.deepEqual(exercise.generation.live_claimed_purposes,livePurposes)
      assert.deepEqual(receipt.attempts.map(row=>row.state),['settled','settled','settled','settled'])
      assert.equal(receipt.charged_delta_micro_cny,receipt.attempts.reduce((sum,row)=>sum+row.actual_micro_cny,0))
      assert.ok(!receipt.breached && receipt.held_delta_micro_cny === 0)
      assert.equal(exercise.generation.public_repeat_status,429)
    } else if (classroomRehearsal) {
      assert.deepEqual(exercise.rehearsal.roles,['teacher','student','visitor'])
      assert.equal(exercise.rehearsal.browser_https_ok,true)
      if (personalWorkspace) assert.equal(exercise.rehearsal.generation_mode,"personal-tutor")
      else assert.equal(exercise.rehearsal.real_provider_calls,0)
    } else if (classroomGeneration) {
      assert.equal(exercise.generation.ledger.settled_chat,4)
      assert.equal(exercise.generation.ledger.real_provider_calls,0)
      const outage=exercise.generation.gateway_outage
      assert.equal(outage.missing_credential_startup_exit,1)
      assert.equal(outage.generation_status,503)
      assert.equal(outage.same_gateway_healthy_after_restart,true)
      assert.equal(exercise.generation.public_repeat_status,429)
      for (const status of [outage.health_status,outage.grade_status,outage.keyword_status,outage.tool_status]) {
        assert.equal(status,200)
      }
      assert.ok(Number.isFinite(outage.health_ms) && outage.health_ms>=0 && outage.health_ms<=3000)
      assert.ok(Number.isFinite(outage.generation_ms) && outage.generation_ms>=0 && outage.generation_ms<=5000)
      result.synthetic_wallets.push(exercise.generation.ledger)
    }
    if (gradingFallback) {
      assert.deepEqual(exercise.grading_fallback, {task:'failed', dispatches:1, suggestions:0,
        teacher_saved_and_published_in_firefox:true, student_correction_version:1})
      assert.equal(exercise.generation.advice_score, null)
    }
    if (classroomSecurity) {
      result.security=classroomSecurityReceipt(actual,key)
      assert.equal(result.security.source,fixtures[0].id)
      assert.equal(result.security.target,fixtures[1].id)
      verifySemanticWiringBudget({...fixtures[1],evidence:result.synthetic_wallets})
    }
    if (classroomAcceptance) result.acceptance=verifyAcceptance(exercise)
  }
  if (!classroomGeneration) {
    for(const fixture of fixtures)verifySemanticWiringBudget({...fixture,evidence:result.synthetic_wallets})
  }
  result.exit_code=0
} catch(e) { console.error(e.message) }
finally {
  if (classroomLive && !result.live_classroom) {
    try { result.live_classroom = classroomLiveReceipt() } catch(e) { result.exit_code=1; console.error(e.message) }
  }
  for(const fixture of fixtures.reverse()){
    try{
      const cfg=join(fixture.directory,'override.json')
      if(existsSync(cfg))run('cleanup owned project',['compose','--project-name',fixture.id,'--env-file',join(fixture.directory,'compose.env'),'--file',resolve('compose.yaml'),'--file',cfg,'--profile','tools','down','--volumes','--remove-orphans','--timeout','15'])
      if(inspect(['network','inspect',fixture.id]).status===0){
        assert.equal(run('verify own proxy',['network','inspect','--format','{{index .Labels "campus.formal.runtime"}}',fixture.id]).trim(),fixture.id)
        run('remove own proxy',['network','rm',fixture.id])
      }
      cleanupSemanticWiringFixture(fixture)
      for(const type of ['volume','network']) assert.equal(run('check owned '+type,[type,'ls','-q','--filter','label=com.docker.compose.project='+fixture.id]).trim(),'')
      assert.equal(run('check owned containers',['ps','-aq','--filter','label=com.docker.compose.project='+fixture.id]).trim(),'')
      for(const name of ['generation.env','profile.json','mcp.env','model-backend.env','model-gateway.env','admin.env','backend.env','test.env','root-password','backup-client.cnf','initialize.sql','server.key','https.key','document-seed.json','compose.env']){
        const path=join(fixture.directory,name);if(existsSync(path))unlinkSync(path)
      }
      result.cleanup.push({project:fixture.id,ok:true})
    } catch(e){result.exit_code=1;console.error(e.message)}
  }
  if(candidate){try{run('remove owned candidate tag',['image','rm',candidateTag])}catch(e){result.exit_code=1;console.error(e.message)}}
  for(const {tag} of Object.values(classroom)){
    try{run('remove owned classroom tag',['image','rm',tag])}catch(e){result.exit_code=1;console.error(e.message)}
  }
  for(const id of loaded){
    try{run('remove imported untagged image',['image','rm',id])}catch(e){result.exit_code=1;console.error(e.message)}
  }
  writeFileSync(join(work,'run.json'),JSON.stringify(result,null,2)+'\n')
}
console.log('Delivery drill '+key+': exit '+result.exit_code)
process.exitCode=result.exit_code
