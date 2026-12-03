import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync,existsSync,unlinkSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomBytes,createHash} from 'node:crypto'

// Exact SQL9 candidate constraints only. Not a migration/repair/backup claim.
assert.ok(process.argv.slice(2).every(a=>a==='--mutate-vector-size'))
const mutate=process.argv.includes('--mutate-vector-size')
const runId='campus-semantic-ddl-'+randomBytes(6).toString('hex'),image=runId+':probe'
const folder=resolve('output/semantic-storage-contract/'+runId);mkdirSync(folder,{recursive:true})
const envfile=folder+'/mysql.env',password=randomBytes(32).toString('base64url')
const migration=JSON.parse(readFileSync('docs/contracts/semantic-v1/migration.json'))
const sources=['scripts/check-semantic-storage-contract.mjs','docs/contracts/semantic-v1/migration.json',migration.structure_snapshot.path,...Object.keys(migration.files).map(n=>'docs/contracts/semantic-v1/'+n),...Object.keys(migration.baseline_sql)]
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const before=sources.map(path=>({path,sha256:sha(path)}))
const report={run_id:runId,time:new Date().toISOString(),exit_code:1,scope:'isolated exact candidate SQL9 constraints, not embedded migration9/repair/backup/default runtime/holder deployment',controlled_mutation:mutate,sources:before,results:[],cleanup:[]}
const clean=s=>(s??'').replaceAll(password,'<redacted>')
const docker=(args,input,timeout=30000)=>spawnSync('docker',args,{input,encoding:'utf8',timeout,maxBuffer:4<<20,env:{...process.env,MYSQL_PWD:password}})
function command(label,args,input,timeout=30000){const r=docker(args,input,timeout);report.results.push({label,exit_code:r.status});assert.equal(r.status,0,label+': '+clean(r.stderr).slice(-1500));return r.stdout.trim()}
function sql(label,text,error){
 const r=docker(['exec','-i','-e','MYSQL_PWD',runId,'mysql','--protocol=TCP','-h127.0.0.1','-uroot','--batch','--raw','--skip-column-names','--default-character-set=utf8mb4','semantic_probe'],text)
 const actual=Number(r.stderr?.match(/ERROR (\d+) /)?.[1])||null
 report.results.push({label,exit_code:r.status,expected_error:error??null,actual_error:actual})
 if(error){assert.notEqual(r.status,0,label+' must reject');assert.equal(actual,error,label)}
 else assert.equal(r.status,0,label+': '+clean(r.stderr).slice(-1500))
 return r.stdout.trim()
}
// Each assertion still starts a separate mysql process and database session.
// Keep the Docker attachment open for this fixed sequence of synthetic writes.
function checkWrites(cases) {
 const script = `
set -eu
while IFS= read -r -d '' expected; do
  IFS= read -r -d '' statement || exit 65
  status=0
  message=$(timeout 30s mysql --protocol=TCP -h127.0.0.1 -uroot --batch --raw --skip-column-names --default-character-set=utf8mb4 semantic_probe <<< "$statement" 2>&1) || status=$?
  code=0
  if [[ "$message" =~ ERROR[[:space:]]+([0-9]+)[[:space:]] ]]; then code=\${BASH_REMATCH[1]}; fi
  printf '%s %s\\n' "$status" "$code"
  if [[ "$expected" == 0 ]]; then [[ "$status" == 0 ]] || exit 1
  else [[ "$status" != 0 && "$status" != 124 && "$code" == "$expected" ]] || exit 1; fi
done`
 const input = cases.map(([, statement, expected]) => {
  assert.ok(!statement.includes('\0'))
  return [String(expected ?? 0), statement, ''].join('\0')
 }).join('')
 const child = docker(['exec','-i','-e','MYSQL_PWD',runId,'bash','-c',script], input, 30000)
 const rows = (child.stdout ?? '').trim().split('\n')
 for(const [index, [label,, expected]] of cases.entries()){
  const row = /^(\d+) (\d+)$/.exec(rows[index] ?? '')
  assert.ok(row, label + ': missing MySQL receipt')
  const status = Number(row[1]), actual = Number(row[2]) || null
  report.results.push({label,exit_code:status,expected_error:expected ?? null,actual_error:actual})
  if(expected){assert.notEqual(status,0,label+' must reject');assert.notEqual(status,124,label+' timed out');assert.equal(actual,expected,label)}
  else assert.equal(status,0,label+': MySQL error '+(actual ?? 'unavailable'))
 }
 assert.equal(rows.length,cases.length)
 assert.equal(child.status,0,'Incomplete MySQL assertion batch')
}
const p='a'.repeat(64),p2='b'.repeat(64),g='e'.repeat(64),g2='f'.repeat(64),s='c'.repeat(64),input='d'.repeat(64)
const h=x=>`UNHEX('${x}')`,vector="CONCAT(UNHEX('0000803f'),REPEAT(CHAR(0),16380))"
const job=(id,cl,profile=p)=>`INSERT INTO semantic_index_jobs(id,class_id,created_by,profile_id,state,created_at,updated_at) VALUES(${id},${cl},1,${h(profile)},'queued',UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))`
const intent=(id,j,cl,source=s,profile=p)=>`INSERT INTO semantic_embedding_attempts VALUES(${h(id.repeat(32))},${j},${cl},${h(profile)},1,${h(source)},${h(input)},'settled')`
const artifact=({cl=1,profile=p,source=s,attempt='1',kind='parsed',chunk='1',version='1',revision='NULL',ordinal='NULL',doc=1,bytes=vector}={})=>`INSERT INTO semantic_vector_artifacts VALUES(${cl},${h(profile)},${h(source)},${h(input)},UNHEX(SHA2('body',256)),${doc},'${kind}',${chunk},${version},${revision},${ordinal},${h(attempt.repeat(32))},${bytes},UNHEX(SHA2(${bytes},256)))`
try{
 assert.equal(migration.runtime_activation,false);assert.equal(migration.current_target,8);assert.equal(migration.candidate_target,9)
 assert.equal(migration.tables.length,10);assert.equal(migration.steps.length,11)
 for(const [path,digest]of Object.entries(migration.baseline_sql))assert.equal(sha(path),digest)
 for(const [path,digest]of Object.entries(migration.files))assert.equal(sha('docs/contracts/semantic-v1/'+path),digest)
 assert.equal(sha(migration.structure_snapshot.path),migration.structure_snapshot.sha256)
 assert.match(readFileSync('backend/internal/migrations/target.go','utf8'),/const Target = 9\b/)
 writeFileSync(envfile,'MYSQL_ROOT_PASSWORD='+password+'\n',{mode:0o600})
 command('build exact owned MySQL probe',['build','--label','campus.semantic.ddl='+runId,'-t',image,'deploy/identity/mysql'],undefined,180000)
 report.image_id=command('actual image ID',['image','inspect','--format','{{.Id}}',image])
 command('start only owned isolated MySQL',['run','-d','--name',runId,'--label','campus.semantic.ddl='+runId,'--network','none','--memory','1g','--memory-swap','1g','--cpus','1','--mount','type=tmpfs,destination=/var/lib/mysql','--env-file',envfile,report.image_id])
 let ready=false
 for(let n=0;n<120;n++){const r=docker(['exec','-e','MYSQL_PWD',runId,'mysql','--protocol=TCP','-h127.0.0.1','-uroot','--batch','--skip-column-names','-e','SELECT 1'],undefined,2000);if(r.status===0&&r.stdout.trim()==='1'){ready=true;break}await new Promise(r=>setTimeout(r,500))}
 assert.ok(ready,'Owned MySQL did not start')
 command('create disposable probe schema',['exec','-i','-e','MYSQL_PWD',runId,'mysql','--protocol=TCP','-h127.0.0.1','-uroot'],'CREATE DATABASE semantic_probe CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin')
 report.mysql_version=sql('real MySQL version','SELECT VERSION()');assert.match(report.mysql_version,/^8\.4\.13/)
 checkWrites(Object.keys(migration.baseline_sql).filter(p=>p.endsWith('.up.sql')).map(path=>[
  'unchanged baseline '+path.split('/').at(-1), readFileSync(path,'utf8')
 ]))
 sql('synthetic users/classes/documents',"INSERT INTO users(id,username,password_hash,role) VALUES(1,'semantic_probe','not-a-login-hash','teacher'); INSERT INTO classes(id,stable_key,name) VALUES(1,'one','one'),(2,'two','two'); INSERT INTO documents(id,class_id,created_by,title,format,version,status,original_bytes,original_digest,size_bytes,body,page_count,attempts,created_at,updated_at) VALUES(1,1,1,'课程','docx',1,'ready','abc',UNHEX(SHA2('abc',256)),3,'body',NULL,1,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3)),(2,1,1,'扫描','png',1,'needs_ocr','abc',UNHEX(SHA2('abc',256)),3,NULL,1,0,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3)); INSERT INTO document_locations VALUES(1,1,1,1,'docx_paragraph',0,4); INSERT INTO document_chunks VALUES(1,1,1,1,1,1,0,4,'body'); INSERT INTO document_ocr_revisions VALUES(2,1,1,2,'review','body',JSON_ARRAY(JSON_OBJECT('page',1,'text','body')),UTC_TIMESTAMP(3)); INSERT INTO document_ocr_heads VALUES(2,1,2,2); INSERT INTO document_ocr_chunks VALUES(2,1,2,1,1,0,4,'body');")
 const oldStructure=sql('capture original parsed chunk structure with seeded AUTO_INCREMENT','SHOW CREATE TABLE document_chunks')
 const baseline=sql('old raw bytes and sources','SELECT id,class_id,title,status,HEX(original_bytes),HEX(body) FROM documents ORDER BY id')
 let ddl=readFileSync('docs/contracts/semantic-v1/000009_semantic_index.up.sql','utf8')
 if(mutate){assert.equal(ddl.split('OCTET_LENGTH(vector_bytes)=16384').length,2);ddl=ddl.replace('OCTET_LENGTH(vector_bytes)=16384','OCTET_LENGTH(vector_bytes) IN (8192,16384)')}
 sql('exact candidate SQL9',ddl)
 assert.equal(sql('baseline raw bytes retained','SELECT id,class_id,title,status,HEX(original_bytes),HEX(body) FROM documents ORDER BY id'),baseline)
 report.structures=Object.fromEntries(['document_chunks',...migration.tables].map(t=>[t,sql('capture structure '+t,'SHOW CREATE TABLE '+t).split('\t').slice(1).join('\t')]))
 if(!mutate){
  const actual=Object.fromEntries(Object.entries(report.structures).map(([t,ddl])=>[t,ddl.replace(/ AUTO_INCREMENT=\d+(?= )/g,'')]))
  assert.deepEqual(actual,JSON.parse(readFileSync(migration.structure_snapshot.path)).tables,'Exact candidate column/index/FK/CHECK structure drift')
  report.frozen_structure_match=true
 }
 checkWrites([
  ['profiles and class epochs',`INSERT INTO semantic_profiles VALUES(${h(p)},JSON_OBJECT('fixture',true),4096),(${h(p2)},JSON_OBJECT('fixture',true),4096); INSERT INTO semantic_source_epochs VALUES(1,0),(2,0);`],
  ['wrong dimension profile rejected',`INSERT INTO semantic_profiles VALUES(${h('9'.repeat(64))},JSON_OBJECT(),4095)`,3819],
  ['generations',`INSERT INTO semantic_generations VALUES(${h(g)},1,${h(p)},0,${h(s)},1,'staging',UTC_TIMESTAMP(3)),(${h(g2)},2,${h(p)},0,${h(s)},1,'staging',UTC_TIMESTAMP(3))`],
  ['first queued job',job(1,1)],
  ['same class cannot double queue',job(9,1),1062],
  ['other class independent queue',job(2,2)],
  ['invalid running lease rejected',"UPDATE semantic_index_jobs SET state='running' WHERE id=1",3819],
  ['valid running lease',"UPDATE semantic_index_jobs SET state='running',execution_epoch=1,worker_owner=UNHEX(REPEAT('1',32)),lease_until=UTC_TIMESTAMP(3)+INTERVAL 60 SECOND WHERE id=1"],
  ['unfinished success rejected',"UPDATE semantic_index_jobs SET state='succeeded',worker_owner=NULL,lease_until=NULL WHERE id=1",3819],
  ['progress cannot exceed total','UPDATE semantic_index_jobs SET processed=2,source_count=1 WHERE id=1',3819],
  ['cross-class generation head rejected',`INSERT INTO semantic_index_heads VALUES(2,${h(g)},${h(p)})`,1452],
  ['wrong profile generation head rejected',`INSERT INTO semantic_index_heads VALUES(1,${h(g)},${h(p2)})`,1452],
  ['legitimate head structure',`INSERT INTO semantic_index_heads VALUES(1,${h(g)},${h(p)})`],
  ['planned attempts preserve authority',intent('1',1,1)+';'+intent('2',2,2)+';'+intent('3',1,1,'8'.repeat(64))],
  ['valid little-endian parsed artifact',artifact()],
  ['short vector rejected',artifact({source:'8'.repeat(64),attempt:'3',bytes:'REPEAT(CHAR(0),8192)'}),3819],
  ['cross-class parsed composite FK rejected',artifact({cl:2,attempt:'2'}),1452],
  ['NULL cannot evade parsed version',artifact({source:'8'.repeat(64),attempt:'3',version:'NULL'}),3819],
  ['OCR cannot point to original revision',artifact({source:'8'.repeat(64),attempt:'3',kind:'ocr',chunk:'NULL',version:'NULL',revision:'1',ordinal:'1',doc:2}),3819],
  ['NULL cannot evade OCR ordinal',artifact({source:'8'.repeat(64),attempt:'3',kind:'ocr',chunk:'NULL',version:'NULL',revision:'2',ordinal:'NULL',doc:2}),3819],
  ['published OCR source artifact',artifact({source:'8'.repeat(64),attempt:'3',kind:'ocr',chunk:'NULL',version:'NULL',revision:'2',ordinal:'1',doc:2})],
  ['mixed source discriminator rejected',"UPDATE semantic_vector_artifacts SET ocr_revision=2 WHERE source_kind='parsed'",3819],
  ['generation item exact authority',`INSERT INTO semantic_generation_items VALUES(${h(g)},1,${h(p)},${h(s)},${h(input)})`],
  ['cross-class generation item rejected',`INSERT INTO semantic_generation_items VALUES(${h(g)},2,${h(p)},${h('8'.repeat(64))},${h(input)})`,1452],
  ['failed job requires reason',"UPDATE semantic_index_jobs SET state='failed',worker_owner=NULL,lease_until=NULL WHERE id=1",3819],
  ['completed job closes lease',`UPDATE semantic_index_jobs SET state='succeeded',generation_id=${h(g)},source_count=1,processed=1,worker_owner=NULL,lease_until=NULL WHERE id=1`],
  ['completed class admits next explicit job',job(3,1)],
  ['cross-class retry rejected',`UPDATE semantic_index_jobs SET retry_of=2 WHERE id=3`,1452],
  ['quota survives sessions without text',"INSERT INTO semantic_query_quota VALUES(1,UTC_TIMESTAMP(3),UNHEX(REPEAT('4',32)))"]
 ])
 report.negative_cases=report.results.filter(r=>r.expected_error).length
 // Test-only empty candidate down, never a production rollback.
 sql('clear only disposable candidate records','DELETE FROM semantic_query_quota; DELETE FROM semantic_generation_items; DELETE FROM semantic_vector_artifacts; DELETE FROM semantic_embedding_attempts; UPDATE semantic_index_jobs SET retry_of=NULL; DELETE FROM semantic_index_jobs; DELETE FROM semantic_index_heads; DELETE FROM semantic_generations; DELETE FROM semantic_source_epochs; DELETE FROM semantic_profiles;')
 sql('test-only empty down',readFileSync('docs/contracts/semantic-v1/000009_semantic_index.down.sql','utf8'))
 assert.equal(sql('original chunk table restored','SHOW CREATE TABLE document_chunks'),oldStructure)
 assert.equal(sql('old data still retained','SELECT id,class_id,title,status,HEX(original_bytes),HEX(body) FROM documents ORDER BY id'),baseline)
 report.exit_code=0
}catch(error){report.error=clean(error.message);console.error(report.error)}
finally{
 const listed=docker(['container','ls','-a','--filter','name=^/'+runId+'$','--format','{{.Names}}'])
 assert.equal(listed.status,0)
 if(listed.stdout.trim()){
  assert.equal(listed.stdout.trim(),runId)
  const inspected=docker(['inspect',runId]);assert.equal(inspected.status,0)
  assert.equal(JSON.parse(inspected.stdout)[0].Config.Labels['campus.semantic.ddl'],runId)
  const r=docker(['rm','-f',runId]);report.cleanup.push({kind:'owned-container',exit_code:r.status});assert.equal(r.status,0)
 }
 const inspected=docker(['image','inspect',image])
 if(inspected.status===0){assert.equal(JSON.parse(inspected.stdout)[0].Config.Labels['campus.semantic.ddl'],runId);const r=docker(['image','rm',image]);report.cleanup.push({kind:'owned-image-tag',exit_code:r.status});assert.equal(r.status,0)}
 if(existsSync(envfile))unlinkSync(envfile)
 report.private_env_removed=!existsSync(envfile)
 report.source_unchanged=before.every(s=>sha(s.path)===s.sha256)
 writeFileSync(folder+'/results.json',JSON.stringify(report,null,2)+'\n')
 assert.ok(report.source_unchanged)
}
console.log('Semantic SQL9 candidate: '+(report.exit_code===0?'passed':'failed')+'; '+folder)
process.exitCode=report.exit_code
