import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, rmSync, realpathSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { runRuntimeBatch } from './runtime-batch-runner.mjs'

const step = (name, code, args = [], timeoutMs = 5000) => ({ name, command: process.execPath,
  args: ['--input-type=module', '-e', code, ...args], timeoutMs })
const quiet = { stdio: 'ignore' }
function removeFixture(directory) {
  const target = realpathSync(directory), boundary = realpathSync(tmpdir())
  assert.equal(dirname(target), boundary)
  assert.match(basename(target), /^campus-batch-[A-Za-z0-9]+$/)
  rmSync(target, { recursive: true, force: true })
}

test('DI-SC-14 real runtime children wait for images, then must overlap to pass', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'campus-batch-'))
  try {
    const ready = join(dir, 'images'), left = join(dir, 'left'), right = join(dir, 'right')
    const setup = step('images', "import{writeFileSync}from'node:fs';writeFileSync(process.argv[1],'ready')", [ready])
    const child = "import{writeFileSync,existsSync}from'node:fs';const[r,own,other]=process.argv.slice(1);if(!existsSync(r))process.exit(12);writeFileSync(own,'started');const timer=setInterval(()=>{if(existsSync(other)){clearInterval(timer);process.exit(0)}},5);setTimeout(()=>process.exit(13),2000).unref()"
    const r = await runRuntimeBatch([setup, step('https', child, [ready,left,right]), step('sql', child, [ready,right,left])], quiet)
    assert.equal(r.exitCode, 0); assert.deepEqual(r.notRun, [])
    assert.deepEqual(r.results.map(x => [x.name,x.exitCode]), [['images',0],['https',0],['sql',0]])
  } finally { removeFixture(dir) }
})

test('DI-SC-25 default HTTPS overlaps retained audit and exact recovery starts after SQL', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'campus-batch-'))
  try {
    const child = `import{existsSync,writeFileSync}from'node:fs';
const[dir,role]=process.argv.slice(1),path=name=>dir+'/'+name;
const mustExist=name=>{if(!existsSync(path(name)))process.exit(12)};
const missing=name=>{if(existsSync(path(name)))process.exit(13)};
function waitFor(name){const poll=setInterval(()=>{if(existsSync(path(name))){clearInterval(poll);process.exit(0)}},5);setTimeout(()=>process.exit(14),3000).unref()}
process.on('exit',code=>{if(code===0)writeFileSync(path(role+'.done'),'finished')});
if(role==='images')process.exit(0);
mustExist('images.done');
if(role==='https'){missing('old-audit.done');writeFileSync(path('https.started'),'started');waitFor('sql.started')}
if(role==='old-audit')waitFor('https.started');
if(role==='sql'){mustExist('old-audit.done');missing('https.done');writeFileSync(path('sql.started'),'started');waitFor('https.done')}
if(role==='restore'){mustExist('old-audit.done');mustExist('https.done');mustExist('sql.done');writeFileSync(path('restore.started'),'started')}`
    const make = name => step(name, child, [dir, name], 8000)
    const result = await runRuntimeBatch(['images','https','sql'].map(make), {
      ...quiet, retained8: { audit: make('old-audit'), restore: make('restore') },
    })
    assert.equal(result.exitCode, 0)
    assert.deepEqual(result.notRun, [])
    const byName = Object.fromEntries(result.results.map(row => [row.name, row]))
    assert.ok(Date.parse(byName.https.startedAt) < Date.parse(byName['old-audit'].finishedAt))
    assert.ok(Date.parse(byName.sql.startedAt) >= Date.parse(byName['old-audit'].finishedAt))
    assert.ok(Date.parse(byName.restore.startedAt) >= Date.parse(byName.https.finishedAt))
    assert.ok(Date.parse(byName.restore.startedAt) >= Date.parse(byName.sql.finishedAt))
    for (const name of Object.keys(byName)) assert.equal(existsSync(join(dir, name + '.done')), true)
  } finally { removeFixture(dir) }
})

test('DI-SC-25 failed retained audit prevents SQL and exact recovery', async () => {
  const result = await runRuntimeBatch(['images','https','sql'].map(name => step(name,'0')), {
    ...quiet, retained8: { audit: step('old-audit','process.exit(7)'), restore: step('restore','0') },
  })
  assert.equal(result.exitCode, 7)
  assert.deepEqual(result.results.map(row => [row.name,row.exitCode]), [['images',0],['https',0],['old-audit',7]])
  assert.deepEqual(result.notRun, ['sql','restore'])
})

