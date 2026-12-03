import assert from 'node:assert/strict'
import {copyFileSync,mkdirSync,readFileSync,writeFileSync,openSync,closeSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {randomBytes,createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {runStage} from './gate-runner.mjs'
import {loadLifecycleGroups,validateLifecycleOutput} from './budget-lifecycle-check-schedule.mjs'

assert.equal(process.argv.length,2)
const output=resolve('output/model-budget-lifecycle/check-'+randomBytes(6).toString('hex'))
mkdirSync(output,{recursive:true})
const files=['scripts/model-budget-project.mjs','scripts/model-budget-project.test.mjs','scripts/model-budget-test-child.mjs','scripts/private-budget-directory.ps1','scripts/toolchain.json','model-service/budget.py','model-service/project_ledger_volume.py','model-service/test_project_ledger_fault.py','scripts/budget-lifecycle-check-schedule.mjs','docs/contracts/budget-lifecycle-check-schedule.json']
const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
const sources=files.map(path=>({path,sha256:hash(path)}))
for(const file of files){const target=resolve(output,'source',file);mkdirSync(dirname(target),{recursive:true});copyFileSync(file,target)}
function test(label,path,expected,pattern){
 const args=['--test',...(pattern?['--test-name-pattern='+pattern]:[]),path]
 const child=spawnSync(process.execPath,args,{encoding:'utf8',timeout:150_000,maxBuffer:2<<20})
 const text=(child.stdout??'')+(child.stderr??'')
 writeFileSync(resolve(output,label+'.txt'),text)
 assert.equal(child.status,expected,label)
 return text
}
const groups=loadLifecycleGroups(),normalStarted=performance.now(),controller=new AbortController()
const cancel=()=>controller.abort()
process.on('SIGINT',cancel);process.on('SIGTERM',cancel)
let normalResults
try {
 normalResults=await Promise.all(groups.map(async(names,index)=>{
  const log=resolve(output,'normal-'+index+'.txt'),fd=openSync(log,'wx')
  const escape=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
  try {
   const result=await runStage({name:'normal-'+index,command:process.execPath,
    args:['--test','--test-reporter=tap','--test-name-pattern=^(?:'+names.map(escape).join('|')+')$','scripts/model-budget-project.test.mjs'],
    timeoutMs:Math.max(1,150000-Math.ceil(performance.now()-normalStarted))},
    {signal:controller.signal,stdio:['ignore',fd,fd]})
   return {...result,log:'normal-'+index+'.txt',expected:names}
  } finally {closeSync(fd)}
 }))
} finally {process.off('SIGINT',cancel);process.off('SIGTERM',cancel)}
writeFileSync(resolve(output,'normal-results.json'),JSON.stringify({normalResults,duration_ms:Math.round(performance.now()-normalStarted)},null,2)+'\n')
for(const result of normalResults){assert.equal(result.exitCode,0,result.name);validateLifecycleOutput(readFileSync(resolve(output,result.log),'utf8'),result.expected)}
const mutation=resolve(output,'isolated-mutation')
for(const file of files){const target=resolve(mutation,file);mkdirSync(dirname(target),{recursive:true});copyFileSync(file,target)}
const target=resolve(mutation,'scripts/model-budget-project.mjs'),original=readFileSync(target,'utf8')
const guard="for(const [key,value] of Object.entries(this.labels(binding)))assert.equal(volume.Labels?.[key],value,'Budget volume binding mismatch')"
assert.equal(original.split(guard).length,2)
writeFileSync(target,original.replace(guard,"for(const [key,value] of Object.entries(this.labels(binding)))if(key!=='campus.model-budget.nonce')assert.equal(volume.Labels?.[key],value,'Budget volume binding mismatch')"))
const red=test('nonce-removed-red',resolve(mutation,'scripts/model-budget-project.test.mjs'),1,'binding and volume identities')
assert.match(red,/nonce mismatch must refuse/)
const green=test('nonce-restored-green','scripts/model-budget-project.test.mjs',0,'binding and volume identities')
assert.match(green,/pass 1/)
assert.ok(sources.every(source=>hash(source.path)===source.sha256))
writeFileSync(resolve(output,'results.json'),JSON.stringify({exit_code:0,scope:'Real owned test volumes/SQLite/processes; simulated fees, no real project initialization or model requests',source_unchanged:true,sources,normal_cases:10,normalResults,mutation:'Ignore volume nonce binding in an isolated source copy',red_exit:1,restored_exit:0},null,2)+'\n')
console.log('DI-SC-23/24: durable project-budget lifecycle10 cases and nonce-guard red1/restored0 passed. '+output)
