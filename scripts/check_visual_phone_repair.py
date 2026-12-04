"""VI-01/GQ-02: explicit once-only phone-image regression on owned classroom.

User originals and responses remain private. Four sends maximum; no paid retry.
Usage: python scripts/check_visual_phone_repair.py <private-work> <private-image>
"""
import base64,json,sys,time,uuid
from datetime import datetime,timedelta,timezone
from pathlib import Path
from PIL import Image
import visual_acceptance_client as client_module

def main():
 work=Path(sys.argv[1]).resolve();source=Path(sys.argv[2]).resolve()
 assert work.is_relative_to(client_module.ROOT/'output/vision-model')
 client_module.WORK=work;c=client_module.Client()
 out=work/'phone-live-v1';resume='--resume-unsent' in sys.argv[3:]
 if resume:
  report=json.loads((out/'result.json').read_bytes());assert not report['success']
  assert all(x.get('published_student_readback') or not x.get('send_started') for x in report['cases'])
  with (out/'before-unsent-resume.json').open('x',encoding='utf8') as f:json.dump(report,f,ensure_ascii=False,indent=2)
  before=report['budget_before']
 else:
  out.mkdir(exist_ok=False);before=c.budget()
  report={'success':False,'budget_before':before,'cases':[]}
  (out/'paid.once').write_text('At most four sends; no automatic paid retries; preserve failures and held fees.\n')
 current=c.budget();assert current[0]-current[1]-current[2]>=4*50480 and not current[3]
 im=Image.open(source);im.load();im.convert('RGB').save(out/'phone.png');im.convert('RGB').save(out/'phone.pdf')
 cases=[('phone.jpg',source,False),('phone.png',out/'phone.png',False),('phone.pdf',out/'phone.pdf',False),('blank.png',client_module.ROOT/'output/quality-planning-20261127/blank.png',True)]
 def save():(out/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
 try:
  for name,path,manual in cases:
   case=next((x for x in report['cases'] if x['name']==name),None)
   if case and case.get('published_student_readback'):continue
   if case is None:case={'name':name};report['cases'].append(case);save()
   assert not case.get('send_started'),'Never replay a potentially paid attempt'
   if 'assignment' not in case:
    a=c.api('/api/v1/assignments','teacher',{'title':'手机图片兼容复验 '+name,'description':'把376厘米换算成米，写出除以100的过程。','deadline':(datetime.now(timezone.utc)+timedelta(hours=8)).isoformat(timespec='milliseconds').replace('+00:00','Z')},want=201)
    case['assignment']=a['id'];save()
    c.api('/api/v1/assignments/'+a['id']+'/rubric','teacher',{'assignment_version':1,'criteria':[{'criterion_id':'1','max_score':10000,'description':'结果3.76米且除以100过程正确得10000；仅结果正确得5000；错误得0。'}]},want=201)
   aid=case['assignment'];ap='/api/v1/assignments/'+aid
   settings=c.api(ap+'/visual-grading','teacher')
   c.api(ap+'/visual-grading','student',want=403);c.api(ap+'/visual-grading','visitor',want=403)
   c.api(ap+'/visual-grading','teacher',{'mode':'vision','expected_version':settings['version']},method='PUT')
   data=path.read_bytes();f=c.api(ap+'/files','student',{'name':name,'data':base64.b64encode(data).decode(),'assignment_version':1})
   case['file_id']=f['id'];case['ocr_text']=f['text'];save()
   assert base64.b64decode(c.api('/api/v1/assignment-files/'+f['id'],'student')['data'])==data
   for role in ('peer','visitor'):c.api('/api/v1/assignment-files/'+f['id'],role,want=404)
   body={'answer':'','file_ids':[f['id']],'assignment_version':1};key='phone-'+uuid.uuid4().hex
   case['send_started']=True;save();start=time.monotonic()
   accepted=c.api(ap+'/file-submissions','student',body,want=202,key=key)
   case['accepted']=accepted;save()
   assert c.api(ap+'/file-submissions','student',body,want=202,key=key)==accepted
   while time.monotonic()-start<75:
    task=c.api('/api/v1/tasks/'+accepted['task_id'])
    if task['status'] in ('succeeded','failed','cancelled'):break
    time.sleep(.5)
   case.update(task=task['status'],seconds=round(time.monotonic()-start,3));save()
   assert task['status']=='succeeded'
   sp='/api/v1/submissions/'+accepted['submission_id'];v=c.api(sp+'/visual-report','teacher')['report'];case['visual']=v;save()
   assert v and len(v['pages'])==1 and v['usage'] and v['usage']['input_tokens']>0
   assert (v['status']=='manual_review')==manual
   for role in ('student','peer','visitor'):c.api(sp+'/visual-report',role,want=403)
   grade=c.api(sp+'/grade','teacher');case['suggestion']=grade.get('suggestion');save()
   assert bool(grade.get('suggestion'))!=manual
   if not manual:
    assert grade['suggestion']['total_score']==10000
    assert '3.76' in v['transcription'] and '376' in v['transcription']
   c.api(sp+'/grade','student',want=404)
   reason='复验已对照原件：空白答卷需补充作答。' if manual else '复验已对照原件：376÷100=3.76，单位换算及过程正确。'
   draft=c.api(sp+'/grade','teacher',{'expected_version':grade['version'],'items':[{'criterion_id':'1','score':0 if manual else 10000}],'reason':reason},method='PUT')
   published=c.api(sp+'/grade/publish','teacher',{'expected_version':draft['version']})
   assert c.api(sp+'/grade','student')['published']==published
   c.api(sp+'/grade','peer',want=404);case['published_student_readback']=True;save()
   print(name+' complete',flush=True)
  report['budget_after']=c.budget();assert report['budget_after'][2]==before[2]
  assert report['budget_after'][1]-before[1]<=4*50480
  report['success']=True
 finally:save()
 print(json.dumps({'success':report['success'],'cases':len(report['cases']),'budget_after':report.get('budget_after')}))

if __name__=='__main__':main()
