import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {runSequence} from './gate-runner.mjs'
import {prefixChecks,validateApplicationSchedule} from './check-application-batch.mjs'
import {checkStep} from './check-command.mjs'

assert.equal(process.argv.length,2)
assert.ok(process.env.npm_execpath)
validateApplicationSchedule(JSON.parse(readFileSync('package.json')).scripts)
const controller=new AbortController(),cancel=()=>controller.abort()
process.on('SIGINT',cancel);process.on('SIGTERM',cancel)
try {
  const result=await runSequence(prefixChecks.map(name=>checkStep(name,600000)),
    {signal:controller.signal,onStart:name=>console.log('Application prefix: '+name)})
  mkdirSync('output/application-checks',{recursive:true})
  writeFileSync('output/application-checks/prefix-results.json',JSON.stringify(result,null,2)+'\n')
  process.exitCode=result.exitCode
} finally {process.off('SIGINT',cancel);process.off('SIGTERM',cancel)}
