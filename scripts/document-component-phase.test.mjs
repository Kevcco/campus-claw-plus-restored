import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join, dirname, basename } from 'node:path'
import { validateComponentPhaseMessage, validateComponentPhaseReceipt } from './document-component-phase.mjs'
import { runRuntimeBatch } from './runtime-batch-runner.mjs'
import { acquireLock, runStage } from './gate-runner.mjs'
import { checkedProcess } from './independent-checks.mjs'
import { parserDatabaseLock } from './verify-image-audits.mjs'

const message = { event:'document-component-ready', run_id:'campus-di-0123456789ab', image_id:'sha256:'+'a'.repeat(64), source_fingerprint:'b'.repeat(64) }
const step = (name, code, args=[], timeoutMs=6000) => ({ name, command:process.execPath, args:['--input-type=module','-e',code,...args], timeoutMs })
const quiet = { stdio:'ignore' }
function removeFixture(directory) {
  const path=realpathSync(directory);assert.equal(dirname(path),realpathSync(tmpdir()));assert.match(basename(path),/^campus-phase-[A-Za-z0-9]+$/)
  rmSync(path,{recursive:true,force:true})
}
function proof() {
  return { phase:{message:structuredClone(message),sender_pid:123,received_at:'1970-01-01T00:00:02.000Z'},
    candidate:{run_id:message.run_id,image_id:message.image_id,source:{fingerprint:message.source_fingerprint},
      component_ready:{message:structuredClone(message),sender_pid:123,emitted_at:'1970-01-01T00:00:01.500Z',notified:true}} }
}

test('DI-SC-14 phase receipt binds exact message, real sender, time and final run/image/source; invalid data is sanitized', () => {
  const base=proof();assert.equal(validateComponentPhaseReceipt(base.phase,base.candidate,1000,3000).sender_pid,123)
  for (const mutate of [
    p=>p.phase.message.event='fake',p=>p.phase.message.extra='synthetic_student_payload',
    p=>p.phase.message.image_id='synthetic_student_payload',p=>p.phase.message.run_id='old-run',
    p=>p.phase.sender_pid=124,p=>p.phase.received_at='1970-01-01T00:00:00.999Z',
    p=>p.phase.received_at='1970-01-01T00:00:03.001Z',p=>p.phase.received_at='invalid',
    p=>p.candidate.component_ready.notified=false,p=>p.candidate.component_ready.emitted_at='1970-01-01T00:00:02.001Z',
    p=>p.candidate.component_ready.sender_pid=0,p=>p.candidate.component_ready.message.source_fingerprint='c'.repeat(64),
    p=>p.candidate.run_id='campus-di-ffffffffffff',p=>p.candidate.image_id='sha256:'+'c'.repeat(64),
    p=>p.candidate.source.fingerprint='c'.repeat(64),p=>delete p.candidate.component_ready,
  ]) {
    const value=proof();mutate(value)
    assert.throws(()=>validateComponentPhaseReceipt(value.phase,value.candidate,1000,3000),error=>!error.message.includes('synthetic_student_payload'))
  }
  for (const invalid of [null,{},[],{...message,pid:123}]) assert.throws(()=>validateComponentPhaseMessage(invalid))
})

test('DI-SC-14 real private IPC releases HTTPS only after component completion and before scan exit; no third child', async () => {
  const dir=mkdtempSync(join(tmpdir(),'campus-phase-'))
  try {
    const common="import{existsSync,readFileSync,writeFileSync}from'node:fs';const dir=process.argv[1],path=n=>dir+'/'+n;function gone(n){if(!existsSync(path(n)+'.done'))process.exit(11);try{process.kill(Number(readFileSync(path(n)+'.pid','utf8')),0);process.exit(12)}catch(e){if(e.code!=='ESRCH')process.exit(13)}}function alive(n){try{process.kill(Number(readFileSync(path(n)+'.pid','utf8')),0)}catch{process.exit(14)}}function wait(n,callback){const timer=setInterval(()=>{if(existsSync(path(n))){clearInterval(timer);callback()}},5);setTimeout(()=>process.exit(15),4000).unref()}"
    const images=step('images',common+"writeFileSync(path('images.pid'),String(process.pid));process.on('exit',()=>writeFileSync(path('images.done'),'done'));writeFileSync(path('images'),'started');wait('offline',()=>process.exit(0))",[dir])
    const offline=step('offline',common+"writeFileSync(path('offline.pid'),String(process.pid));process.on('exit',()=>writeFileSync(path('offline.done'),'done'));writeFileSync(path('offline'),'started');wait('images.done',()=>setTimeout(()=>{if(existsSync(path('https-invoked')))process.exit(16);writeFileSync(path('component.done'),'passed');process.send(JSON.parse(process.argv[2]),error=>{if(error)process.exit(17);wait('https',()=>process.exit(0))})},150))",[dir,JSON.stringify(message)])
    const https=step('https',common+"gone('images');alive('offline');if(!existsSync(path('component.done')))process.exit(18);writeFileSync(path('https.pid'),String(process.pid));process.on('exit',()=>writeFileSync(path('https.done'),'done'));writeFileSync(path('https'),'started');wait('sql',()=>process.exit(0))",[dir])
    const sql=step('sql',common+"gone('images');gone('offline');alive('https');writeFileSync(path('sql.pid'),String(process.pid));process.on('exit',()=>writeFileSync(path('sql.done'),'done'));writeFileSync(path('sql'),'started')",[dir])
    const result=await runRuntimeBatch([images,https,sql],{...quiet,offlineCandidate:{...offline,waitForComponent:true},
      onStart:name=>{if(name==='https')writeFileSync(join(dir,'https-invoked'),'actual process spawned')}})
    assert.equal(result.exitCode,0);assert.deepEqual(result.notRun,[])
    const byName=Object.fromEntries(result.results.map(row=>[row.name,row])),phase=byName.offline.componentPhase
    assert.equal(phase.sender_pid,Number(readFileSync(join(dir,'offline.pid'),'utf8')))
    assert.deepEqual(phase.message,message)
    assert.ok(Date.parse(byName.https.startedAt)>=Date.parse(phase.received_at))
    assert.ok(Date.parse(byName.https.startedAt)<Date.parse(byName.offline.finishedAt))
    for(const name of ['images','offline','https','sql'])assert.throws(()=>process.kill(Number(readFileSync(join(dir,name+'.pid'),'utf8')),0),{code:'ESRCH'})
  } finally {removeFixture(dir)}
})

