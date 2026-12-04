"""AQ-01: one owned development batch, public retrieval + real answer provider.

No automatic retries. The answer stage consumes the recorded public retrieval
hits; it is not claimed as a browser conversation or independent blind review.
"""
import hashlib,io,json,os,sys,time,uuid,zipfile,urllib.request,urllib.error
from pathlib import Path
from urllib.parse import urlencode
from xml.sax.saxutils import escape
import visual_acceptance_client as protocol
from rag_query_diagnostic import execute
ROOT=Path(__file__).resolve().parents[1]
WORK=ROOT/'output/ai-reliability-20261202/classroom'
protocol.WORK=WORK

def document(text):
 b=io.BytesIO()
 with zipfile.ZipFile(b,'w',zipfile.ZIP_DEFLATED) as z:
  z.writestr('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  z.writestr('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  z.writestr('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t xml:space="preserve">'+escape(text)+'</w:t></w:r></w:p></w:body></w:document>')
 return b.getvalue()

def guard(before,now,ceiling,cap):
 assert now[0]==before[0]==20_000_000 and not now[3]
 assert now[1]>=before[1] and now[2]>=before[2], 'Unknown holdings must not be released'
 # Every next reservation is covered, including after incomplete prior sends.
 assert now[1]+now[2]-before[1]-before[2]+ceiling<=cap, 'Batch cap reached; no next send'
 assert now[0]-now[1]-now[2]>=ceiling, 'Shared balance insufficient'

def query(c,query,mode):
 req=urllib.request.Request(c.site['origin']+'/api/v1/document-search?'+urlencode(dict(q=query,mode=mode,top_k=5)),headers={'Authorization':'Bearer '+c.tokens['teacher'],'Origin':c.site['origin']})
 start=time.monotonic()
 try:
  with c.opener.open(req,timeout=12) as r:return dict(status=r.status,duration_ms=round((time.monotonic()-start)*1000,3),body=json.loads(r.read()))
 except urllib.error.HTTPError as e:return dict(status=e.code,duration_ms=round((time.monotonic()-start)*1000,3),body=json.loads(e.read()))
 except Exception as e:return dict(status=0,duration_ms=round((time.monotonic()-start)*1000,3),error=type(e).__name__)

def main():
 continuing=sys.argv[1:]==['--continue-index-once']
 assert continuing or sys.argv[1:]==['--development-once']
 data_path=ROOT/'document-parser/testdata/ai-reliability-v1/development.json'
 data=json.loads(data_path.read_bytes());assert len(data['questions'])==20
 previous=json.loads((ROOT/('output/ai-reliability-20261202/development-v4/report.json' if continuing else 'output/ai-reliability-20261202/development-v3/report.json')).read_bytes())
 assert not previous['queries'] and not previous['answers'], 'Never replay queries or answers'
 if continuing:
  assert previous['index_state']['job']['state']=='running' and previous['index']['status_url'], 'Only observe the existing index job'
 else:
  assert previous['before']==previous['after'] and 'index' not in previous, 'Only an entirely unpaid ingestion failure can be continued'
 abandoned=ROOT/'output/ai-reliability-20261202/development-v2'
 assert not (abandoned/'once.json').exists() and not (abandoned/'report.json').exists(), 'Do not replay a batch that reached its frozen send plan'
 out=ROOT/('output/ai-reliability-20261202/development-v5' if continuing else 'output/ai-reliability-20261202/development-v4');out.mkdir(exist_ok=False)
 c=protocol.Client();before=previous['before'] if continuing else c.budget();cap=500_000
 container=c.site['project']+'-model-gateway-1'
 price=execute(container,"import sys,json;sys.path.insert(0,'/app')\nfrom pathlib import Path\nfrom generation import Profile\np=Profile.load(Path('/run/generation/profile.json').read_bytes());print(json.dumps({'maximum':p.ceiling(p.max_input,p.max_output),'model':p.model}))")
 report=dict(scope='New development20 only; public keyword/hybrid retrieval, then direct real generator from exact returned hits',before=before,cap_units=cap,price=price,documents=[],queries=[],answers=[],complete=False,retries=0)
 def save():
  (out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
 attempts={q['id']:uuid.uuid4().hex for q in data['questions']}
 manifest=dict(dataset_sha256=hashlib.sha256(data_path.read_bytes()).hexdigest(),generation_sha256=hashlib.sha256((ROOT/'model-service/generation.py').read_bytes()).hexdigest(),driver_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),attempts=attempts,price=price,cap_units=cap)
 with (out/'once.json').open('x',encoding='utf8') as f:json.dump(manifest,f,ensure_ascii=False,indent=2);f.flush();os.fsync(f.fileno())
 try:
  # Free document ingestion finishes before the first vector reservation.
  for source in data['sources']:
   old=next((d for d in previous['documents'] if d['source_id']==source['id']),None)
   if old:
    detail=c.api('/api/v1/documents/'+old['document_id'],'teacher')
    assert detail['document']['status']=='ready' and detail['body']==source['text']
    report['documents'].append(old);save();continue
   boundary='aq'+uuid.uuid4().hex;blob=document(source['text'])
   body=(f'--{boundary}\r\nContent-Disposition: form-data; name="title"\r\n\r\n{source["title"]} {source["id"]}\r\n--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="source.docx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n').encode()+blob+f'\r\n--{boundary}--\r\n'.encode()
   req=urllib.request.Request(c.site['origin']+'/api/v1/documents',data=body,headers={'Authorization':'Bearer '+c.tokens['teacher'],'Origin':c.site['origin'],'Content-Type':'multipart/form-data; boundary='+boundary,'Idempotency-Key':'aq-development-'+source['id']})
   with c.opener.open(req,timeout=10) as r:assert r.status==202;doc=json.loads(r.read())
   started=time.monotonic()
   while True:
    detail=c.api('/api/v1/documents/'+doc['id'],'teacher')
    assert detail['document']['status'] not in ('failed','needs_ocr')
    if detail['document']['status']=='ready':assert detail['body']==source['text'];break
    assert time.monotonic()-started<30;time.sleep(.2)
   report['documents'].append(dict(source_id=source['id'],document_id=doc['id'],sha256=hashlib.sha256(blob).hexdigest()));save()
  if continuing:
   accepted=previous['index']
  else:
   guard(before,c.budget(),len(data['sources'])*4096,cap)
   accepted=c.api('/api/v1/document-index/rebuilds','teacher',dict(force=False,retry_job_id=None),want=202,key='aq-development-index-v1')
  report['index']=accepted;save();started=time.monotonic()
  while True:
   state=c.api(accepted['status_url'],'teacher');report['index_state']=state;save()
   assert state['job']['state']!='failed','Index failed; no model retry'
   if state['job']['state']=='succeeded':assert state['state']=='ready';break
   assert time.monotonic()-started<90;time.sleep(.5)
  for q in data['questions']:
   guard(before,c.budget(),4096,cap)
   keyword=query(c,q['query'],'keyword');hybrid=query(c,q['query'],'hybrid')
   report['queries'].append(dict(id=q['id'],keyword=keyword,hybrid=hybrid));save()
   if hybrid['status']!=200:
    report['answers'].append(dict(id=q['id'],not_sent='retrieval_failed'));save();continue
   guard(before,c.budget(),price['maximum'],cap)
   hits=hybrid['body']['items']
   sources=['[资料'+str(i+1)+'] '+h.get('title','资料')+'：'+h['quote'] for i,h in enumerate(hits)]
   context=dict(role='student',personal_prompt='简洁、准确地解释。',skills=[],grade='',progress='',weak_topics='',history=[],files=[],class_excerpts=sources,tool_observation='',learned_topics=[])
   request=dict(attempt_id=attempts[q['id']],purpose='personal-tutor',question=q['query'],sources=[json.dumps(context,ensure_ascii=False)])
   code="""import os,json,http.client,time
request=REQUEST
c=http.client.HTTPConnection('127.0.0.1',8093,timeout=65);start=time.monotonic()
try:
 c.request('POST','/internal/generations',json.dumps(request,ensure_ascii=False).encode(),{'Authorization':'Bearer '+os.environ['MODEL_GATEWAY_TOKEN'],'Content-Type':'application/json'})
 r=c.getresponse();raw=r.read(524289);assert len(raw)<=524288
 frames=[json.loads(x) for x in raw.splitlines()] if r.status==200 else []
 print(json.dumps(dict(status=r.status,duration_ms=round((time.monotonic()-start)*1000,3),frames=frames)))
finally:c.close()
""".replace('request=REQUEST','request='+repr(request))
   response=execute(container,code,timeout=70);response['id']=q['id'];response['source_hits']=hits
   report['answers'].append(response);save();print(q['id']+': '+str(response['status']),flush=True)
   if not any(f.get('kind')=='done' for f in response.get('frames',[])):
    raise RuntimeError('Answer incomplete; inspect unknown budget, do not automatically resend')
  report['complete']=len(report['queries'])==20 and len(report['answers'])==20
 except Exception as e:
  report['error']=type(e).__name__;report['reason']=str(e)[:240]
 finally:
  report['after']=c.budget();save()
 print(json.dumps({k:report[k] for k in ['complete','before','after']}))
 return 0 if report['complete'] else 1
if __name__=='__main__':raise SystemExit(main())
