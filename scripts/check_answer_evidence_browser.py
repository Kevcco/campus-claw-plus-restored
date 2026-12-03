"""EL-01/02 actual frontend + controlled HTTP fixture; SQL tested separately.

Never contacts a supplier or the holder's Docker classroom.
"""
import copy, hashlib, http.client, json, os, re, sys, sqlite3, tempfile
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
PORT=int(sys.argv[1]); assert 1024<=PORT<=65535
OUT=ROOT/'output/rag-quality-20261201'/sys.argv[2]
assert re.fullmatch(r'evidence-browser-v[1-9][0-9]*',sys.argv[2]);OUT.mkdir(exist_ok=False)
QUOTE='项目自建教学示例：同分母分数相加，分母保持不变，分子相加。'
CITE=dict(material_id='1',chunk_id='2',material_version=1,title='分数讲义',ordinal=0,char_start=0,char_end=len(QUOTE),quote=QUOTE,url='/api/v1/materials/1')
ANSWER='根据[资料1]，分母相同才能直接相加分子。\n\n**一般知识补充**：分母不同时先通分。'
SOURCE=dict(label='资料1',kind='class_material',name='分数讲义',text=QUOTE,version='1',citation=CITE,unavailable=False)
DATA=dict(sources=[SOURCE],source_sha256='a'*64,answer_sha256=hashlib.sha256(ANSWER.encode()).hexdigest(),correction=None)
state=dict(correction=None,fail=False,withdraw=False,legacy=False,writes=0)
def principal(role):
 return dict(user_id='2' if role=='teacher' else '1',class_id='1',role=role,session_id=('2' if role=='teacher' else '1')*32,session_version=1,expires_at='2035-01-01T00:00:00.000Z')
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*_):pass
 def reply(self,value,status=200,extra=None):
  if status>=400:value=dict(error=dict(code={401:'UNAUTHENTICATED',403:'FORBIDDEN',404:'NOT_FOUND',503:'DEPENDENCY_UNAVAILABLE'}[status],message='测试服务暂不可用',fields=[],details=None),request_id='a'*32)
  raw=b'' if status==204 else json.dumps(value,ensure_ascii=False).encode();self.send_response(status)
  for k,v in {'Content-Type':'application/json','Cache-Control':'no-store','Content-Length':str(len(raw)),'X-Request-ID':'a'*32,**(extra or {})}.items():self.send_header(k,v)
  self.end_headers()
  try:self.wfile.write(raw)
  except (ConnectionAbortedError,BrokenPipeError,ConnectionResetError):pass
 def handle_request(self):
  path=self.path.split('?')[0]
  if not path.startswith('/api/'):
   c=http.client.HTTPConnection('127.0.0.1',PORT,timeout=10);c.request('GET',self.path);r=c.getresponse();raw=r.read();self.send_response(r.status)
   self.send_header('Content-Type',r.getheader('Content-Type'));self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw);c.close();return
  match=re.search('role=(teacher|student)',self.headers.get('Cookie',''));role=match[1] if match else None
  size=int(self.headers.get('Content-Length',0));body=json.loads(self.rfile.read(size)) if size else None
  if path.endswith('/auth/login'):
   role=body['username'];assert role in ('teacher','student') and body['password']=='fixture'
   return self.reply(dict(access_token='fixture-'+role,token_type='Bearer',expires_in=900,principal=principal(role)),extra={'Set-Cookie':'role='+role+'; Path=/; HttpOnly; SameSite=Lax'})
  if not role:return self.reply(dict(code='unauthenticated',message='请登录'),401)
  if path.endswith('/auth/csrf'):return self.reply(dict(csrf_token='a'*32))
  if path.endswith('/auth/refresh'):return self.reply(dict(access_token='fixture-'+role,token_type='Bearer',expires_in=900,principal=principal(role)))
  if path=='/api/v1/me':return self.reply(principal(role))
  if path.endswith('/profile'):return self.reply(dict(version=0,prompt='',grade='',topics='',progress='',skills=[],tools=[]))
  if path.endswith('/notes') or path.endswith('/steps') or path.endswith('/consents'):return self.reply([])
  if path=='/api/v1/learning-workspace/history':return self.reply([dict(id='1',title='分数相加')])
  if path=='/api/v1/learning-workspace/1/history':return self.reply(dict(turns=[dict(id='2',question='同分母分数怎么相加？',answer=ANSWER,status='completed')],files=[]))
  if path=='/api/v1/materials/1':return self.reply(dict(material=dict(id='1',title='分数讲义',version=1,index_status='ready',size_bytes=len(QUOTE.encode()),created_at='2026-12-01T00:00:00.000Z'),body=QUOTE))
  if path=='/api/v1/learning-workspace/1/2/evidence':
   if self.command=='PUT':
    assert role=='teacher'
    if state['fail']:state['fail']=False;return self.reply(dict(code='unavailable',message='当前服务暂不可用'),503)
    assert body['version']==(state['correction']['version'] if state['correction'] else 0)
    state['correction']={**body,'version':body['version']+1};state['writes']+=1
   if state['legacy']:return self.reply(None)
   value=copy.deepcopy(DATA);value['correction']=state['correction']
   if state['withdraw']:value['sources']=[dict(SOURCE,name='资料已不可访问',text='',version='',citation=None,unavailable=True)]
   return self.reply(value)
  return self.reply(dict(code='not_found',message='没有此记录'),404)
 do_GET=do_POST=do_PUT=handle_request