test('DI-SC-14 missing, forged or duplicate IPC never passes; successful phase cannot hide later scan failure', async () => {
  for(const [code,expected] of [
    ['', 'phase_notification_missing'],
    ["process.send({event:'forged'});setInterval(()=>{},1000)", 'message_error'],
    [`const message=JSON.parse(process.argv[1]);process.send(message);process.send(message);setInterval(()=>{},1000)`, 'message_error'],
  ]) {
    const result=await runRuntimeBatch([step('images',''),step('https',''),step('sql','')],{...quiet,
      offlineCandidate:{...step('offline',code,[JSON.stringify(message)]),waitForComponent:true}})
    assert.notEqual(result.exitCode,0);assert.equal(result.results.find(row=>row.name==='offline').reason,expected)
    assert.deepEqual(result.notRun,[])
  }
  const failed=await runRuntimeBatch([step('images',''),step('https',''),step('sql','')],{...quiet,
    offlineCandidate:{...step('offline',"process.send(JSON.parse(process.argv[1]),()=>process.exit(9))",[JSON.stringify(message)]),waitForComponent:true}})
  assert.equal(failed.exitCode,9);assert.ok(failed.results.find(row=>row.name==='offline').componentPhase)
})

test('DI-SC-14 private channel callbacks cannot escape; invalid executable, timeout and cancellation stay nonzero', async () => {
  let pid
  const rejected=await runStage({...step('ipc',"process.send({ready:true});setInterval(()=>{},1000)"),ipc:true},
    {...quiet,onMessage:(_name,_message,sender)=>{pid=sender;throw new Error('reject')}})
  assert.equal(rejected.reason,'message_error');assert.equal(rejected.exitCode,1)
  assert.throws(()=>process.kill(pid,0),{code:'ESRCH'})
  assert.throws(()=>runStage({...step('ipc',''),command:'docker',ipc:true},quiet),/Node executable/)
  const timed=await runRuntimeBatch([step('images',''),step('https',''),step('sql','')],{...quiet,
    offlineCandidate:{...step('offline','setInterval(()=>{},1000)',[],100),waitForComponent:true}})
  assert.equal(timed.exitCode,124);assert.equal(timed.results.find(row=>row.name==='offline').reason,'timeout')
  const controller=new AbortController()
  const canceled=await runRuntimeBatch([step('images',''),step('https','setInterval(()=>{},1000)'),step('sql','')],{...quiet,signal:controller.signal,
    offlineCandidate:{...step('offline',"process.send(JSON.parse(process.argv[1]));setInterval(()=>{},1000)",[JSON.stringify(message)]),waitForComponent:true},
    onStart:name=>{if(name==='https')controller.abort()}})
  assert.equal(canceled.exitCode,130);assert.deepEqual(canceled.notRun,['sql'])
})

test('DO-SC-05/DI-SC-14 lock rejection preserves the owner evidence/export and writes only own rejected report', async () => {
  mkdirSync(dirname(parserDatabaseLock),{recursive:true})
  const release=acquireLock(parserDatabaseLock),directory=resolve('output/document-parser/scan')
  mkdirSync(directory,{recursive:true})
  const names=['results.json','tests.json','parser.json','image.tar'],previous=new Map()
  const before=new Set(readdirSync(directory)),lock=readFileSync(parserDatabaseLock)
  try {
    for(const name of names){const path=resolve(directory,name);assert.equal(dirname(path),directory);previous.set(name,existsSync(path)?readFileSync(path):undefined);writeFileSync(path,'owned phase sentinel '+name)}
    const child=await checkedProcess(process.execPath,['scripts/check-document-parser.mjs','--scan'],30000)
    assert.equal(child.status,1);assert.deepEqual(readFileSync(parserDatabaseLock),lock)
    for(const name of names)assert.equal(readFileSync(resolve(directory,name),'utf8'),'owned phase sentinel '+name)
    const rejected=readdirSync(directory).filter(name=>!before.has(name)&&/^campus-di-[a-f0-9]{12}-rejected\.json$/.test(name))
    assert.equal(rejected.length,1)
    const report=JSON.parse(readFileSync(resolve(directory,rejected[0])))
    assert.equal(report.exit_code,1);assert.deepEqual(report.results,[]);assert.deepEqual(report.cleanup,[]);assert.equal(report.image_id,undefined)
  } finally {
    try {for(const [name,value] of previous){const path=resolve(directory,name);assert.equal(dirname(path),directory);if(value===undefined){if(existsSync(path))unlinkSync(path)}else writeFileSync(path,value)}} finally {release()}
  }
})
