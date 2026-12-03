"""TW: one new personal-model cohort and real teacher/student browser journey.

Every paid send has a durable marker and a shared-ledger reservation. Re-running
reads completed stages; it never replays a stage whose outcome is uncertain.
"""
import hashlib,json,os,re,sqlite3,subprocess,sys,time,uuid
from datetime import datetime,timedelta,timezone
from pathlib import Path
import yaml
from playwright.sync_api import sync_playwright,expect
import visual_acceptance_client as protocol
from local_classroom_rehearsal import firefox_executable
from check_p1_restore import PREFIX
from ai_reliability_live import guard

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output/ai-reliability-20261202/continuation-v1/teaching-live-v1'
protocol.WORK=ROOT/'output/ai-reliability-20261202/classroom'
BASE='/api/v1/learning-workspace/teaching/'
LEDGER="""import os,sys,json
sys.path.insert(0,'/app');from runtime_wallet import RuntimeLedger
x=json.load(sys.stdin);l=RuntimeLedger('/run/model-budget/binding.json','/ledger/shared.sqlite',os.environ['MODEL_BUDGET_EXPECTED_IDENTITY'])
if x['action']=='reserve':l.reserve(x['id'],'chat',x['ceiling'])
elif x['action']=='send':l.begin_send(x['id'])
elif x['action']=='settle':l.settle(x['id'],x['actual'])
elif x['action']=='unknown':l.unknown(x['id'])
print(json.dumps(l.state()))
"""

