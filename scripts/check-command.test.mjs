import test from 'node:test'
import assert from 'node:assert/strict'
import {expandCheckCommands} from './check-command.mjs'
import {runSequence} from './gate-runner.mjs'

test('P0 literal check expansion preserves order/arguments and retains npm hooks and shell semantics',()=>{
  const scripts={'check:all':'npm run check:a && npm run check:b && npm run build','check:a':'node --test a.mjs b.mjs','check:b':'node first.mjs && node second.mjs',build:'vite build'}
  const actual=expandCheckCommands('check:all',scripts,'npm-cli.js')
  assert.deepEqual(actual.map(c=>c.args),[['--test','a.mjs','b.mjs'],['first.mjs'],['second.mjs'],['npm-cli.js','run','build']])
  for(const body of ['node -e "process.exit(0)"','node a.mjs || node b.mjs','echo ok','node a.mjs > log'])assert.deepEqual(expandCheckCommands('check:x',{'check:x':body},'npm'),[{command:process.execPath,args:['npm','run','check:x']}])
  for(const hook of ['precheck:a','postcheck:a'])assert.deepEqual(expandCheckCommands('check:a',{...scripts,[hook]:'node hook.mjs'},'npm'),[{command:process.execPath,args:['npm','run','check:a']}])
  assert.throws(()=>expandCheckCommands('check:x',{'check:x':'npm run check:x'},'npm'))
})
test('P0 expanded commands retain actual nonzero exit and do not execute the successor',async()=>{
  const commands=expandCheckCommands('check:x',{'check:x':'node --version && node --nonexistent-p0-option && node --version'},'npm')
  const result=await runSequence(commands.map((c,i)=>({...c,name:String(i),timeoutMs:5000})),{stdio:'ignore'})
  assert.notEqual(result.exitCode,0);assert.deepEqual(result.notRun,['2']);assert.equal(result.results[0].exitCode,0)
})
