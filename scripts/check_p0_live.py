"""Two marked real grading submissions in the disposable P0 classroom; no replay."""
import json,time,uuid
from datetime import datetime,timedelta,timezone
import visual_acceptance_client as client
client.WORK=client.ROOT/'output/vision-model/p0-20261128'
WORK=client.WORK

def main():
 c=client.Client();out=WORK/'live-v1';out.mkdir(exist_ok=False)
 before=c.budget();assert before[0]-before[1]-before[2]>250000 and not before[3]
 (out/'freeze.json').write_text(json.dumps({'budget_before':before,'maximum_calls':3,'grading_calls':2,'browser_skill_trial_calls':1,'batch_allowance_micro_cny':250000,'no_automatic_retry':True}))
 deadline=(datetime.now(timezone.utc)+timedelta(days=2)).isoformat(timespec='milliseconds').replace('+00:00','Z')
 assignment=c.api('/api/v1/assignments','teacher',{'title':'长度换算 · P0 体验验收','description':'把 376 厘米换算成米，并说明过程。','deadline':deadline},want=201)
 aid=assignment['id'];path='/api/v1/assignments/'+aid
 c.api(path+'/rubric','teacher',{'assignment_version':1,'criteria':[{'criterion_id':'1','description':'正确计算为 3.76 米，清楚说明除以 100 的依据。','max_score':10000}]},want=201)
 result={'success':False,'assignment':aid,'cases':[],'budget_before':before}
 (out/'result.json').write_text(json.dumps(result))
 for role,answer in [('student','1 米 = 100 厘米，376 ÷ 100 = 3.76 米。'),('peer','376 厘米 = 37.6 米，因为除以 10。')]:
  (out/(role+'.once')).write_text('One explicit real grading send. Never remove/replay.\n')
  receipt=c.api(path+'/submissions',role,{'assignment_version':1,'answer':answer},want=202,key='p0-'+uuid.uuid4().hex)
  case={'role':role,**receipt};result['cases'].append(case);(out/'result.json').write_text(json.dumps(result))
  started=time.monotonic()
  while time.monotonic()-started<65:
   task=c.api('/api/v1/tasks/'+receipt['task_id'],role)
   if task['status'] in ('succeeded','failed','cancelled'):break
   time.sleep(.5)
  case['task_status']=task['status'];case['seconds']=round(time.monotonic()-started,3)
  assert task['status']=='succeeded','Marked grading failed; do not automatically replay'
  grade=c.api('/api/v1/submissions/'+receipt['submission_id']+'/grade','teacher')
  assert grade.get('suggestion') and not grade.get('published')
  case['score']=grade['suggestion']['total_score'];case['maximum']=grade['suggestion']['max_total']
  (out/(role+'-grade.json')).write_text(json.dumps(grade,ensure_ascii=False))
  c.api('/api/v1/submissions/'+receipt['submission_id']+'/grade',role,want=404)
  c.api('/api/v1/submissions/'+receipt['submission_id']+'/grade/publish',role,{'expected_version':2},want=403)
  print(role+' model suggestion persisted; private until teacher publication',flush=True)
 result.update(success=True,budget_after=c.budget())
 assert result['budget_after'][2]==before[2] and result['budget_after'][1]-before[1]<250000
 (out/'result.json').write_text(json.dumps(result,indent=2))
 print(json.dumps({'success':True,'real_grading_calls':2,'seconds':[x['seconds'] for x in result['cases']]}))

if __name__=='__main__':main()