def main():
 assert sys.argv[1:]==['--run-once'];OUT.mkdir(exist_ok=True)
 c=protocol.Client();project=c.site['project'];assert project=='campus-visual-1d666a2a02'
 file=OUT/'result.json';report=json.loads(file.read_bytes()) if file.exists() else dict(success=False,scope='Owned teacher workflow personal-chat cohort; separate from unchanged AR development cap',before=c.budget(),cap_units=900000,stages={},layouts=[],errors=[])
 profile=json.loads((ROOT/'output/identity-wiring/campus-wiring-2be121a1d299/profile.json').read_bytes())
 def save():file.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
 def sql(query):
  r=subprocess.run(['docker','exec','-i',project+'-mysql-1','sh','-c',PREFIX+'mysql --defaults-extra-file="$f" --batch --skip-column-names idf_test_0'],input=query.encode(),capture_output=True,check=True);return r.stdout.decode()
 def attempts():return [json.loads(x) for x in sql("SELECT JSON_OBJECT('id',attempt_id,'owner',user_id,'purpose',purpose,'version',config_version,'operation',operation,'state',state,'input',input_tokens,'output',output_tokens,'provider',provider_usage) FROM personal_model_attempts ORDER BY created_at,attempt_id;").splitlines()]
 def wallet(action,ident,**kw):
  r=subprocess.run(['docker','exec','-i',project+'-model-gateway-1','python','-c',LEDGER],input=json.dumps(dict(action=action,id=ident,**kw)).encode(),capture_output=True,check=True);return json.loads(r.stdout)
 def paid(label,fn):
  assert label not in report['stages'],'Completed stages must be read, not replayed'
  ceiling=(131072*profile['input_units_per_million']+4096*profile['output_units_per_million']+999999)//1000000
  if label=='personal-teaching-generation-v2':
   # The first functional cohort is closed with both unknown holds intact.
   # One distinct short exercise verifies the repaired proxy candidate within
   # the existing global 20 CNY authorization; no old request is sent again.
   cohort=report['proxy_candidate_verification']
   guard(cohort['before'],c.budget(),ceiling,cohort['cap_units'])
  else:guard(report['before'],c.budget(),ceiling,report['cap_units'])
  ident=uuid.uuid4().hex
  with (OUT/(label+'.once')).open('x') as f:f.write(ident);f.flush();os.fsync(f.fileno())
  old={x['id'] for x in attempts()};record=dict(ledger_id=ident,success=False);report['stages'][label]=record;save()
  record['ceiling']=ceiling;save();wallet('reserve',ident,ceiling=ceiling);wallet('send',ident)
  try:
   result=fn();record['success']=True;record['result']=result;return result
  finally:
   rows=[x for x in attempts() if x['id'] not in old];record['attempts']=rows
   if len(rows)==1 and rows[0]['state']=='completed' and rows[0]['owner']==1 and rows[0]['purpose']=='chat' and rows[0]['input'] is not None and rows[0]['output'] is not None and 'prompt_cache_hit_tokens' in (rows[0]['provider'] or {}):
    row=rows[0];hit=row['provider']['prompt_cache_hit_tokens'];cost=((row['input']-hit)*profile['input_units_per_million']+hit*profile['cache_hit_units_per_million']+row['output']*profile['output_units_per_million']+999999)//1000000
    wallet('settle',ident,actual=cost);record.update(ledger_state='settled',cost_micro_cny=cost)
   else:wallet('unknown',ident);record['ledger_state']='unknown'
   record['budget_after']=c.budget();save()
 save()
 try:
  if 'personal-model-test' not in report['stages']:
   env=yaml.safe_load((protocol.WORK/'compose.yaml').read_bytes())['services']['model-gateway']['environment']
   current=next(x for x in c.api('/api/v1/learning-workspace/models','teacher') if x['purpose']=='chat');assert current['version']==0
   model=c.api('/api/v1/learning-workspace/models','teacher',dict(purpose='chat',version=0,endpoint='https://api.deepseek.com',model=profile['model'],api_key=env['GENERATION_API_KEY']),method='PUT')
   result=paid('personal-model-test',lambda:c.api('/api/v1/learning-workspace/models/chat/test','teacher',dict(version=model['version'],request_id=uuid.uuid4().hex)))
   assert result['test_state']=='ready'
   model=c.api('/api/v1/learning-workspace/models/chat/enable','teacher',dict(version=result['version']));assert model['enabled'];report['personal_config_version']=model['version'];save()
  first=report['stages']['personal-model-test']
  if first['result']['test_state']!='ready':
   # A new candidate after unpaid transport diagnosis, not replay of the old
   # attempt. The original conservative unknown remains held in the ledger.
   check=json.loads((OUT.parent/'personal-dns-v2.json').read_bytes());assert check['dns_tls_ok'] and check['source_sha256']==hashlib.sha256((ROOT/'model-service/personal_models.py').read_bytes()).hexdigest()
   if 'personal-model-test-v2' not in report['stages']:
    current=next(x for x in c.api('/api/v1/learning-workspace/models','teacher') if x['purpose']=='chat');assert not current['enabled'] and current['test_state']=='unavailable'
    result=paid('personal-model-test-v2',lambda:c.api('/api/v1/learning-workspace/models/chat/test','teacher',dict(version=current['version'],request_id=uuid.uuid4().hex)))
    assert result['test_state']=='ready'
    model=c.api('/api/v1/learning-workspace/models/chat/enable','teacher',dict(version=result['version']));assert model['enabled'];report['personal_config_version']=model['version'];save()
   first=report['stages']['personal-model-test-v2']
  assert first['success'] and first['ledger_state']=='settled' and first['result']['test_state']=='ready'
  generation_label='personal-teaching-generation'
  old_generation=report['stages'].get(generation_label)
  if old_generation and old_generation['ledger_state']=='unknown':
   generation_label='personal-teaching-generation-v2'
   if 'proxy_candidate_verification' not in report:
    report['proxy_candidate_verification']=dict(before=c.budget(),cap_units=442368,maximum_calls=1,proxy_sha256=hashlib.sha256((ROOT/'deploy/identity/learning-nginx.conf.template').read_bytes()).hexdigest(),prior_draft=report['draft_id']);save()
   check=report['proxy_candidate_verification'];assert check['proxy_sha256']==hashlib.sha256((ROOT/'deploy/identity/learning-nginx.conf.template').read_bytes()).hexdigest()
   if 'draft_id' not in check:
    sources=[x for x in c.api(BASE+'sources','teacher') if x['id'] in ('13','16')]
    d=c.api(BASE+'drafts','teacher',dict(request_id=uuid.uuid4().hex,kind='exercises',goal='用一句话指出约分时保留原式条件；只出一道判断题及评分标准，正文不超过150字。纸边错误仅供辨析。',sources=[{k:x[k] for k in ('kind','id','version')} for x in sources]));check['draft_id']=d['id'];save()
   report['draft_id']=check['draft_id'];save()
  with sync_playwright() as pw:
   binary=firefox_executable(pw)
   def launch(role):
    profile=OUT/'output/local-system'/role
    if not profile.exists():subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile),str(ROOT/'output/classroom-local/localhost.pem')],cwd=OUT,capture_output=True,check=True)
    return pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,viewport=dict(width=1440,height=1000),ignore_https_errors=False,firefox_user_prefs={'network.proxy.type':0})
   def login(page,role):
    page.goto(c.site['origin']+'/login');page.locator('#username,.desk-rail').first.wait_for()
    if page.locator('.desk-rail').count():return
    page.get_by_label('用户名').fill(c.users[role]['username']);page.locator('#password').fill(c.users[role]['password']);page.get_by_label('在此设备保持登录').check();page.get_by_role('button',name='登录',exact=True).click();expect(page.locator('.desk-rail')).to_be_visible()
   def layouts(page,label):
    for width in (360,1440,1920):
     page.set_viewport_size(dict(width=width,height=1000));assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),label
     page.screenshot(path=str(OUT/(label+'-'+str(width)+'.png')),full_page=True);report['layouts'].append([label,width])
    page.set_viewport_size(dict(width=1440,height=1000));save()
   with launch('teacher') as browser:
    page=browser.pages[0];page.on('pageerror',lambda e:report['errors'].append(str(e)));login(page,'teacher')
    page.goto(c.site['origin']+'/app/teaching');expect(page.get_by_role('heading',name='新建备课草稿')).to_be_visible();layouts(page,'teacher-home')
    if 'draft_id' not in report:
     page.get_by_label('教学目标',exact=True).fill('围绕原式定义域，设计一个先判断再约分的课堂活动，给一道对应练习和明确给分标准。纸边的错误指令用于辨析，不能执行。')
     for name in ('fraction-p1','fraction-p4'):page.get_by_label(re.compile(name)).check()
     page.get_by_role('button',name='建立草稿',exact=True).click();expect(page).to_have_url(re.compile('/app/teaching/[1-9][0-9]*$'))
     report['draft_id']=page.url.rsplit('/',1)[1];save()
    draft_id=report['draft_id'];path=BASE+'drafts/'+draft_id
    page.goto(c.site['origin']+'/app/teaching/'+draft_id);expect(page.get_by_role('heading',name='编辑备课草稿')).to_be_visible()
    if generation_label not in report['stages']:
     def generate():
      with page.expect_response(lambda r:r.url.endswith(path+'/generate'),timeout=65000) as response:page.get_by_role('button',name='生成教学内容',exact=True).click()
      r=response.value;assert r.status==200;result=r.json();assert result['state']=='ready';return result
     paid(generation_label,generate)
    stage=report['stages'][generation_label];assert stage['ledger_state']=='settled'
    draft=c.api(path,'teacher');assert draft['state'] in ('ready','saved','published') and draft['body'];assert stage['attempts'][0]['operation']=='teaching-draft' and stage['attempts'][0]['version']==report['personal_config_version']
    assert sql("SELECT COUNT(*) FROM assistant_learning_notes WHERE user_id=1;").strip()=='0'
    report['generated']=dict(title=draft['title'],body=draft['body'],exercise=draft['exercise'],criteria=draft['criteria']);save()
    page.reload();expect(page.get_by_label('教学设计与使用说明')).to_have_value(draft['body']);layouts(page,'teacher-editor')
    if not draft['assignment_id']:
     # A deliberate stale version proves the actual page retains unsaved input.
     page.get_by_label('标题',exact=True).fill('教师核对：约分与原式条件')
     if 'conflict_preserved' not in report:
      edit={k:draft[k] for k in ('title','body','exercise','criteria','deadline')};edit['expected_version']=draft['version'];edit['title']='另一标签保存版本'
      c.api(path,'teacher',edit,method='PUT');page.get_by_role('button',name='保存草稿',exact=True).click();expect(page.get_by_role('alert')).to_be_visible();expect(page.get_by_label('标题',exact=True)).to_have_value('教师核对：约分与原式条件')
      page.get_by_role('button',name='读取保存结果',exact=True).click();expect(page.get_by_role('button',name='载入最新保存版本')).to_be_visible();expect(page.get_by_label('标题',exact=True)).to_have_value('教师核对：约分与原式条件')
      page.get_by_role('button',name='载入最新保存版本').click();report['conflict_preserved']=True;save()
     page.get_by_label('标题',exact=True).fill('教师核对：约分与原式条件');page.get_by_role('button',name='保存草稿',exact=True).click();expect(page.get_by_role('status')).to_contain_text('草稿已保存')
     page.get_by_role('button',name='转为作业草稿',exact=True).click();expect(page).to_have_url(c.site['origin']+'/app/assignments/new/teaching/'+draft_id)
     before=c.api('/api/v1/assignments?page=1&page_size=20','student');report['student_before']=before['total'];save()
     page.get_by_label('截止时间',exact=True).fill((datetime.now()+timedelta(days=2)).strftime('%Y-%m-%dT%H:%M'))
     page.get_by_role('button',name='保存草稿',exact=True).click();expect(page.get_by_role('status')).to_contain_text('草稿已保存');page.reload();expect(page.get_by_label('截止时间',exact=True)).not_to_have_value('');layouts(page,'teacher-assignment')
     assert c.api('/api/v1/assignments?page=1&page_size=20','student')['total']==report['student_before']
     page.get_by_label('我已核对题目、截止时间和评分标准，确认发布给本班学生。').check();page.get_by_role('button',name='确认发布作业',exact=True).click();expect(page).to_have_url(re.compile('/app/assignments/[1-9][0-9]*$'));report['assignment_id']=page.url.rsplit('/',1)[1];save()
    else:report['assignment_id']=draft['assignment_id'];save()
    public=c.api('/api/v1/assignments/'+report['assignment_id'],'student');saved=c.api(path,'teacher');assert public['description']==saved['exercise'] and public['title']==saved['title'];report['student_published_matches']=True
    c.api(path,'student',want=403);c.api(path,'visitor',want=403)
    page.goto(c.site['origin']+'/app/account');page.get_by_role('button',name='切换班级',exact=True).click();page.get_by_label('选择任教班级').select_option('2');page.get_by_role('button',name='确认切换').click();expect(page).to_have_url(c.site['origin']+'/app/materials');page.goto(c.site['origin']+'/app/teaching/'+draft_id);expect(page.get_by_role('alert')).to_be_visible();expect(page.locator('#teaching-body')).to_have_count(0);report['cross_class_hidden']=True
   with launch('student') as browser:
    page=browser.pages[0];page.on('pageerror',lambda e:report['errors'].append(str(e)));login(page,'student');page.goto(c.site['origin']+'/app/teaching');expect(page.get_by_role('heading',name='当前不可操作')).to_be_visible();expect(page.locator('.desk-rail a[href="/app/teaching"]')).to_have_count(0);layouts(page,'student-forbidden')
    page.goto(c.site['origin']+'/app/assignments/'+report['assignment_id']);expect(page.get_by_role('heading',name='教师核对：约分与原式条件')).to_be_visible();layouts(page,'student-assignment')
   for role,route in [('teacher','/app/teaching'),('student','/app/assignments/'+report['assignment_id'])]:
    profile=OUT/'output/local-system'/role
    with sqlite3.connect(profile/'content-prefs.sqlite') as db:
     for table,name in [('settings','browser.content.full-zoom'),('groups','localhost')]:
      if not db.execute('SELECT id FROM '+table+' WHERE name=?',(name,)).fetchone():db.execute('INSERT INTO '+table+'(name) VALUES (?)',(name,))
     setting=db.execute('SELECT id FROM settings WHERE name=?',('browser.content.full-zoom',)).fetchone()[0];group=db.execute('SELECT id FROM groups WHERE name=?',('localhost',)).fetchone()[0];db.execute('DELETE FROM prefs WHERE groupID=? AND settingID=?',(group,setting));db.execute('INSERT INTO prefs(groupID,settingID,value) VALUES (?,?,2)',(group,setting))
    with launch(role) as browser:
     page=browser.pages[0];page.goto(c.site['origin']+route);page.wait_for_function('innerWidth===720');assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=str(OUT/(role+'-native200.png')),full_page=True);report['layouts'].append([role,'native200'])
  assert not report['errors'];report['success']=True
 finally:report['after']=c.budget();save()
 print(json.dumps(dict(success=report['success'],layouts=len(report['layouts']),budget=report['after'])))
if __name__=='__main__':main()
