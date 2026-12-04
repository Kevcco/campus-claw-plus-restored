"""Offline metrics only. Human evidence/feedback review remains explicit."""
import collections,json,math,random,re,statistics,sys,unicodedata
from evaluate_visual_quality import CORPUS,EVAL

def evaluated_cell(cell):
 # A succeeded queue task may contain a safe fallback, not a valid model answer.
 # Keep its paid receipt and raw report, but never credit fallback as successful
 # model readability detection merely because usage was settled.
 cell=dict(cell)
 if cell.get('error')=='AssertionError' and cell.get('path')=='C' and not cell.get('public_submission') and cell.get('budget_before')==cell.get('budget_after'):
  cell['duration_ms']=None
  cell['admission_failed_before_model']=True
 report=cell.get('report') or {}
 if cell.get('route')=='vision' and not report and cell.get('output'):
  try:
   raw=json.loads(cell['output'])
   if not isinstance(raw.get('transcription'),str) or not isinstance(raw.get('reason'),str):
    cell['validation']={'valid':False,'manual':True,'score':None,'error':'visual_text_contract'}
  except (ValueError,AttributeError):pass
 if report.get('status')=='manual_review' and report.get('reason') in ('本次视觉批改未得到完整可核验的建议，请教师查看原件。','视觉服务未完成本次批改，请教师查看原件。'):
  cell['validation']={'valid':False,'manual':True,'score':None,'error':'safe_fallback_without_valid_model_answer'}
 return cell

def percentile(values,p):
 if not values:return None
 return sorted(values)[max(0,math.ceil(len(values)*p)-1)]

def normalize(text):
 return re.sub(r'\s+','',unicodedata.normalize('NFKC',text))

def distance(a,b):
 previous=list(range(len(b)+1))
 for i,x in enumerate(a,1):
  current=[i]
  for j,y in enumerate(b,1):current.append(min(current[-1]+1,previous[j]+1,previous[j-1]+(x!=y)))
  previous=current
 return previous[-1]

def metrics(pairs):
 readable=[(r,c) for r,c in pairs if r['readable']]
 predicted=[(r,c) for r,c in readable if c.get('completed') and c.get('validation',{}).get('valid') and not c['validation'].get('manual')]
 errors=[abs(c['validation']['score']-r['expected_score']) for r,c in predicted]
 manual=[(r,c) for r,c in pairs if not r['readable']]
 manual_ok=sum(bool(c.get('completed') and c.get('validation',{}).get('valid') and c['validation'].get('manual')) for r,c in manual)
 tp=fp=fn=0
 for r,c in readable:
  truth=set(r['error_tags']);got=set()
  if c.get('completed') and c.get('validation',{}).get('valid') and not c['validation'].get('manual'):
   try:items=json.loads(c.get('output','{}')).get('items',[])
   except ValueError:items=[]
   got={v['criterion_id'] for v in items if v['score']<v['max_score']}
  tp+=len(truth&got);fp+=len(got-truth);fn+=len(truth-got)
 return {'samples':len(pairs),'readable_expected':len(readable),'suggestions':len(predicted),'coverage':len(predicted)/len(readable) if readable else None,
  'mae':statistics.mean(errors) if errors else None,'within_5_produced':sum(e<=5 for e in errors)/len(errors) if errors else None,
  'within_5_all_readable':sum(e<=5 for e in errors)/len(readable) if readable else None,'major_errors_over_20':sum(e>20 for e in errors),
  'manual_expected':len(manual),'manual_correct':manual_ok,'false_scores_on_unreadable':sum(bool(c.get('completed') and c.get('validation',{}).get('valid') and not c['validation'].get('manual')) for r,c in manual),
  'criterion_error_tp':tp,'criterion_error_fp':fp,'criterion_error_fn':fn,'criterion_error_precision':tp/(tp+fp) if tp+fp else None,'criterion_error_recall':tp/(tp+fn) if tp+fn else None,'criterion_error_f1':2*tp/(2*tp+fp+fn) if 2*tp+fp+fn else 1,
  'completed_cells':sum(bool(c.get('completed')) for r,c in pairs),'p95_ms_all_cells':percentile([c['duration_ms'] for r,c in pairs if c.get('duration_ms') is not None],.95),
  'latency_observed_cells':sum(c.get('duration_ms') is not None for r,c in pairs),'admission_failures_before_model':sum(bool(c.get('admission_failed_before_model')) for r,c in pairs),
  'charged_micro_cny':sum(c['budget_after'][1]-c['budget_before'][1] for r,c in pairs if 'budget_after' in c),'new_held_micro_cny':sum(c['budget_after'][2]-c['budget_before'][2] for r,c in pairs if 'budget_after' in c),
  'input_tokens':sum((c.get('usage') or {}).get('input_tokens',0) for r,c in pairs),'output_tokens':sum((c.get('usage') or {}).get('output_tokens',0) for r,c in pairs)}

