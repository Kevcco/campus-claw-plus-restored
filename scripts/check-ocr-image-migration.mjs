import { migrationTestClient } from './ocr-migration-test-client.mjs'
import assert from'node:assert/strict'
import{spawnSync}from'node:child_process'
import{readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync,unlinkSync,readdirSync}from'node:fs'
import{resolve}from'node:path'
import{randomBytes,createHash}from'node:crypto'
const id='campus-image-migration-'+randomBytes(6).toString('hex'),tag=id+':probe',dir=resolve('output/ocr-image-migration'),fixtures=dir+'/fixtures',evidence=dir+'/evidence';mkdirSync(fixtures,{recursive:true});mkdirSync(evidence,{recursive:true})
const password=randomBytes(32).toString('base64url'),envfile=dir+'/'+id+'.env',results=[],report={run_id:id,exit_code:1,scope:'actual prepared8 atomic ALTER/before7-after8 dirty repair/drift/empty down; actual source6/7/8 independent dump restores; default Target8 candidate is separate; no operator deployment claim'}
const tc=JSON.parse(readFileSync('scripts/toolchain.json')),sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
function docker(args,input,timeout=180000){return spawnSync('docker',args,{input,encoding:'utf8',timeout,maxBuffer:32<<20,env:{...process.env,MYSQL_PWD:password}})}
function run(label,args,input,timeout){const r=docker(args,input,timeout);results.push({label,exit_code:r.status});assert.equal(r.status,0,label+': '+(r.stderr??'').replaceAll(password,'<redacted>').slice(-1500));return r.stdout}
function sql(label,text,database){return run(label,['exec','-i','-e','MYSQL_PWD',id,'mysql','--protocol=TCP','-h127.0.0.1','-uroot','--batch','--raw','--skip-column-names','--binary-mode','--default-character-set=utf8mb4',...(database?[database]:[])],text,30000)}
const client = migrationTestClient({
  directory: dir, id, fixtures, evidence, goImage: tc.goImage, modules: true, docker, run
})
function go(label, pattern, stage, variable = 'OCR_BACKUP_STAGE') {
  const child = client.execute(pattern, stage, variable)
  results.push({label,exit_code:child.status})
  const text=((child.stdout??'')+(child.stderr??'')).replaceAll(password,'<redacted>')
  writeFileSync(dir+'/'+(stage??('migration-'+results.length))+'-tests.txt',text)
  assert.equal(child.status,0,label+' failed; see original stage log')
  assert.ok(!text.includes('--- SKIP:'))
  return text
}
try{
 copyFileSync('document-parser/testdata/ocr-v1/development-positive/dev-01.png',fixtures+'/original.png');copyFileSync('document-parser/testdata/ocr-v1/development-positive/dev-02.jpg',fixtures+'/original.jpg');
 copyFileSync('document-parser/testdata/ocr-v1/pdf/development-positive.pdf',fixtures+'/development-positive.pdf');copyFileSync('reports/changes/04E/ocr-rpc/actual-source.json',fixtures+'/actual-source.json')
 writeFileSync(envfile,'MYSQL_ROOT_PASSWORD='+password+'\n',{mode:0o600});run('build pinned MySQL',['build','-t',tag,'deploy/identity/mysql']);report.image_id=run('exact MySQL image',['image','inspect','--format','{{.Id}}',tag]).trim();run('start owned temporary MySQL',['run','-d','--name',id,'--network','none','--memory','1g','--memory-swap','1g','--cpus','1','--mount','type=tmpfs,destination=/var/lib/mysql','--env-file',envfile,report.image_id])
 let ready=false;for(let i=0;i<120;i++){const r=docker(['exec','-e','MYSQL_PWD',id,'mysql','--protocol=TCP','-h127.0.0.1','-uroot','--batch','--skip-column-names','-e','SELECT 1'],undefined,2000);if(r.status===0&&r.stdout.trim()==='1'){ready=true;break}await new Promise(r=>setTimeout(r,500))}assert.ok(ready)
 report.mysql_version=sql('actual MySQL version','SELECT VERSION()').trim();assert.match(report.mysql_version,/^8\.4\.13/)
 const text=go('prepared8 migration/interruptions/strict drift/empty down; baseline7 suite retains its separate owned instance','^TestImageMigration8');const groups=[...text.matchAll(/^--- PASS: (TestImageMigration8\w+) /gm)].map(x=>x[1]);assert.equal(groups.length,3);report.migration_groups=groups
 go('create actual populated source6','^TestOCRBackupFixture$','prepare6')
 const dump=(version)=>{const raw=run('real mysqldump source'+version,['exec','-e','MYSQL_PWD',id,'mysqldump','--protocol=TCP','-h127.0.0.1','-uroot','--single-transaction','--no-tablespaces','--set-gtid-purged=OFF','--hex-blob','--skip-comments','ocr_migration_backup']);const p=dir+'/backup'+version+'.sql';writeFileSync(p,raw,{mode:0o600});return{path:p,bytes:Buffer.byteLength(raw),sha256:sha(p)}}
 report.backup6=dump(6);go('upgrade source6 to7 and publish real source/review','^TestOCRBackupFixture$','upgrade7');report.backup7=dump(7);go('source7 retained before image ALTER','^TestOCRBackupFixture$','source7');go('actual7 to8 with real image originals','^TestImageBackupFixture$','upgrade8','IMAGE_BACKUP_STAGE');report.backup8=dump(8)
 const start=Date.now();for(const version of[6,7,8]){const name=version===8?'ocr_image_migration_restore8':'ocr_migration_restore'+version;sql('create isolated restore'+version,'CREATE DATABASE '+name+' CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin');sql('restore actual SQL dump'+version,readFileSync(dir+'/backup'+version+'.sql','utf8'),name);go('verify actual restored'+version,version===8?'^TestImageBackupFixture$':'^TestOCRBackupFixture$','restored'+version,version===8?'IMAGE_BACKUP_STAGE':'OCR_BACKUP_STAGE')}
 go('source8 remains intact after three independent restores','^TestImageBackupFixture$','source8','IMAGE_BACKUP_STAGE');report.restore_ms=Date.now()-start;report.backup_stages=['prepare6','upgrade7','source7','upgrade8','restored6','restored7','restored8','source8']
 report.sources=Object.fromEntries(['scripts/ocr-migration-test-client.mjs','backend/internal/migrations/migrations.go','backend/internal/migrations/ocr.go','backend/internal/migrations/structure.go','backend/internal/migrations/manifest.json','backend/internal/migrations/ocr-structure.json','backend/internal/migrations/images.go','backend/internal/migrations/images_testonly.go','backend/internal/migrations/image-original-structure.json','backend/internal/integration/ocrmigration/images_test.go','docs/contracts/ocr-image-originals/migration-profile.json','backend/internal/integration/ocrmigration/migration_test.go',...['up','down'].flatMap(d=>['backend/internal/migrations/sql/000007_ocr_revisions.'+d+'.sql','backend/internal/migrations/sql/000008_image_originals.'+d+'.sql'])].map(p=>[p,sha(p)]));report.exit_code=0
}catch(e){report.error=e.message.replaceAll(password,'<redacted>');console.error(report.error)}finally{
 const state=docker(['inspect','--format','{{json .State}}',id]);if(state.status===0){const actual=JSON.parse(state.stdout);report.mysql_final_state={status:actual.Status,exit_code:actual.ExitCode,oom_killed:actual.OOMKilled};}const logs=docker(['logs',id]);writeFileSync(dir+'/mysql-logs.txt',((logs.stdout??'')+(logs.stderr??'')).replaceAll(password,'<redacted>'));
 report.cleanup=[];for(const[args,absent]of[[['rm','-f',id],'No such container'],[['image','rm',tag],'No such image']]){const r=docker(args);const ok=r.status===0||(r.stderr??'').includes(absent);report.cleanup.push({resource:args.at(-1),ok});if(!ok)report.exit_code=1}
 for(const p of[envfile,dir+'/backup6.sql',dir+'/backup7.sql',dir+'/backup8.sql'])if(existsSync(p))unlinkSync(p);report.private_files_removed=[envfile,dir+'/backup6.sql',dir+'/backup7.sql',dir+'/backup8.sql'].every(p=>!existsSync(p));
 try { client.cleanup() } catch { report.exit_code=1; report.client_cleanup_failed=true }
 writeFileSync(dir+'/results.json',JSON.stringify({...report,results},null,2)+'\n')
};process.exitCode=report.exit_code
