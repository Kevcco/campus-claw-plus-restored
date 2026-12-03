import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomBytes,createHash} from 'node:crypto'

assert.equal(process.argv.length,2)
const id='campus-runtime-wallet-'+randomBytes(6).toString('hex'),dir=resolve('output/runtime-wallet/'+id)
mkdirSync(dir,{recursive:true})
const paths=['budget.py','runtime_wallet.py','test_runtime_wallet.py'].map(p=>'model-service/'+p)
paths.push('docs/contracts/semantic-v1/runtime-binding-v1.json','scripts/check-runtime-wallet.mjs')
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const before=paths.map(path=>({path,sha256:sha(path)})),results=[]
for(const p of paths.filter(p=>p.startsWith('model-service/')))copyFileSync(p,dir+'/'+p.split('/').at(-1))
const tc=JSON.parse(readFileSync('scripts/toolchain.json'))
function test(label,expected,mutated=false){
 const args=label==='windows'?['python',['-B','-m','unittest','test_runtime_wallet','-v']]:['docker',['run','--rm','--name',id+'-'+label,'--label','campus.runtime.wallet='+id,'--network','none','--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=16m','--mount',`type=bind,source=${dir},target=/input,readonly`,'--workdir','/tmp','--entrypoint','sh',tc.documentPythonImage,'-c','cp /input/*.py /tmp/ && python -B -m unittest test_runtime_wallet -v']]
 const r=spawnSync(args[0],args[1],{cwd:dir,encoding:'utf8',timeout:30000,maxBuffer:1<<20})
 const log=(r.stdout??'')+(r.stderr??'');writeFileSync(dir+'/'+label+'.txt',log)
 results.push({label,exit_code:r.status,expected,log_sha256:sha(dir+'/'+label+'.txt')})
 assert.equal(r.status,expected,label+': '+dir)
 assert.match(log,/Ran 9 tests/);assert.doesNotMatch(log,/skipped/)
 if(mutated)assert.match(log,/BudgetError not raised/)
 else assert.match(log,/\nOK\s*$/)
}
let code=1
try{
 test('windows',0);test('linux',0)
 const p=dir+'/runtime_wallet.py',raw=readFileSync(p,'utf8')
 const guard="read_binding(self._marker_file) != self._binding"
 assert.equal(raw.split(guard).length,2)
 writeFileSync(p,raw.replace(guard,'False'))
 try{test('marker-red',1,true)}finally{writeFileSync(p,raw)}
 test('marker-restored',0);code=0
}finally{
 const unchanged=before.every(p=>sha(p.path)===p.sha256)
 writeFileSync(dir+'/results.json',JSON.stringify({exit_code:code,scope:'temporary synthetic SQLite and fixed project-shape binding only; no project state/volume/key/model reads or calls',sources:before,source_unchanged:unchanged,results},null,2)+'\n')
 assert.ok(unchanged)
}
console.log('DI-SC-23/24 runtime wallet: Windows/Linux nine groups; marker red1/restored0. '+dir)
