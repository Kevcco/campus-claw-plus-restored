import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {createHash,randomBytes} from 'node:crypto'

assert.equal(process.argv.length,2,'No alternate sources, reduced suites or model options')
const id='campus-semantic-observation-'+randomBytes(6).toString('hex'),directory=resolve('output/semantic-search-observation/'+id)
mkdirSync(directory+'/backend',{recursive:true})
const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
const contractPath='docs/contracts/semantic-v1/search-observation-v1.json',contract=JSON.parse(readFileSync(contractPath))
assert.equal(contract.status,'owner-frozen-numeric-search-observation-v1')
assert.equal(sha(contract.profile.path),contract.profile.sha256)
assert.deepEqual([contract.profile.minimum_cosine,contract.profile.minimum_gap,contract.profile.rrf_k,contract.profile.candidate_limit],[0.65,0.08,60,100])
const listing=spawnSync('git',['ls-files','-z','-co','--exclude-standard','--','backend'],{encoding:'utf8'});assert.equal(listing.status,0)
const files=[...new Set(listing.stdout.split('\0').filter(path=>path&&existsSync(path)))]
for(const path of files){const target=resolve(directory,path);mkdirSync(dirname(target),{recursive:true});copyFileSync(path,target)}
const sources=[...files,contractPath,contract.profile.path,'scripts/toolchain.json','scripts/check-semantic-observation.mjs'].map(path=>({path,sha256:sha(path)}))
const toolchain=JSON.parse(readFileSync('scripts/toolchain.json')),results=[],owned=[]
function run(phase,pattern,expected=0,reason){
 const name=id+'-'+phase;owned.push(name)
 const r=spawnSync('docker',['run','--rm','--name',name,'--label','campus.semantic.observation='+id,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','512m','--memory-swap','512m','--cpus','1','--pids-limit','128','--tmpfs','/tmp:rw,exec,nosuid,size=128m','-e','GOTOOLCHAIN=local','--mount',`type=bind,source=${directory}/backend,target=/src,readonly`,'-v','campus-claw-plus-go-modules:/go/pkg/mod','-v','campus-claw-plus-go-cache:/root/.cache/go-build','-w','/src',toolchain.goImage,'go','test','-count=1','-shuffle=on','-timeout=60s','-v','-run',pattern,'./internal/semantic','./internal/httpserver'],{encoding:'utf8',timeout:90000,maxBuffer:4<<20})
 const output=(r.stdout??'')+(r.stderr??'');writeFileSync(directory+'/'+phase+'.txt',output)
 results.push({phase,exit_code:r.status,expected,log_sha256:sha(directory+'/'+phase+'.txt')})
 assert.equal(r.status,expected,phase+' failed: '+directory);assert.ok(!output.includes('--- SKIP:'))
 if(reason)assert.match(output,reason)
 return output
}
let exitCode=1
const cleanup=[]
try{
 const normal=run('normal','^TestDI|^TestSemantic')
 assert.equal([...normal.matchAll(/^--- PASS: TestDI\w+ /gm)].length,19)
 assert.equal([...normal.matchAll(/^--- PASS: TestSemanticHTTP\w+ /gm)].length,7)
 for(const name of ['TestDI24SearchOrdersQuotaIndexModelAndFreshVerification','TestDI21NoAnswerGapAndExplicitLiteralEvidence','TestSemanticHTTPSharedWriteQuotaAndHeadersStayPrivate'])assert.equal([...normal.matchAll(new RegExp('^--- PASS: '+name+' \\(','gm'))].length,1)
 const mutations=[
  {name:'closed-mode',file:'internal/httpserver/semantic_observation.go',from:'label := "invalid"',to:'label := string(mode)',pattern:'^TestSemanticHTTPSharedWriteQuotaAndHeadersStayPrivate$',reason:/untrusted diagnostic metadata escaped/},
  {name:'observer-fault',file:'internal/semantic/search.go',from:'defer func() { _ = recover() }()',to:'// controlled test copy: observer fault guard removed',pattern:'^TestDI24SearchOrdersQuotaIndexModelAndFreshVerification$',reason:/broken observer/},
 ]
 for(const mutation of mutations){
  const path=directory+'/backend/'+mutation.file,original=readFileSync(path,'utf8');assert.equal(original.split(mutation.from).length,2)
  writeFileSync(path,original.replace(mutation.from,mutation.to))
  try{run(mutation.name+'-red',mutation.pattern,1,mutation.reason)}finally{writeFileSync(path,original)}
  run(mutation.name+'-restored',mutation.pattern)
 }
 exitCode=0
}catch(error){console.error(error.message)}finally{
 for(const name of owned){
  const inspected=spawnSync('docker',['inspect','--format','{{index .Config.Labels "campus.semantic.observation"}}',name],{encoding:'utf8',timeout:15000})
  if(inspected.status!==0){cleanup.push({name,absent:true});continue}
  if(inspected.stdout.trim()!==id){cleanup.push({name,owner_mismatch:true});exitCode=1;continue}
  const removed=spawnSync('docker',['rm','-f',name],{encoding:'utf8',timeout:15000});cleanup.push({name,exit_code:removed.status});if(removed.status!==0)exitCode=1
 }
 const unchanged=sources.every(source=>sha(source.path)===source.sha256);if(!unchanged)exitCode=1
 writeFileSync(directory+'/results.json',JSON.stringify({exit_code:exitCode,scope:'numeric-only ranking/stage/log observation; original19 domain/7HTTP, short deadlines, closed fields/privacy and callback failure; two exact test-copy guards red/restored; no provider or project wallet',source_unchanged:unchanged,sources,results,cleanup},null,2)+'\n')
}
console.log('Numeric semantic observation exit '+exitCode+': '+directory);process.exitCode=exitCode
