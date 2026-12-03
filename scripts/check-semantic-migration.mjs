import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync,unlinkSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {createHash,randomBytes} from 'node:crypto'

assert.equal(process.argv.length,2,'No alternate sources, databases, credentials or reduced suites')
const id='campus-semantic-migration-'+randomBytes(6).toString('hex'),tag=id+':probe'
const folder=resolve('output/semantic-migration/'+id),fixtures=folder+'/fixtures',evidence=folder+'/evidence'
const binaries=folder+'/go-clients'
for(const p of [folder,fixtures,evidence,folder+'/current',folder+'/schema8',binaries])mkdirSync(p,{recursive:true})
const pwd=randomBytes(32).toString('base64url'),envfile=folder+'/mysql.env'
const tc=JSON.parse(readFileSync('scripts/toolchain.json')),contract=JSON.parse(readFileSync('docs/contracts/semantic-v1/migration.json'))
const retention=JSON.parse(readFileSync(contract.retained_schema8)),sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const listing=spawnSync('git',['ls-files','-z','-co','--exclude-standard','--','backend'],{encoding:'utf8'})
assert.equal(listing.status,0)
const files=[...new Set(listing.stdout.split('\0').filter(Boolean))].filter(p=>existsSync(p))
const sources=[...files,'scripts/check-semantic-migration.mjs','scripts/toolchain.json','docs/contracts/semantic-v1/migration.json',contract.retained_schema8]
const before=sources.map(path=>({path,sha256:sha(path)}))
const report={run_id:id,time:new Date().toISOString(),exit_code:1,scope:'prepared9 actual migration/12 interruption boundaries/strict prefix repair; synthetic populated8 backup and isolated8/9 restore using retained exact8 source; not default9/gateway/HTTPS9/formal quality/holder upgrade',sources:before,results:[],cleanup:[]}
const clean=s=>(s??'').replaceAll(pwd,'<redacted>')
const docker=(args,input,timeout=30000)=>spawnSync('docker',args,{input,encoding:'utf8',timeout,maxBuffer:32<<20,env:{...process.env,MYSQL_PWD:pwd}})
function command(label,args,input,timeout=30000){const r=docker(args,input,timeout);report.results.push({label,exit_code:r.status});assert.equal(r.status,0,label+': '+clean(r.stderr).slice(-1500));return r.stdout}
function sql(label,text,database){return command(label,['exec','-i','-e','MYSQL_PWD',id,'mysql','--protocol=TCP','-h127.0.0.1','-uroot','--batch','--raw','--skip-column-names','--binary-mode','--default-character-set=utf8mb4',...(database?[database]:[])],text)}
let serial=0
const ownedGo=[]
const builtClients=new Map()
const clientFiles=[]
const goLimits=['--read-only','--tmpfs','/tmp:rw,exec,nosuid,nodev,size=134217728',
 '--memory','512m','--memory-swap','512m','--cpus','1','--pids-limit','128','-e','GOTOOLCHAIN=local']
const goCache=['-v','campus-claw-plus-go-modules:/go/pkg/mod','-v','campus-claw-plus-go-cache:/root/.cache/go-build']

function compileClient(source,pkg,tags) {
 // The controlled mutation of semantic.go must get its own executable.
 // Everything else in these private source copies stays fixed throughout.
 const revision=source===folder+'/current' ? sha(source+'/internal/migrations/semantic.go') : report.rollback_source.archive_sha256
 const profile=JSON.stringify([source,pkg,tags,revision])
 if(!builtClients.has(profile)){
  const name='client-'+(builtClients.size+1),container=id+'-'+name
  ownedGo.push(container)
  clientFiles.push(binaries+'/'+name)
  command('compile isolated migration test client '+name,
   ['run','--rm','--name',container,'--label','campus.semantic.migration='+id,'--network','none',...goLimits,
    '--mount',`type=bind,source=${source},target=/src,readonly`,
    '--mount',`type=bind,source=${binaries},target=/go-clients`,...goCache,'-w','/src',tc.goImage,
    'go','test','-c','-tags='+tags,'-o','/go-clients/'+name,pkg],undefined,210000)
  builtClients.set(profile,{name,sha256:sha(binaries+'/'+name),package:pkg,tags,source_revision:revision})
 }
 const client=builtClients.get(profile)
 assert.equal(sha(binaries+'/'+client.name),client.sha256,'Current-run migration test executable changed')
 return client
}

