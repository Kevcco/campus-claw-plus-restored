"""VI/GQ public HTTPS acceptance on the owned disposable classroom only."""
import base64,hashlib,json,ssl,sys,time,urllib.error,urllib.request,uuid
from datetime import datetime,timedelta,timezone
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
WORK=ROOT/'output/vision-model/acceptance-v1'

def main():
 marker=sys.argv[1]
 assert marker.startswith('chain-v') and marker[7:].isdigit()
 with (WORK/(marker+'.once')).open('x') as f:f.write('Maximum three new grading submissions; no automatic paid replay.\n')
 site=json.loads((WORK/'site.json').read_bytes());users=json.loads((WORK/'accounts.json').read_bytes())
 assert site['project'].startswith('campus-visual-')
 tls=ssl.create_default_context(cafile=str(ROOT/'output/classroom-local/localhost.pem'))
 opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPSHandler(context=tls))
 tokens={};report={'marker':marker,'cases':[],'success':False}
 def save(): (WORK/(marker+'-result.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
 def api(path,role='teacher',body=None,method=None,want=200,key=None):
  headers={'Origin':site['origin'],'Content-Type':'application/json'}
  if role in tokens:headers['Authorization']='Bearer '+tokens[role]
  if key:headers['Idempotency-Key']=key
  req=urllib.request.Request(site['origin']+path,headers=headers,data=None if body is None else json.dumps(body).encode(),method=method)
  try:
   with opener.open(req,timeout=195) as response:status=response.status;value=json.load(response)
  except urllib.error.HTTPError as e:
   status=e.code
   try:value=json.load(e)
   except ValueError:value={}
  if status!=want:raise AssertionError(f'{role} {path}: HTTP {status}, expected {want}')
  return value
 try:
  for role,user in users.items():
   value=api('/api/v1/auth/login',role,{k:user[k] for k in ('username','password')});tokens[role]=value['access_token']
  for name,manual in [('printed-chinese.png',False),('blank.png',True),('same-page-mixed.pdf',False)]:
   case={'file':name,'expected_manual':manual};report['cases'].append(case);save()
   assignment=api('/api/v1/assignments',body={'title':marker+' '+name,'description':'把376厘米换算成米，写出除以100的过程。','deadline':(datetime.now(timezone.utc)+timedelta(hours=4)).isoformat(timespec='milliseconds').replace('+00:00','Z')},want=201)
   aid=case['assignment']=assignment['id'];path='/api/v1/assignments/'+aid
   api(path+'/rubric',body={'assignment_version':1,'criteria':[{'criterion_id':'1','max_score':10000,'description':'结果3.76米且除以100过程正确得10000；仅结果正确得5000；错误得0。'}]},want=201)
   settings=api(path+'/visual-grading');assert settings['mode']=='ocr' and settings['available']
   api(path+'/visual-grading','student',want=403)
   api(path+'/visual-grading','visitor',want=403)
   settings=api(path+'/visual-grading',body={'mode':'vision','expected_version':settings['version']},method='PUT');assert settings['mode']=='vision'
   api(path+'/visual-grading',body={'mode':'ocr','expected_version':0},method='PUT',want=409)
   data=(ROOT/'output/quality-planning-20261127'/name).read_bytes()
   file=api(path+'/files','student',{'name':name,'data':base64.b64encode(data).decode(),'assignment_version':1});case['file_id']=file['id'];save()
   original=api('/api/v1/assignment-files/'+file['id'],'student');assert base64.b64decode(original['data'])==data
   for role in ('peer','visitor'):api('/api/v1/assignment-files/'+file['id'],role,want=404)
   key='visual-'+uuid.uuid4().hex;body={'answer':'','file_ids':[file['id']],'assignment_version':1}
   case['submission_attempted']=True;save();started=time.monotonic()
   accepted=api(path+'/file-submissions','student',body,want=202,key=key)
   assert api(path+'/file-submissions','student',body,want=202,key=key)==accepted
   sid=case['submission']=accepted['submission_id'];tid=accepted['task_id'];save()
   while time.monotonic()-started<75:
    task=api('/api/v1/tasks/'+tid,'student')
    if task['status'] in ('succeeded','failed','cancelled'):break
    time.sleep(.5)
   case['task']=task['status'];case['duration_ms']=round((time.monotonic()-started)*1000);save()
   assert task['status']=='succeeded'
   visual=api('/api/v1/submissions/'+sid+'/visual-report')['report'];case['visual']=visual;save()
   assert visual is not None and visual['model']=='qwen3-vl-plus'
   assert (visual['status']=='manual_review')==manual
   for role in ('student','peer','visitor'):api('/api/v1/submissions/'+sid+'/visual-report',role,want=403)
   gradepath='/api/v1/submissions/'+sid+'/grade'
   grade=api(gradepath);assert bool(grade.get('suggestion'))!=manual
   api(gradepath,'student',want=404)
   score=0 if manual else 10000
   review=api(gradepath,body={'expected_version':grade['version'],'items':[{'criterion_id':'1','score':score}],'reason':'视觉联验：已对照原卷；空白交人工，其余换算正确。'},method='PUT')
   publication=api(gradepath+'/publish',body={'expected_version':review['version']})
   student=api(gradepath,'student');assert student['published']==publication
   api(gradepath,'peer',want=404)
   case['published_student_readback']=True;save();print(name+' verified',flush=True)
  report['success']=True
 finally:save()
 print(json.dumps({'success':report['success'],'cases':len(report['cases'])}))

if __name__=='__main__':main()
