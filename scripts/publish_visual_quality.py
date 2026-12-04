"""Redacted quality decision; completed experiments need not pass quality."""
import hashlib,json
from evaluate_visual_quality import EVAL,CORPUS,load
from report_visual_quality import evaluated_cell
from visual_acceptance_client import ROOT,Client

def main():
 out=ROOT/'reports/changes/visual-grading-20261127'
 result=json.loads((EVAL/'quality-formal-v1-post-font/result.json').read_bytes())
 metrics=json.loads((EVAL/'quality-formal-v1-post-font/metrics.json').read_bytes())
 stability=json.loads((EVAL/'stability-v1/result.json').read_bytes());assert stability['success']
 review=json.loads((out/'semantic-review-v1.json').read_bytes())
 _,rows=load('formal');gold={r['id']:r for r in rows}
 for path,m in metrics['paths'].items():
  notes=review['paths'][path]
  scored=[evaluated_cell(c) for c in result['cells'] if c['path']==path and gold[c['id']]['readable']]
  scored=[c for c in scored if c.get('completed') and c['validation']['valid'] and not c['validation'].get('manual')]
  bad=[c['id'] for c in scored if c['id'] in notes['feedback_failures']]
  m.update(critical_symbol_cases_correct=32-len(notes['critical_symbol_failures']),critical_symbol_denominator=32,
   actionable_supported_feedback=len(scored)-len(bad),feedback_denominator=len(scored),feedback_rate=(len(scored)-len(bad))/len(scored),
   unsupported_feedback_cases=bad,semantic_review='semantic-review-v1.json')
  if path in 'BC':m['stability']={'passed':sum(g['passes'] for g in stability['groups'] if g['path']==path),'denominator':10}
  m.update(default_approved=False,pending=None)
 stages=['quality-dev-v1','quality-formal-v1',result['repair_round'],'stability-v1']
 receipt={'success':True,'evaluation_complete':True,'default_visual_approved':False,
  'decision':'Manual teacher-selected vision available; OCR stays default; automatic vision disabled; teacher publication required.',
  'failure_reasons':['C has one 50-point major scoring error (formal-22).','C has two output-contract fallbacks and one false manual referral.','C supported feedback includes three faulty claims.','D scores one missing-page submission and has three invalid structured replies.'],
  'assessment_kind':result['assessment_kind'],'sample_manifest_sha256':hashlib.sha256((CORPUS/'manifest.json').read_bytes()).hexdigest(),
  'source_sha256':json.loads((EVAL/'development-decision.json').read_bytes())['source_sha256'],
  'paths':metrics['paths'],'rounds':[], 'stability_groups':stability['groups']}
 paid=4
 for name in stages:
  r=json.loads((EVAL/name/'result.json').read_bytes());assert r['success']
  calls=sum(bool(c.get('attempted')) and not (name=='quality-formal-v1' and c['path']=='C' and not c.get('public_submission')) for c in r['cells'])
  paid+=calls
  receipt['rounds'].append({'marker':name,'cells':len(r['cells']),'admitted_paid_attempts':calls,'charged_micro_cny':r['budget_after'][1]-r['budget_before'][1],'new_held_micro_cny':r['budget_after'][2]-r['budget_before'][2],'private_receipt_sha256':hashlib.sha256((EVAL/name/'result.json').read_bytes()).hexdigest()})
 assert paid<=284
 budget=Client().budget();assert budget[0]==20_000_000 and budget[2]>=646752 and budget[3]==0
 receipt.update(quality_calls_including_four_dev_regressions=paid,project_budget={'limit_micro_cny':budget[0],'charged_micro_cny':budget[1],'held_micro_cny':budget[2],'available_micro_cny':budget[0]-budget[1]-budget[2]},quality_pass=False,
  limitations=review['limitations']+['Manual review by Codex, not an independent teacher study.','Historical RAG results are unchanged by this visual change.'])
 (out/'quality-decision-v1.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf8')
 (out/'formal-original-v1-metrics.json').write_bytes((EVAL/'quality-formal-v1/metrics.json').read_bytes())
 (out/'formal-post-repair-v1-metrics.json').write_text(json.dumps(metrics,ensure_ascii=False,indent=2),encoding='utf8')
 print(json.dumps({'evaluation_complete':True,'automatic_enabled':False,'paid_quality_calls':paid,'budget':receipt['project_budget']}))
if __name__=='__main__':main()