for (const failure of ['none', 'sql', 'restore']) {
  test('DO-SC-11 cleanup budget: exact8 reuses the HTTPS slot, awaits SQL and retains '+failure+' failure', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'campus-batch-'))
    try {
      const code = `import{existsSync,writeFileSync}from'node:fs';
const[dir,role,failure]=process.argv.slice(1),p=n=>dir+'/'+n;
process.on('exit',()=>writeFileSync(p(role+'.done'),'done'));
const requireFile=n=>{if(!existsSync(p(n)))process.exit(12)};
function waitFor(n){const timer=setInterval(()=>{if(existsSync(p(n))){clearInterval(timer);process.exit(role===failure?7:0)}},5);setTimeout(()=>process.exit(13),2500).unref()}
if(role==='images')process.exit(0);
requireFile('images.done');writeFileSync(p(role+'.started'),'started');
if(role==='https')waitFor('sql.started');
if(role==='old-audit')waitFor('https.started');
if(role==='sql'){requireFile('old-audit.done');waitFor('restore.started')}
if(role==='restore'){requireFile('old-audit.done');requireFile('https.done');requireFile('sql.started');waitFor('sql.done')}`
      const make = name => step(name, code, [dir,name,failure], 6000)
      const result = await runRuntimeBatch(['images','https','sql'].map(make), {
        ...quiet, retained8:{audit:make('old-audit'),restore:make('restore'),overlapRestoreAfterHTTPS:true},
      })
      assert.equal(result.exitCode, failure==='none'?0:7)
      assert.deepEqual(result.notRun, [])
      const by = Object.fromEntries(result.results.map(r=>[r.name,r]))
      assert.ok(Date.parse(by.restore.startedAt)>=Date.parse(by.https.finishedAt))
      assert.ok(Date.parse(by.restore.startedAt)<Date.parse(by.sql.finishedAt))
      const events=result.results.flatMap(r=>[[Date.parse(r.startedAt),1],[Date.parse(r.finishedAt),-1]])
        .sort((a,b)=>a[0]-b[0]||a[1]-b[1])
      let active=0
      for(const [,delta] of events){active+=delta;assert.ok(active<=2,'More than two runtime groups active')}
      assert.equal(active,0)
      for(const r of result.results) assert.ok(existsSync(join(dir,r.name+'.done')))
    } finally { removeFixture(dir) }
  })
}

test('DO-SC-11 overlap cannot bypass failed audit or cancellation, and rejects nonboolean selection', async()=>{
  const steps=['images','https','sql'].map(name=>step(name,'0'))
  await assert.rejects(runRuntimeBatch(steps,{...quiet,retained8:{audit:step('old-audit','0'),restore:step('restore','0'),overlapRestoreAfterHTTPS:'yes'}}),/Invalid retained 8 overlap/)
  const failed=await runRuntimeBatch(steps,{...quiet,retained8:{audit:step('old-audit','process.exit(7)'),restore:step('restore','0'),overlapRestoreAfterHTTPS:true}})
  assert.equal(failed.exitCode,7);assert.deepEqual(failed.notRun,['sql','restore'])
  const controller=new AbortController()
  const canceled=await runRuntimeBatch([steps[0],step('https','setTimeout(()=>{},300)'),step('sql','setInterval(()=>{},1000)')],{
    ...quiet,signal:controller.signal,onStart:name=>{if(name==='restore')controller.abort()},
    retained8:{audit:step('old-audit','0'),restore:step('restore','setInterval(()=>{},1000)'),overlapRestoreAfterHTTPS:true},
  })
  assert.equal(canceled.exitCode,130);assert.deepEqual(canceled.notRun,[])
  assert.equal(canceled.results.find(r=>r.name==='sql').reason,'cancelled')
  assert.equal(canceled.results.find(r=>r.name==='restore').reason,'cancelled')
})

test('DI-SC-14 failed prerequisite blocks both; failed sibling still waits for real cleanup', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'campus-batch-'))
  try {
    const marker = join(dir, 'cleanup'), write = step('sql', "import{writeFileSync}from'node:fs';setTimeout(()=>writeFileSync(process.argv[1],'cleaned'),150)", [marker])
    const r = await runRuntimeBatch([step('images','process.exit(7)'), step('https','process.exit(0)'), write], quiet)
    assert.equal(r.exitCode, 7); assert.deepEqual(r.notRun, ['https','sql']); assert.equal(existsSync(marker), false)
    const siblings = await runRuntimeBatch([step('images',''), step('https','process.exit(9)'), write], quiet)
    assert.equal(siblings.exitCode, 9); assert.deepEqual(siblings.notRun, [])
    assert.equal(siblings.results[2].exitCode, 0); assert.equal(existsSync(marker), true)
    await assert.rejects(runRuntimeBatch([]), /Exactly one/)
  } finally { removeFixture(dir) }
})

