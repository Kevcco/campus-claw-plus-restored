"""Frozen new formal RAG40 and guided10; durable sends, no paid replay."""
import hashlib,json,os,subprocess,sys,time,uuid,urllib.request
from pathlib import Path
import evaluate_reliability_grading as grading
from ai_reliability_live import document,query
from ai_answer_development import workspace
from rag_query_diagnostic import execute
ROOT=grading.ROOT;OUT=grading.EVAL/'answers-formal-v1'

def main():
 assert sys.argv[1:]==['--run-once'];OUT.mkdir(parents=True,exist_ok=True)
 c=grading.Client();freeze=json.loads((grading.EVAL/'corpus-freeze.json').read_bytes());decision=json.loads((grading.EVAL/'development-decision.json').read_bytes())
 for name,digest in decision['source_sha256'].items():assert hashlib.sha256((ROOT/name).read_bytes()).hexdigest()==digest
 data_path=ROOT/'document-parser/testdata/ai-reliability-v1/formal.json';data=json.loads(data_path.read_bytes())
 guided_path=ROOT/'backend/internal/teachingskills/testdata/reliability-guided-formal-v1.json';guided=json.loads(guided_path.read_bytes())['cases']
 file=OUT/'result.json';r=json.loads(file.read_bytes()) if file.exists() else dict(complete=False,before=c.budget(),shared_formal_baseline=freeze['formal_baseline'],formal_cap=3500000,dataset_sha256=hashlib.sha256(data_path.read_bytes()).hexdigest(),guided_sha256=hashlib.sha256(guided_path.read_bytes()).hexdigest(),documents=[],queries=[],answers=[],guided=[],limitations=['Synthetic same-author gold; not blind review','Public retrieval plus direct generation from exact hits; distinct from browser assistant','Formal40 is separate from historical100'])
 def save():file.write_text(json.dumps(r,ensure_ascii=False,indent=2),encoding='utf-8')
 def once(label):
  with (OUT/(label+'.once')).open('x') as f:f.write(uuid.uuid4().hex);f.flush();os.fsync(f.fileno())
 def admitted(ceiling):grading.admit(c,freeze,'formal',ceiling)
 def answer(case,group):
  if any(v['id']==case['id'] for v in r[group]):return
  admitted(freeze['text_ceiling']);attempt=uuid.uuid4().hex;once(case['id']+'-answer')
  cell=dict(id=case['id'],attempt=attempt,budget_before=c.budget());r[group].append(cell);save()
  request=dict(attempt_id=attempt,purpose=case['purpose'],question=case['question'],sources=case['sources'])
  try:
   child=subprocess.run(['docker','exec','-i',c.site['project']+'-model-gateway-1','python','-c',grading.CALL],input=json.dumps(request,ensure_ascii=False).encode(),capture_output=True,timeout=70)
   assert child.returncode==0
   result=json.loads(child.stdout);events=result.pop('events',[]);cell.update(result,answer=''.join(e.get('text','') for e in events if e['kind']=='token'),usage=next((e.get('usage') for e in events if e['kind']=='done'),None))
  except Exception as e:cell.update(completed=False,error=type(e).__name__)
  cell['budget_after']=c.budget();save();print(case['id']+' '+str(cell.get('completed')),flush=True)
 save()
 try:
  for source in data['sources']:
   if any(v['source_id']==source['id'] for v in r['documents']):continue
   once('upload-'+source['id']);boundary='newformal'+uuid.uuid4().hex;blob=document(source['text'])
   body=(f'--{boundary}\r\nContent-Disposition: form-data; name="title"\r\n\r\n{source["title"]} {source["id"]}\r\n--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="source.docx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n').encode()+blob+f'\r\n--{boundary}--\r\n'.encode()
   req=urllib.request.Request(c.site['origin']+'/api/v1/documents',data=body,headers={'Authorization':'Bearer '+c.tokens['teacher'],'Origin':c.site['origin'],'Content-Type':'multipart/form-data; boundary='+boundary,'Idempotency-Key':'new-reliability-formal-'+source['id']})
   with c.opener.open(req,timeout=12) as response:assert response.status==202;doc=json.loads(response.read())
   r['documents'].append(dict(source_id=source['id'],document_id=doc['id'],sha256=hashlib.sha256(blob).hexdigest()));save()
   started=time.monotonic()
   while True:
    detail=c.api('/api/v1/documents/'+doc['id'],'teacher');assert detail['document']['status'] not in ('failed','needs_ocr')
    if detail['document']['status']=='ready':assert detail['body']==source['text'];break
    assert time.monotonic()-started<30;time.sleep(.2)
  if 'index' not in r:
   admitted((len(data['sources'])+16)*4096);once('index')
   r['index']=c.api('/api/v1/document-index/rebuilds','teacher',dict(force=False,retry_job_id=None),want=202,key='new-reliability-formal-index-v1');save()
  started=time.monotonic()
  while True:
   state=c.api(r['index']['status_url'],'teacher');r['index_state']=state;save();assert state['job']['state']!='failed','Index failed; no model replay'
   if state['job']['state']=='succeeded':assert state['state']=='ready';break
   assert time.monotonic()-started<120;time.sleep(.5)
  for q in data['questions']:
   found=next((v for v in r['queries'] if v['id']==q['id']),None)
   if found is None:
    admitted(4096);once(q['id']+'-query');found=dict(id=q['id'],keyword=query(c,q['query'],'keyword'),hybrid=query(c,q['query'],'hybrid'));r['queries'].append(found);save()
   if found['hybrid']['status']!=200:
    if not any(v['id']==q['id'] for v in r['answers']):r['answers'].append(dict(id=q['id'],completed=False,not_sent='retrieval_failed'));save()
    continue
   hits=found['hybrid']['body']['items'];sources=['[资料'+str(i+1)+'] '+h.get('title','资料')+'：'+h['quote'] for i,h in enumerate(hits)]
   answer(dict(id=q['id'],purpose='personal-tutor',question=q['query'],sources=[json.dumps(workspace(sources=sources),ensure_ascii=False)]),'answers')
  for case in guided:answer(dict(case,purpose='guided-solving',sources=[]),'guided')
  r['complete']=len(r['queries'])==40 and len(r['answers'])==40 and len(r['guided'])==10
 finally:r['after']=c.budget();save()
 print(json.dumps(dict(complete=r['complete'],after=r['after'])))
if __name__=='__main__':main()
