"""AQ-01 development-only lexical comparison using the real Go implementation.

No model calls, retries, formal-set access, or production ranking changes.
"""
import hashlib,json,subprocess,sys
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output/ai-reliability-20261202/continuation-v1'

def main():
    data_path=ROOT/'document-parser/testdata/ai-reliability-v1/development.json'
    data=json.loads(data_path.read_bytes())
    assert len(data['questions'])==20 and all(x['split']=='development' for x in data['sources']+data['questions'])
    binary=OUT/'lexicallab';image=json.loads((ROOT/'scripts/toolchain.json').read_bytes())['goImage']
    command=['docker','run','--rm','--network','none','--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32','--mount','type=bind,source='+str(binary)+',target=/lexicallab,readonly','-i','--entrypoint','/lexicallab',image]
    payload=dict(variant='literal',sources=[dict(id=s['id'],text=s['text']) for s in data['sources']],queries=[dict(id=q['id'],text=q['query']) for q in data['questions']])
    report=dict(scope='Development20 only; offline lexical retrieval, not semantic correctness or HTTP latency',model_calls=0,dataset_sha256=hashlib.sha256(data_path.read_bytes()).hexdigest(),binary_sha256=hashlib.sha256(binary.read_bytes()).hexdigest(),variants={})
    for variant in ('literal','bm25'):
        payload['variant']=variant
        result=subprocess.run(command,input=json.dumps(payload,ensure_ascii=False).encode(),capture_output=True,timeout=20)
        assert result.returncode==0,'No partial ranking accepted'
        rows={r['id']:r['hits'] for r in json.loads(result.stdout)['rows']};recall=[];negative=[];details=[]
        for q in data['questions']:
            hits=rows[q['id']];gold={g['source_id'] for g in q['gold']}
            value=len(gold.intersection(hits))/len(gold) if gold else None
            if gold:recall.append(value)
            else:negative.append(not hits)
            details.append(dict(id=q['id'],hits=hits,recall5=value,empty=not hits))
        report['variants'][variant]=dict(recall5=sum(recall)/len(recall),answerable=len(recall),unanswerable_empty=sum(negative),unanswerable=len(negative),rows=details)
    # Unknown variants and duplicate source IDs must fail without partial output.
    for label,bad in [('unknown_variant',{**payload,'variant':'unapproved'}),('duplicate_id',{**payload,'sources':payload['sources']+[payload['sources'][0]]})]:
        result=subprocess.run(command,input=json.dumps(bad).encode(),capture_output=True,timeout=20)
        assert result.returncode==1 and not result.stdout,label
    report['invalid_inputs_rejected']=2
    report['production_change_approved']=False
    with (OUT/'lexical-development.json').open('x',encoding='utf8') as f:json.dump(report,f,ensure_ascii=False,indent=2)
    print(json.dumps({name:{k:v for k,v in row.items() if k!='rows'} for name,row in report['variants'].items()}))

if __name__=='__main__':main()
