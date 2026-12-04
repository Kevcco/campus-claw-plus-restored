import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { runCheckBatch } from './check-batch-runner.mjs'
import { storageChecks } from './check-storage-integration.mjs'
import { postStorageChecks, validatePostStorageSchedule } from './check-post-storage.mjs'
import {expandApplicationChecks} from './check-application-batch.mjs'

const step = (name, code, args = [], timeoutMs = 5000) => ({ name, command: process.execPath,
  args: ['--input-type=module', '-e', code, ...args], timeoutMs })
const quiet = { stdio: 'ignore' }
function cleanup(directory) {
  const path = realpathSync(directory)
  assert.equal(dirname(path), realpathSync(tmpdir()))
  assert.match(basename(path), /^campus-check-batch-[A-Za-z0-9]+$/)
  rmSync(path, { recursive: true, force: true })
}

test('DO-SC-04/14 exactly two real suites overlap; all seven execute once and never three', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'campus-check-batch-'))
  try {
    const code = `import{writeFileSync,existsSync}from'node:fs';import{join}from'node:path';
      const[d,n]=process.argv.slice(1),start=Date.now();writeFileSync(join(d,n+'.start'),String(start));
      const finish=()=>setTimeout(()=>writeFileSync(join(d,n+'.end'),String(Date.now())),100);
      if(Number(n)<2){const t=setInterval(()=>{if(existsSync(join(d,(1-Number(n))+'.start'))){clearInterval(t);finish()}},5);setTimeout(()=>process.exit(12),2000).unref()}else finish()`
    const result = await runCheckBatch(Array.from({length:7}, (_, i) => step(String(i), code, [dir,String(i)])), quiet)
    assert.equal(result.exitCode, 0); assert.deepEqual(result.notRun, [])
    assert.deepEqual(result.results.map(x => x.name), ['0','1','2','3','4','5','6'])
    const events = Array.from({length:7}, (_, i) => [
      [Number(readFileSync(join(dir,i+'.start'))),1], [Number(readFileSync(join(dir,i+'.end'))),-1],
    ]).flat().sort((a,b) => a[0]-b[0] || a[1]-b[1])
    let active=0, peak=0
    for(const [,delta] of events) { active+=delta; peak=Math.max(peak,active) }
    assert.equal(active,0); assert.equal(peak,2)
  } finally { cleanup(dir) }
})

test('DO-SC-04/14 observed failure stops queued checks while sibling finishes actual cleanup', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'campus-check-batch-'))
  try {
    const ready=join(dir,'ready'), clean=join(dir,'clean')
    const fail=step('fail',"import{existsSync}from'node:fs';const t=setInterval(()=>{if(existsSync(process.argv[1])){clearInterval(t);process.exit(7)}},5)",[ready])
    const sibling=step('sibling',"import{writeFileSync}from'node:fs';writeFileSync(process.argv[1],'ready');setTimeout(()=>writeFileSync(process.argv[2],'clean'),250)",[ready,clean])
    const result=await runCheckBatch([fail,sibling,step('queued','process.exit(99)')],quiet)
    assert.equal(result.exitCode,7);assert.deepEqual(result.notRun,['queued'])
    assert.deepEqual(result.results.map(r=>r.exitCode),[7,0]);assert.equal(existsSync(clean),true)
  } finally { cleanup(dir) }
})

test('DO-SC-04/14 timeout, cancellation and missing executable fail closed without launching queued work',async()=>{
  const timeout=await runCheckBatch([step('timeout','setTimeout(()=>{},20000)',[],100),step('sibling','setTimeout(()=>{},300)')],quiet)
  assert.equal(timeout.exitCode,124);assert.deepEqual(timeout.notRun,[]);assert.equal(timeout.results[1].exitCode,0)
  const controller=new AbortController();let count=0
  const canceled=await runCheckBatch([step('a','setTimeout(()=>{},20000)'),step('b','setTimeout(()=>{},20000)'),step('queued','')],{...quiet,signal:controller.signal,onStart:()=>{if(++count===2)controller.abort()}})
  assert.equal(canceled.exitCode,130);assert.deepEqual(canceled.notRun,['queued']);assert.deepEqual(canceled.results.map(r=>r.reason),['cancelled','cancelled'])
  const missing=await runCheckBatch([{name:'missing',command:'campus-no-such-check-executable',args:[],timeoutMs:1000},step('sibling','setTimeout(()=>{},100)'),step('queued','')],quiet)
  assert.notEqual(missing.exitCode,0);assert.deepEqual(missing.notRun,['queued']);assert.equal(missing.results[0].reason,'ENOENT')
  const aborted=new AbortController();aborted.abort()
  assert.deepEqual(await runCheckBatch([step('never','')],{...quiet,signal:aborted.signal}),{exitCode:130,results:[],notRun:['never']})
})

test('DO-SC-04/14 fixed batch retains every original program and migration prerequisite',()=>{
  const scripts=JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).scripts
  const contract=JSON.parse(readFileSync(new URL('../docs/contracts/post-storage-check-schedule.json',import.meta.url)))
  validatePostStorageSchedule(contract,[...postStorageChecks],scripts.check)
  scripts.check=expandApplicationChecks(scripts.check,scripts).replace('npm run check:post-storage',postStorageChecks.map(name=>'npm run '+name).join(' && '))
  assert.deepEqual(storageChecks,['check:document-storage-contract','check:ocr-revisions','check:ocr-migration','check:ocr-public','check:ocr-image-storage','check:ocr-image-migration','check:ocr-image-public'])
  for(const name of storageChecks) assert.equal(scripts[name], name==='check:ocr-image-migration'
    ?'node scripts/check-ocr-image-migration-contract.mjs && node scripts/check-ocr-image-migration.mjs'
    :'node scripts/check-'+name.slice(6)+'.mjs')
  assert.ok(scripts.check.includes('npm run check:document-parser && npm run check:storage-integration && npm run check:model-budget'))
})

test('DO-SC-04/14 empty, duplicate and unbounded stages are rejected',async()=>{
  await assert.rejects(runCheckBatch([]),/unique bounded/)
  await assert.rejects(runCheckBatch([step('a',''),step('a','')]),/unique bounded/)
  await assert.rejects(runCheckBatch([{...step('a',''),timeoutMs:Infinity}]),/unique bounded/)
})
