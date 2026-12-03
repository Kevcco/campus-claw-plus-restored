from pathlib import Path
import sys,json,zipfile,re,math,hashlib,collections
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts'))
import semantic_evaluation as ev, semantic_retrieval as sr
HOME=Path(__file__).resolve().parent
pre=(HOME/'experiment-v1-precommit.json').read_bytes()
assert hashlib.sha256(pre).hexdigest()=='80bb111ec15aeed463b6731acb785ed494036667279cd7fa59935ba4243e4c4b'
STOP=set('a an the this that these those it its is are was were be been being do does did has have had can could would should will may might must of for to from in on at by with and or as if then than so but not no what which who why how when where after before about into through during under over between each any all both either neither one two first later exact reported report book chapter example happens result instead'.split())
def tokens(text):
 out=set()
 for t in re.findall('[a-z0-9]+',text.lower()):
  if t in STOP or len(t)<2:continue
  if len(t)>=5:
   if t.endswith('ies'):t=t[:-3]+'y'
   else:
    for end in ('ing','ed','es','s'):
     if t.endswith(end) and len(t)-len(end)>=3:t=t[:-len(end)];break
  out.add(t)
 return out
z=zipfile.ZipFile(ROOT/'reports/changes/04E/semantic-calibration/originals.zip')
plan=json.loads(z.read('development-plan.json'))
run=next(d for d in (ROOT/'output/model-service/development').glob('run-*') if (d/'vectors.f32').exists() and (d/'vectors.f32').stat().st_size==358*16384 and json.loads((d/'progress.json').read_bytes()).get('success'))
vectors=sr.load_vectors(plan,json.loads((run/'progress.json').read_bytes()),(run/'vectors.f32').read_bytes())
contract=json.loads((ROOT/'docs/contracts/semantic-corpus/development-calibration-v1.json').read_bytes())
corpus=ev.load_corpus(ROOT/contract['corpus'],contract['corpus_sha256'])
qs=json.loads((ROOT/contract['development_questions']).read_bytes());assert qs['cohort']=='development'
chunks=sorted((c for c in corpus['chunks'].values() if c['cohort']=='development'),key=lambda c:(c['document_key'],c['unit']))
ts={c['key']:tokens(c['quote']) for c in chunks};df=collections.Counter(t for terms in ts.values() for t in terms)
rankings={q['id']:sr.rank(q['query'],chunks,vectors,vectors[q['id']]) for q in qs['questions']}
features={}
for q in qs['questions']:
 terms=tokens(q['query']);weights={t:1+math.log((len(chunks)+1)/(df[t]+1)) for t in terms}
 features[q['id']]={}
 for count in (1,3,5,10):
  evidence=set().union(*(ts[k] for k,_ in rankings[q['id']]['vector'][:count]))
  features[q['id']][count]=sum(w for t,w in weights.items() if t in evidence)/sum(weights.values()) if weights else 0
trials=[]
for count in (1,3,5,10):
 for threshold in [x/10 for x in range(1,10)]:
  result=sr.ranking_result(qs,corpus,rankings,'hybrid',.65,.08)
  for row in result['rows']:
   if features[row['question_id']][count]<threshold:row.update(status='no_sources',hits=[])
  metrics=ev.score(qs,corpus,result)
  trials.append(dict(passages=count,coverage=threshold,metrics=metrics))
feasible=[t for t in trials if t['metrics']['correct_empty']>=9 and t['metrics']['true_answer']>=8 and t['metrics']['recall_at_5']>=.64]
def key(t):
 m=t['metrics'];return (m['answerability_f1'],m['recall_at_5'],m['mrr_at_10'],-m['false_answer'],-t['passages'],t['coverage'])
chosen=max(feasible,key=key) if feasible else None
out=dict(precommit_sha256=hashlib.sha256(pre).hexdigest(),formal_inputs_read=0,provider_calls=0,trials=trials,features=features,selected=chosen)
(HOME/'experiment-v1-results.json').write_text(json.dumps(out,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(selected=chosen,feasible=len(feasible),best=max(trials,key=key)),default=str))