def confidence(pairs):
 groups=collections.defaultdict(list)
 for r,c in pairs:groups[r['family']].append((r,c))
 names=list(groups);rng=random.Random(20261127);values=collections.defaultdict(list)
 for _ in range(1000):
  sample=[x for name in rng.choices(names,k=len(names)) for x in groups[name]]
  m=metrics(sample)
  for k in ('coverage','mae','within_5_produced','criterion_error_f1'):
   if m[k] is not None:values[k].append(m[k])
 return {k:[percentile(v,.025),percentile(v,.975)] for k,v in values.items()}

def main(marker):
 batch=EVAL/marker;result=json.loads((batch/'result.json').read_bytes());assert result['success'],'Incomplete runs remain incomplete'
 rows={r['id']:r for r in json.loads((CORPUS/'manifest.json').read_bytes())['cases']};out={'marker':marker,'evaluation_scope':'same-author frozen gold, synthetic worksheets and licensed human ink; not independent school-wide validity','paths':{}}
 for path in 'ABCD':
  pairs=[(rows[c['id']],evaluated_cell(c)) for c in result['cells'] if c['path']==path]
  m=metrics(pairs);m['cluster_95_ci']=confidence(pairs)
  for grouping in ('format','difficulty'):
   m['by_'+grouping]={value:metrics([(r,c) for r,c in pairs if r[grouping]==value]) for value in sorted({r[grouping] for r,c in pairs})}
  transcripts=[]
  for r,c in pairs:
   if not r['readable']:continue
   if path in 'BD' and c['route']=='text':text=json.loads((EVAL/('dev' if r['id'].startswith('dev') else 'formal')/(r['id']+'-input.json')).read_bytes())['ocr_text']
   elif path=='A':text=r['transcription']
   else:
    try:text=json.loads(c.get('output','{}')).get('transcription','')
    except ValueError:text=''
    if not isinstance(text,str):text=''
   a,b=normalize(r['transcription']),normalize(text);transcripts.append((distance(a,b),len(a)))
  m['transcription_cer_normalized']=sum(x for x,n in transcripts)/sum(n for x,n in transcripts) if sum(n for x,n in transcripts) else None
  m['cer_note']='Whitespace/NFKC only; LaTeX versus natural math notation can inflate CER. Semantic symbol/evidence review is separate.'
  m['automatic_score_thresholds_pass']=bool(m['coverage'] is not None and m['coverage']>=.9 and m['mae'] is not None and m['mae']<=5 and m['within_5_produced']>=.9 and m['major_errors_over_20']==0 and m['manual_correct']==m['manual_expected'] and m['criterion_error_f1']>=.85 and m['p95_ms_all_cells']<=30000)
  m['default_approved']=False;m['pending']='evidence/feedback semantic review, stability, security and final gate'
  out['paths'][path]=m
 (batch/'metrics.json').write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding='utf8')
 print(json.dumps({p:{k:m[k] for k in ['coverage','mae','major_errors_over_20','manual_correct','manual_expected','p95_ms_all_cells','charged_micro_cny']} for p,m in out['paths'].items()}))
if __name__=='__main__':main(sys.argv[1])
