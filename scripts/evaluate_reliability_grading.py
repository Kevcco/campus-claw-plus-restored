"""New reliability corpus: frozen four-path quality matrix. Never retry a marked paid cell.

CLI: prepare dev|formal; run dev|formal <new-batch-marker>.
Public HTTPS upload provides the real B text; C derivatives use the same native
renderer. Generation goes through the running private gateway and shared ledger.
Results stay on disk and errors/unknown holds stay in the denominator.
"""
import base64,hashlib,json,re,subprocess,sys,time,uuid
from datetime import datetime,timedelta,timezone
from pathlib import Path
import visual_acceptance_client as protocol
protocol.WORK=protocol.ROOT/'output/ai-reliability-20261202/classroom'
Client,ROOT,WORK=protocol.Client,protocol.ROOT,protocol.WORK
CORPUS=ROOT/'output/visual-grading-data/reliability-v2';EVAL=ROOT/'output/ai-reliability-20261202/continuation-v1/quality-reliability-v1'
RENDER="""import sys,tempfile,json;from pathlib import Path;sys.path.insert(0,'/app');from visual_pages_process import render
with tempfile.TemporaryDirectory() as d:
 p=Path(d)/'original';p.write_bytes(sys.stdin.buffer.read());print(json.dumps(render(p)))
"""
CALL="""import sys,os,json,urllib.request,urllib.error,time
x=json.load(sys.stdin);start=time.monotonic();r={'completed':False}
try:
 q=urllib.request.Request('http://127.0.0.1:8093/internal/'+('vision-generations' if 'pages' in x else 'generations'),data=json.dumps(x).encode(),headers={'Authorization':'Bearer '+os.environ['MODEL_GATEWAY_TOKEN'],'Content-Type':'application/json'})
 with urllib.request.urlopen(q,timeout=64) as response:events=[json.loads(line) for line in response if line.strip()]
 r['events']=events;r['completed']=bool(events and events[-1]['kind']=='done' and events[-1].get('usage'))
except Exception as e:r['error_class']=type(e).__name__;r['http_status']=getattr(e,'code',None)
finally:r['duration_ms']=round((time.monotonic()-start)*1000);print(json.dumps(r))
"""

def admit(c,freeze,split,ceiling):
 from rag_query_diagnostic import execute
 now=c.budget();assert now[0]==20_000_000 and now[3]==0
 baseline=freeze['development_baseline'] if split=='dev' else freeze['formal_baseline']
 assert baseline is not None and now[1]>=baseline[1] and now[2]>=baseline[2]
 excluded=0
 if split=='dev':
  rows=execute(c.site['project']+'-model-gateway-1',"import sqlite3,json;db=sqlite3.connect('file:/ledger/shared.sqlite?mode=ro',uri=True);ids="+repr(freeze['separate_cohorts'])+";print(json.dumps([list(db.execute('SELECT ceiling,state,actual FROM attempts WHERE id=?',(i,)).fetchone()) for i in ids]))")
  assert rows==freeze['separate_cohort_states'],'Separate accounting changed; reconcile without releasing unknown'
  excluded=sum(r[2] if r[1]=='settled' else r[0] for r in rows)
 spent=now[1]+now[2]-baseline[1]-baseline[2]-excluded
 assert spent>=0 and spent+ceiling<=(500_000 if split=='dev' else 3_500_000),'Original quality batch cap reached'
 assert now[0]-now[1]-now[2]>=ceiling


def load(split):
 raw=(CORPUS/'manifest.json').read_bytes();manifest=json.loads(raw)
 assert split in ('dev','formal')
 rows=[r for r in manifest['cases'] if r['id'].startswith(split+'-')]
 assert len(rows)==(20 if split=='dev' else 40)
 for r in rows:assert hashlib.sha256((CORPUS/r['file']).read_bytes()).hexdigest()==r['sha256']
 return raw,rows

