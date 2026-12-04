"""Offline ablation of recorded real development vectors; never makes model calls."""
import hashlib,json,math,subprocess
from pathlib import Path
from rag_quality import percentile

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output/rag-quality-20261201/development-v1'


def main():
    manifest=json.loads((OUT/'once.json').read_bytes());data_path=ROOT/'document-parser/testdata/rag-quality-v1/development.json'
    assert hashlib.sha256(data_path.read_bytes()).hexdigest()==manifest['dataset_file_sha256']
    assert all(hashlib.sha256((ROOT/p).read_bytes()).hexdigest()==h for p,h in manifest['source_hashes'].items())
    data=json.loads(data_path.read_bytes());vectors=json.loads((OUT/'vectors.json').read_bytes());live=json.loads((OUT/'report.json').read_bytes())
    assert all(len(v)==32 for v in vectors['sources'].values()),'Incomplete source index; no comparison'
    result=dict(scope='Real development vectors and actual Go ranker; shared query vectors, no new provider calls; not formal quality, answer accuracy or HTTP performance',complete=live['complete'],attempted_queries=sum(r['kind']=='query' for r in live['responses']),query_successes=len(vectors['queries']),variants={},failures=[{k:r[k] for k in ('ids','status','reason','attempt_state')} for r in live['responses'] if r['status']!=200])
    toolchain=json.loads((ROOT/'scripts/toolchain.json').read_bytes());binary=ROOT/'output/rag-quality-20261201/raglab'
    result['binary_sha256']=hashlib.sha256(binary.read_bytes()).hexdigest()
    for variant in ('keyword','vector','baseline','structure','bm25','rerank'):
        rows={};timings=[]
        if variant=='keyword':
            rows={q['id']:[s['id'] for s in data['sources'] if q['query'] in s['text']][:10] for q in data['questions']}
        else:
            structure='baseline' if variant in ('baseline','vector') else 'structure'
            payload=dict(variant=variant,sources=[dict(id=s['id'],quote=s['text'],vector=vectors['sources'][structure][s['id']]) for s in data['sources']],queries=[dict(id=q['id'],text=q['query'],vector=vectors['queries'][q['id']]) for q in data['questions'] if q['id'] in vectors['queries']])
            command=['docker','run','--rm','--name','campus-rag-lab-'+variant,'--network','none','--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32','--mount','type=bind,source='+str(binary)+',target=/raglab,readonly','-i','--entrypoint','/raglab',toolchain['goImage']]
            child=subprocess.run(command,input=json.dumps(payload,ensure_ascii=False).encode(),capture_output=True,timeout=30)
            assert child.returncode==0,'Go ranking failed; no partial comparison'
            output=json.loads(child.stdout);rows={r['id']:r['hits'] for r in output['rows']};timings=[r['rank_ms'] for r in output['rows']]
        recall=[];mrr=[];refused=0;per_question=[]
        for q in data['questions']:
            hits=rows.get(q['id'],[]);ok=q['id'] in rows;gold={g['source_id'] for g in q['gold']}
            if gold:
                r=len(gold.intersection(hits[:5]))/len(gold);rr=next((1/(i+1) for i,h in enumerate(hits[:10]) if h in gold),0);recall.append(r);mrr.append(rr)
            else:refused+=int(ok and not hits);r=rr=None
            per_question.append(dict(id=q['id'],status='ok' if ok else 'failed_or_not_sent',hits=hits,recall5=r,mrr10=rr))
        result['variants'][variant]=dict(recall5=sum(recall)/len(recall),mrr10=sum(mrr)/len(mrr),unanswerable_correct=refused,unanswerable_total=8,queries=len(rows),rank_p95_ms=percentile(timings,.95) if timings else None,rows=per_question)
    durations=[r['duration_ms'] for r in live['responses'] if r['kind']=='query']
    result['gateway_query_p95_ms']=percentile(durations,.95) if durations else None
    result['confirmed_cost_units']=live['after'][1]-live['before'][1];result['additional_unknown_units']=live['after'][2]-live['before'][2]
    # A complete development set is required to choose a candidate. Formal
    # performance and answer-grounding admission remain independent work.
    result['candidate_selected']=None
    if result['complete']:
        baseline=result['variants']['baseline']
        eligible=[v for v in ('structure','bm25','rerank') if (result['variants'][v]['recall5']>=baseline['recall5']+.03 or result['variants'][v]['mrr10']>=baseline['mrr10']+.03) and result['variants'][v]['unanswerable_correct']>=baseline['unanswerable_correct']]
        if eligible:result['candidate_selected']=max(eligible,key=lambda v:(result['variants'][v]['recall5'],result['variants'][v]['mrr10'],-('structure','bm25','rerank').index(v)))
    target=OUT/'ablation.json'
    with target.open('x',encoding='utf8') as f:json.dump(result,f,ensure_ascii=False,indent=2)
    print(json.dumps({k:v for k,v in result.items() if k!='variants'},ensure_ascii=True))
    for name,v in result['variants'].items():print(name,json.dumps({k:value for k,value in v.items() if k!='rows'}))


if __name__=='__main__':main()
