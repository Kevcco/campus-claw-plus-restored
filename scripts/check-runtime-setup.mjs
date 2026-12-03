import assert from'node:assert/strict'
import{spawnSync}from'node:child_process'
import{readFileSync,writeFileSync,mkdirSync,copyFileSync,readdirSync}from'node:fs'
import{resolve}from'node:path'
import{randomBytes}from'node:crypto'
assert.equal(process.argv.length,2)
const id='campus-runtime-setup-test-'+randomBytes(6).toString('hex'),folder=resolve('output/runtime-setup/'+id)
mkdirSync(folder,{recursive:true})
for(const n of readdirSync('model-service').filter(n=>n.endsWith('.py')))copyFileSync('model-service/'+n,folder+'/'+n)
const tc=JSON.parse(readFileSync('scripts/toolchain.json')),results=[]
function docker(label,args,input,expected=0){const r=spawnSync('docker',args,{input,encoding:'utf8',timeout:30000,maxBuffer:1<<20});results.push({label,status:r.status,expected,stdout:r.stdout,stderr:r.stderr});assert.equal(r.status,expected,label);return r.stdout}
const base=['run','--rm','-i','--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32']
function helper(label,action,value,expected=0){
 const args=[...base,'--user',action==='projection-root'?'0:0':'65532:65532']
 if(action==='projection-root')args.push('--cap-add','CHOWN','--cap-add','FOWNER')
 args.push('--mount',`type=bind,source=${folder},target=/input,readonly`,'--mount',`type=volume,source=${id},target=/projection,volume-nocopy`,'--entrypoint','python',tc.documentPythonImage,'-I','-B','/input/runtime_setup.py',action)
 return docker(label,args,JSON.stringify(value),expected)
}
const binding={version:1,application:'campus-claw-plus',scope:'project',volume:'campusclaw-model-budget-v1',nonce:'a'.repeat(32),identity:'b'.repeat(32),currency:'CNY',limit_units:20000000}
let code=1
try{
 const win=spawnSync('python',['-B','-m','unittest','test_runtime_setup','-v'],{cwd:folder,encoding:'utf8',timeout:15000});writeFileSync(folder+'/windows.txt',(win.stdout??'')+(win.stderr??''));assert.equal(win.status,0)
 const linux=docker('four Linux unit cases',[...base,'--user','65532:65532','--tmpfs','/tmp:rw,noexec,nosuid,size=16m','--mount',`type=bind,source=${folder},target=/input,readonly`,'--entrypoint','sh',tc.documentPythonImage,'-c','cp /input/*.py /tmp/ && cd /tmp && python -B -m unittest test_runtime_setup -v']);assert.match(results.at(-1).stderr,/Ran 4 tests/)
 const original=readFileSync(folder+'/runtime_setup.py','utf8'),guard=' or read_binding(entries[0])!=expected'
 assert.equal(original.split(guard).length,2);writeFileSync(folder+'/runtime_setup.py',original.replace(guard,''))
 try{docker('projection nonce guard red',[...base,'--user','65532:65532','--tmpfs','/tmp:rw,noexec,nosuid,size=16m','--mount',`type=bind,source=${folder},target=/input,readonly`,'--entrypoint','sh',tc.documentPythonImage,'-c','cp /input/*.py /tmp/ && cd /tmp && python -B -m unittest test_runtime_setup -v'],undefined,1);assert.match(results.at(-1).stderr,/BudgetError not raised/)}finally{writeFileSync(folder+'/runtime_setup.py',original)}
 docker('create exact owned metadata volume',['volume','create','--label','campus.setup.test='+id,id])
 helper('root empty preparation','projection-root',{})
 helper('first projection','projection',binding)
 helper('repeat projection preserves metadata','projection',binding)
 helper('wrong nonce refuses overwrite','projection',{...binding,nonce:'c'.repeat(32)},1)
 helper('original still valid after refusal','projection',binding)
 helper('initialize action absent','initialize',{},1)
 const extra=spawnSync(process.execPath,[resolve('scripts/prepare-model-gateway.mjs'),'--alternate'],{encoding:'utf8',timeout:15000});assert.equal(extra.status,1);assert.match(extra.stderr,/Gateway runtime preparation refused/)
 code=0
}finally{
 const check=spawnSync('docker',['volume','inspect','--format','{{json .Labels}}',id],{encoding:'utf8',timeout:10000})
 if(check.status===0){assert.equal(JSON.parse(check.stdout)['campus.setup.test'],id);docker('remove only owned synthetic volume',['volume','rm',id])}
 writeFileSync(folder+'/results.json',JSON.stringify({exit_code:code,scope:'temporary synthetic ledgers/owned metadata volume only; never mounts or reads real project budget/configuration',results},null,2)+'\n')
}
console.log('DI-SC-23/24 setup4 Windows/Linux, nonce red1/restored0 and actual projection repeat/refusal: '+folder)