def prepare(split):
 raw,rows=load(split);c=Client();folder=EVAL/split;folder.mkdir(parents=True,exist_ok=True)
 before=c.budget();report={'success':False,'budget_before':before,'cases':[]}
 for row in rows:
  dest=folder/(row['id']+'-input.json')
  if dest.exists():
   prior=json.loads(dest.read_bytes());assert prior['original_sha256']==row['sha256']
   report['cases'].append({'id':row['id'],'pages':len(prior['pages']),'ocr_characters':len(prior['ocr_text']),'original_bytes_match':True,'unauthorized_rejected':True,'reused_verified_input':True});continue
  original=(CORPUS/row['file']).read_bytes()
  time.sleep(5.1) # Respect the existing 12 writes/minute limit.
  assignment=c.api('/api/v1/assignments','teacher',{'title':'新批改质量 '+row['id'],'description':row['question'],'deadline':(datetime.now(timezone.utc)+timedelta(days=1)).isoformat(timespec='milliseconds').replace('+00:00','Z')},want=201)
  file=c.api('/api/v1/assignments/'+assignment['id']+'/files',body={'name':row['file'],'data':base64.b64encode(original).decode(),'assignment_version':1})
  retrieved=c.api('/api/v1/assignment-files/'+file['id']);assert base64.b64decode(retrieved['data'])==original
  for role in ('peer','visitor'):c.api('/api/v1/assignment-files/'+file['id'],role,want=404)
  rendered=subprocess.run(['docker','exec','-i',c.site['project']+'-document-ocr-1','python','-c',RENDER],input=original,capture_output=True,timeout=60)
  assert rendered.returncode==0,'Native render failed; private input retained'
  pages=json.loads(rendered.stdout)
  data={'original_sha256':row['sha256'],'assignment_id':assignment['id'],'file_id':file['id'],'ocr_text':file['text'],'pages':pages}
  dest.write_text(json.dumps(data,ensure_ascii=False),encoding='utf8')
  report['cases'].append({'id':row['id'],'pages':len(pages),'ocr_characters':len(file['text']),'original_bytes_match':True,'unauthorized_rejected':True})
  print(row['id']+' prepared',flush=True)
 report.update(success=True,budget_after=c.budget());assert before==report['budget_after'],'Preparation must be free'
 (folder/'preparation.json').write_text(json.dumps(report,indent=2),encoding='utf8')

def validate(text,visual,row,pages):
 try:v=json.loads(text)
 except ValueError:return {'valid':False,'error':'invalid_json'}
 if not isinstance(v,dict):return {'valid':False,'error':'invalid_object'}
 allowed={'items','total_score','max_total'}|({'readable','reason','transcription','evidence'} if visual else set())
 if set(v)!=allowed:return {'valid':False,'error':'object_fields'}
 if visual and (not isinstance(v.get('transcription'),str) or len(v['transcription'].encode())>24000 or not isinstance(v.get('reason'),str) or len(v['reason'].encode())>4000):return {'valid':False,'error':'visual_text_contract'}
 if visual and v.get('readable') is False:
  ok=v.get('items')==[] and v.get('evidence')==[] and v.get('total_score') is None and v.get('max_total') is None and bool(v.get('reason'))
  return {'valid':ok,'manual':True,'score':None}
 if visual and v.get('readable') is not True:return {'valid':False,'error':'missing_readability'}
 criteria={r['criterion_id']:r for r in row['criteria']};items=v.get('items')
 if not isinstance(items,list) or len(items)!=len(criteria):return {'valid':False,'error':'items'}
 seen=set();total=0
 for item in items:
  if not isinstance(item,dict) or set(item)!={'criterion_id','score','max_score','reason','citations'}:return {'valid':False,'error':'item_fields'}
  cid=item['criterion_id'];score=item['score']
  if cid not in criteria or cid in seen or type(score) is not int or not 0<=score<=criteria[cid]['max_score'] or item['max_score']!=criteria[cid]['max_score'] or item['citations']!=[] or not isinstance(item['reason'],str) or not item['reason']:return {'valid':False,'error':'item_contract'}
  seen.add(cid);total+=score
 if v.get('total_score')!=total or v.get('max_total')!=10000:return {'valid':False,'error':'totals'}
 if visual:
  allowed={(p['file_id'],p['page']) for p in pages};evidence=v.get('evidence')
  if not isinstance(evidence,list) or not evidence or len(evidence)>32:return {'valid':False,'error':'evidence'}
  covered=set()
  for e in evidence:
   if not isinstance(e,dict) or set(e)!={'file_id','page','criterion_id','quote'} or (e['file_id'],e['page']) not in allowed or e['criterion_id'] not in criteria or not isinstance(e['quote'],str) or not e['quote']:return {'valid':False,'error':'evidence_contract'}
   covered.add(e['criterion_id'])
  if covered!=seen:return {'valid':False,'error':'missing_criterion_evidence'}
 return {'valid':True,'manual':False,'score':total/100}

