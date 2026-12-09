import test from 'node:test'
import assert from 'node:assert/strict'
import { independentChecks, checkedProcess } from './independent-checks.mjs'

test('DI-SC-14 all isolated checks start before any completes; all results required', async () => {
  const started = [], release = []
  const run = independentChecks([0, 1, 2].map(i => async () => { started.push(i); await new Promise(r => release.push(r)); return i }))
  await new Promise(r => setImmediate(r))
  assert.deepEqual(started, [0, 1, 2])
  release.forEach(r => r())
  assert.deepEqual(await run, [0, 1, 2])
  await assert.rejects(independentChecks([async () => 0]), /Exactly three/)
})

test('DI-SC-14 real child failure does not return before siblings finish and propagates', async () => {
  const completed = []
  const run = independentChecks([0, 1, 2].map(i => async () => {
    const child = await checkedProcess(process.execPath, ['-e', `setTimeout(()=>{console.log('done');process.exit(${i === 0 ? 7 : 0})},${i * 100})`], 5000)
    completed.push(i); assert.equal(child.status, 0); return child.stdout
  }))
  await assert.rejects(run, AggregateError)
  assert.deepEqual(completed.sort(), [0, 1, 2])
})

test('DI-SC-14 synchronous failure, timeout and missing executable never turn into success', async () => {
  await assert.rejects(independentChecks([() => { throw Error('sync') }, async () => 0, async () => 0]), AggregateError)
  const timed = await checkedProcess(process.execPath, ['-e', 'setTimeout(()=>{},10000)'], 50)
  assert.notEqual(timed.status, 0); assert.equal(timed.error.killed, true)
  const missing = await checkedProcess('campus-deliberately-absent-executable', [], 1000)
  assert.notEqual(missing.status, 0)
})

// DI-SC-14/19: the request observer must survive the PID1 it is observing.
test('DI-SC-14 shutdown client survives server namespace exit and preserves failure assertions', async () => {
  const {verifyParserShutdown,shutdownCases}=await import('./parser-shutdown.mjs')
  for (const fault of ['none','client-killed','wrong-response','server-killed','cleanup']) {
    const calls=[]; let mode
    const runProcess=async(exe,args)=>{
      assert.equal(exe,'docker');calls.push(args)
      const result={status:0,stdout:'',stderr:''}
      if(args[0]==='run' && args.includes('/tests/client.py')) {
        mode=args.at(-1)
        assert.ok(args.includes('container:'+args[args.indexOf('--name')+1].replace(/-client$/,'')))
        assert.ok(args.includes('64m') && args.includes('--read-only'))
        assert.ok(!args.includes('--pid'))
      }
      if(args[0]==='wait') result.stdout=fault==='client-killed'&&args[1].endsWith('-client')?'137':'0'
      if(args[0]==='inspect') result.stdout=JSON.stringify({ExitCode:fault==='server-killed'?137:0,OOMKilled:false})
      if(args[0]==='logs') result.stdout=JSON.stringify({status:fault==='wrong-response'?200:mode.startsWith('slow-')?400:503,payload:{status:'failed',failure_reason:'worker_interrupted'},safe_response:true})
      if(args[0]==='rm'&&fault==='cleanup')result.status=1
      return result
    }
    const report=await verifyParserShutdown('sha256:'+'a'.repeat(64),{cases:fault==='none'?shutdownCases:['active'],runProcess})
    assert.equal(report.exit_code,fault==='none'?0:1)
    assert.ok(!calls.some(a=>a[0]==='exec'&&a.includes('/tests/client.py')))
    assert.ok(calls.some(a=>a[0]==='rm'&&a.at(-1).endsWith('-client')))
    assert.ok(calls.some(a=>a[0]==='rm'&&!a.at(-1).endsWith('-client')))
  }
})