function go(label,{source=folder+'/current',pkg='./internal/integration/semanticmigration',tags='semanticmigration',pattern='^TestSemanticMigration9',stage,expected=0,match}={}){
 const started=performance.now()
 const client=compileClient(source,pkg,tags)
 const remaining=210000-Math.ceil(performance.now()-started)
 assert.ok(remaining>0,'Migration test deadline exhausted before executing')
 const name=id+'-go-'+(++serial);ownedGo.push(name)
 const r=docker(['run','--rm','--name',name,'--label','campus.semantic.migration='+id,'--network','container:'+id,...goLimits,
  '-e','MYSQL_PWD',...(stage?['-e',stage]:[]),'--mount',`type=bind,source=${source},target=/src,readonly`,
  '--mount',`type=bind,source=${fixtures},target=/fixtures,readonly`,
  '--mount',`type=bind,source=${evidence},target=/evidence`,
  '--mount',`type=bind,source=${binaries},target=/go-clients,readonly`,
  '-w','/src/'+pkg.slice(2),tc.goImage,'/go-clients/'+client.name,
  '-test.count=1','-test.timeout=180s','-test.v','-test.run='+pattern],undefined,remaining)
 const text=clean((r.stdout??'')+(r.stderr??'')),log=String(serial).padStart(2,'0')+'-go.txt';writeFileSync(folder+'/'+log,text)
 report.results.push({label,exit_code:r.status,expected,log,log_sha256:sha(folder+'/'+log),
  duration_ms:Math.round(performance.now()-started),client_sha256:client.sha256})
 assert.equal(r.status,expected,label+' failed; see '+folder+'/'+log);assert.ok(!text.includes('--- SKIP:'))
 if(match)assert.match(text,match)
 console.log(label+': '+expected)
 return text
}
try{
 assert.equal(contract.current_target,8);assert.equal(contract.candidate_target,9);assert.equal(contract.runtime_activation,false)
 assert.equal(sha(contract.retained_schema8),contract.retained_schema8_selection.retention_sha256)
 assert.equal(retention.status,'accepted-local-schema8-original-full-gate');assert.equal(retention.schema_target,8)
 assert.equal(retention.go_version,'1.27.4');assert.equal(retention.nginx_version,'1.30.7')
 assert.equal(retention.confirming_gate.exit_code,0)
 assert.equal(retention.source_fingerprint,contract.retained_schema8_selection.source_fingerprint)
 assert.equal(retention.source.sha256,contract.retained_schema8_selection.source_sha256)
 const archive=resolve(retention.directory,retention.source.archive)
 assert.equal(sha(archive),retention.source.sha256)
 for(const p of files){assert.ok(p.startsWith('backend/')&&!p.split('/').includes('..'));const out=folder+'/current/'+p.slice(8);mkdirSync(dirname(out),{recursive:true});copyFileSync(p,out)}
 const extraction=spawnSync('python',['-B','-c',`import pathlib,sys,zipfile
archive,dest=sys.argv[1:]
with zipfile.ZipFile(archive) as z:
 for i in z.infolist():
  if not i.filename.startswith('backend/') or i.is_dir(): continue
  parts=pathlib.PurePosixPath(i.filename).parts
  assert '..' not in parts and not i.filename.startswith('/')
  p=pathlib.Path(dest).joinpath(*parts[1:]);p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(z.read(i))
print('retained schema8 backend extracted from verified source ZIP')`,archive,folder+'/schema8'],{encoding:'utf8',timeout:30000})
 assert.equal(extraction.status,0,extraction.stderr)
 assert.match(readFileSync(folder+'/schema8/internal/migrations/target.go','utf8'),/const Target = 8\b/)
 assert.ok(!existsSync(folder+'/schema8/internal/migrations/sql/000009_semantic_index.up.sql'))
 report.rollback_source={archive_sha256:retention.source.sha256,source_fingerprint:retention.source_fingerprint,go_version:tc.goVersion,exact_retained_schema8:true}
 for(const [from,to]of [['document-parser/testdata/ocr-v1/development-positive/dev-01.png','original.png'],['document-parser/testdata/ocr-v1/development-positive/dev-02.jpg','original.jpg'],['document-parser/testdata/ocr-v1/pdf/development-positive.pdf','development-positive.pdf'],['reports/changes/04E/ocr-rpc/actual-source.json','actual-source.json'],['docs/contracts/semantic-v1/000009_semantic_index.up.sql','000009_semantic_index.up.sql']])copyFileSync(from,fixtures+'/'+to)
 writeFileSync(envfile,'MYSQL_ROOT_PASSWORD='+pwd+'\n',{mode:0o600})
 command('build exact owned MySQL',['build','--label','campus.semantic.migration='+id,'-t',tag,'deploy/identity/mysql'],undefined,180000)
 report.image_id=command('actual image ID',['image','inspect','--format','{{.Id}}',tag]).trim()
 command('start isolated owned MySQL',['run','-d','--name',id,'--label','campus.semantic.migration='+id,'--network','none','--memory','1g','--memory-swap','1g','--cpus','1','--mount','type=tmpfs,destination=/var/lib/mysql','--env-file',envfile,report.image_id])
 let ready=false
 for(let i=0;i<120;i++){const r=docker(['exec','-e','MYSQL_PWD',id,'mysql','--protocol=TCP','-h127.0.0.1','-uroot','--batch','--skip-column-names','-e','SELECT 1'],undefined,2000);if(r.status===0&&r.stdout.trim()==='1'){ready=true;break}await new Promise(r=>setTimeout(r,500))}
 assert.ok(ready,'Owned MySQL did not become ready')
 report.mysql_version=sql('actual MySQL version','SELECT VERSION()').trim();assert.match(report.mysql_version,/^8\.4\.13/)
 go('prepared9 snapshot unit checks',{pkg:'./internal/migrations',pattern:'^TestSemanticPreparedSnapshotAndDefaultBoundary$'})
 const normal=go('prepared9 all real migration/repair/reverse groups')
 const originalClient=report.results.at(-1).client_sha256
 assert.equal([...normal.matchAll(/^--- PASS: TestSemanticMigration9\w+ /gm)].length,4)
 assert.deepEqual([...normal.matchAll(/^    --- PASS: TestSemanticMigration9EveryDDLInterruptionAndStrictRepair\/after(\d+) /gm)].map(m=>Number(m[1])),Array.from({length:12},(_,i)=>i),'All twelve actual DDL boundaries must pass once')
 report.ddl_boundaries=12
 const file=folder+'/current/internal/migrations/semantic.go',original=readFileSync(file,'utf8')
 const guard=' || canonicalDocumentDefinition(actual) != canonicalDocumentDefinition(expected[table])'
 assert.equal(original.split(guard).length,2)
 writeFileSync(file,original.replace(guard,''))
 try{go('strict committed structure guard red',{pattern:'^TestSemanticMigration9RefusesNonPrefixDriftAndHistory$',expected:1,match:/unenforced CHECK accepted/})}finally{writeFileSync(file,original)}
 assert.notEqual(report.results.at(-1).client_sha256,originalClient,'Removed guard must run a different executable')
 go('strict committed structure restored',{pattern:'^TestSemanticMigration9RefusesNonPrefixDriftAndHistory$'})
 assert.equal(report.results.at(-1).client_sha256,originalClient,'Restored guard must run the original executable')
 const old={source:folder+'/schema8',pkg:'./internal/integration/ocrmigration',tags:'ocrmigration',pattern:'^TestOCRBackupFixture$'}
 go('retained8 source creates real populated6 fixture',{...old,stage:'OCR_BACKUP_STAGE=prepare6'})
 go('retained8 source upgrades7 with real OCR/review',{...old,stage:'OCR_BACKUP_STAGE=upgrade7'})
 const oldImage={...old,pattern:'^TestImageBackupFixture$'}
 go('retained8 source upgrades8 with exact image originals',{...oldImage,stage:'IMAGE_BACKUP_STAGE=upgrade8'})
 const dump=(version)=>{const text=command('actual consistent dump'+version,['exec','-e','MYSQL_PWD',id,'mysqldump','--protocol=TCP','-h127.0.0.1','-uroot','--single-transaction','--no-tablespaces','--set-gtid-purged=OFF','--hex-blob','--skip-comments','ocr_migration_backup']);const path=folder+'/backup'+version+'.sql';writeFileSync(path,text,{mode:0o600});return{file:'backup'+version+'.sql',bytes:Buffer.byteLength(text),sha256:sha(path)}}
 report.backup8=dump(8)
 const semanticBackup={pkg:'./internal/integration/ocrmigration',tags:'ocrmigration,semanticmigration',pattern:'^TestSemanticBackupFixture$'}
 go('actual populated8 to9',{...semanticBackup,stage:'SEMANTIC_BACKUP_STAGE=upgrade9'})
 report.backup9=dump(9)
 go('retained8 source rejects upgraded9',{...oldImage,stage:'IMAGE_BACKUP_STAGE=source8',expected:1,match:/exact8 restored\/source/})
 const start=Date.now()
 sql('create independent restore8','CREATE DATABASE ocr_image_migration_restore8 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin')
 sql('restore actual8 backup',readFileSync(folder+'/backup8.sql','utf8'),'ocr_image_migration_restore8')
 go('exact retained8 source validates isolated restored8',{...oldImage,stage:'IMAGE_BACKUP_STAGE=restored8'})
 sql('create independent restore9','CREATE DATABASE ocr_semantic_migration_restore9 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin')
 sql('restore actual9 backup',readFileSync(folder+'/backup9.sql','utf8'),'ocr_semantic_migration_restore9')
 go('current9 source validates isolated restored9',{...semanticBackup,stage:'SEMANTIC_BACKUP_STAGE=restored9'})
 go('upgraded9 still intact after separate8/9 restores',{...semanticBackup,stage:'SEMANTIC_BACKUP_STAGE=source9'})
 report.restore_ms=Date.now()-start
 report.exit_code=0
}catch(e){report.error=clean(e.message);console.error(report.error)}finally{
 const state=docker(['inspect','--format','{{json .State}}',id]);if(state.status===0){const s=JSON.parse(state.stdout);report.mysql_final_state={status:s.Status,exit_code:s.ExitCode,oom_killed:s.OOMKilled}}
 const logs=docker(['logs',id]);writeFileSync(folder+'/mysql-logs.txt',clean((logs.stdout??'')+(logs.stderr??'')))
 for(const name of [...ownedGo,id]){
  const inspect=docker(['inspect','--format','{{index .Config.Labels "campus.semantic.migration"}}',name])
  if(inspect.status!==0){report.cleanup.push({resource:name,absent:true});continue}
  if(inspect.stdout.trim()!==id){report.exit_code=1;report.cleanup.push({resource:name,owner_mismatch:true});continue}
  const r=docker(['rm','-f',name]);report.cleanup.push({resource:name,exit_code:r.status});if(r.status!==0)report.exit_code=1
 }
 const inspect=docker(['image','inspect','--format','{{index .Config.Labels "campus.semantic.migration"}}',tag])
 if(inspect.status===0&&inspect.stdout.trim()===id){const r=docker(['image','rm',tag]);report.cleanup.push({resource:tag,exit_code:r.status});if(r.status!==0)report.exit_code=1}
 else if(inspect.status===0)report.exit_code=1
 if(existsSync(envfile))unlinkSync(envfile)
 report.private_env_removed=!existsSync(envfile)
 report.go_clients=[...builtClients.values()]
 for(const file of clientFiles)if(existsSync(file))unlinkSync(file)
 report.source_unchanged=before.every(s=>sha(s.path)===s.sha256)
 if(!report.source_unchanged||!report.private_env_removed)report.exit_code=1
 writeFileSync(folder+'/results.json',JSON.stringify(report,null,2)+'\n')
 writeFileSync('output/semantic-migration/latest.json',JSON.stringify({directory:folder,exit_code:report.exit_code})+'\n')
}
console.log('Semantic migration exit '+report.exit_code+': '+folder)
process.exitCode=report.exit_code