test('DI-SC-14 actual timeout and cancellation remain failures; both children terminate', async () => {
  const timed = await runRuntimeBatch([step('images',''), step('https','setTimeout(()=>{},20000)',[],100), step('sql','')], quiet)
  assert.equal(timed.exitCode, 124); assert.equal(timed.results[1].reason, 'timeout'); assert.equal(timed.results[2].exitCode, 0)
  const controller = new AbortController(); let started = 0
  const cancelled = await runRuntimeBatch([step('images',''), step('https','setTimeout(()=>{},20000)'), step('sql','setTimeout(()=>{},20000)')], {
    ...quiet, signal: controller.signal, onStart: name => { if(name!=='images' && ++started===2) controller.abort() },
  })
  assert.equal(cancelled.exitCode, 130)
  assert.deepEqual(cancelled.results.slice(1).map(x=>x.reason), ['cancelled','cancelled'])
})

for (const firstFree of ['offline', 'https']) {
  test('DI-SC-14 actual priority pipeline overlaps HTTPS/offline, then SQL uses the ' + firstFree + ' slot only', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'campus-batch-'))
    try {
      const child = `import{existsSync,readFileSync,writeFileSync}from'node:fs';
const[dir,role,first]=process.argv.slice(1),path=name=>dir+'/'+name;
const pid=name=>Number(readFileSync(path(name)+'.pid','utf8'));
function gone(name){if(!existsSync(path(name)+'.done'))process.exit(12);try{process.kill(pid(name),0);process.exit(13)}catch(e){if(e.code!=='ESRCH')process.exit(14)}}
function alive(name){if(existsSync(path(name)+'.done'))process.exit(15);try{process.kill(pid(name),0)}catch{process.exit(16)}}
function waitFor(name){const timer=setInterval(()=>{if(existsSync(path(name))){clearInterval(timer);process.exit(0)}},5);setTimeout(()=>process.exit(17),3000).unref()}
writeFileSync(path(role)+'.pid',String(process.pid));process.on('exit',()=>writeFileSync(path(role)+'.done','finished'));
if(role==='images'){writeFileSync(path(role),'started');waitFor('offline')}
if(role==='offline'){writeFileSync(path(role),'started');waitFor(first==='offline'?'https':'sql')}
if(role==='https'){gone('images');alive('offline');writeFileSync(path(role),'started');if(first==='offline')waitFor('sql')}
if(role==='sql'){gone('images');gone(first);alive(first==='offline'?'https':'offline');writeFileSync(path(role),'started')}`
      const make = name => step(name, child, [dir, name, firstFree], 8000)
      const result = await runRuntimeBatch(['images','https','sql'].map(make), { ...quiet, offlineCandidate: make('offline') })
      assert.equal(result.exitCode, 0)
      assert.deepEqual(result.results.map(x=>[x.name,x.exitCode]), [['images',0],['https',0],['sql',0],['offline',0]])
      assert.deepEqual(result.notRun, [])
      const byName = Object.fromEntries(result.results.map(row => [row.name, row]))
      assert.ok(Date.parse(byName.https.startedAt) >= Date.parse(byName.images.finishedAt))
      assert.ok(Date.parse(byName.https.startedAt) < Date.parse(byName.offline.finishedAt))
      assert.ok(Date.parse(byName.sql.startedAt) >= Date.parse(byName[firstFree].finishedAt))
      for (const name of ['images','https','sql','offline']) {
        assert.equal(existsSync(join(dir, name + '.done')), true)
        assert.throws(() => process.kill(Number(readFileSync(join(dir,name+'.pid'),'utf8')), 0), { code: 'ESRCH' })
      }
    } finally { removeFixture(dir) }
  })
}

test('DI-SC-14 cancellation during early HTTPS waits for both real children and never starts queued SQL', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'campus-batch-'))
  try {
    const controller = new AbortController(), offline = join(dir,'offline'), image = join(dir,'images'), sql = join(dir,'sql')
    const images = step('images', "import{writeFileSync,existsSync}from'node:fs';writeFileSync(process.argv[1],String(process.pid));const timer=setInterval(()=>{if(existsSync(process.argv[2])){clearInterval(timer);process.exit(0)}},5)", [image,offline])
    const candidate = step('offline', "import{writeFileSync}from'node:fs';writeFileSync(process.argv[1],String(process.pid));setInterval(()=>{},1000)", [offline])
    const result = await runRuntimeBatch([images,step('https','setInterval(()=>{},1000)'),step('sql',"import{writeFileSync}from'node:fs';writeFileSync(process.argv[1],'ran')",[sql])],
      { ...quiet, offlineCandidate: candidate, signal: controller.signal, onStart: name => { if(name==='https')controller.abort() } })
    assert.equal(result.exitCode, 130); assert.deepEqual(result.notRun, ['sql'])
    assert.deepEqual(result.results.map(row => [row.name,row.reason]), [['images','passed'],['https','cancelled'],['offline','cancelled']])
    assert.equal(existsSync(sql), false)
    for (const path of [image,offline]) assert.throws(() => process.kill(Number(readFileSync(path,'utf8')), 0), { code: 'ESRCH' })
  } finally { removeFixture(dir) }
})

