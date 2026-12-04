from pathlib import Path
import json,runpy,re
from fractions import Fraction
m=runpy.run_path(str(Path(__file__).with_name('experiment-v1.py')))
HOME=m['HOME'];ev=m['ev'];sr=m['sr'];qs=m['qs'];corpus=m['corpus'];rs=m['rankings']
CARD={w:i for i,w in enumerate('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split())}
CARD.update(dict(twenty=20,thirty=30,forty=40,fifty=50,sixty=60,seventy=70,eighty=80,ninety=90))
ORD=dict(half=2,halves=2,third=3,thirds=3,fourth=4,fourths=4,fifth=5,fifths=5,sixth=6,sixths=6,tenth=10,tenths=10)
def numbers(text):
 text=text.lower()
 def fraction(match):return str(float(Fraction(CARD[match[1]],ORD[match[2]])))
 text=re.sub(r'\b('+'|'.join(CARD)+r')[- ]('+'|'.join(ORD)+r')\b',fraction,text)
 text=re.sub(r'\b('+'|'.join(CARD)+r')\b',lambda x:str(CARD[x[0]]),text)
 out=set()
 for x in re.finditer(r'(?<![a-z0-9_])\d+(?:\.\d+)?(?:\s*(?:percent\b|%))?',text):
  s=x[0];v=Fraction(re.match(r'\d+(?:\.\d+)?',s)[0]);v=v/100 if '%' in s or 'percent' in s else v;out.add(str(v))
 return out
features={q['id']:{n:sorted(numbers(q['query'])-set().union(*(numbers(corpus['chunks'][k]['quote']) for k,_ in rs[q['id']]['vector'][:n]))) for n in (1,3,5,10)} for q in qs['questions']}
trials=[]
for n in (1,3,5,10):
 result=sr.ranking_result(qs,corpus,rs,'hybrid',.65,.08)
 for row in result['rows']:
  if features[row['question_id']][n]:row.update(status='no_sources',hits=[])
 trials.append(dict(passages=n,metrics=ev.score(qs,corpus,result)))
feasible=[t for t in trials if t['metrics']['correct_empty']>=9 and t['metrics']['true_answer']>=8 and t['metrics']['recall_at_5']>=.64]
key=lambda t:(t['metrics']['answerability_f1'],t['metrics']['recall_at_5'],t['metrics']['mrr_at_10'],-t['metrics']['false_answer'],-t['passages'])
chosen=max(feasible,key=key) if feasible else None
(HOME/'experiment-v2-results.json').write_bytes((json.dumps(dict(trials=trials,features=features,selected=chosen,provider_calls=0,formal_inputs_read=0),indent=2)+'\n').encode())
simple=lambda t:dict(passages=t['passages'],metrics={k:v for k,v in t['metrics'].items() if isinstance(v,(int,float))})
print(json.dumps(dict(v2_trials=[simple(t) for t in trials],selected=simple(chosen) if chosen else None)))
