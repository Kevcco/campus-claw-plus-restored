"""CC live candidate: organization, scoped personal model, and role-separated UI."""
import json,os,re,sqlite3,subprocess,sys,uuid
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import visual_acceptance_client as protocol
from check_teaching_workflow_live import LEDGER
from check_p1_restore import PREFIX
from ai_reliability_live import guard
from local_classroom_rehearsal import firefox_executable
ROOT=Path(__file__).resolve().parents[1];OUT=ROOT/'output/ai-reliability-20261202/continuation-v1/courses-live-v1'
protocol.WORK=ROOT/'output/ai-reliability-20261202/classroom'
BASE='/api/v1/learning-workspace/courses/'

def main():
 import faulthandler;faulthandler.dump_traceback_later(90)
 assert sys.argv[1:]==['--run-once'];OUT.mkdir(exist_ok=True);c=protocol.Client();project=c.site['project'];assert project=='campus-visual-1d666a2a02'
 file=OUT/'result.json';report=json.loads(file.read_bytes()) if file.exists() else dict(success=False,before=c.budget(),cap_units=1800000,stages={},layouts=[],errors=[])
 price=json.loads((ROOT/'output/identity-wiring/campus-wiring-2be121a1d299/profile.json').read_bytes())
 def save():file.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
 def sql(q):
  r=subprocess.run(['docker','exec','-i',project+'-mysql-1','sh','-c',PREFIX+'mysql --defaults-extra-file="$f" --default-character-set=utf8mb4 --batch --skip-column-names idf_test_0'],input=q.encode(),capture_output=True,check=True);return r.stdout.decode()
 def attempts():return [json.loads(x) for x in sql("SELECT JSON_OBJECT('id',attempt_id,'owner',user_id,'purpose',purpose,'version',config_version,'operation',operation,'state',state,'input',input_tokens,'output',output_tokens,'provider',provider_usage) FROM personal_model_attempts ORDER BY created_at,attempt_id;").splitlines()]
 def wallet(action,ident,**kw):
  r=subprocess.run(['docker','exec','-i',project+'-model-gateway-1','python','-c',LEDGER],input=json.dumps(dict(action=action,id=ident,**kw)).encode(),capture_output=True,check=True);return json.loads(r.stdout)
 def paid(label,fn):
  if label in report['stages']:
   v=report['stages'][label];assert v['success'] and v['ledger_state']=='settled','Prior incomplete send never replayed';return v['result']
  ceiling=900000;guard(report['before'],c.budget(),ceiling,report['cap_units']);ident=uuid.uuid4().hex
  with (OUT/(label+'.once')).open('x') as f:f.write(ident);f.flush();os.fsync(f.fileno())
  old={x['id'] for x in attempts()};record=dict(ledger_id=ident,ceiling=ceiling,success=False);report['stages'][label]=record;save();wallet('reserve',ident,ceiling=ceiling);wallet('send',ident)
  try:
   v=fn();record.update(success=True,result=v);return v
  finally:
   rows=[x for x in attempts() if x['id'] not in old];record['attempts']=rows
   if 1<=len(rows)<=2 and all(r['state']=='completed' and r['owner']==2 and r['purpose']=='chat' and r['input'] is not None and r['output'] is not None and 'prompt_cache_hit_tokens' in (r['provider'] or {}) for r in rows):
    cost=0
    for row in rows:
     hit=row['provider']['prompt_cache_hit_tokens'];cost+=((row['input']-hit)*price['input_units_per_million']+hit*price['cache_hit_units_per_million']+row['output']*price['output_units_per_million']+999999)//1000000
    wallet('settle',ident,actual=cost);record.update(ledger_state='settled',cost_micro_cny=cost)
   else:wallet('unknown',ident);record['ledger_state']='unknown'
   record['budget_after']=c.budget();save()
 save()
 try:
  if 'before_organization' not in report:
   report['before_organization']=dict(budget=c.budget(),index=sql('SELECT COUNT(*),COALESCE(SUM(OCTET_LENGTH(vector_bytes)),0) FROM semantic_vector_artifacts;'),grade=c.api('/api/v1/submissions/1/grade')['published']);save()
  with sync_playwright() as pw:
   binary=firefox_executable(pw)
   def launch(role):
    print('browser '+role,flush=True)
    directory=OUT/'output/local-system'/(role+'-v6')
    if not directory.exists():subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(directory),str(ROOT/'output/classroom-local/localhost.pem')],cwd=OUT,capture_output=True,check=True)
    return pw.firefox.launch_persistent_context(str(directory),executable_path=str(binary),headless=True,viewport=dict(width=1440,height=1000),ignore_https_errors=False,firefox_user_prefs={'network.proxy.type':0})
   def login(page,role):
    page.goto(c.site['origin']+'/login');page.locator('#username,.desk-rail').first.wait_for()
    if not page.locator('.desk-rail').count():
     page.get_by_label('用户名').fill(c.users[role]['username']);page.locator('#password').fill(c.users[role]['password']);page.get_by_label('在此设备保持登录').check();page.locator('#password').press('Enter');expect(page.locator('.desk-rail')).to_be_visible()
   def layout(page,label):
    for width in (360,1440,1920):
     page.set_viewport_size(dict(width=width,height=1000));assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),label;page.screenshot(path=str(OUT/(label+'-'+str(width)+'.png')),full_page=True);report['layouts'].append([label,width])
    page.set_viewport_size(dict(width=1440,height=1000));save()
   with launch('teacher') as browser:
    page=browser.pages[0];page.on('pageerror',lambda e:report['errors'].append(str(e)));login(page,'teacher');page.goto(c.site['origin']+'/app/courses');expect(page.get_by_role('heading',name='课程与上下文',exact=True)).to_be_visible()
    if 'course' not in report:
     name='数学 · 分式与原式条件（跨章节资料整理与教学使用）';page.get_by_label('名称',exact=True).fill(name)
     with page.expect_response(lambda r:r.url.endswith(BASE+'nodes') and r.request.method=='POST') as response:page.get_by_role('button',name='保存',exact=True).click()
     assert response.value.status==200;report['course']=response.value.json();save()
    if 'chapter' not in report:
     page.get_by_label('所属课程',exact=True).select_option(report['course']['id']);page.get_by_label('名称',exact=True).fill('约分：等价变形与分母不能为零')
     with page.expect_response(lambda r:r.url.endswith(BASE+'nodes') and r.request.method=='POST') as response:page.get_by_role('button',name='保存',exact=True).click()
     assert response.value.status==200;report['chapter']=response.value.json();save()
    if 'empty' not in report:report['empty']=c.api(BASE+'nodes','teacher',dict(name='暂无资料的章节',parent_id=report['course']['id'],expected_version=0));save()
    if 'classified' not in report:
     for kind,ident in [('document','13'),('assignment','1')]:
      link=c.api(BASE+'links/'+kind+'/'+ident,'teacher');c.api(BASE+'links/'+kind+'/'+ident,'teacher',dict(node_id=report['chapter']['id'],expected_version=link['version']),method='PUT')
     report['classified']=True;save()
    if not report.get('deleted_chapter'):page.reload();page.get_by_label('内容类型',exact=True).select_option('document');page.get_by_label('范围',exact=True).select_option(report['chapter']['id']);expect(page.locator('.course-content-row')).to_have_count(1);expect(page.locator('.course-content-row')).to_contain_text('fraction-p1');layout(page,'teacher-organization')
    c.api(BASE+'nodes','student',dict(name='越权',parent_id='',expected_version=0),want=403)
    c.api(BASE+'nodes?class_id=2','teacher',want=400)
   with launch('student') as browser:
    page=browser.pages[0];page.on('pageerror',lambda e:report['errors'].append(str(e)));login(page,'student');page.goto(c.site['origin']+'/app/courses')
    expect(page.get_by_role('heading',name='新增课程或章节')).to_have_count(0)
    if 'preset' not in report:
     page.get_by_label('预设名称',exact=True).fill('分式复习 · 仅本章节');page.get_by_label('资料范围',exact=True).select_option(report['chapter']['id'])
     with page.expect_response(lambda r:r.url.endswith(BASE+'presets') and r.request.method=='POST') as response:page.get_by_role('button',name='保存预设',exact=True).click()
     assert response.value.status==200;report['preset']=response.value.json();save()
    if 'empty_preset' not in report:report['empty_preset']=c.api(BASE+'presets','student',dict(name='空章节验收',node_id=report['empty']['id'],sources=[],skill_ids=[],expected_version=0));save()
    layout(page,'student-presets')
    for mode in (() if report.get('deleted_chapter') else ('materials','assignments','review')):
     page.goto(c.site['origin']+'/app/'+mode);page.get_by_label('课程与章节',exact=True).select_option(report['chapter']['id']);expect(page.locator('.course-content-row')).to_have_count(1);layout(page,'student-'+mode+'-scope')
    assert c.api(BASE+'presets','peer')==[] and c.api(BASE+'presets','teacher')==[]
    before=report['before_organization'];assert report.get('classification_no_embedding_or_key_copy') or c.budget()==before['budget'];assert sql('SELECT COUNT(*),COALESCE(SUM(OCTET_LENGTH(vector_bytes)),0) FROM semantic_vector_artifacts;')==before['index'];report['classification_no_embedding_or_key_copy']=True;save()
    if 'profile_saved' not in report:
     profile=c.api('/api/v1/learning-workspace/profile');profile['skills']=[];profile['tools']=[];c.api('/api/v1/learning-workspace/profile','student',profile,method='PUT');report['profile_saved']=True;save()
    def send(label,preset):
     page.goto(c.site['origin']+'/app/assistant');page.get_by_label('课堂资料范围',exact=True).select_option(preset['id']);page.get_by_label('发消息',exact=True).fill('原式')
     with page.expect_response(lambda r:'/messages' in r.url and r.request.method=='POST',timeout=70000) as response:page.get_by_role('button',name='发送问题',exact=True).click()
     r=response.value;body=r.body().decode();assert r.status==200 and 'event: done' in body,body[:1000]
     frames=[]
     for block in body.split('\n\n'):
      for line in block.splitlines():
       if line.startswith('data: '):frames.append(json.loads(line[6:]))
     meta=frames[0];evidence=c.api('/api/v1/learning-workspace/'+meta['conversation_id']+'/'+meta['turn_id']+'/evidence')
     (OUT/(label+'-response.json')).write_text(json.dumps(dict(meta=meta,evidence=evidence,stream=body),ensure_ascii=False,indent=2),encoding='utf-8')
     if label.startswith('scoped-answer'):assert len(evidence['sources'])==1 and evidence['sources'][0]['kind']=='course_document' and evidence['sources'][0]['document']['id']=='13'
     else:assert evidence['sources']==[]
     layout(page,label);return dict(meta=meta,evidence=evidence,stream=body)
    for label,preset in [('scoped-answer-v2',report['preset']),('empty-answer',report['empty_preset'])]:paid(label,lambda label=label,preset=preset:send(label,preset))
    # Reading the same saved evidence after deleting organization cannot retarget it.
    ev=report['stages']['scoped-answer-v2']['result'];meta=ev['meta'];saved=ev['evidence']
    if 'deleted_chapter' not in report:
     c.api(BASE+'nodes/'+report['chapter']['id']+'/delete','teacher',dict(expected_version=report['chapter']['version']));report['deleted_chapter']=True;save()
    current=c.api('/api/v1/learning-workspace/'+meta['conversation_id']+'/'+meta['turn_id']+'/evidence');assert current==saved
    link=c.api(BASE+'links/document/13');assert link['node_id']==''
    before=c.budget();conversation=c.api('/api/v1/conversations','student',method='POST',want=201)['conversation_id']
    c.api('/api/v1/conversations/'+conversation+'/messages','student',dict(client_message_id='stale-context-'+uuid.uuid4().hex,personal=True,content='分母',context=dict(id=report['preset']['id'],version=report['preset']['version'])),want=409);assert c.budget()==before;report['stale_preset_no_send']=True
    page.goto(c.site['origin']+'/app/materials');page.get_by_label('课程与章节',exact=True).select_option('unclassified');expect(page.get_by_role('link',name=re.compile('fraction-p1'))).to_be_visible()
    assert c.api('/api/v1/submissions/1/grade')['published']==report['before_organization']['grade'];report['original_grade_unchanged']=True
   for role in ('teacher','student'):
    directory=OUT/'output/local-system'/(role+'-v6')
    with sqlite3.connect(directory/'content-prefs.sqlite') as db:
     for table,name in [('settings','browser.content.full-zoom'),('groups','localhost')]:
      if not db.execute('SELECT id FROM '+table+' WHERE name=?',(name,)).fetchone():db.execute('INSERT INTO '+table+'(name) VALUES (?)',(name,))
     setting=db.execute('SELECT id FROM settings WHERE name=?',('browser.content.full-zoom',)).fetchone()[0];group=db.execute('SELECT id FROM groups WHERE name=?',('localhost',)).fetchone()[0];db.execute('DELETE FROM prefs WHERE groupID=? AND settingID=?',(group,setting));db.execute('INSERT INTO prefs(groupID,settingID,value) VALUES (?,?,2)',(group,setting))
    with launch(role) as browser:
     page=browser.pages[0];login(page,role);page.goto(c.site['origin']+'/app/courses');page.wait_for_function('innerWidth===720');expect(page.get_by_role('heading',name='课程与上下文',exact=True)).to_be_visible();expect(page.get_by_text(report['course']['name'],exact=True).first).to_be_visible();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=str(OUT/(role+'-native200.png')),full_page=True);report['layouts'].append([role,'native200'])
  assert not report['errors'];report.update(success=True,after=c.budget());save()
 finally:save()
 print(json.dumps(dict(success=report['success'],after=c.budget(),layouts=len(report['layouts']))))
if __name__=='__main__':main()
