import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync,lstatSync,openSync,closeSync} from 'node:fs'
import {resolve,dirname,relative,isAbsolute} from 'node:path'
import {createHash} from 'node:crypto'
export const formalContractPath='docs/contracts/semantic-v1/formal-runtime-v9.json'
export const formalPreparationRoot=resolve('output/semantic-formal-preparation')
export const formalSHA=b=>createHash('sha256').update(b).digest('hex')
export function validateFormalPlan(c,read=readFileSync){
 if([2,3,4,5,6,7,8,9].includes(c.revision)){assert.equal(c.status,'owner-frozen-formal-runtime-v'+c.revision+'-plan-not-executed');assert.equal(c.supersedes.path,'docs/contracts/semantic-v1/formal-runtime-v'+(c.revision-1)+'.json');assert.equal(formalSHA(read(c.supersedes.path)),c.supersedes.sha256);assert.deepEqual(c.extra_app_sources.map(x=>x.path),c.revision>=3?['model-service/test_dns_preparation.py','model-service/test_tls_preparation.py',...(c.revision>=4?['model-service/test_document_wait.py']:[]),...(c.revision>=6?['model-service/test_tls_addresses.py']:[]),...(c.revision>=7?['backend/internal/httpserver/semantic_write_wait_test.go']:[]),...(c.revision>=8?['backend/internal/semantic/refusal.go','backend/internal/semantic/refusal_test.go','backend/internal/semantic/refusal_native_proof_test.go']:[]),...(c.revision>=9?['backend/internal/mysqlstore/semantic_reuse.go','backend/internal/integration/ocrmigration/semantic_reuse_test.go']:[])]:['model-service/test_dns_preparation.py'])}else assert.equal(c.status,'owner-frozen-formal-runtime-v1-plan-not-executed');assert.equal(c.preparation.provider_calls,0);assert.equal(c.preparation.real_provider_config_loaded,false)
 if(c.revision>=8){const fresh=JSON.parse(read('docs/contracts/semantic-v1/fresh-formal-cohort-v3.json'));assert.deepEqual(c.evaluation.question_bundle,fresh.questions);assert.equal(c.retrieval_policy_id,fresh.policy_id);assert.equal(c.preparation.policy_republish_provider_calls,0);assert.equal(c.preparation.policy_republish_maximum_ms,180000);for(const ref of c.execution_sources)assert.equal(formalSHA(read(ref.path)),ref.sha256)}
 assert.equal(c.preparation.original_native_driver_ms,240000);assert.equal(c.preparation.original_ingestion_ms,180000);assert.equal(c.preparation.maximum_preparation_runtime_ms,590000)
 assert.equal(c.evaluation.primary_quality_mode,'hybrid');assert.equal(c.evaluation.vector_queries,100);assert.equal(c.evaluation.hybrid_queries,100);assert.equal(c.evaluation.warmups_per_model_mode,3);assert.equal(c.evaluation.p95_upper_ms,6000)
 assert.deepEqual(c.evaluation.primary_targets,{answerable:80,paraphrase:50,exact:30,no_answer:20,recall_at_5_min:0.85,mrr_at_10_min:0.75,paraphrase_recall_gain_min:0.10,exact_recall_at_5_min:0.90,no_answer_correct_min:18})
 assert.deepEqual(c.budgets_ms,{document_model:c.revision>=4?20000:8000,query_model:10000,public_query:11000,health:3000,other_business:5000,compose_stop:15000,root_check:600000,root_audit:180000,root_secret:300000,root_verify:600000,original_runtime_child:590000})
 assert.deepEqual(c.paid_upper_bound,{document:1000,vector_quality:100,hybrid_quality_and_official_performance:100,fixed_warmups:6,quota_dispatched:0,total:1206,maximum_reserved_micro_cny:4939776,never_retry_query_or_old_marker:true})
 assert.equal(c.paid_source_job.maximum_initial_jobs,1);assert.equal(c.paid_source_job.automatic_query_retry,false);assert.equal(c.paid_source_job.automatic_rebuild_retry,false)
 assert.equal(c.resource_envelope.shared_cpuset,'0-3');assert.equal(c.resource_envelope.cpu_ceiling,4)
 assert.deepEqual(Object.keys(c.resource_envelope.services).sort(),['backend','document-ocr','document-parser','frontend','model-gateway','mysql'])
 assert.equal(c.resource_envelope.observer.cpuset,'0-3');assert.equal(c.resource_envelope.observer.memory_bytes,134217728);assert.equal(c.app_sources.length,461)
 let memory=c.resource_envelope.observer.memory_bytes
 for(const [name,v] of Object.entries(c.resource_envelope.services)){assert.equal(v.cpuset,'0-3');assert.equal(v.memory_bytes,v.memory_swap_bytes);assert.ok(v.cpus>0);memory+=v.memory_bytes;if(['document-parser','document-ocr'].includes(name)){assert.equal(v.memory_bytes,536870912);assert.equal(v.cpus,1)}if(name==='model-gateway'){assert.equal(v.memory_bytes,134217728);assert.equal(v.cpus,1)}}
 assert.equal(memory,8589934592);assert.equal(c.resource_envelope.combined_memory_ceiling_bytes,memory)
 for(const ref of [...c.prerequisites,...c.input_files,...c.app_sources,...(c.extra_app_sources??[])])assert.equal(formalSHA(read(ref.path)),ref.sha256,'Frozen C3 input changed: '+ref.path)
 assert.equal(formalSHA(read(c.preparation.baseline_driver)),c.preparation.baseline_driver_sha256)
 return c
}
export const loadFormalPlan=(read=readFileSync)=>validateFormalPlan(JSON.parse(read(formalContractPath)),read)
export function validatePreparedCounts(values){
 assert.deepEqual(values.slice(0,6),[9,0,0,0,100,1000]);assert.equal(values.length,7);assert.ok(Number.isInteger(values[6])&&values[6]>0)
 return values
}
export function validateFormalPreparationParent(parent=process.ppid){
 const c=loadFormalPlan(),claim=JSON.parse(readFileSync(formalPreparationRoot+'/claim-v1.json')),marker=JSON.parse(readFileSync(formalPreparationRoot+'/attempt-v1.json'))
 assert.equal(claim.parent_pid,parent);assert.equal(claim.phase,'audited-zero-model-preparation');assert.equal(claim.contract_sha256,formalSHA(readFileSync(formalContractPath)));assert.equal(marker.contract_sha256,claim.contract_sha256);assert.equal(marker.parent_pid,parent);assert.equal(marker.maximum_provider_calls,0);assert.deepEqual(claim.budget_before,c.preparation.model_budget_before)
 process.kill(parent,0);return c
}
export const continuationContractPath='docs/contracts/semantic-v1/formal-corpus-continuation-v1.json'
export function loadCorpusContinuation(read=readFileSync){
 loadFormalPlan(read);const c=JSON.parse(readFileSync(continuationContractPath))
 assert.equal(c.status,'owner-frozen-zero-model-corpus-continuation-v1');assert.equal(c.model_provider_calls,0);assert.equal(c.real_provider_config_loaded,false);assert.equal(c.new_keyword_queries,0);assert.equal(c.runtime_child_ms,590000)
 for(const ref of c.predecessor)assert.equal(formalSHA(readFileSync(ref.path)),ref.sha256,'Corpus-only predecessor changed: '+ref.path)
 const old=JSON.parse(readFileSync(c.previous_keyword_directory+'/results.json'));for(const[k,v]of Object.entries(c.required_keyword_status))assert.equal(old[k],v)
 return c
}
export function validateCorpusContinuationParent(parent=process.ppid){
 const c=loadCorpusContinuation(),claim=JSON.parse(readFileSync(formalPreparationRoot+'/claim-v2.json')),marker=JSON.parse(readFileSync(formalPreparationRoot+'/attempt-v2.json'))
 assert.equal(claim.parent_pid,parent);assert.equal(claim.phase,'audited-zero-model-corpus-continuation');assert.equal(claim.contract_sha256,formalSHA(readFileSync(continuationContractPath)));assert.equal(marker.contract_sha256,claim.contract_sha256);assert.equal(marker.parent_pid,parent);assert.equal(marker.maximum_provider_calls,0);assert.equal(marker.maximum_keyword_queries,0);assert.deepEqual(claim.budget_before,c.budget_before);process.kill(parent,0);return c
}
export function streamOwnedCheckpoint(mysql,backup,execute=spawnSync){
 assert.match(mysql,/^[a-f0-9]{64}$/);const target=resolve(backup)
 const rel=relative(formalPreparationRoot,target);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel))
 assert.equal(dirname(target).split(/[\\/]/).at(-1),'private');assert.equal(target.split(/[\\/]/).at(-1),'prepared9.sql')
 const fd=openSync(target,'wx',0o600)
 try{const v=execute('docker',['exec',mysql,'cat','/run/mysql-tls/c3-prepared9.sql'],{stdio:['ignore',fd,'pipe'],encoding:'utf8',timeout:60000,maxBuffer:1<<20});assert.equal(v.status,0,'Owned private checkpoint stream failed; dump bytes never logged')}
 finally{closeSync(fd)}
}
export function captureFormalPreparation({id,directory,compose,run,evidence,version=1}){
 assert.ok(version===1||version===2);const continuation=version===2?validateCorpusContinuationParent():null
 if(version===1)validateFormalPreparationParent();assert.match(id,/^campus-wiring-[a-f0-9]{12}$/);assert.equal(resolve(directory),resolve('output/identity-wiring',id))
 const artifacts=resolve(formalPreparationRoot,id);assert.equal(dirname(artifacts),formalPreparationRoot);assert.ok(!existsSync(artifacts));mkdirSync(artifacts,{recursive:true,mode:0o700});mkdirSync(artifacts+'/private',{mode:0o700})
 const sourceDirectory=resolve('output/semantic-keyword',id),sourceProof=JSON.parse(readFileSync(sourceDirectory+'/results.json'))
 const baselineDirectory=continuation?resolve(continuation.previous_keyword_directory):sourceDirectory
 const baselinePath=baselineDirectory+'/results.json',baseline=JSON.parse(readFileSync(baselinePath))
 assert.equal(sourceProof.exit_code,0);assert.equal(sourceProof.queries,continuation?0:100);assert.equal(sourceProof.model_calls,0)
 if(continuation){assert.equal(sourceProof.source_projection_matches_prior,true);assert.equal(sourceProof.completed_keyword_queries_reused,100);assert.equal(sourceProof.prior_keyword_results_sha256,formalSHA(readFileSync(baselinePath)))}
 assert.equal(baseline.exit_code,0);assert.equal(baseline.documents,100);assert.equal(baseline.actual_chunks,1000);assert.equal(baseline.queries,100);assert.equal(baseline.model_calls,0);assert.equal(baseline.sources_rechecked,1000)
 const rows=JSON.parse(readFileSync(resolve('output/semantic-keyword',id,'persistent-rows.json')))
 assert.equal(rows.length,1000);assert.equal(new Set(rows.map(r=>r.class_id)).size,1);const classId=rows[0].class_id;assert.match(classId,/^[1-9][0-9]{0,18}$/)
 const mysql=compose('C3 resolve exact owned checkpoint database',['ps','-q','mysql']).trim();assert.match(mysql,/^[a-f0-9]{64}$/)
 const owner=JSON.parse(run('C3 verify checkpoint ownership',['inspect','--format','{{json .Config.Labels}}',mysql]));assert.equal(owner['com.docker.compose.project'],id);assert.equal(owner['com.docker.compose.service'],'mysql')
 compose('C3 stop only own writers for consistent prepared9 checkpoint',['stop','--timeout','15','frontend','backend','document-parser','document-ocr','model-gateway'])
 const safe='install -m 600 /input/backup-client.cnf /run/mysql-tls/c3-client.cnf && test "$(stat -c \'%a:%h\' /run/mysql-tls/c3-client.cnf)" = "600:1" && exec "$@"'
 const sql="SELECT version,dirty FROM schema_migrations;SELECT COUNT(*) FROM semantic_vector_artifacts;SELECT COUNT(*) FROM semantic_embedding_attempts;SELECT COUNT(*) FROM documents WHERE class_id="+classId+" AND status='ready';SELECT COUNT(*) FROM document_chunks WHERE class_id="+classId+";SELECT source_epoch FROM semantic_source_epochs WHERE class_id="+classId+';'
 const values=compose('C3 exact9/zero vectors/zero attempts/100 documents/1000 chunks',['exec','-T','mysql','sh','-c',safe,'c3-mysql','mysql','--defaults-extra-file=/run/mysql-tls/c3-client.cnf','--batch','--skip-column-names','idf_test_0','-e',sql]).trim().split(/\s+/).map(Number)
 validatePreparedCounts(values)
 compose('C3 real consistent prepared9 mysqldump to bounded private filesystem',['exec','-T','mysql','sh','-c',safe,'c3-dump','mysqldump','--defaults-extra-file=/run/mysql-tls/c3-client.cnf','--single-transaction','--skip-comments','--hex-blob','--routines','--triggers','--set-gtid-purged=OFF','--result-file=/run/mysql-tls/c3-prepared9.sql','idf_test_0'])
 const backup=artifacts+'/private/prepared9.sql'
 const sourceBytes=Number(compose('C3 verify completed private tmpfs checkpoint size',['exec','-T','mysql','stat','-c','%s','/run/mysql-tls/c3-prepared9.sql']).trim());assert.ok(Number.isInteger(sourceBytes)&&sourceBytes>1000000&&sourceBytes<64*1024*1024)
 streamOwnedCheckpoint(mysql,backup);evidence.push({label:'C3 streamed own completed tmpfs checkpoint directly to private descriptor',exit_code:0,output:'Private bytes omitted'})
 const raw=readFileSync(backup);assert.equal(raw.length,sourceBytes);assert.ok(raw.length>1000000&&raw.length<64*1024*1024);assert.ok(!/^(?:CREATE DATABASE|USE )/m.test(raw.toString('utf8')))
 const names=['root-password','backup-client.cnf','initialize.sql','test.env','ca.pem','server.pem','server.key','https.pem','https.key','document-seed.json','admin.env','backend.env']
 for(const name of names){const source=resolve(directory,name);assert.ok(lstatSync(source).isFile()&&!lstatSync(source).isSymbolicLink());copyFileSync(source,resolve(artifacts,'private',name))}
 for(const name of ['results.json','rankings.json','metrics.json'])copyFileSync(resolve(baselineDirectory,name),resolve(artifacts,'keyword-'+name))
 copyFileSync(sourceDirectory+'/persistent-rows.json',artifacts+'/keyword-persistent-rows.json');copyFileSync(sourceDirectory+'/results.json',artifacts+'/source-results.json')
 const manifest={exit_code:0,time:new Date().toISOString(),id,scope:'Controlled actual9/100DOCX/1000 authoritative chunks with100 real unchanged keyword queries only; zero actual provider configuration/inference; private checkpoint retained outside public evidence',contract_sha256:formalSHA(readFileSync(formalContractPath)),preparation_version:version,continuation_contract_sha256:continuation?formalSHA(readFileSync(continuationContractPath)):null,checkpoint_transfer:'direct-private-descriptor-exec',class_id:classId,source_epoch:values[6],profile_id:JSON.parse(readFileSync('docs/contracts/semantic-v1/profile-v1.json')).profile_sha256,documents:100,chunks:1000,original_downloads:100,source_checks:1000,keyword_queries:100,new_keyword_queries:continuation?0:100,completed_keyword_reused:!!continuation,source:{path:'source-results.json',sha256:formalSHA(readFileSync(sourceDirectory+'/results.json'))},model_provider_calls:0,vector_artifacts:0,model_build_attempts:0,checkpoint:{private_file:'private/prepared9.sql',bytes:raw.length,sha256:formalSHA(raw),target:9},baseline:{path:'keyword-results.json',sha256:formalSHA(readFileSync(baselinePath)),metrics:baseline.metrics},private_fixture_names:names,private_fixture_not_public:true}
 writeFileSync(artifacts+'/prepared.json',JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600})
 evidence.push({label:'C3 zero-model formal corpus and actual keyword baseline checkpoint',exit_code:0,path:artifacts+'/prepared.json',sha256:formalSHA(readFileSync(artifacts+'/prepared.json')),documents:100,chunks:1000,keyword_queries:100,provider_calls:0})
 return manifest
}
