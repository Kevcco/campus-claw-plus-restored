import assert from'node:assert/strict'
import{spawnSync}from'node:child_process'
import{copyFileSync,mkdirSync,readFileSync,writeFileSync,existsSync,unlinkSync}from'node:fs'
import{dirname,resolve}from'node:path'
import{randomBytes,createHash}from'node:crypto'
import{loadSemanticContracts,publicStatusSemantics}from'./semantic-contract.mjs'
assert.equal(process.argv.length,2)
const id='campus-semantic-build-'+randomBytes(6).toString('hex'),tag=id+':mysql',dir=resolve('output/semantic-build/'+id)
mkdirSync(dir+'/fixtures',{recursive:true});mkdirSync(dir+'/evidence');mkdirSync(dir+'/backend')
const pwd=randomBytes(32).toString('base64url'),envfile=dir+'/mysql.env',tc=JSON.parse(readFileSync('scripts/toolchain.json'))
const list=spawnSync('git',['ls-files','-z','-co','--exclude-standard','--','backend'],{encoding:'utf8'});assert.equal(list.status,0)
const files=[...new Set(list.stdout.split('\0').filter(p=>p&&existsSync(p)))]
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),sources=files.map(path=>({path,sha256:sha(path)})),results=[]
for(const p of files){const out=dir+'/'+p;mkdirSync(dirname(out),{recursive:true});copyFileSync(p,out)}
for(const [p,n]of [['document-parser/testdata/ocr-v1/pdf/development-positive.pdf','development-positive.pdf'],['reports/changes/04E/ocr-rpc/actual-source.json','actual-source.json']])copyFileSync(p,dir+'/fixtures/'+n)
const clean=s=>(s??'').replaceAll(pwd,'<redacted>')
function docker(args,input,timeout=30000){return spawnSync('docker',args,{input,encoding:'utf8',timeout,maxBuffer:8<<20,env:{...process.env,MYSQL_PWD:pwd}})}
function run(label,args,input,timeout){const r=docker(args,input,timeout);results.push({label,exit_code:r.status});assert.equal(r.status,0,label+': '+clean(r.stderr).slice(-1000));return r.stdout.trim()}
function startMySQL(){
 run('start only isolated MySQL',['run','-d','--name',id,'--label','campus.semantic.build='+id,'--network','none','--memory','1g','--memory-swap','1g','--cpus','1','--mount','type=tmpfs,destination=/var/lib/mysql','--env-file',envfile,tag])
 return waitReady()
}
async function waitReady(){let ready=false;for(let n=0;n<120;n++){const r=docker(['exec','-e','MYSQL_PWD',id,'mysql','--protocol=TCP','-h127.0.0.1','-uroot','--batch','--skip-column-names','-e','SELECT 1'],undefined,2000);if(r.status===0&&r.stdout.trim()==='1'){ready=true;break}await new Promise(r=>setTimeout(r,500))}assert.ok(ready)}
function go(phase,want,onlyReuse=false){
 const r=docker(['run','--rm','--network','container:'+id,'--read-only','--memory','512m','--cpus','1','--pids-limit','128','--tmpfs','/tmp:rw,exec,nosuid,size=128m','-e','MYSQL_PWD','--mount',`type=bind,source=${dir}/backend,target=/src,readonly`,'--mount',`type=bind,source=${dir}/fixtures,target=/fixtures,readonly`,'--mount',`type=bind,source=${dir}/evidence,target=/evidence`,'-v','campus-claw-plus-go-cache:/root/.cache/go-build','-w','/src',tc.goImage,'go','test','-tags=ocrmigration,semanticmigration','-count=1','-timeout=90s','-v','-run',onlyReuse?'^TestSemanticReuseAtomicBatchAndRollback$':phase==='normal'?'^Test(DI|SemanticBuild|SemanticReuse)':'^Test(DI|SemanticBuild)','./internal/semantic','./internal/integration/ocrmigration'],undefined,120000)
 const text=clean((r.stdout??'')+(r.stderr??''));writeFileSync(dir+'/'+phase+'.txt',text);results.push({label:phase,exit_code:r.status,expected:want})
 const state=JSON.parse(run('inspect database after '+phase,['inspect','--format','{{json .State}}',id]));writeFileSync(dir+'/'+phase+'-mysql-state.json',JSON.stringify(state,null,2)+'\n');assert.equal(state.Running,true,'database exited during '+phase);assert.equal(state.OOMKilled,false,'database OOM during '+phase)
 assert.equal(r.status,want,phase+': '+dir);assert.ok(!text.includes('--- SKIP:'));return text
}
async function freshPhase(phase,want){run('remove previous phase database',['rm','-f',id]);await startMySQL();return go(phase,want)}
let code=1
try{
 writeFileSync(envfile,'MYSQL_ROOT_PASSWORD='+pwd+'\n',{mode:0o600})
 run('build owned MySQL',['build','--label','campus.semantic.build='+id,'-t',tag,'deploy/identity/mysql'],undefined,180000)
 await startMySQL()
 const normal=go('normal',0);assert.equal([...normal.matchAll(/^--- PASS: TestSemanticReuse\w+ /gm)].length,2);assert.equal([...normal.matchAll(/^--- PASS: TestSemanticBuild\w+ /gm)].length,7);assert.equal([...normal.matchAll(/^--- PASS: TestDI\w+ /gm)].length,19)
 const contracts=await loadSemanticContracts()
 for(const [name,file]of [['Search','search'],['Status','status']]){
  const value=JSON.parse(readFileSync(dir+'/evidence/semantic-build-'+file+'.json'))
  for(const validate of [contracts.public.direct[name],contracts.public.via[name]])assert.ok(validate(value),JSON.stringify(validate.errors))
  if(name==='Status')publicStatusSemantics(value)
 }
 results.push({label:'actual SQL completed status/OCR search dual-path and semantics',exit_code:0})
 const reusePath=dir+'/backend/internal/mysqlstore/semantic_reuse.go',reuseRaw=readFileSync(reusePath,'utf8'),reuseGuard='if err != nil {\n\t\t\t\treturn err\n\t\t\t}\n\t\t\tif !valid {'
 assert.equal(reuseRaw.split(reuseGuard).length,2);writeFileSync(reusePath,reuseRaw.replace(reuseGuard,reuseGuard.replace('if err != nil','if false && err != nil')))
 try{assert.match(go('complete-reuse-red',1,true),/corrupt reuse accepted/)}finally{writeFileSync(reusePath,reuseRaw)}
 assert.match(go('complete-reuse-restored',0,true),/--- PASS: TestSemanticReuseAtomicBatchAndRollback/)
 const p=dir+'/backend/internal/mysqlstore/semantic_build.go',raw=readFileSync(p,'utf8'),authority='state != "running" || epoch != w.Epoch ||'
 assert.equal(raw.split(authority).length,2);writeFileSync(p,raw.replace(authority,'state != "running" || false ||'))
 try{assert.match(await freshPhase('epoch-red',1),/wrong execution epoch kept lease/)}finally{writeFileSync(p,raw)}
 await freshPhase('epoch-restored',0)
 const marker="t.state IN ('dispatched','failed')"
 assert.equal(raw.split(marker).length,2);writeFileSync(p,raw.replace(marker,"t.state IN ('failed')"))
 try{assert.match(await freshPhase('dispatch-red',1),/unresolved dispatch reclaimed/)}finally{writeFileSync(p,raw)}
 await freshPhase('dispatch-restored',0);code=0
}catch(e){console.error(clean(e.message))}finally{
 const current=docker(['inspect','--format','{{index .Config.Labels "campus.semantic.build"}}',id]);if(current.status===0){assert.equal(current.stdout.trim(),id);run('remove owned MySQL',['rm','-f',id])}
 const image=docker(['image','inspect','--format','{{index .Config.Labels "campus.semantic.build"}}',tag]);if(image.status===0){assert.equal(image.stdout.trim(),id);run('remove owned image tag',['image','rm',tag])}
 if(existsSync(envfile))unlinkSync(envfile)
 const unchanged=sources.every(s=>sha(s.path)===s.sha256);assert.ok(unchanged)
 writeFileSync(dir+'/results.json',JSON.stringify({exit_code:code,scope:'original seven real prepared9 leased build/attempt/settled artifact/head transactions plus two complete-reuse atomic/fallback/invalid-source groups and corrupt-last-artifact red/restored and supervised builder with synthetic model only;19 domain groups; actual completed status/OCR search dual-path; epoch and unresolved dispatch guards red/restored; no project model/holder/budget access',source_unchanged:unchanged,sources,results},null,2)+'\n')
}
console.log('Semantic durable build exit '+code+': '+dir);process.exitCode=code
