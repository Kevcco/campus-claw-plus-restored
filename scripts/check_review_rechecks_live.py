"""RR: owned live model + student browser, durable sends and exact ledger holds."""
import hashlib,json,os,re,sqlite3,subprocess,sys,time,uuid
from datetime import datetime,timedelta,timezone
from pathlib import Path
import yaml
from playwright.sync_api import sync_playwright,expect
import visual_acceptance_client as protocol
from check_teaching_workflow_live import LEDGER
from check_p1_restore import PREFIX
from ai_reliability_live import guard
from local_classroom_rehearsal import firefox_executable
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output/ai-reliability-20261202/continuation-v1/rechecks-live-v1'
protocol.WORK=ROOT/'output/ai-reliability-20261202/classroom'

def main():
 assert sys.argv[1:]==['--run-once'];OUT.mkdir(exist_ok=True)
 c=protocol.Client();project=c.site['project'];assert project=='campus-visual-1d666a2a02'
 target=OUT/'result.json'
 report=json.loads(target.read_bytes()) if target.exists() else dict(success=False,before=c.budget(),cap_units=1800000,stages={},layouts=[],errors=[])
 profile=json.loads((ROOT/'output/identity-wiring/campus-wiring-2be121a1d299/profile.json').read_bytes())
 def save():target.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
 def sql(query):
  r=subprocess.run(['docker','exec','-i',project+'-mysql-1','sh','-c',PREFIX+'mysql --defaults-extra-file="$f" --batch --skip-column-names idf_test_0'],input=query.encode(),capture_output=True,check=True);return r.stdout.decode()
 def attempts():return [json.loads(x) for x in sql("SELECT JSON_OBJECT('id',attempt_id,'owner',user_id,'purpose',purpose,'version',config_version,'operation',operation,'state',state,'input',input_tokens,'output',output_tokens,'provider',provider_usage) FROM personal_model_attempts ORDER BY created_at,attempt_id;").splitlines()]
 def wallet(action,ident,**kw):
  r=subprocess.run(['docker','exec','-i',project+'-model-gateway-1','python','-c',LEDGER],input=json.dumps(dict(action=action,id=ident,**kw)).encode(),capture_output=True,check=True);return json.loads(r.stdout)
 def paid(label,owner,fn):
  if label in report['stages']:
   prior=report['stages'][label];assert prior['success'] and prior['ledger_state']=='settled','Old incomplete send is never replayed';return prior['result']
  ceiling=450000;guard(report['before'],c.budget(),ceiling,report['cap_units'])
  ident=uuid.uuid4().hex
  with (OUT/(label+'.once')).open('x') as f:f.write(ident);f.flush();os.fsync(f.fileno())
  old={x['id'] for x in attempts()};record=dict(ledger_id=ident,ceiling=ceiling,success=False);report['stages'][label]=record;save();wallet('reserve',ident,ceiling=ceiling);wallet('send',ident)
  try:
   value=fn();record.update(success=True,result=value);return value
  finally:
   rows=[x for x in attempts() if x['id'] not in old];record['attempts']=rows
   if len(rows)==1 and rows[0]['state']=='completed' and rows[0]['owner']==owner and rows[0]['purpose']=='chat' and rows[0]['input'] is not None and rows[0]['output'] is not None and 'prompt_cache_hit_tokens' in (rows[0]['provider'] or {}):
    row=rows[0];hit=row['provider']['prompt_cache_hit_tokens'];cost=((row['input']-hit)*profile['input_units_per_million']+hit*profile['cache_hit_units_per_million']+row['output']*profile['output_units_per_million']+999999)//1000000
    wallet('settle',ident,actual=cost);record.update(ledger_state='settled',cost_micro_cny=cost)
   else:wallet('unknown',ident);record['ledger_state']='unknown'
   record['budget_after']=c.budget();save()
 save()
 try:
  if 'assignment' not in report:
   a=c.api('/api/v1/assignments','teacher',dict(title='复测验收：约分与原式条件',description='化简 (x²−4)/(x−2)，说明原式有意义的条件。',deadline=(datetime.now(timezone.utc)+timedelta(days=2)).isoformat(timespec='milliseconds').replace('+00:00','Z')),want=201)
   report['assignment']=a['id'];save()
   c.api('/api/v1/assignments/'+a['id']+'/rubric','teacher',dict(assignment_version=1,criteria=[dict(criterion_id='1',max_score=10000,description='结果x+2且保留x≠2得100分；只写结果给50分，错误给0分。')]),want=201)
  def submit():
   accepted=c.api('/api/v1/assignments/'+report['assignment']+'/submissions','student',dict(answer='x+2，x可以取任何实数。',assignment_version=1),want=202,key='rr-live-'+uuid.uuid4().hex)
   report['submission']=accepted['submission_id'];save();start=time.monotonic()
   while time.monotonic()-start<65:
    task=c.api('/api/v1/tasks/'+accepted['task_id'])
    if task['status'] in ('succeeded','failed','cancelled'):return dict(accepted=accepted,task=task['status'])
    time.sleep(.4)
   raise AssertionError('Submission task did not reach terminal state')
  paid('original-submit',1,submit)
  sid=report['submission'];gradepath='/api/v1/submissions/'+sid+'/grade'
  if 'publication' not in report:
   g=c.api(gradepath,'teacher');v=c.api(gradepath,'teacher',dict(expected_version=g['version'],items=[dict(criterion_id='1',score=5000)],reason='结果正确，但原式分母不能为0，必须保留x≠2。'),method='PUT')
   report['publication']=c.api(gradepath+'/publish','teacher',dict(expected_version=v['version']));save()
  publication=report['publication']['review']['version'];base='/api/v1/learning-workspace/rechecks/from/'+sid+'/'+str(publication)+'/1'
  if 'student-config' not in report:
   env=yaml.safe_load((protocol.WORK/'compose.yaml').read_bytes())['services']['model-gateway']['environment']
   v=next(x for x in c.api('/api/v1/learning-workspace/models') if x['purpose']=='chat');assert v['version']==0
   v=c.api('/api/v1/learning-workspace/models','student',dict(purpose='chat',version=0,endpoint='https://api.deepseek.com',model=profile['model'],api_key=env['GENERATION_API_KEY']),method='PUT');report['student-config']=v;save()
  tested=paid('student-connection',2,lambda:c.api('/api/v1/learning-workspace/models/chat/test','student',dict(version=report['student-config']['version'],request_id=uuid.uuid4().hex)))
  assert tested['test_state']=='ready'
  if 'enabled-version' not in report:
   v=c.api('/api/v1/learning-workspace/models/chat/enable','student',dict(version=tested['version']));assert v['enabled'];report['enabled-version']=v['version'];save()
  with sync_playwright() as pw:
   binary=firefox_executable(pw);profile_dir=OUT/'output/local-system/student'
   if not profile_dir.exists():subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile_dir),str(ROOT/'output/classroom-local/localhost.pem')],cwd=OUT,capture_output=True,check=True)
   if (profile_dir/'content-prefs.sqlite').exists():
    with sqlite3.connect(profile_dir/'content-prefs.sqlite') as db:db.execute("UPDATE prefs SET value=1 WHERE settingID IN (SELECT id FROM settings WHERE name='browser.content.full-zoom')")
   with pw.firefox.launch_persistent_context(str(profile_dir),executable_path=str(binary),headless=True,viewport=dict(width=1440,height=1000),ignore_https_errors=False,firefox_user_prefs={'network.proxy.type':0}) as browser:
    page=browser.pages[0];page.on('pageerror',lambda e:report['errors'].append(str(e)));page.goto(c.site['origin']+'/login');page.locator('#username,.desk-rail').first.wait_for()
    if not page.locator('.desk-rail').count():
     page.get_by_label('用户名').fill(c.users['student']['username']);page.locator('#password').fill(c.users['student']['password']);page.locator('#password').press('Enter');expect(page.locator('.desk-rail')).to_be_visible()
    url=c.site['origin']+'/app/review?submission='+sid+'&publication='+str(publication)+'&criterion=1';page.goto(url)
    panel=page.get_by_role('region',name='同类题复测');expect(panel).to_be_visible()
    def generate():
     with page.expect_response(lambda r:r.url.endswith(base),timeout=65000) as response:panel.get_by_role('button',name='生成一道新题',exact=True).click()
     r=response.value;assert r.status==200;v=r.json();assert v['state']=='ready' and 'reference' not in v and 'rule' not in v;return v
    v=paid('new-question',2,generate);report['recheck_id']=v['id'];save();page.reload();expect(panel.get_by_text(v['question'],exact=True)).to_be_visible()
    if 'assess-answer' not in report['stages']:expect(panel.locator('details')).to_have_count(0)
    path='/api/v1/learning-workspace/rechecks/'+v['id']
    for actor in ('peer','visitor'):c.api(path,actor,want=404)
    c.api(path,'teacher',want=403)
    def layout(label):
     for width in (360,1440,1920):
      page.set_viewport_size(dict(width=width,height=1000));assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=str(OUT/(label+'-'+str(width)+'.png')),full_page=True);report['layouts'].append([label,width])
     page.set_viewport_size(dict(width=1440,height=1000));save()
    if 'assess-answer' not in report['stages']:layout('question-hidden-reference')
    # A deliberately incomplete real response must not be marked mastered.
    answer='我不知道怎么保留原式条件；我认为约分后原来分母为零的值也可以取。'
    def assess():
     panel.get_by_label('你的答案与思路').fill(answer)
     with page.expect_response(lambda r:r.url.endswith(path+'/submit'),timeout=65000) as response:panel.get_by_role('button',name='提交并评阅',exact=True).click()
     r=response.value;assert r.status==200;return r.json()
    result=paid('assess-answer',2,assess);assert result['state']=='reviewed' and result['answer']==answer and result['result'] in ('needs_practice','uncertain');assert result['reference'] and result['rule'];assert not result['evidence'] or result['evidence'] in answer
    page.reload();expect(panel.locator('p.recheck-text').filter(has_text=answer)).to_be_visible();expect(panel.get_by_label('你的答案与思路')).to_have_count(0);panel.get_by_text('查看参考答案与评阅规则',exact=True).click();layout('saved-result')
    before=c.budget();panel.get_by_role('button',name='读取本题结果',exact=True).click();page.reload();assert c.budget()==before
    assert c.api(gradepath)['published']==report['publication'];report['original_grade_unchanged']=True
    report['student_model_owner_verified']=all(s['attempts'][0]['owner']==2 and s['attempts'][0]['version']==report['enabled-version'] for label,s in report['stages'].items() if label in ('new-question','assess-answer'))
   with sqlite3.connect(profile_dir/'content-prefs.sqlite') as db:
    for table,name in [('settings','browser.content.full-zoom'),('groups','localhost')]:
     if not db.execute('SELECT id FROM '+table+' WHERE name=?',(name,)).fetchone():db.execute('INSERT INTO '+table+'(name) VALUES (?)',(name,))
    setting=db.execute('SELECT id FROM settings WHERE name=?',('browser.content.full-zoom',)).fetchone()[0];group=db.execute('SELECT id FROM groups WHERE name=?',('localhost',)).fetchone()[0];db.execute('DELETE FROM prefs WHERE groupID=? AND settingID=?',(group,setting));db.execute('INSERT INTO prefs(groupID,settingID,value) VALUES (?,?,2)',(group,setting))
   with pw.firefox.launch_persistent_context(str(profile_dir),executable_path=str(binary),headless=True,viewport=dict(width=1440,height=1000),ignore_https_errors=False,firefox_user_prefs={'network.proxy.type':0}) as browser:
    page=browser.pages[0];page.goto(c.site['origin']+'/login');page.locator('#username,.desk-rail').first.wait_for()
    if not page.locator('.desk-rail').count():
     page.get_by_label('用户名').fill(c.users['student']['username']);page.locator('#password').fill(c.users['student']['password']);page.locator('#password').press('Enter');expect(page.locator('.desk-rail')).to_be_visible()
    page.goto(url);page.wait_for_function('innerWidth===720');expect(page.get_by_role('region',name='同类题复测')).to_be_visible();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=str(OUT/'result-native200.png'),full_page=True);report['layouts'].append(['native200',720])
  assert not report['errors'];report.update(success=True,after=c.budget());save()
 finally:save()
 print(json.dumps(dict(success=report['success'],stages=len(report['stages']),after=c.budget())))
if __name__=='__main__':main()