test('DI-SC-14 malformed, unbounded or duplicate stage names are rejected before spawning', async () => {
  const steps = ['images','https','sql'].map(name => step(name, ''))
  await assert.rejects(runRuntimeBatch([{...steps[0],timeoutMs:0},...steps.slice(1)]), /Invalid runtime/)
  await assert.rejects(runRuntimeBatch(steps,{offlineCandidate:{...step('offline',''),timeoutMs:-1}}), /Invalid offline/)
  await assert.rejects(runRuntimeBatch(steps,{offlineCandidate:step('images','')}), /Unique/)
})

test('DI-SC-14 offline failure cannot pass or skip original suites; failed images await independent preparation cleanup',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'campus-batch-'))
  try {
    const sql=join(dir,'sql'),clean=join(dir,'cleanup')
    const steps=[step('images',''),step('https',"import{writeFileSync}from'node:fs';setTimeout(()=>writeFileSync(process.argv[1],'cleaned'),150)",[clean]),step('sql',"import{writeFileSync}from'node:fs';writeFileSync(process.argv[1],'ran')",[sql])]
    const candidate=step('offline','process.exit(9)')
    const prepared=join(dir,'prepared')
    const blocked=await runRuntimeBatch([step('images','process.exit(7)'),...steps.slice(1)],{...quiet,offlineCandidate:step('offline',"import{writeFileSync}from'node:fs';setTimeout(()=>writeFileSync(process.argv[1],'cleaned'),150)",[prepared])})
    assert.equal(blocked.exitCode,7);assert.deepEqual(blocked.notRun,['https','sql']);assert.equal(existsSync(sql),false)
    assert.equal(existsSync(prepared),true)
    assert.deepEqual(blocked.results.map(x=>[x.name,x.exitCode]),[['images',7],['offline',0]])
    const result=await runRuntimeBatch(steps,{...quiet,offlineCandidate:candidate})
    assert.equal(result.exitCode,9);assert.equal(existsSync(sql),true);assert.equal(existsSync(clean),true)
    assert.deepEqual(result.results.map(x=>[x.name,x.exitCode]),[['images',0],['https',0],['sql',0],['offline',9]])
  } finally { removeFixture(dir) }
})

test('DI-SC-14 actual offline timeout and cancellation remain nonzero and await original sibling termination',async()=>{
  const steps=[step('images',''),step('https',''),step('sql','')]
  const timeout=await runRuntimeBatch(steps,{...quiet,offlineCandidate:step('offline','setTimeout(()=>{},20000)',[],100)})
  assert.equal(timeout.exitCode,124);assert.equal(timeout.results.find(x=>x.name==='offline').reason,'timeout');assert.equal(timeout.results.find(x=>x.name==='sql').exitCode,0)
  const controller=new AbortController();let started=0
  const canceled=await runRuntimeBatch([steps[0],step('https','setTimeout(()=>{},20000)'),step('sql','setTimeout(()=>{},20000)')],{...quiet,offlineCandidate:step('offline',''),signal:controller.signal,onStart:name=>{if(['https','sql'].includes(name)&&++started===2)controller.abort()}})
  assert.equal(canceled.exitCode,130)
  assert.deepEqual(canceled.results.slice(1).map(x=>x.reason),['cancelled','cancelled','passed'])
  const preparationAbort=new AbortController();let preparing=0
  const preparation=await runRuntimeBatch([step('images','setTimeout(()=>{},20000)'),steps[1],steps[2]],{...quiet,offlineCandidate:step('offline','setTimeout(()=>{},20000)'),signal:preparationAbort.signal,onStart:()=>{if(++preparing===2)preparationAbort.abort()}})
  assert.equal(preparation.exitCode,130);assert.deepEqual(preparation.notRun,['https','sql'])
  assert.deepEqual(preparation.results.map(x=>x.reason),['cancelled','cancelled'])
})
