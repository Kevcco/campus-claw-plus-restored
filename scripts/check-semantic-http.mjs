import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {copyFileSync,mkdirSync,readFileSync,readdirSync,writeFileSync,existsSync,unlinkSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {randomBytes,createHash} from 'node:crypto'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import {loadSemanticContracts,publicStatusSemantics} from './semantic-contract.mjs'

assert.equal(process.argv.length,2)
const id='campus-semantic-http-'+randomBytes(6).toString('hex'),tag=id+':mysql',dir=resolve('output/semantic-http/'+id)
for(const name of ['fixtures','evidence','backend'])mkdirSync(dir+'/'+name,{recursive:true})
const pwd=randomBytes(32).toString('base64url'),envfile=dir+'/mysql.env',tc=JSON.parse(readFileSync('scripts/toolchain.json'))
const list=spawnSync('git',['ls-files','-z','-co','--exclude-standard','--','backend'],{encoding:'utf8'});assert.equal(list.status,0)
const files=[...new Set(list.stdout.split('\0').filter(p=>p&&existsSync(p)))]
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),sources=files.map(path=>({path,sha256:sha(path)})),results=[]
for(const p of files){const out=dir+'/'+p;mkdirSync(dirname(out),{recursive:true});copyFileSync(p,out)}
for(const [p,n]of [['document-parser/testdata/ocr-v1/pdf/development-positive.pdf','development-positive.pdf'],['reports/changes/04E/ocr-rpc/actual-source.json','actual-source.json']])copyFileSync(p,dir+'/fixtures/'+n)
const clean=s=>(s??'').replaceAll(pwd,'<redacted>')
function docker(args,input,timeout=30000){return spawnSync('docker',args,{input,encoding:'utf8',timeout,maxBuffer:8<<20,env:{...process.env,MYSQL_PWD:pwd}})}
function run(label,args,input,timeout){const r=docker(args,input,timeout);results.push({label,exit_code:r.status});assert.equal(r.status,0,label+': '+clean(r.stderr).slice(-1000));return r.stdout.trim()}
async function startMySQL(){
 run('start isolated database',['run','-d','--name',id,'--label','campus.semantic.http='+id,'--network','none','--memory','1g','--memory-swap','1g','--cpus','1','--mount','type=tmpfs,destination=/var/lib/mysql','--env-file',envfile,tag])
 for(let n=0;n<120;n++){
  const r=docker(['exec','-e','MYSQL_PWD',id,'mysql','--protocol=TCP','-h127.0.0.1','-uroot','--batch','--skip-column-names','-e','SELECT 1'],undefined,2000)
  if(r.status===0&&r.stdout.trim()==='1')return
  await new Promise(r=>setTimeout(r,500))
 }
 assert.fail('isolated database did not become ready')
}
function go(phase,want){
 const evidence=dir+'/evidence/'+phase;mkdirSync(evidence)
 const r=docker(['run','--rm','--network','container:'+id,'--read-only','--memory','512m','--cpus','1','--pids-limit','128','--tmpfs','/tmp:rw,exec,nosuid,size=128m','-e','MYSQL_PWD','--mount',`type=bind,source=${dir}/backend,target=/src,readonly`,'--mount',`type=bind,source=${dir}/fixtures,target=/fixtures,readonly`,'--mount',`type=bind,source=${evidence},target=/evidence`,'-v','campus-claw-plus-go-cache:/root/.cache/go-build','-w','/src',tc.goImage,'go','test','-tags=ocrmigration,semanticmigration','-count=1','-timeout=90s','-v','-run','^TestSemanticHTTP|^TestSemanticConsumers|^TestSemanticConfiguration','./internal/httpserver','./internal/config','./internal/runtimeapp','./internal/integration/ocrmigration'],undefined,120000)
 const output=clean((r.stdout??'')+(r.stderr??''));writeFileSync(dir+'/'+phase+'.txt',output);results.push({label:phase,exit_code:r.status,expected:want})
 const state=JSON.parse(run('database state after '+phase,['inspect','--format','{{json .State}}',id]));writeFileSync(dir+'/'+phase+'-mysql-state.json',JSON.stringify(state,null,2)+'\n')
 assert.equal(state.Running,true,'database exited during '+phase);assert.equal(state.OOMKilled,false,'database OOM during '+phase)
 assert.equal(r.status,want,phase+': '+dir);assert.ok(!output.includes('--- SKIP:'));return output
}
async function freshPhase(phase,want){run('remove prior phase database',['rm','-f',id]);await startMySQL();return go(phase,want)}
let code=1
try{
 writeFileSync(envfile,'MYSQL_ROOT_PASSWORD='+pwd+'\n',{mode:0o600})
 run('build owned database',['build','--label','campus.semantic.http='+id,'-t',tag,'deploy/identity/mysql'],undefined,180000)
 await startMySQL()
 const normal=go('normal',0);assert.equal([...normal.matchAll(/^--- PASS: TestSemantic\w+ /gm)].length,12)
 const contracts=await loadSemanticContracts(),ajv=new Ajv2020({strict:true,allErrors:true});addFormats(ajv)
 for(const file of readdirSync('docs/contracts/schemas').filter(name=>name.endsWith('.schema.json')))ajv.addSchema(JSON.parse(readFileSync('docs/contracts/schemas/'+file)))
 const errorSchema=ajv.getSchema('https://campusclaw.invalid/contracts/v1/Error.schema.json');assert.ok(errorSchema);let responses=0
 for(const name of ['isolation','quota','race']){
  const records=JSON.parse(readFileSync(dir+'/evidence/normal/semantic-http-'+name+'.json'));assert.ok(records.length>0)
  for(const r of records){
   const validate=contracts.public.response(r.path,r.method,r.status);assert.ok(validate(r.body),JSON.stringify(validate.errors))
   const name=r.path==='/api/v1/document-search'?'Search':r.path==='/api/v1/document-index'?'Status':'Accepted'
   const direct=r.status===200||r.status===202?contracts.public.direct[name]:errorSchema;assert.ok(direct(r.body),JSON.stringify(direct.errors))
   assert.equal(r.headers['Cache-Control'],'no-store')
   if(r.status===202)assert.equal(r.headers.Location,r.body.status_url)
   if(r.status===429)assert.match(r.headers['Retry-After'],/^[1-9][0-9]*$/)
   if(r.status===200&&name==='Status')publicStatusSemantics(r.body)
   responses++
  }
 }
 results.push({label:'actual verified TLS responses validated against direct schema and declared OpenAPI response',exit_code:0,responses})
 const p=dir+'/backend/internal/httpserver/semantic.go',raw=readFileSync(p,'utf8'),role='if kind != "search" {'
 assert.equal(raw.split(role).length,2);writeFileSync(p,raw.replace(role,'if false {'))
 try{assert.match(await freshPhase('role-red',1),/student management|status 200/)}finally{writeFileSync(p,raw)}
 await freshPhase('role-restored',0)
 const quota='limiter.Allow(p.UserID); !allowed {'
 assert.equal(raw.split(quota).length,2);writeFileSync(p,raw.replace(quota,'limiter.Allow(p.UserID); !allowed && false {'))
 try{assert.match(await freshPhase('write-quota-red',1),/shared quota|13th|write quota/)}finally{writeFileSync(p,raw)}
 await freshPhase('write-quota-restored',0);code=0
}catch(e){console.error(clean(e.stack??e.message))}finally{
 const current=docker(['inspect','--format','{{index .Config.Labels "campus.semantic.http"}}',id]);if(current.status===0){assert.equal(current.stdout.trim(),id);run('remove owned database',['rm','-f',id])}
 const image=docker(['image','inspect','--format','{{index .Config.Labels "campus.semantic.http"}}',tag]);if(image.status===0){assert.equal(image.stdout.trim(),id);run('remove owned image tag',['image','rm',tag])}
 if(existsSync(envfile))unlinkSync(envfile)
 const unchanged=sources.every(s=>sha(s.path)===s.sha256);assert.ok(unchanged)
 writeFileSync(dir+'/results.json',JSON.stringify({exit_code:code,scope:'12 HTTP/configuration/explicit assembly groups including three real prepared9 SQL and verified loopback TLS groups; actual login/cookie refresh/logout/two-class isolation/query quota/source publication; synthetic model only; role/write admission guard red/restored; no project model/holder/budget access',source_unchanged:unchanged,sources,results},null,2)+'\n')
}
console.log('Semantic HTTP component exit '+code+': '+dir);process.exitCode=code
