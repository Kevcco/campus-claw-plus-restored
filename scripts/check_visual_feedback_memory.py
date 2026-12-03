"""GQ-03: published correction/forget and peer isolation; no model requests."""
import json,ssl,urllib.request
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];WORK=ROOT/'output/vision-model/acceptance-v1'
def main():
 site=json.loads((WORK/'site.json').read_bytes());users=json.loads((WORK/'accounts.json').read_bytes())
 cases=json.loads((WORK/'chain-v1-result.json').read_bytes())['cases'];blank=cases[1]
 assert site['project'].startswith('campus-visual-') and blank['file']=='blank.png'
 opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPSHandler(context=ssl.create_default_context(cafile=str(ROOT/'output/classroom-local/localhost.pem'))))
 tokens={}
 def api(path,role='student',body=None,method=None):
  headers={'Origin':site['origin'],'Content-Type':'application/json'}
  if role in tokens:headers['Authorization']='Bearer '+tokens[role]
  with opener.open(urllib.request.Request(site['origin']+path,headers=headers,method=method,data=None if body is None else json.dumps(body).encode()),timeout=15) as r:return json.load(r)
 for role in ('teacher','student','peer','visitor'):
  tokens[role]=api('/api/v1/auth/login',role,{k:users[role][k] for k in ('username','password')})['access_token']
 notes='/api/v1/learning-workspace/notes';path='/api/v1/submissions/'+blank['submission']+'/grade'
 before=api(notes);assert len(before)==1
 for role in ('peer','visitor'):assert api(notes,role)==[]
 grade=api(path,'teacher');old=grade['published'];topic=before[0]['topic']
 review=api(path,'teacher',{'expected_version':grade['version'],'items':[{'criterion_id':'1','score':10000}],'reason':'隔离验收：撤回先前错因，验证记忆同步。'},'PUT')
 corrected=api(path+'/publish','teacher',{'expected_version':review['version']})
 assert corrected['review']['version']>old['review']['version'] and api(notes)==[]
 grade=api(path,'teacher')
 review=api(path,'teacher',{'expected_version':grade['version'],'items':[{'criterion_id':'1','score':0}],'reason':'隔离验收：确认待复习知识点，验证删除记忆。'},'PUT')
 api(path+'/publish','teacher',{'expected_version':review['version']});assert len(api(notes))==1
 api(notes+'/forget','student',{'value':topic});assert api(notes)==[]
 # Changing the assignment rubric must not rewrite the accepted submission.
 assignment='/api/v1/assignments/'+cases[0]['assignment']
 oldgrade=api('/api/v1/submissions/'+cases[0]['submission']+'/grade','teacher')
 rubric=api(assignment+'/rubric','teacher')
 api(assignment+'/rubric','teacher',{'assignment_version':1,'expected_rubric_version':rubric['rubric_version'],'criteria':[{'criterion_id':'1','max_score':10000,'description':'新标准，只适用于后续提交'}]},'PUT')
 assert api('/api/v1/submissions/'+cases[0]['submission']+'/grade','teacher')==oldgrade
 report={'success':True,'paid_calls':0,'published_correction_removed_note':True,'peer_and_cross_class_notes_empty':True,'forget_hidden':True,'accepted_rubric_and_grade_unchanged':True}
 (WORK/'feedback-memory-result.json').write_text(json.dumps(report),encoding='utf8');print(json.dumps(report))
if __name__=='__main__':main()