server=ThreadingHTTPServer(('127.0.0.1',0),Handler);thread=Thread(target=server.serve_forever,daemon=True);thread.start()
origin='http://127.0.0.1:'+str(server.server_port);report=dict(scope='Actual frontend and controlled HTTP fixture; SQL and authorization separately verified',model_sends=0,viewports=[],success=False)
try:
 with sync_playwright() as pw:
  runtime=Path(pw.firefox.executable_path)
  if not runtime.exists():runtime=max((Path(os.environ['LOCALAPPDATA'])/'ms-playwright').glob('firefox-*/firefox/firefox.exe'),key=lambda p:int(p.parents[1].name.split('-')[1]))
  browser=pw.firefox.launch(executable_path=str(runtime),headless=True);errors=[]
  for role in ('teacher','student'):
   profile=Path(tempfile.mkdtemp(dir=OUT,prefix='fixture-profile-'));context=pw.firefox.launch_persistent_context(str(profile),executable_path=str(runtime),headless=True,viewport=dict(width=1440,height=1000));page=context.pages[0];page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(origin+'/app/assistant#1');page.wait_for_timeout(700);(OUT/'initial-dom.html').write_text(page.content(),encoding='utf-8');(OUT/'initial-errors.json').write_text(json.dumps(errors),encoding='utf-8');page.get_by_label('用户名').fill(role);page.locator('#password').fill('fixture');page.get_by_role('button',name='登录',exact=True).click();expect(page.locator('.desk-rail')).to_be_visible();page.goto(origin+'/app/assistant#1');page.reload()
   panel=page.locator('.answer-evidence');expect(panel).to_be_visible();panel.get_by_text('查看参考资料（1）',exact=True).click();expect(panel.locator('blockquote')).to_have_text(QUOTE)
   expect(panel).to_contain_text('回答中引用');panel.get_by_role('button',name='分数讲义',exact=True).click();expect(page.locator('mark')).to_have_text(QUOTE);page.go_back();expect(panel).to_be_visible();panel.get_by_text('查看参考资料（1）',exact=True).click()
   if role=='teacher':
    panel.get_by_text('记录回答问题',exact=True).click();panel.get_by_label('哪里有问题').fill('说明遗漏了使用条件');panel.get_by_label('正确内容或核对建议').fill('请明确分母相同，再解释分子相加。')
    state['fail']=True;panel.get_by_role('button',name='保存纠错记录').click();expect(panel.get_by_role('alert')).to_be_visible();expect(panel.get_by_label('哪里有问题')).to_have_value('说明遗漏了使用条件')
    panel.get_by_role('button',name='重新读取依据').click();expect(panel.get_by_label('哪里有问题')).to_have_value('说明遗漏了使用条件');panel.get_by_role('button',name='保存纠错记录').click();expect(panel).to_contain_text('纠错记录已保存，待复核。');assert state['writes']==1
    page.reload();panel.get_by_text('查看纠错记录',exact=True).click();expect(panel.get_by_label('正确内容或核对建议')).to_have_value('请明确分母相同，再解释分子相加。');panel.get_by_text('查看参考资料（1）',exact=True).click()
   else:expect(panel.locator('form')).to_have_count(0)
   for width in (360,1440,1920):
    page.set_viewport_size(dict(width=width,height=1000));page.get_by_role('separator').press('ArrowLeft' if width==360 else 'ArrowRight');assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    for element in panel.locator('textarea,button').all():
     if element.is_visible():assert element.bounding_box()['width']>0
    page.screenshot(path=str(OUT/f'{role}-{width}.png'),full_page=True);report['viewports'].append([role,width])
   context.close()
   with sqlite3.connect(profile/'content-prefs.sqlite') as db:
    for table,name in [('settings','browser.content.full-zoom'),('groups','127.0.0.1')]:
     if not db.execute('SELECT id FROM '+table+' WHERE name=?',(name,)).fetchone():db.execute('INSERT INTO '+table+'(name) VALUES (?)',(name,))
    setting=db.execute('SELECT id FROM settings WHERE name=?',('browser.content.full-zoom',)).fetchone()[0];group=db.execute('SELECT id FROM groups WHERE name=?',('127.0.0.1',)).fetchone()[0]
    db.execute('DELETE FROM prefs WHERE groupID=? AND settingID=?',(group,setting));db.execute('INSERT INTO prefs(groupID,settingID,value) VALUES (?,?,2)',(group,setting))
   db.close()
   context=pw.firefox.launch_persistent_context(str(profile),executable_path=str(runtime),headless=True,viewport=dict(width=1440,height=1000));context.add_cookies([dict(name='role',value=role,url=origin)]);page=context.pages[0];page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(origin+'/app/assistant#1');page.wait_for_function('innerWidth===720');assert page.evaluate('Number(getComputedStyle(document.documentElement).zoom||1)')==1
   page.get_by_role('separator').press('ArrowLeft');page.screenshot(path=str(OUT/f'{role}-native-before.png'),full_page=True);(OUT/f'{role}-native-layout.json').write_text(json.dumps(page.evaluate("()=>[...document.querySelectorAll('.account-content,.personal-chat,.personal-layout,.learning-conversation,.chat-scroll,.answer-evidence')].map(e=>({name:e.className,rect:e.getBoundingClientRect().toJSON(),display:getComputedStyle(e).display,overflow:getComputedStyle(e).overflow}))")),encoding='utf-8');panel=page.locator('.answer-evidence');panel.get_by_text('查看参考资料（1）',exact=True).press('Enter')
   if role=='teacher':panel.get_by_text('查看纠错记录',exact=True).press('Enter')
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=str(OUT/f'{role}-native-200.png'),full_page=True);report['viewports'].append([role,'native200',720])
   state['withdraw']=True;page.reload();panel.get_by_text('查看参考资料（1）',exact=True).press('Enter');expect(panel.locator('blockquote')).to_have_count(0);expect(panel).to_contain_text('资料已撤回');state['withdraw']=False
   context.close()
   import shutil
   assert profile.resolve().parent==OUT.resolve() and profile.name.startswith('fixture-profile-')
   shutil.rmtree(profile)
  assert not errors,errors;browser.close();report.update(success=True,save_failure_preserves_input=True,reload_preserves_input=True,persistent_correction=True,withdrawn_source_redacted=True,student_cannot_edit=True,page_errors=errors)
finally:
 server.shutdown();server.server_close();thread.join();(OUT/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False))
