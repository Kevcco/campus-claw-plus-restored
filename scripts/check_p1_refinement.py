"""One marked development-only regression after observed output-contract failures."""
import json,hashlib,subprocess,uuid
import evaluate_p1_quality as q
from pathlib import Path

def main():
 c=q.Client();folder=q.EVAL/'development-refinement-v1';folder.mkdir(exist_ok=False)
 rows={r['id']:r for r in q.load('dev')[1]};selected=['dev-01','dev-05','dev-07','dev-18']
 before=c.budget();freeze=json.loads((q.EVAL/'corpus-freeze.json').read_bytes())
 report={'success':False,'maximum_calls':4,'purpose':'Development-only string transcription and unreadable empty evidence regression','budget_before':before,'source_sha256':{p:hashlib.sha256((q.ROOT/p).read_bytes()).hexdigest() for p in ['model-service/vision.py','model-service/generation.py','backend/internal/assignmentgrading/route.go']},'cells':[]}
 def save():(folder/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
 save()
 for ident in selected:
  row=rows[ident];inp=json.loads((q.EVAL/'dev'/(ident+'-input.json')).read_bytes());pages=[{'file_id':inp['file_id'],**{k:p[k] for k in ('page','sha256','png_base64')}} for p in inp['pages']]
  current=c.budget();assert not current[3] and current[1]+current[2]-sum(freeze['budget_before'][1:3])+250000<=5_000_000
  attempt=uuid.uuid4().hex;request={'attempt_id':attempt,'purpose':'grading','question':'根据题目、原作答和评分标准逐项给分。','sources':[json.dumps({'question':row['question'],'answer':inp['ocr_text'],'criteria':row['criteria']},ensure_ascii=False)],'pages':pages}
  (folder/(ident+'.once')).write_text(attempt);cell={'id':ident,'attempt':attempt,'budget_before':current};report['cells'].append(cell);save()
  try:
   result=subprocess.run(['docker','exec','-i',c.site['project']+'-model-gateway-1','python','-c',q.CALL],input=json.dumps(request,ensure_ascii=False).encode(),capture_output=True,timeout=70);assert result.returncode==0
   reply=json.loads(result.stdout);events=reply.pop('events',[]);text=''.join(e.get('text','') for e in events if e['kind']=='token');cell.update(reply,output=text,validation=q.validate(text,True,row,pages) if reply['completed'] else {'valid':False})
  except Exception as e:cell.update(completed=False,error=type(e).__name__,validation={'valid':False})
  cell['budget_after']=c.budget();save();print(ident,cell['validation'],flush=True)
 report.update(success=all(c['validation']['valid'] and c['validation'].get('score')==rows[c['id']]['expected_score'] for c in report['cells']),budget_after=c.budget());save();assert report['success'],'Development failure retained; no retry'
if __name__=='__main__':main()
