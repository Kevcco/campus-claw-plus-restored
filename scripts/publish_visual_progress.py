"""Publish only redacted numeric evidence; no private attempts or credentials."""
import hashlib,json
from visual_acceptance_client import ROOT,WORK
from evaluate_visual_quality import EVAL

def main():
 out=ROOT/'reports/changes/visual-grading-20261127'
 for name in ('memory-versions-v1-result.json',):
  (out/name).write_bytes((WORK/name).read_bytes())
 metrics=json.loads((EVAL/'quality-dev-v1/metrics.json').read_bytes())
 (out/'development-v1-metrics.json').write_text(json.dumps(metrics,ensure_ascii=False,indent=2),encoding='utf8')
 dev=json.loads((WORK/'development-followup-v1-result.json').read_bytes())
 report={'success':dev['success'],'cases':[{'id':c['id'],'validation':c['validation'],'completed':c['completed'],'duration_ms':c['duration_ms']} for c in dev['cases']],'budget_before':dev['budget_before'],'budget_after':dev['budget_after'],'source_sha256':dev['source_sha256']}
 (out/'development-followup-v1-result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
 preparation=json.loads((EVAL/'formal/preparation.json').read_bytes());assert len(preparation['cases'])==40
 report={'success':True,'samples':40,'paid_calls':0,'originals_and_access_checked':True,'budget_before':preparation['budget_before'],'budget_after':preparation['budget_after'],
 'earlier_failure':{'sample':'formal-33','stage':'public_upload','status':400,'paid_calls':0,'reason':'Shared document parser rejects empty PDF body. Assignment-only bounded renderer validation added; frozen parser unchanged.'},
 'admission_source_sha256':hashlib.sha256((ROOT/'backend/internal/httpserver/assignment_files.go').read_bytes()).hexdigest()}
 (out/'formal-input-preparation-v1.json').write_text(json.dumps(report,indent=2),encoding='utf8')
 print('Published redacted development, memory and input preparation receipts')
if __name__=='__main__':main()
