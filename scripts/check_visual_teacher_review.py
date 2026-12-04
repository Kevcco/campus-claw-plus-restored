"""Publish Codex's explicit original-page reviews via the teacher account.
Review input must have actual observations and measured review duration; this is
not an independent human study, nor evidence of causal teacher time savings.
"""
import json,time,uuid
from visual_acceptance_client import Client,WORK
from evaluate_visual_quality import EVAL,load

def main():
 formal=json.loads((EVAL/'quality-formal-v1-post-font/result.json').read_bytes());assert formal['success']
 decisions=json.loads((EVAL/'teacher-page-review-v1.json').read_bytes());assert len(decisions['cases'])>=10
 assert decisions['review_window_seconds']>0
 c=Client();before=c.budget();report={'success':False,'reviewer':'Codex using isolated teacher account; not independent human review','batch_review_seconds':decisions['review_window_seconds'],'timing_note':'Measured shared review window for ten originals and model reports; not per-person speed or causal savings.','cases':[],'budget_before':before}
 destination=EVAL/'teacher-publication-v1.json';assert not destination.exists()
 def save():destination.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
 _,rows=load('formal');gold={r['id']:r for r in rows};save()
 for decision in decisions['cases']:
  row=gold[decision['id']];assert len(decision['observation'])>10
  cell=next(x for x in formal['cells'] if x['id']==row['id'] and x['path']=='C');sid=cell['public_submission'];path='/api/v1/submissions/'+sid+'/grade'
  grade=c.api(path,'teacher');assert not grade.get('published')
  assert row['readable'] and len(row['criteria'])==1 and decision['score']==row['expected_score']
  feedback=decision['observation'];started=time.monotonic()
  review=c.api(path,'teacher',{'expected_version':grade['version'],'items':[{'criterion_id':'1','score':round(decision['score']*100)}],'reason':feedback},method='PUT')
  publication=c.api(path+'/publish','teacher',{'expected_version':review['version']})
  assert c.api(path)['published']==publication and c.api(path)['published']==publication
  for role in ('peer','visitor'):c.api(path,role,want=404)
  result={'id':row['id'],'publish_and_readback_ms':round((time.monotonic()-started)*1000),'model_score':cell.get('validation',{}).get('score'),'published_score':decision['score'],'score_changed':cell.get('validation',{}).get('score')!=decision['score'],'student_refresh_matches':True}
  if decision['score']<100:
   correction=path+'/publications/'+str(review['version'])+'/mistakes/1/correction';body={'expected_version':0,'body':'我已对照老师反馈重新检查：'+feedback};key='review-'+uuid.uuid4().hex
   saved=c.api(correction,body=body,method='PUT',key=key)
   assert c.api(correction)['correction']==saved
   assert c.api(correction,body=body,method='PUT',key=key)==saved
   for role in ('peer','visitor'):c.api(correction,role,want=404)
   result['student_correction_readback']=True
  report['cases'].append(result);save();print(row['id']+' publication verified',flush=True)
 report.update(success=True,budget_after=c.budget());assert before==report['budget_after'];save()
 print(json.dumps({'success':True,'reviewed':len(report['cases']),'modified':sum(r['score_changed'] for r in report['cases']),'paid_calls':0}))
if __name__=='__main__':main()
