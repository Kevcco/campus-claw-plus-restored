"""Frozen D4: first ten formal inputs, B/C/D twice more; never replay marked cells."""
import hashlib,json,subprocess,time,uuid
from evaluate_p1_quality import EVAL,ROOT,CALL,load,validate
from visual_acceptance_client import Client
from report_visual_quality import evaluated_cell

def main():
 _,rows=load('formal');rows=rows[:10]
 formal=json.loads((EVAL/'quality-formal-v1/result.json').read_bytes());assert formal['success']
 decision=json.loads((EVAL/'development-decision.json').read_bytes())
 for source,digest in decision['source_sha256'].items():assert hashlib.sha256((ROOT/source).read_bytes()).hexdigest()==digest
 folder=EVAL/'stability-v1';folder.mkdir(exist_ok=False)
 c=Client();report={'success':False,'max_attempts':60,'budget_before':c.budget(),'cells':[]}
 def save():(folder/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
 save()
 for row in rows:
  inp=json.loads((EVAL/'formal'/(row['id']+'-input.json')).read_bytes())
  pages=[{'file_id':inp['file_id'],**{k:p[k] for k in ('page','sha256','png_base64')}} for p in inp['pages']]
  for path in 'BCD':
   initial=next(x for x in formal['cells'] if x['id']==row['id'] and x['path']==path)
   for repeat in (1,2):
    cell={'id':row['id'],'path':path,'repeat':repeat,'attempt':uuid.uuid4().hex};report['cells'].append(cell);save()
    answer=initial.get('source_answer',inp['ocr_text']) if path=='C' else inp['ocr_text']
    visual=initial['route']=='vision'
    if path=='D' and initial.get('recommendation',{}).get('mode')=='manual' or not visual and not answer.strip():cell.update(completed=True,paid=False,validation={'valid':True,'manual':True,'score':None},duration_ms=0);save();continue
    before=c.budget();assert before[3]==0 and before[1]+before[2]-sum(json.loads((EVAL/'corpus-freeze.json').read_bytes())['budget_before'][1:3])+250000<=5_000_000
    request={'attempt_id':cell['attempt'],'purpose':'grading','question':'根据题目、原作答和评分标准逐项给分。','sources':[json.dumps({'question':row['question'],'answer':answer,'criteria':row['criteria']},ensure_ascii=False)]}
    if visual:request['pages']=pages
    with (folder/(row['id']+'-'+path+'-'+str(repeat)+'.once')).open('x') as f:f.write(cell['attempt'])
    cell.update(attempted=True,budget_before=before);save();started=time.monotonic()
    try:
     result=subprocess.run(['docker','exec','-i',c.site['project']+'-model-gateway-1','python','-c',CALL],input=json.dumps(request,ensure_ascii=False).encode(),capture_output=True,timeout=70)
     if result.returncode:raise RuntimeError('gateway_child_failed')
     reply=json.loads(result.stdout);events=reply.pop('events',[]);text=''.join(e.get('text','') for e in events if e['kind']=='token')
     cell.update(reply,output=text,usage=next((e.get('usage') for e in events if e['kind']=='done'),None),validation=validate(text,visual,row,pages) if reply['completed'] else {'valid':False,'error':'generation_incomplete'})
    except Exception as exc:cell.update(completed=False,error=type(exc).__name__,duration_ms=round((time.monotonic()-started)*1000),validation={'valid':False})
    cell['budget_after']=c.budget();save();print(row['id']+' '+path+' repeat '+str(repeat)+' completed',flush=True)
 report['groups']=[]
 for row in rows:
  for path in 'BCD':
   samples=[evaluated_cell(x) for x in formal['cells']+report['cells'] if x['id']==row['id'] and x['path']==path]
   valid=all(x.get('completed') and x.get('validation',{}).get('valid') for x in samples)
   values=[x.get('validation',{}) for x in samples];classes=[('manual' if v.get('manual') else 'full' if v.get('score')==100 else 'wrong' if v.get('score')==0 else 'partial') for v in values]
   scores=[v['score'] for v in values if v.get('score') is not None]
   spread=max(scores)-min(scores) if scores else None
   report['groups'].append({'id':row['id'],'path':path,'all_three_valid':valid,'class_consistent':valid and len(set(classes))==1,'score_range':spread,'passes':valid and len(set(classes))==1 and (spread is None or spread<=5)})
 report.update(success=True,budget_after=c.budget());save()
 print(json.dumps({'completed':True,'passed':{p:sum(g['passes'] for g in report['groups'] if g['path']==p) for p in 'BCD'},'budget_after':report['budget_after']}))
if __name__=='__main__':main()
