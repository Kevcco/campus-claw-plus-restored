"""Offline retrieval/transport summary; never infers semantic answer correctness."""
import json,sys
from pathlib import Path
from rag_quality import retrieval, percentile
ROOT=Path(__file__).resolve().parents[1]

def summarize(data,run):
 queries={q['id']:q for q in data['questions']};docs={d['document_id']:d['source_id'] for d in run['documents']}
 assert len({r['id'] for r in run['queries']})==len(run['queries'])
 assert len({r['id'] for r in run['answers']})==len(run['answers'])
 sources={s['id']:s for s in data['sources']}
 out=dict(expected_questions=len(queries),query_rows=len(run['queries']),answer_rows=len(run['answers']),complete=run['complete'],semantic_quality_review='pending',automatic_release_allowed=False,modes={})
 for mode in ['keyword','hybrid']:
  metrics=[];latencies=[];success=0
  for row in run['queries']:
   q=queries[row['id']];r=row[mode];latencies.append(r['duration_ms']);hits=[]
   if r['status']==200:
    success+=1
    for h in r['body']['items']:
     source=sources[docs[h['document_id']]];loc=h['location']
     assert source['text'][loc['char_start']:loc['char_end']]==h['quote'] and h['document_version']==source['version']
     hits.append(dict(source_id=source['id'],start=loc['char_start'],end=loc['char_end']))
   if q['gold']:metrics.append(retrieval(q,hits))
  expected=sum(bool(q['gold']) for q in queries.values())
  out['modes'][mode]=dict(success=success,attempted=len(run['queries']),expected=len(queries),answerable_denominator=expected,
    recall_at_5=sum(m['recall_at_5'] for m in metrics)/expected,mrr_at_10=sum(m['mrr_at_10'] for m in metrics)/expected,
    p95_ms=percentile(latencies,.95) if latencies else None)
 out['answers_completed']=sum(any(f.get('kind')=='done' for f in r.get('frames',[])) for r in run['answers'])
 if 'after' in run:
  out['new_charged_units']=run['after'][1]-run['before'][1]
  out['new_held_units']=run['after'][2]-run['before'][2]
 return out

if __name__=='__main__':
 folder=Path(sys.argv[1]);run=json.loads((folder/'report.json').read_bytes())
 data=json.loads((ROOT/'document-parser/testdata/ai-reliability-v1/development.json').read_bytes())
 result=summarize(data,run);(folder/'transport-summary.json').write_text(json.dumps(result,indent=2),encoding='utf8');print(json.dumps(result))
