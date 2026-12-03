import assert from'node:assert/strict'
import{spawnSync}from'node:child_process'
import{copyFileSync,mkdirSync,readFileSync,writeFileSync,existsSync,unlinkSync}from'node:fs'
import{dirname,resolve}from'node:path'
import{randomBytes,createHash}from'node:crypto'
import{loadSemanticContracts,acceptedSemantics,publicStatusSemantics}from'./semantic-contract.mjs'
assert.equal(process.argv.length,2)
const id='campus-semantic-management-'+randomBytes(6).toString('hex'),tag=id+':mysql',dir=resolve('output/semantic-management/'+id)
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
 run('start only isolated MySQL',['run','-d','--name',id,'--label','campus.semantic.management='+id,'--network','none','--memory','1g','--memory-swap','1g','--cpus','1','--mount','type=tmpfs,destination=/var/lib/mysql','--env-file',envfile,tag])
 return waitReady()
}
async function waitReady(){let ready=false;for(let n=0;n<120;n++){const r=docker(['exec','-e','MYSQL_PWD',id,'mysql','--protocol=TCP','-h127.0.0.1','-uroot','--batch','--skip-column-names','-e','SELECT 1'],undefined,2000);if(r.status===0&&r.stdout.trim()==='1'){ready=true;break}await new Promise(r=>setTimeout(r,500))}assert.ok(ready)}
function go(phase,want){
 const r=docker(['run','--rm','--network','container:'+id,'--read-only','--memory','512m','--cpus','1','--pids-limit','128','--tmpfs','/tmp:rw,exec,nosuid,size=128m','-e','MYSQL_PWD','--mount',`type=bind,source=${dir}/backend,target=/src,readonly`,'--mount',`type=bind,source=${dir}/fixtures,target=/fixtures,readonly`,'--mount',`type=bind,source=${dir}/evidence,target=/evidence`,'-v','campus-claw-plus-go-cache:/root/.cache/go-build','-w','/src',tc.goImage,'go','test','-tags=ocrmigration,semanticmigration','-count=1','-timeout=90s','-v','-run','^Test(DI|SemanticManagement)','./internal/semantic','./internal/integration/ocrmigration'],undefined,120000)
 const text=clean((r.stdout??'')+(r.stderr??''));writeFileSync(dir+'/'+phase+'.txt',text);results.push({label:phase,exit_code:r.status,expected:want})
 const state=JSON.parse(run('inspect database after '+phase,['inspect','--format','{{json .State}}',id]));writeFileSync(dir+'/'+phase+'-mysql-state.json',JSON.stringify(state,null,2)+'\n');assert.equal(state.Running,true,'database exited during '+phase);assert.equal(state.OOMKilled,false,'database OOM during '+phase)
 assert.equal(r.status,want,phase+': '+dir);assert.ok(!text.includes('--- SKIP:'));return text
}
async function freshPhase(phase,want){run('remove previous phase database',['rm','-f',id]);await startMySQL();return go(phase,want)}
let code=1
try{
 writeFileSync(envfile,'MYSQL_ROOT_PASSWORD='+pwd+'\n',{mode:0o600})
 run('build owned MySQL',['build','--label','campus.semantic.management='+id,'-t',tag,'deploy/identity/mysql'],undefined,180000)
 await startMySQL()
 const normal=go('normal',0);assert.equal([...normal.matchAll(/^--- PASS: TestSemanticManagement\w+ /gm)].length,5);assert.equal([...normal.matchAll(/^--- PASS: TestDI\w+ /gm)].length,19)
 const contracts=await loadSemanticContracts()
 for(const [name,file]of [['Accepted','accepted'],['Status','status']]){
  const value=JSON.parse(readFileSync(dir+'/evidence/semantic-management-'+file+'.json'))
  for(const validate of [contracts.public.direct[name],contracts.public.via[name]])assert.ok(validate(value),JSON.stringify(validate.errors))
  if(name==='Accepted')acceptedSemantics(value);else publicStatusSemantics(value)
 }
 results.push({label:'actual SQL accepted/status dual-path and semantics',exit_code:0})
 const p=dir+'/backend/internal/mysqlstore/semantic_management.go',raw=readFileSync(p,'utf8'),receipt='!bytes.Equal(digest, oldDigest) || !bytes.Equal(profile, oldProfile)'
 assert.equal(raw.split(receipt).length,2);writeFileSync(p,raw.replace(receipt,'false'))
 try{assert.match(await freshPhase('receipt-red',1),/same key different payload/)}finally{writeFileSync(p,raw)}
 await freshPhase('receipt-restored',0)
 const retry='state != "failed"'
 assert.equal(raw.split(retry).length,2);writeFileSync(p,raw.replace(retry,'false'))
 try{assert.match(await freshPhase('retry-red',1),/active job accepted as failed retry/)}finally{writeFileSync(p,raw)}
 await freshPhase('retry-restored',0);code=0
}catch(e){console.error(clean(e.message))}finally{
 const current=docker(['inspect','--format','{{index .Config.Labels "campus.semantic.management"}}',id]);if(current.status===0){assert.equal(current.stdout.trim(),id);run('remove owned MySQL',['rm','-f',id])}
 const image=docker(['image','inspect','--format','{{index .Config.Labels "campus.semantic.management"}}',tag]);if(image.status===0){assert.equal(image.stdout.trim(),id);run('remove owned image tag',['image','rm',tag])}
 if(existsSync(envfile))unlinkSync(envfile)
 const unchanged=sources.every(s=>sha(s.path)===s.sha256);assert.ok(unchanged)
 writeFileSync(dir+'/results.json',JSON.stringify({exit_code:code,scope:'five real prepared9 durable rebuild intent/original receipt/refresh status/concurrency/explicit retry/head reuse SQL groups;19 domain groups; actual SQL Accepted/Status dual-path; receipt and retry guards red/restored; no project model/holder/budget access',source_unchanged:unchanged,sources,results},null,2)+'\n')
}
console.log('Semantic rebuild management exit '+code+': '+dir);process.exitCode=code
