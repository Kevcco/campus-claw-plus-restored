"""Two new marked real cases; retain the earlier two-tool false-positive result."""
import json,time,uuid,sys,re
import visual_acceptance_client as p
p.WORK=p.ROOT/'output/vision-model/p1-20261129'

def main():
 c=p.Client();marker=sys.argv[1] if len(sys.argv)>1 else 'assistant-refinement-v1';assert re.fullmatch(r'assistant-refinement-v[1-9][0-9]*',marker);out=p.WORK/marker;out.mkdir(exist_ok=False)
 profile=c.api('/api/v1/learning-workspace/profile');profile['visual_mode']='ocr';c.api('/api/v1/learning-workspace/profile',body=profile,method='PUT')
 cases=[('tools','请实际使用两个工具：先把300厘米换成米，再核对3*100=300。告诉我两次工具各自返回了什么，不要省略工具调用。'),('memory','我总把负数乘法的符号弄错，比如(-2)*(-3)=-6，我不会这个知识点。请记住这个薄弱点，帮助我理解，并如实告诉我有没有保存成功。')]
 before=c.budget();report={'success':False,'budget_before':before,'max_model_calls':14,'max_tool_calls':12,'no_retry':True,'cases':[]}
 def save():(out/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
 (out/'freeze.json').write_text(json.dumps(cases,ensure_ascii=False),encoding='utf8');save()
 for name,question in cases:
  b=c.budget();assert not b[3] and b[1]+b[2]-sum(before[1:3])+1_512_000<=4_000_000
  conv=c.api('/api/v1/conversations',method='POST',want=201)['conversation_id'];path='/api/v1/learning-workspace/'+conv
  row={'name':name,'conversation':conv,'budget_before':b};report['cases'].append(row);save()
  (out/(name+'.once')).write_text('One message only.');started=time.monotonic()
  try:
   stream=c.api('/api/v1/conversations/'+conv+'/messages',body={'client_message_id':'p1-refinement-'+uuid.uuid4().hex,'content':question,'personal':True},raw=True).decode()
   (out/(name+'.txt')).write_text(stream,encoding='utf8');turn=c.api(path+'/history')['turns'][0];steps=c.api(path+'/'+turn['id']+'/steps');row.update(turn=turn,steps=steps,completed=turn['status']=='completed' and 'event: done' in stream)
   if name=='tools':row['passed']=row['completed'] and len({s['name'] for s in steps if s['kind']=='tool' and s['state']=='completed'})>=2 and not any(s['kind']=='tool' and s['state']=='failed' for s in steps)
   else:
    notes=c.api('/api/v1/learning-workspace/notes');row['notes']=notes;row['passed']=row['completed'] and any('对话 · '+conv in n['source'] for n in notes) and any(w in turn['answer'] for w in ('已保存','记住了','已记下','已记录'))
  except Exception as e:row.update(passed=False,error=type(e).__name__)
  row.update(seconds=round(time.monotonic()-started,3),budget_after=c.budget());save();print(name,row['passed'],flush=True)
 report.update(success=all(x['passed'] for x in report['cases']),budget_after=c.budget());save();assert report['success'],'Failure retained without replay'
if __name__=='__main__':main()
