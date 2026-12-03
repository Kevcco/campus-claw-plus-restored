import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {randomBytes,createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
assert.equal(process.argv.length,2)
const id='campus-refusal-'+randomBytes(6).toString('hex'),home=resolve('output/semantic-refusal-check',id)
mkdirSync(home,{recursive:true})
const sha=b=>createHash('sha256').update(b).digest('hex'),hash=p=>sha(readFileSync(p))
const contract=JSON.parse(readFileSync('docs/contracts/semantic-v1/refusal-policy-v1.json'))
// The contract stores the exact recursively canonical identity, independent of Node key order.
assert.deepEqual(JSON.parse(contract.identity_canonical),contract.identity)
assert.equal(sha(Buffer.from(contract.identity_canonical)),contract.policy_id)
assert.equal(contract.policy_id,'01780bdd6cd1c0d0908ed0bb2a65005ab1516159bcfe37fd06442afc8d65e2ee')
assert.match(readFileSync('backend/internal/semantic/refusal.go','utf8'),new RegExp('RetrievalPolicyID = "'+contract.policy_id+'"'))
const listing=spawnSync('git',['ls-files','-z','-co','--exclude-standard','--','backend'],{encoding:'utf8'});assert.equal(listing.status,0)
const files=[...new Set(listing.stdout.split('\0').filter(p=>p&&existsSync(p)))]
for(const path of files){const dest=resolve(home,path);mkdirSync(dirname(dest),{recursive:true});copyFileSync(path,dest)}
const sourcePaths=[...files,'scripts/check-semantic-refusal.mjs','scripts/evaluate-refusal-development.py','scripts/semantic_number_evidence.py','scripts/semantic-refusal.test.mjs','scripts/semantic-contract.mjs','docs/contracts/semantic-v1/PolicyManifest.schema.json','docs/contracts/semantic-v1/openapi.policy.json','docs/contracts/semantic-v1/refusal-policy-v1.json']
const sources=sourcePaths.map(path=>({path,sha256:hash(path)})),results=[],owned=[],tc=JSON.parse(readFileSync('scripts/toolchain.json'))
const report={exit_code:1,scope:'Development-only fixed338/20 existing real vectors. New policy40 Go/Python ranks, numeric constraints, complete manifest identity and isolated refusal guard red/restored. Original base40 proof remains separate and unchanged; no provider/ledger/key.',sources,results}
function run(phase,args,expected,reason){
 const name=id+'-'+phase;owned.push(name)
 const r=spawnSync('docker',['run','--rm','--name',name,'--label','campus.refusal.check='+id,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','512m','--memory-swap','512m','--cpus','1','--pids-limit','128','--tmpfs','/tmp:rw,exec,nosuid,size=128m','-e','GOTOOLCHAIN=local','--mount',`type=bind,source=${home}/backend,target=/src,readonly`,'--mount',`type=bind,source=${home}/input,target=/input,readonly`,'-v','campus-claw-plus-go-modules:/go/pkg/mod','-v','campus-claw-plus-go-cache:/root/.cache/go-build','-w','/src',tc.goImage,'go','test','-count=1','-shuffle=on','-timeout=45s',...args,'./internal/semantic'],{encoding:'utf8',timeout:60000,maxBuffer:2<<20})
 const log=(r.stdout??'')+(r.stderr??'');writeFileSync(home+'/'+phase+'.txt',log);results.push({phase,exit_code:r.status,expected,log_sha256:hash(home+'/'+phase+'.txt')});assert.equal(r.status,expected,phase+': '+home);assert.ok(!log.includes('SKIP'));if(reason)assert.match(log,reason);return log
}
try{
 const p=spawnSync('python',['-X','utf8','-B','scripts/evaluate-refusal-development.py',home+'/input'],{encoding:'utf8',timeout:15000,maxBuffer:1<<20})
 writeFileSync(home+'/python.txt',(p.stdout??'')+(p.stderr??''));assert.equal(p.status,0,home+': development reference failed')
 const node=spawnSync(process.execPath,['--test','scripts/semantic-refusal.test.mjs'],{encoding:'utf8',timeout:15000,maxBuffer:1<<20});writeFileSync(home+'/contracts.txt',(node.stdout??'')+(node.stderr??''));assert.equal(node.status,0,home+': policy dual contracts failed');assert.match(node.stdout,/pass 2/);results.push({phase:'dual-policy-contract',exit_code:0})
 const log=run('normal',['-tags','semanticrefusalproof','-v','-run','^TestExplicitNumber|^TestRefusalPolicy|^TestNativeRefusal'],0)
 assert.equal((log.match(/--- PASS:/g)??[]).length,4);assert.match(log,/TestNativeRefusalDevelopmentCompatibility/)
 const path=home+'/backend/internal/semantic/refusal.go',original=readFileSync(path,'utf8'),guard='len(evidence) == 0 || supportedNumbers(numbers, candidates, evidence)';assert.equal(original.split(guard).length,2)
 writeFileSync(path,original.replace(guard,'len(evidence) >= 0'))
 try{run('guard-red',['-v','-run','^TestRefusalPolicyKeepsBaseRanksButRejectsUnsupportedNumbers$'],1,/unsupported numeric constraint passed/)}finally{writeFileSync(path,original)}
 run('guard-restored',['-v','-run','^TestRefusalPolicyKeepsBaseRanksButRejectsUnsupportedNumbers$'],0)
 report.development=JSON.parse(readFileSync(home+'/input/results.json'));report.exit_code=0
}finally{
 report.cleanup=[]
 for(const name of owned){const inspect=spawnSync('docker',['inspect',name],{encoding:'utf8',timeout:10000});if(inspect.status===1){assert.match(inspect.stderr,/No such object/i);report.cleanup.push({name,absent:true});continue}assert.equal(inspect.status,0);assert.equal(JSON.parse(inspect.stdout)[0].Config.Labels['campus.refusal.check'],id);const r=spawnSync('docker',['rm','-f',name],{encoding:'utf8',timeout:10000});assert.equal(r.status,0);report.cleanup.push({name,exit_code:0})}
 report.source_unchanged=sources.every(x=>hash(x.path)===x.sha256);assert.ok(report.source_unchanged)
 writeFileSync(home+'/results.json',JSON.stringify(report,null,2)+'\n')
}
console.log('DI-SC-20/21/23: new refusal development40 ranks and4 tests, red1/restored0; original base40 retained. '+home)