def public_visual(c,row,inp,cell,save,existing_rubric=False):
 path='/api/v1/assignments/'+inp['assignment_id']
 if existing_rubric:assert c.api(path+'/rubric','teacher')['criteria']==row['criteria']
 else:c.api(path+'/rubric','teacher',{'assignment_version':1,'criteria':row['criteria']},want=201)
 settings=c.api(path+'/visual-grading','teacher')
 c.api(path+'/visual-grading','teacher',{'mode':'vision','expected_version':settings['version']},method='PUT')
 started=time.monotonic()
 accepted=c.api(path+'/file-submissions',body={'answer':'','file_ids':[inp['file_id']],'assignment_version':1},want=202,key='quality-'+cell['attempt'])
 cell['public_submission']=accepted['submission_id'];cell['public_task']=accepted['task_id'];save()
 while time.monotonic()-started<70:
  task=c.api('/api/v1/tasks/'+accepted['task_id'])
  if task['status'] in ('succeeded','failed','cancelled'):break
  time.sleep(.4)
 cell['duration_ms']=round((time.monotonic()-started)*1000)
 cell['backend_status']=task['status']
 if task['status']!='succeeded':cell.update(completed=False,validation={'valid':False,'error':'public_task_incomplete'});return
 sid=accepted['submission_id'];report=c.api('/api/v1/submissions/'+sid+'/visual-report','teacher')['report']
 cell['source_answer']=c.api('/api/v1/submissions/'+sid,'teacher')['answer']
 grade=c.api('/api/v1/submissions/'+sid+'/grade','teacher');suggestion=grade.get('suggestion')
 cell['report']=report;cell['grade_view']=grade;cell['usage']=report['usage'] if report else None
 cell['completed']=bool(report and report['usage'])
 cell['validation']={'valid':cell['completed'],'manual':not bool(suggestion),'score':suggestion['total_score']/100 if suggestion else None}
 cell['output']=json.dumps({'transcription':report['transcription'],'evidence':report['evidence'],'reason':report['reason'],'items':suggestion['items'] if suggestion else []},ensure_ascii=False) if report else ''
 c.api('/api/v1/submissions/'+sid+'/grade',want=404)
 c.api('/api/v1/submissions/'+sid+'/visual-report',want=403)
 cell['unpublished_hidden_from_student']=True

