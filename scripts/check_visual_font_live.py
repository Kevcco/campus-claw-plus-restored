"""One explicit post-repair attempt for each changed C input, preserve original round.
No model/prompt/rubric tuning. Unchanged provider pixels and source text are reused.
"""
import base64,copy,hashlib,json,time,uuid
from evaluate_visual_quality import EVAL,CORPUS,load,public_visual
from visual_acceptance_client import Client,ROOT

def main():
 original=json.loads((EVAL/'quality-formal-v1/result.json').read_bytes());assert original['success']
 comparison=json.loads((EVAL/'font-repair-v1/result.json').read_bytes());assert comparison['success']
 decision=json.loads((EVAL/'development-decision.json').read_bytes())
 for source,digest in decision['source_sha256'].items():assert hashlib.sha256((ROOT/source).read_bytes()).hexdigest()==digest,'Model or renderer code changed'
 changes=comparison['changed'];assert len(changes)<=8
 unsent=[x for x in original['cells'] if x['path']=='C' and not x.get('public_submission')]
 assert all(x.get('error')=='AssertionError' and x['budget_before']==x['budget_after'] for x in unsent)
 pending={x['id'] for x in unsent};targets=sorted(set(changes)|pending)
 dev=json.loads((EVAL/'quality-dev-v1/result.json').read_bytes())
 # Include every previous attempted cell, four dev regressions and forty
 # stability slots. Never spend beyond the already declared 284 paid ceiling.
 prior=sum(bool(x.get('attempted')) and not (r is original and x['path']=='C' and x['id'] in pending) for r in (dev,original) for x in r['cells'])+4
 assert prior+len(targets)+40<=284
 batch=EVAL/'quality-font-repair-v3'
 _,rows=load('formal');lookup={r['id']:r for r in rows};c=Client()
 # Verify pre-send admission failures independently before issuing new work.
 for ident in pending:
  inp=json.loads((EVAL/'formal'/(ident+'-input.json')).read_bytes())
  rubric=c.api('/api/v1/assignments/'+inp['assignment_id']+'/rubric','teacher')
  assert rubric['rubric_version']==0 and rubric['criteria']==[]
 batch.mkdir(exist_ok=False)
 report={'success':False,'previous_attempts':prior,'max_new_calls':len(targets),'font_changed':changes,'never_admitted':sorted(pending),'budget_before':c.budget(),'cells':[],'reason':'Font-only repair and first admission of expired-auth cases; all original outputs retained; disclosed regression, not a fresh blind evaluation.'}
 def save():(batch/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
 save()
 for ident in targets:
  row=lookup[ident];inp=json.loads((EVAL/'font-repair-v1'/(ident+'-input.json')).read_bytes())
  # Automatic route uses text for all affected nonempty pages. Blank pages
  # were unchanged. Thus only C requests change; D's exact prompt is preserved.
  old_d=next(x for x in original['cells'] if x['id']==ident and x['path']=='D')
  if ident in changes:assert old_d['route']=='text'
  file=c.api('/api/v1/assignments/'+inp['assignment_id']+'/files',body={'name':row['file'],'data':base64.b64encode((CORPUS/row['file']).read_bytes()).decode(),'assignment_version':1})
  assert file['text']==inp['ocr_text'],'OCR baseline changed; cannot reuse prior B/D'
  inp['file_id']=file['id']
  current=c.budget();assert current[3]==0 and current[1]+current[2]-756717+250000<=5_000_000
  cell={'id':ident,'path':'C','route':'vision','attempt':uuid.uuid4().hex,'attempted':True,'budget_before':current};report['cells'].append(cell)
  with (batch/(ident+'.once')).open('x') as f:f.write(cell['attempt'])
  save()
  started=time.monotonic()
  try:public_visual(c,row,inp,cell,save,existing_rubric=ident not in pending)
  except Exception as exc:cell.update(completed=False,error=type(exc).__name__,validation={'valid':False,'error':'public_chain_failed'},duration_ms=round((time.monotonic()-started)*1000))
  cell['budget_after']=c.budget();save();print(ident+' font repair '+str(cell['validation']),flush=True)
  (batch/(ident+'-input.json')).write_text(json.dumps(inp,ensure_ascii=False),encoding='utf8')
 report.update(success=True,budget_after=c.budget());save()
 final=copy.deepcopy(original);replaced={x['id']:x for x in report['cells']}
 final['cells']=[replaced.get(x['id'],x) if x['path']=='C' else x for x in final['cells']]
 final.update(assessment_kind='original round plus font-repair regressions and first admission of 19 expired-auth cases; not one fresh blind run',original_round='quality-formal-v1',repair_round=batch.name,reused_cells=160-len(targets),superseded_cells=[x for x in original['cells'] if x['path']=='C' and x['id'] in targets],all_paid_budget_before=original['budget_before'],all_paid_budget_after=report['budget_after'])
 target=EVAL/'quality-formal-v1-post-font';target.mkdir(exist_ok=False);(target/'result.json').write_text(json.dumps(final,ensure_ascii=False,indent=2),encoding='utf8')
 print(json.dumps({'success':True,'new_cells':len(report['cells']),'all_prior_results_retained':True}))
if __name__=='__main__':main()
