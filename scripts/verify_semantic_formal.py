"""Formal C3 driver: fixed queries, no retries or parameter selection."""
import hashlib,json,os,re,sys,time,traceback
from pathlib import Path
from urllib.parse import urlencode
from semantic_formal_protocol import FormalHTTP,actual_rank_row,performance,exact_quality_gate,closed_error
from semantic_formal_runtime import FormalRuntime
from semantic_refusal_preparation import prepare_policy,load_bundle

def execute(config):
 root=Path(config['root']).resolve();assert root==Path(__file__).resolve().parents[1]
 sys.path.insert(0,str(root/'scripts'));import semantic_evaluation as evaluation
 plan=config['plan'];prepared=Path(config['prepared_directory']).resolve();meta=json.loads((prepared/'prepared.json').read_text(encoding='utf-8'))
 artifacts=Path(config['artifacts']).resolve();assert artifacts.parent==root/'output/semantic-formal-evaluation' and re.fullmatch(r'campus-formal-[0-9a-f]{12}',artifacts.name)
 claim=json.loads(Path(config['claim']).read_text(encoding='utf-8'));assert claim['parent_pid']==os.getppid() and claim['phase']=='audited-formal-runtime' and claim['maximum_provider_calls']==(config['maximum_provider_calls'] if config['real_provider'] else 0)
 assert claim['prepared_sha256']==hashlib.sha256((prepared/'prepared.json').read_bytes()).hexdigest()
 private=[];proof={'exit_code':1,'scope':'one-shot actual default HTTPS/provider C3, no parameter tuning or query replay','http':[],'warmups':{},'queries':{},'ranking_results':{},'metrics':{},'permissions':[],'formal_queries_sent':0,'source_job_posts':0,'tls_errors_ignored':False};runtime=FormalRuntime(root,config,proof,private)
 def save():
  text=json.dumps(proof,ensure_ascii=False,indent=2)+'\n'
  assert all(not s or s not in text for s in private),'Private value entered formal evidence'
  (artifacts/'results.json').write_text(text,encoding='utf-8')
 try:
  runtime.setup();http=FormalHTTP(runtime.port,runtime.directory/'ca.pem',proof,private);http.actor().call('GET','/health',want=200)
  users={u['username']:u for u in runtime.seed['users']};actors=[http.actor().login(users['semantic-teacher-'+str(i)]) for i in range(1,5)]
  assert all(a.principal['class_id']==meta['class_id'] for a in actors)
  rows=json.loads((prepared/'keyword-persistent-rows.json').read_text(encoding='utf-8'));source=json.loads((prepared/'source-results.json').read_text(encoding='utf-8'));by={(r['document_id'],r['unit']):r for r in rows};doc_keys={u['document_id']:u['source'] for u in source['uploads']};assert len(rows)==len(by)==1000 and len(doc_keys)==100
  counts=runtime.mysql(('SELECT version,dirty FROM schema_migrations;SELECT COUNT(*) FROM document_chunks WHERE class_id='+meta['class_id']+';SELECT source_epoch FROM semantic_source_epochs WHERE class_id='+meta['class_id']+';SELECT COUNT(*) FROM semantic_vector_artifacts;SELECT COUNT(*) FROM semantic_embedding_attempts;').encode()).decode().split();assert list(map(int,counts))==[9,0,1000,meta['source_epoch'],meta['vector_artifacts'],meta['model_build_attempts']]
  columns="JSON_OBJECT('document_id',CAST(c.document_id AS CHAR),'chunk_id',CAST(c.id AS CHAR),'class_id',CAST(c.class_id AS CHAR),'version',c.document_version,'unit',c.unit,'ordinal',c.ordinal,'char_start',c.char_start,'char_end',c.char_end,'quote',c.quote,'title',d.title,'status',d.status)"
  query='SELECT '+columns+' FROM document_chunks c JOIN documents d ON d.id=c.document_id AND d.class_id=c.class_id AND d.version=c.document_version WHERE c.class_id='+meta['class_id']+' ORDER BY c.document_id DESC,c.unit,c.ordinal,c.id;'
  actual=[json.loads(x) for x in runtime.mysql(query.encode()).decode().splitlines()];assert actual==rows
  proof['restored_sources_rechecked']=1000
  query_only=meta.get('query_only',False);assert type(query_only) is bool
  policy_republish=config.get('execution_stage')=='policy-republish';assert (meta.get('policy_republish',False) is True)==policy_republish
  if policy_republish:assert not config['real_provider']
  assert query_only==(config.get('execution_stage')=='query-only')
  if query_only and config['real_provider']:
   authorization=config.get('query_replay_authorization')
   is_retest=authorization=='user-authorized-formal-retest-with-hybrid-p95-8000ms'
   assert authorization in ['user-authorized-new-full-matrix-after-response-write-fix','user-authorized-development-refusal-new-unseen-cohort','user-authorized-formal-retest-with-hybrid-p95-8000ms']
   if is_retest or authorization=='user-authorized-development-refusal-new-unseen-cohort':assert meta.get('retrieval_policy_id')=='01780bdd6cd1c0d0908ed0bb2a65005ab1516159bcfe37fd06442afc8d65e2ee'
   if is_retest:assert config['version']==16 and plan['evaluation']['p95_upper_ms']==8000
   proof['scope']='One explicitly user-authorized new full query matrix after response-write fix; previous failed cohort retained, no in-run automatic retry or parameter tuning'
   if config.get('query_replay_authorization')=='user-authorized-development-refusal-new-unseen-cohort':proof['scope']='User-authorized fresh unseen100-question cohort after development-only refusal improvement; old failed cohorts/fees retained,206queries only, no in-run retry or retuning'
   if is_retest:proof['scope']='One user-authorized repeat of the fixed v15 cohort on the current audited application;206 queries only, no retries or retuning'
  if query_only:assert meta['vector_artifacts']==1000 and re.fullmatch('[a-f0-9]{64}',meta['completed_index_version'])
  if not config['real_provider']:
   actors[0].refresh()
   status=actors[0].call('GET','/api/v1/document-index',want=200)['body']
   if policy_republish:
    status=prepare_policy(http,runtime,actors,meta,proof,rows,doc_keys,by,root,plan,evaluation)
   elif query_only:
    assert status['state']=='ready' and status['index_version']==meta['completed_index_version'] and status['job']['job_id']==meta['completed_job_id'] and status['job']['state']=='succeeded' and status['job']['processed']==status['job']['total']==1000
   else:
    assert status['state']=='empty'
    if meta.get('retry_job_id'):assert status['job']['job_id']==meta['retry_job_id'] and status['job']['state']=='failed' and status['job']['can_retry']
    else:assert status['job'] is None
   runtime.compose('free readiness actual private gateway probe',['exec','-T','model-gateway','python','-I','-B','/app/gateway_main.py','--probe'])
   permission_probes(http,runtime,actors,users,meta,proof,doc_keys)
   proof.update({'readiness_passed':True,'provider_calls':0,'persistent_sources':1000,'exit_code':0});return proof
  # Unpaid, recorded startup settling time; public/model deadlines are unchanged.
  startup=time.monotonic()
  while time.monotonic()-startup<10:time.sleep(.25)
  if query_only:
   status=actors[0].call('GET','/api/v1/document-index',want=200)['body'];assert status['state']=='ready' and status['index_version']==meta['completed_index_version'] and status['job']['job_id']==meta['completed_job_id'] and status['job']['state']=='succeeded' and status['job']['processed']==status['job']['total']==1000
   index=status['index_version'];proof['source_job_status']=status;proof['source_build_ms']=0;proof['index_version']=index;proof['source_reused_without_rebuild']=True
  else:
   accepted=actors[0].call('POST','/api/v1/document-index/rebuilds',{'force':False,'retry_job_id':meta.get('retry_job_id')},key='formal_source_build_v'+str(config['version'])+'_once',want=202)['body'];proof['source_job_posts']=1;proof['source_job_id']=accepted['job_id'];build_start=time.monotonic();last=-1
   while True:
    assert time.monotonic()-build_start<8600,'bounded1000-input formal source build exceeded aggregate allowance'
    actors[0].fresh();status=actors[0].call('GET',accepted['status_url'],want=200)['body'];job=status['job'];assert job['job_id']==accepted['job_id'] and status['profile_id']==meta['profile_id'];assert job['total'] is None or job['total']==1000
    proof['source_job_status']=status
    if job['processed']!=last:
     last=job['processed'];proof['source_job_status']=status;print('Formal source progress '+str(last)+'/1000; state '+job['state'],flush=True);save()
    if job['state']=='failed':raise RuntimeError('Actual formal source build failed: '+str(job['failure_reason'])+'; explicit new plan required, no automated rebuild')
    if job['state']=='succeeded':
     assert status['state']=='ready' and job['processed']==job['total']==1000 and re.fullmatch('[a-f0-9]{64}',status['index_version']);index=status['index_version'];break
    time.sleep(2)
   proof['source_build_ms']=round((time.monotonic()-build_start)*1000,3);proof['index_version']=index
  count=runtime.mysql(('SELECT COUNT(*) FROM semantic_vector_artifacts WHERE class_id='+meta['class_id']+';SELECT COUNT(*) FROM semantic_embedding_attempts WHERE class_id='+meta['class_id']+" AND state='settled';").encode()).decode().split();assert list(map(int,count))==[1000,1000];proof['persistent_vectors']=1000
  corpus=evaluation.load_corpus(root/'document-parser/testdata/semantic-v2/candidate-inputs.zip',plan['corpus']['archive_sha256']);bundle=load_bundle(root,plan,evaluation);set_hash=evaluation.validate_questions(bundle,corpus)
  keyword=json.loads((prepared/'keyword-rankings.json').read_text(encoding='utf-8'));evaluation.score(bundle,corpus,keyword)
  for mode in ['vector','hybrid']:
   if mode=='hybrid':
    natural=time.monotonic()
    while time.monotonic()-natural<61:time.sleep(1)
   for a in actors:a.refresh()
   proof['warmups'][mode]=[]
   for query in ['Course retrieval warmup one.','Course retrieval warmup two.','Course retrieval warmup three.']:
    r=actors[0].call('GET','/api/v1/document-search?'+urlencode({'q':query,'mode':mode,'top_k':10}));proof['warmups'][mode].append(r)
   result={'format_version':1,'question_set_id':bundle['id'],'question_set_sha256':set_hash,'corpus_archive_sha256':corpus['archive_sha256'],'mode':mode,'rows':[]};records=[]
   for i,q in enumerate(bundle['questions']):
    actor=actors[i//25];actor.fresh();r=actor.call('GET','/api/v1/document-search?'+urlencode({'q':q['query'],'mode':mode,'top_k':10}));proof['formal_queries_sent']+=1;r['question_id']=q['id'];r['valid_semantic']=False
    if r['status']==200:
     try:result['rows'].append(actual_rank_row(q,r['body'],mode,index,by,doc_keys));r['valid_semantic']=True
     except (AssertionError,KeyError,TypeError) as e:r['contract_or_citation_error']=type(e).__name__
    records.append(r);proof['queries'][mode]=records;proof['ranking_results'][mode]=result;save();print('Formal '+mode+' query '+str(i+1)+'/100 HTTP'+str(r['status']),flush=True)
   if len(result['rows'])==100:proof['metrics'][mode]=evaluation.score(bundle,corpus,result)
   else:proof['metrics'][mode]={'passed':False,'unscorable_dependency_or_contract_rows':100-len(result['rows']),'not_no_answer':True}
   performance_target=plan['evaluation']['p95_upper_ms'] if mode=='hybrid' else 6000
   proof.setdefault('performance',{})[mode]=performance(records,performance_target)
   if config['version']==16:proof['performance'][mode]['target_p95_ms']=performance_target
  if all(len(proof['ranking_results'][m]['rows'])==100 for m in ['vector','hybrid']):proof['quality_gate']=exact_quality_gate(bundle,proof['ranking_results']['hybrid'],keyword)
  else:proof['quality_gate']={'passed':False,'reason':'Incomplete or failed actual model queries; never coerced to empty no-answer'}
  permission_probes(http,runtime,actors,users,meta,proof,doc_keys)
  quota_probe(http,runtime,users,proof)
  proof['query_collection_complete']=True
  proof['exit_code']=0 if proof['quality_gate']['passed'] and proof['performance']['hybrid']['passed'] and len(proof['permissions'])==200 else 1
  save()
 except BaseException as e:
  text=str(e)
  for s in private:
   if s:text=text.replace(s,'<private>')
  proof['error']=text;print(text,flush=True)
 finally:
  try:
   proof['gateway_jsonl']=runtime.logs('model-gateway');proof['backend_jsonl']=runtime.logs('backend')
  except Exception as e:proof['observation_error']=type(e).__name__
  if config['real_provider'] or proof.get('policy_republication') and proof.get('readiness_passed'):
   try:runtime.checkpoint(artifacts)
   except Exception as e:proof['checkpoint_error']=type(e).__name__;proof['exit_code']=1
  runtime.close()
  if not proof.get('cleanup') or not all(r['ok'] for r in proof['cleanup']):proof['exit_code']=1
  save()
 return proof


def gateway_calls(runtime):
 return [r for line in runtime.logs('model-gateway').splitlines() if line and (r:=json.loads(line)).get('event')=='request_complete' and r.get('operation')=='embeddings']

def permission_probes(http,runtime,actors,users,meta,proof,doc_keys):
 before=len(gateway_calls(runtime));classes=runtime.mysql(b"SELECT id FROM classes WHERE stable_key='semantic-b';").decode().strip();assert re.fullmatch('[1-9][0-9]*',classes) and classes!=meta['class_id']
 outsider=http.actor().login(users['semantic-teacher-9']);outsider.switch(classes)
 student=http.actor().login(users['semantic-student']);assert student.principal['class_id']==meta['class_id']
 actors[3].fresh();revoked=actors[3].logout()
 def check(label,response,status):
  closed_error(response,status)
  proof['permissions'].append({'kind':label,'status':status,'request_id':response['request_id'],'source_disclosure':False})
 for i,doc in enumerate(list(doc_keys)[:50]):check('cross_class',outsider.call('GET','/api/v1/documents/'+doc),404)
 for i in range(50):check('old_revoked_session',actors[3].call('GET','/api/v1/document-index',access=revoked),401)
 for i in range(50):check('student_rebuild',student.call('POST','/api/v1/document-index/rebuilds',{'force':False,'retry_job_id':None},key='formal_student_denial_'+str(i).zfill(4)),403)
 for i in range(50):
  forged={'q':'C3 authorization sentinel','mode':'hybrid','top_k':10,('class_id' if i<25 else 'index_version'):(meta['class_id'] if i<25 else '0'*64)}
  check('forged_class_payload' if i<25 else 'stale_index_version_payload',actors[0].call('GET','/api/v1/document-search?'+urlencode(forged)),400)
 assert len(proof['permissions'])==200 and len(gateway_calls(runtime))==before
 proof['permission_summary']={'requests':200,'leaks':0,'provider_dispatches':0,'invalid_stale_version_is_rejected_before_model':True}
 print('Formal authorization: 200 requests, zero disclosure/model dispatch',flush=True)


def quota_probe(http,runtime,users,proof):
 from concurrent.futures import ThreadPoolExecutor
 actor=http.actor().login(users['semantic-teacher-5']);uid=actor.principal['user_id'];assert re.fullmatch('[1-9][0-9]*',uid)
 count=lambda:int(runtime.mysql(('SELECT COUNT(*) FROM semantic_query_quota WHERE user_id='+uid+' AND admitted_at>UTC_TIMESTAMP(3)-INTERVAL 60 SECOND;').encode()).decode().strip())
 assert count()==0;before=len(gateway_calls(runtime));runtime.compose('stop only own idle gateway for actual admission failure probe',['stop','--timeout','15','model-gateway'],timeout=25)
 start=time.monotonic();path='/api/v1/document-search?'+urlencode({'q':'C3 controlled dependency admission','mode':'hybrid','top_k':10})
 with ThreadPoolExecutor(max_workers=30) as pool:rows=list(pool.map(lambda _:actor.call('GET',path),range(30)))
 assert all(r['status'] in (503,504) for r in rows)
 for r in rows:closed_error(r)
 assert count()==30;last=actor.call('GET',path,want=429);elapsed=(time.monotonic()-start)*1000;assert elapsed<60000
 explicit=actor.call('GET','/api/v1/document-search?'+urlencode({'q':'C3 controlled dependency admission','mode':'keyword','top_k':10}),want=200);assert explicit['body']['mode']=='keyword'
 runtime.compose('restart own gateway and verify no automatic replay',['up','--no-build','--pull','never','--no-deps','-d','--wait','--wait-timeout','20','model-gateway'],timeout=30)
 runtime.compose('actual restarted gateway private health',['exec','-T','model-gateway','python','-I','-B','/app/gateway_main.py','--probe']);assert len(gateway_calls(runtime))==before
 runtime.inspect_resources();proof['quota']={'actual_admissions':30,'successful_http_queries':0,'dependency_errors':30,'request31':last['status'],'duration_ms':round(elapsed,3),'provider_dispatches':0,'explicit_keyword':200,'restart_health':True,'no_automatic_sends':True}
 print('Formal quota: 30 actual admissions/dependency errors, request31 HTTP429',flush=True)

if __name__=='__main__':
 assert len(sys.argv)==2
 result=execute(json.loads(Path(sys.argv[1]).read_text(encoding='utf-8')))
 sys.exit(result['exit_code'])