def run(split,marker):
 assert re.fullmatch(r'quality-(dev|formal)-v[1-9][0-9]*',marker)
 raw,rows=load(split);folder=EVAL/split;assert (folder/'preparation.json').exists()
 freeze=json.loads((EVAL/'corpus-freeze.json').read_bytes());assert freeze['manifest_sha256']==hashlib.sha256(raw).hexdigest()
 if split=='formal':
  decision=json.loads((EVAL/'development-decision.json').read_bytes())
  for source,digest in decision['source_sha256'].items():assert hashlib.sha256((ROOT/source).read_bytes()).hexdigest()==digest,'Frozen runtime changed'
 c=Client();before=c.budget()
 batch=EVAL/marker;batch.mkdir(exist_ok=True)
 source_files=['model-service/vision.py','model-service/generation.py','document-parser/visual_pages_process.py','backend/internal/assignmentgrading/executor.go','backend/internal/assignmentgrading/route.go','backend/internal/teachingskills/visual.go','scripts/evaluate_reliability_grading.py']
 manifest={'corpus_sha256':hashlib.sha256(raw).hexdigest(),'max_cells':len(rows)*4,'batch_ceiling_micro_cny':500_000 if split=='dev' else 3_500_000,'batch_baseline':freeze['development_baseline'] if split=='dev' else freeze['formal_baseline'],'budget_before':before,'source_sha256':{p:hashlib.sha256((ROOT/p).read_bytes()).hexdigest() for p in source_files},'success':False,'cells':[]}
 if (batch/'result.json').exists():
  old=json.loads((batch/'result.json').read_bytes());assert old['corpus_sha256']==manifest['corpus_sha256'] and old['source_sha256']==manifest['source_sha256'];manifest=old
 def save():(batch/'result.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf8')
 save()
 for row in rows:
  inp=json.loads((folder/(row['id']+'-input.json')).read_bytes());assert inp['original_sha256']==row['sha256']
  pages=[{'file_id':inp['file_id'],'page':p['page'],'sha256':p['sha256'],'png_base64':p['png_base64']} for p in inp['pages']]
  for path in 'ABCD':
   prior=next((v for v in manifest['cells'] if v['id']==row['id'] and v['path']==path),None)
   if prior:
    assert 'budget_after' in prior or prior.get('paid') is False,'Interrupted paid cell requires read-only recovery; never replay'
    continue
   cell={'id':row['id'],'path':path,'attempt':uuid.uuid4().hex};manifest['cells'].append(cell)
   recommendation=json.loads((folder/'routes.json').read_bytes())[row['id']]
   visual=path=='C' or path=='D' and recommendation['mode']=='vision'
   if path=='D':cell['recommendation']=recommendation
   answer=row['transcription'] if path=='A' else inp['ocr_text'];cell['route']='vision' if visual else 'text'
   # Oracle knows unreadability; B/D can only act on what actual extraction returned.
   if path=='A' and not row['readable'] or path=='D' and recommendation['mode']=='manual' or not visual and not answer.strip():
    cell.update(completed=True,paid=False,validation={'valid':True,'manual':True,'score':None},duration_ms=0);save();continue
   current=c.budget();admit(c,freeze,split,50480 if visual else freeze['text_ceiling'])
   request={'attempt_id':cell['attempt'],'purpose':'grading','question':'根据题目、原作答和评分标准逐项给分。','sources':[json.dumps({'question':row['question'],'answer':answer,'criteria':row['criteria']},ensure_ascii=False)]}
   if visual:request['pages']=pages
   with (batch/(row['id']+'-'+path+'.once')).open('x') as f:f.write(cell['attempt'])
   cell['attempted']=True;cell['budget_before']=current;save()
   if split=='formal' and path=='C':
    try:public_visual(c,row,inp,cell,save)
    except Exception as exc:cell.update(completed=False,error=type(exc).__name__,validation={'valid':False,'error':'public_chain_failed'},duration_ms=60000)
    cell['budget_after']=c.budget();save();print(row['id']+' C '+str(cell['validation']),flush=True);continue
   started=time.monotonic()
   try:result=subprocess.run(['docker','exec','-i',c.site['project']+'-model-gateway-1','python','-c',CALL],input=json.dumps(request,ensure_ascii=False).encode(),capture_output=True,timeout=70)
   except subprocess.TimeoutExpired:
    cell.update(completed=False,error='gateway_child_timeout',duration_ms=round((time.monotonic()-started)*1000),validation={'valid':False,'error':'generation_incomplete'},budget_after=c.budget());save();continue
   if result.returncode:cell.update(completed=False,error='gateway_child_failed',duration_ms=round((time.monotonic()-started)*1000))
   else:
    reply=json.loads(result.stdout);events=reply.pop('events',[]);text=''.join(e.get('text','') for e in events if e['kind']=='token')
    cell.update(reply);cell['usage']=next((e.get('usage') for e in events if e['kind']=='done'),None)
    cell['output']=text;cell['validation']=validate(text,visual,row,pages) if reply['completed'] else {'valid':False,'error':'generation_incomplete'}
   cell['budget_after']=c.budget();save();print(row['id']+' '+path+' '+str(cell.get('validation')),flush=True)
 manifest.update(success=True,budget_after=c.budget());save()

def route_inputs(split):
 _,rows=load(split);folder=EVAL/split;payload=[]
 for row in rows:
  inp=json.loads((folder/(row['id']+'-input.json')).read_bytes());fid=inp['file_id'];media='image/png' if row['format']=='PNG' else 'image/jpeg' if row['format']=='JPG' else 'application/pdf'
  payload.append(json.dumps({'ID':row['id'],'Answer':inp['ocr_text'],'Files':[{'id':fid,'media_type':media,'text':inp['ocr_text']}],'Pages':{fid:[dict(p,file_id=fid) for p in inp['pages']]}},ensure_ascii=False))
 image=json.loads((ROOT/'scripts/toolchain.json').read_bytes())['goImage']
 result=subprocess.run(['docker','run','--rm','--network','none','-e','GOTOOLCHAIN=local','-v',str(ROOT/'backend')+':/src:ro','-v','campus-claw-plus-go-cache:/root/.cache/go-build','-w','/src','-i',image,'go','run','./cmd/grading-route-check'],input=('\n'.join(payload)+'\n').encode(),capture_output=True,timeout=90)
 assert result.returncode==0,result.stderr.decode()[:300]
 records=[json.loads(line) for line in result.stdout.splitlines()];assert len(records)==len(rows)
 (folder/'routes.json').write_text(json.dumps({r['id']:r['route'] for r in records},ensure_ascii=False,indent=2),encoding='utf8')

if __name__=='__main__':
 if sys.argv[1]=='prepare':prepare(sys.argv[2]);route_inputs(sys.argv[2])
 elif sys.argv[1]=='run':run(sys.argv[2],sys.argv[3])
 else:raise ValueError('Unknown command')
