from pathlib import Path
import sys,hashlib,json,zipfile
ROOT=Path(__file__).resolve().parent.parent;sys.path.insert(0,str(ROOT/'scripts'))
import semantic_evaluation as ev,semantic_retrieval as sr
from semantic_number_evidence import numbers
assert len(sys.argv)==2
OUT=Path(sys.argv[1]).resolve();assert OUT.parent.parent==ROOT/'output/semantic-refusal-check' and not OUT.exists()
OUT.mkdir(parents=True)
sha=lambda b:hashlib.sha256(b).hexdigest()
profile=json.loads((ROOT/'docs/contracts/semantic-v1/profile-v1.json').read_bytes())
archive=(ROOT/'reports/changes/04E/semantic-calibration/originals.zip').read_bytes();assert sha(archive)=='97ab856e24493266d236896f412a6f2ee91aeead9a665d9653060cbef3f5bc49'
z=zipfile.ZipFile(ROOT/'reports/changes/04E/semantic-calibration/originals.zip')
raw=z.read('vectors.f32');plan_bytes=z.read('development-plan.json');plan=json.loads(plan_bytes)
assert sha(raw)==profile['calibration']['vectors_sha256'];assert sha(plan_bytes)==profile['calibration']['input_plan_sha256']
vectors=sr.load_vectors(plan,json.loads(z.read('actual/run-936b91fcd2db/progress.json')),raw)
contract=json.loads((ROOT/'docs/contracts/semantic-corpus/development-calibration-v1.json').read_bytes());corpus=ev.load_corpus(ROOT/contract['corpus'],contract['corpus_sha256'])
qs=json.loads((ROOT/contract['development_questions']).read_bytes());assert qs['cohort']=='development';assert ev.validate_questions(qs,corpus)==profile['calibration']['question_set_sha256']
chunks=sorted((c for c in corpus['chunks'].values() if c['cohort']=='development'),key=lambda c:(c['document_key'],c['unit']))
rankings={q['id']:sr.rank(q['query'],chunks,vectors,vectors[q['id']]) for q in qs['questions']};selections={};metrics={}
for mode in ('vector','hybrid'):
 result=sr.ranking_result(qs,corpus,rankings,mode,.65,.08)
 for q,row in zip(qs['questions'],result['rows'],strict=True):
  supported=set().union(*(numbers(corpus['chunks'][k]['quote']) for k,_ in rankings[q['id']]['vector'][:10]))
  if numbers(q['query'])-supported:
   literal=rankings[q['id']]['keyword'][:10] if mode=='hybrid' else []
   row.update(status='ok' if literal else 'no_sources',hits=[dict(chunk_key=k,quote=corpus['chunks'][k]['quote']) for k in literal])
 selections[mode]=result;metrics[mode]=ev.score(qs,corpus,result)
 (OUT/(mode+'-rankings.json')).write_bytes((json.dumps(result,ensure_ascii=False,indent=2)+'\n').encode())
 m=metrics[mode];assert (m['correct_empty'],m['true_answer'],m['recall_at_5'],m['mrr_at_10'])==(9,9,.64,.85)
items=[(batch['role'],item,index) for batch in plan['batches'] for item in batch['items'] for index in [0]]
items=[dict(item,role=role,offset=index*16384) for index,(role,item,_) in enumerate(items)]
documents=[i for i in items if i['role']=='document'];docindex={d['key']:i for i,d in enumerate(documents)}
reference={'vector_sha256':sha(raw),'documents':[{'key':sha(d['key'].encode()),'quote':d['input'].split('\n',1)[1],'offset':d['offset']} for d in documents],'questions':[]}
for item in (i for i in items if i['role']=='query'):
 q=item['input'][len(profile['identity']['query_instruction']):]
 expected={mode:[docindex[h['chunk_key']] for h in next(r for r in selections[mode]['rows'] if r['question_id']==item['key'])['hits']] for mode in selections}
 reference['questions'].append(dict(query=q,offset=item['offset'],**expected))
(OUT/'reference.json').write_bytes((json.dumps(reference,ensure_ascii=False)+'\n').encode());(OUT/'vectors.f32').write_bytes(raw)
boundaries=[('half',{'1/2'}),('two percent, 0.02 and 2%',{'1/50'}),('three-fifths, 3/5, 0.6, sixty percent',{'3/5'}),('twenty-five and 25; twelve, twenty',{'25','12','20'}),('.5; half; one-half; 5e-1',{'1/2'}),('value -2, n-1, item_3, ARM64',{'-2','1'}),('共20个，比例0.55',{'20','11/20'}),('1e1000000000',{'literal:1e1000000000'})]
for text,want in boundaries:assert numbers(text)==want,(text,numbers(text),want)
summary={'exit_code':0,'formal_questions_scored':0,'formal_vectors_read':0,'provider_calls':0,'policy_id':json.loads((ROOT/'docs/contracts/semantic-v1/refusal-policy-v1.json').read_bytes())['policy_id'],'metrics':metrics,'reference_sha256':sha((OUT/'reference.json').read_bytes()),'vector_sha256':sha(raw),'boundary_checks':len(boundaries),'sources':{p:sha((ROOT/p).read_bytes()) for p in ('scripts/semantic_number_evidence.py','docs/contracts/semantic-v1/refusal-policy-v1.json')}}
(OUT/'results.json').write_bytes((json.dumps(summary,ensure_ascii=False,indent=2)+'\n').encode())
print(json.dumps({mode:{k:v for k,v in m.items() if isinstance(v,(int,float))} for mode,m in metrics.items()}))
