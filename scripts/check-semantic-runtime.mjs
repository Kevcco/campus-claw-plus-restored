import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {copyFileSync,mkdirSync,readFileSync,writeFileSync,existsSync,unlinkSync,readdirSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {randomBytes,createHash} from 'node:crypto'
import {parseEnv} from 'node:util'
import {verificationSubnets} from './verification-subnets.mjs'
import {loadSemanticContracts,publicStatusSemantics} from './semantic-contract.mjs'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'

assert.equal(process.argv.length,2)
const id='campus-semantic-runtime-'+randomBytes(6).toString('hex'),network=id+'-isolated',tag=id+':mysql',dir=resolve('output/semantic-runtime/'+id)
for(const name of ['fixtures','evidence','backend'])mkdirSync(dir+'/'+name,{recursive:true})
const tc=JSON.parse(readFileSync('scripts/toolchain.json')),list=spawnSync('git',['ls-files','-z','-co','--exclude-standard','--','backend'],{encoding:'utf8'});assert.equal(list.status,0)
const files=[...new Set(list.stdout.split('\0').filter(p=>p&&existsSync(p)))],hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),sources=files.map(path=>({path,sha256:hash(path)})),results=[]
for(const p of files){const out=dir+'/'+p;mkdirSync(dirname(out),{recursive:true});copyFileSync(p,out)}
copyFileSync('document-parser/testdata/ocr-v1/pdf/development-positive.pdf',dir+'/fixtures/development-positive.pdf')
const secretFiles=['test.env','root-password','backup-client.cnf','initialize.sql','server.key','https.key']
let secrets=[],code=1
const redact=s=>secrets.reduce((v,key)=>v.replaceAll(key,'<private fixture>'),s??'')
function docker(args,timeout=30000){return spawnSync('docker',args,{encoding:'utf8',timeout,maxBuffer:8<<20})}
function run(label,args,timeout){const r=docker(args,timeout);results.push({label,exit_code:r.status});assert.equal(r.status,0,label+': '+redact(r.stderr).slice(-1000));return r.stdout.trim()}
const goBase=['run','--rm','--read-only','--memory','512m','--memory-swap','512m','--cpus','1','--pids-limit','128','--tmpfs','/tmp:rw,exec,nosuid,size=128m','--mount',`type=bind,source=${dir}/backend,target=/src,readonly`,'--mount',`type=bind,source=${dir}/fixtures,target=/fixtures`,'-v','campus-claw-plus-go-cache:/root/.cache/go-build','-w','/src']
function fixture(){
 run('generate only disposable private TLS/credential fixtures',[...goBase,'--network','none',tc.goImage,'go','run','./internal/integration/fixture','/fixtures'],60000)
 const values=parseEnv(readFileSync(dir+'/fixtures/test.env','utf8'));secrets=[readFileSync(dir+'/fixtures/root-password','utf8'),...Object.values(values)]
}
async function database(){
 run('start owned TLS MySQL',['run','-d','--name',id,'--label','campus.semantic.runtime='+id,'--network',network,'--network-alias','mysql','--network-alias','mysql-wrong','--memory','1g','--memory-swap','1g','--cpus','1','--tmpfs','/var/lib/mysql','--tmpfs','/run/mysql-tls','--tmpfs','/docker-entrypoint-initdb.d','--mount',`type=bind,source=${dir}/fixtures,target=/input,readonly`,'--mount',`type=bind,source=${resolve('deploy/identity/mysql-entrypoint.sh')},target=/wiring/mysql-entrypoint.sh,readonly`,'-e','MYSQL_ROOT_PASSWORD_FILE=/input/root-password','--entrypoint','/bin/sh',tag,'/wiring/mysql-entrypoint.sh','mysqld','--require-secure-transport=ON','--ssl-ca=/run/mysql-tls/ca.pem','--ssl-cert=/run/mysql-tls/server.pem','--ssl-key=/run/mysql-tls/server.key'])
 for(let n=0;n<120;n++){
  const r=docker(['exec',id,'mysql','--defaults-extra-file=/input/backup-client.cnf','--batch','--skip-column-names','-e','SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name=\'idf_test_65\''],2000)
  if(r.status===0&&r.stdout.trim()==='1')return
  await new Promise(r=>setTimeout(r,500))
 }
 assert.fail('owned TLS database did not become ready')
}
function go(phase,want,pattern='^TestSemanticRuntime'){
 const evidence=dir+'/evidence/'+phase;mkdirSync(evidence)
 const r=docker([...goBase,'--name',id+'-client','--label','campus.semantic.runtime='+id,'--network',network,'--network-alias','model-gateway','--network-alias','document-parser','--network-alias','document-ocr','--mount',`type=bind,source=${evidence},target=/evidence`,tc.goImage,'go','test','-tags=semanticruntime','-count=1','-timeout=90s','-v','-run',pattern,'./internal/integration/semanticruntime'],120000)
 const output=redact((r.stdout??'')+(r.stderr??''));writeFileSync(dir+'/'+phase+'.txt',output);results.push({label:phase,exit_code:r.status,expected:want})
 const state=JSON.parse(run('owned database state after '+phase,['inspect','--format','{{json .State}}',id]));writeFileSync(dir+'/'+phase+'-mysql-state.json',JSON.stringify(state,null,2)+'\n')
 assert.ok(state.Running&&!state.OOMKilled,'database exited or OOM during '+phase);assert.equal(r.status,want,phase+': '+dir);assert.ok(!output.includes('--- SKIP:'));return output
}
async function fresh(phase,want,pattern){run('remove only previous phase database',['rm','-f',id]);fixture();await database();return go(phase,want,pattern)}
try{
 run('build owned current MySQL',['build','--label','campus.semantic.runtime='+id,'-t',tag,'deploy/identity/mysql'],180000)
 const ids=run('inventory network IDs',['network','ls','-q']).split(/\s+/)
 const inventory=run('inventory allocated prefixes',['network','inspect','--format','{{range .IPAM.Config}}{{.Subnet}} {{end}}',...ids])
 const subnet=verificationSubnets([...inventory.matchAll(/(\d+\.\d+\.\d+\.\d+)\/(\d+)/g)].map(v=>v[0]),1)[0]
 run('create own internal network',['network','create','--internal','--label','campus.semantic.runtime='+id,'--subnet',subnet,network])
 fixture();await database()
 const normal=go('normal',0);assert.equal([...normal.matchAll(/^--- PASS: TestSemanticRuntime\w+ /gm)].length,3)
 const contracts=await loadSemanticContracts(),ajv=new Ajv2020({strict:true,allErrors:true});addFormats(ajv)
 for(const file of readdirSync('docs/contracts/schemas').filter(n=>n.endsWith('.schema.json')))ajv.addSchema(JSON.parse(readFileSync('docs/contracts/schemas/'+file)))
 const errorSchema=ajv.getSchema('https://campusclaw.invalid/contracts/v1/Error.schema.json');let responses=0
 for(const name of ['startup','pipeline','lifecycle']){
  const record=JSON.parse(readFileSync(dir+'/evidence/normal/semantic-runtime-'+name+'.json'))
  assert.equal(record.metadata.project_model_calls,0)
  for(const r of record.responses){
   const via=contracts.public.response(r.path,r.method,r.status);assert.ok(via(r.body),JSON.stringify(via.errors))
   const name=r.path==='/api/v1/document-search'?'Search':r.path==='/api/v1/document-index'?'Status':'Accepted',direct=r.status===200||r.status===202?contracts.public.direct[name]:errorSchema
   assert.ok(direct(r.body),JSON.stringify(direct.errors));if(r.status===200&&name==='Status')publicStatusSemantics(r.body)
   if(name==='Search'&&r.status===200&&r.body.mode==='hybrid'){assert.equal(r.body.items.length,1);assert.equal(r.body.items[0].quote,'合成运行内容😀')}
   responses++
  }
 }
 results.push({label:'actual native runtime HTTP responses dual schema/OpenAPI paths',exit_code:0,responses})
 const path=dir+'/backend/internal/mysqlstore/connect.go',raw=readFileSync(path,'utf8'),guard='RootCAs: pool, ServerName: host}'
 assert.equal(raw.split(guard).length,2);writeFileSync(path,raw.replace(guard,'RootCAs: pool, ServerName: host, InsecureSkipVerify: true}'))
 try{assert.match(await fresh('tls-red',1,'^TestSemanticRuntimeExactSchema'),/untrusted CA or SAN accepted/)}finally{writeFileSync(path,raw)}
 await fresh('tls-restored',0);code=0
}catch(e){console.error(redact(e.stack??e.message))}finally{
 for(const name of [id+'-client',id]){
  const r=docker(['inspect','--format','{{index .Config.Labels "campus.semantic.runtime"}}',name]);if(r.status===0){assert.equal(r.stdout.trim(),id);run('remove owned '+(name===id?'database':'client'),['rm','-f',name])}
 }
 for(const [kind,name]of [['network',network],['image',tag]]){
  const expression=kind==='network'?'{{index .Labels "campus.semantic.runtime"}}':'{{index .Config.Labels "campus.semantic.runtime"}}',r=docker([kind,'inspect','--format',expression,name])
  if(r.status===0){assert.equal(r.stdout.trim(),id);run('remove owned '+kind,[kind,'rm',name])}
 }
 for(const f of secretFiles){const p=dir+'/fixtures/'+f;if(existsSync(p))unlinkSync(p)}
 const unchanged=sources.every(s=>hash(s.path)===s.sha256);assert.ok(unchanged)
 writeFileSync(dir+'/results.json',JSON.stringify({exit_code:code,scope:'three actual NewSemantic schema/TLS/DML/parser-to-source-epoch/build/Go RPC/20-second heartbeat/active graceful cancel/restart/explicit retry groups; synthetic parser/provider only, not production network separation, PID1/SIGKILL or native model; no project wallet or model access',source_unchanged:unchanged,sources,results},null,2)+'\n')
}
console.log('Semantic native assembly exit '+code+': '+dir);process.exitCode=code
