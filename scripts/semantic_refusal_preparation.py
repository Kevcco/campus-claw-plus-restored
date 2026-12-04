"""Free explicit policy republication and fresh keyword baseline; no model calls."""
import hashlib,json,re,time
from urllib.parse import urlencode
from semantic_formal_protocol import public_citation

POLICY='01780bdd6cd1c0d0908ed0bb2a65005ab1516159bcfe37fd06442afc8d65e2ee'
def load_bundle(root,plan,evaluation):
 ref=plan.get('evaluation',{}).get('question_bundle')
 if ref is None:return json.loads((root/'document-parser/testdata/semantic-v2/formal-questions.json').read_bytes())
 assert ref['path']=='document-parser/testdata/semantic-v3/formal-questions.json'
 raw=(root/ref['path']).read_bytes();assert hashlib.sha256(raw).hexdigest()==ref['sha256']
 value=json.loads(raw);assert value['id']=='semantic-v3-fresh-formal-20261122'
 return value

def artifact_fingerprint(runtime,meta):
 sql="SELECT HEX(a.profile_id),HEX(a.source_key),HEX(a.input_digest),HEX(a.quote_digest),HEX(a.vector_digest),HEX(a.attempt_id),t.state FROM semantic_vector_artifacts a JOIN semantic_embedding_attempts t ON t.attempt_id=a.attempt_id AND t.class_id=a.class_id AND t.profile_id=a.profile_id AND t.source_key=a.source_key AND t.input_digest=a.input_digest WHERE a.class_id="+meta['class_id']+" ORDER BY a.source_key,a.input_digest;"
 raw=runtime.mysql(sql.encode());lines=raw.splitlines();assert len(lines)==1000 and all(x.endswith(b'\tsettled') for x in lines)
 return hashlib.sha256(raw).hexdigest()

def prepare_policy(http,runtime,actors,meta,proof,rows,doc_keys,by,root,plan,evaluation):
 assert not runtime.config['real_provider'] and meta['policy_republish'] is True and meta['new_policy_id']==POLICY
 current=actors[0].call('GET','/api/v1/document-index',want=200)['body']
 assert current['state']=='lagging' and current['index_version']==meta['completed_index_version'] and current['job']['state']=='succeeded'
 fingerprint=artifact_fingerprint(runtime,meta)
 accepted=actors[0].call('POST','/api/v1/document-index/rebuilds',{'force':False,'retry_job_id':None},key='explicit_policy_republication_v1',want=202)['body'];proof['source_job_posts']=1
 start=time.monotonic()
 while True:
  assert time.monotonic()-start<180,'free policy republication exceeds unchanged180s preparation bound'
  status=actors[0].call('GET',accepted['status_url'],want=200)['body'];job=status['job'];assert job['job_id']==accepted['job_id'] and job['state']!='failed'
  if job['state']=='succeeded':break
  time.sleep(.5)
 assert status['state']=='ready' and job['processed']==job['total']==1000 and status['index_version']!=meta['completed_index_version']
 assert artifact_fingerprint(runtime,meta)==fingerprint
 counts=runtime.mysql(b'SELECT COUNT(*) FROM semantic_vector_artifacts;SELECT COUNT(*) FROM semantic_embedding_attempts;').decode().split();assert list(map(int,counts))==[1000,meta['model_build_attempts']]
 proof['policy_republication']={'policy_id':POLICY,'old_head_rejected':True,'old_index_version':meta['completed_index_version'],'new_index_version':status['index_version'],'new_job_id':job['job_id'],'processed':1000,'total':1000,'artifact_fingerprint_before_after':fingerprint,'artifact_and_attempt_ids_unchanged':True,'duration_ms':round((time.monotonic()-start)*1000,3)}
 corpus=evaluation.load_corpus(root/'document-parser/testdata/semantic-v2/candidate-inputs.zip',plan['corpus']['archive_sha256']);bundle=load_bundle(root,plan,evaluation);set_hash=evaluation.validate_questions(bundle,corpus)
 result=dict(format_version=1,question_set_id=bundle['id'],question_set_sha256=set_hash,corpus_archive_sha256=corpus['archive_sha256'],mode='keyword',rows=[])
 for i,q in enumerate(bundle['questions']):
  response=actors[i//25].call('GET','/api/v1/document-search?'+urlencode({'q':q['query'],'mode':'keyword','top_k':10}),want=200)['body']
  assert set(response)=={'mode','items'} and response['mode']=='keyword'
  expected=[r for r in rows if q['query'] in r['quote']][:10];assert len(expected)==len(response['items']);hits=[]
  for item,row in zip(response['items'],expected,strict=True):
   public_citation(item,row);hits.append(dict(chunk_key=doc_keys[row['document_id']]+':p'+str(row['unit']),quote=row['quote']))
  result['rows'].append(dict(question_id=q['id'],status='ok' if hits else 'no_sources',hits=hits))
 proof['fresh_keyword_baseline']={'queries':100,'new_model_calls':0,'ranking_result':result,'metrics':evaluation.score(bundle,corpus,result)}
 return status
