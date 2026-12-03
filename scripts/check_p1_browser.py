"""P1 real Firefox UI; public CRUD/consent APIs, controlled stored MCP fixture.
Transport is covered separately by the controlled TLS Go tests. No model sends.
"""
import hashlib,json,re,subprocess,sys,tempfile,uuid
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from local_classroom_rehearsal import firefox_executable
import visual_acceptance_client as protocol
protocol.WORK=protocol.ROOT/'output/vision-model/p1-20261129'
ROOT,WORK=protocol.ROOT,protocol.WORK
def sql(c,text):
 command='set -eu; f=$(mktemp /run/mysql-tls/p1-ui.XXXXXX); trap \'rm -f "$f"\' EXIT; chmod 600 "$f"; cat /input/backup-client.cnf > "$f"; mysql --defaults-extra-file="$f" --batch --skip-column-names idf_test_0'
 p=subprocess.run(['docker','exec','-i',c.site['project']+'-mysql-1','sh','-c',command],input=text.encode(),capture_output=True,timeout=30)
 assert p.returncode==0,'Private fixture setup failed'
 return p.stdout.decode().strip()
def main():
 c=protocol.Client();marker=sys.argv[1] if len(sys.argv)>1 else 'browser-p1-v1';assert re.fullmatch(r'browser-p1-v[1-9][0-9]*',marker);out=WORK/marker;out.mkdir(exist_ok=False)
 live=json.loads((WORK/'assistant-live-v1/result.json').read_bytes());conv=next(x['conversation'] for x in live['cases'] if x['name']=='tools')
 report={'success':False,'viewports':[],'transport_scope':'Controlled TLS unit tests; browser uses stored catalogue fixture','model_sends':0};errors=[]
 with tempfile.TemporaryDirectory(dir=WORK,prefix='browser-') as temporary,sync_playwright() as pw:
  binary=firefox_executable(pw)
  for role in ('student','teacher'):
   profile=Path(temporary)/'output/local-system'/role
   subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile),str(ROOT/'output/classroom-local/localhost.pem')],cwd=temporary,capture_output=True,check=True)
   with pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,viewport={'width':1440,'height':1000},ignore_https_errors=False,firefox_user_prefs={'network.proxy.type':0}) as browser:
    page=browser.pages[0];page.on('pageerror',lambda e:errors.append(str(e)))
    def deny_paid(route):
     if route.request.method=='POST':report['model_sends']+=1;route.abort()
     else:route.continue_()
    page.route('**/messages',deny_paid)
    page.goto(c.site['origin']+'/login');page.get_by_label('用户名').fill(c.users[role]['username']);page.locator('#password').fill(c.users[role]['password']);page.get_by_role('button',name='登录',exact=True).click();expect(page.locator('.desk-rail')).to_be_visible()
    page.goto(c.site['origin']+'/app/tools');section=page.locator('.external-connections');section.get_by_role('button',name='添加外部服务').click()
    section.get_by_label('名称',exact=True).fill('浏览器验收 '+role+' '+marker);section.get_by_label('服务地址').fill('https://127.0.0.1/mcp');section.get_by_role('button',name='保存连接').click();expect(section.get_by_role('status')).to_contain_text('操作未完成')
    section.get_by_label('服务地址').fill('https://example.com/mcp');section.get_by_role('button',name='保存连接').click();expect(section.get_by_role('status')).to_contain_text('连接已保存')
    rows=c.api('/api/v1/learning-workspace/connections',role);connection=next(x for x in rows if x['name']=='浏览器验收 '+role+' '+marker);cid=connection['id'];assert len(cid)==32
    other=c.api('/api/v1/learning-workspace/connections','teacher' if role=='student' else 'student');assert all(x['id']!=cid for x in other)
    if role=='student':
     tool={'name':'lookup','description':'只查询示例文档','inputSchema':{'type':'object','properties':{'q':{'type':'string'}},'required':['q']},'annotations':{'readOnlyHint':True}}
     catalogue=json.dumps([tool],ensure_ascii=False,separators=(',',':'));digest=hashlib.sha256(catalogue.encode()).hexdigest()
     sql(c,f"UPDATE assistant_external_connections SET version=version+1,state='ready',catalogue=CONVERT(0x{catalogue.encode().hex()} USING utf8mb4),catalogue_digest='{digest}' WHERE connection_id='{cid}' AND user_id=(SELECT id FROM users WHERE username='visual-student');")
     page.reload();section=page.locator('.external-connections');card=section.locator('article').filter(has=page.get_by_role('heading',name='浏览器验收 student '+marker));card.get_by_role('checkbox').click();expect(section.get_by_role('status')).to_contain_text('选择已保存');card.get_by_role('button',name='配备给助手').click();expect(section.get_by_role('status')).to_contain_text('已配备')
     connection=next(x for x in c.api('/api/v1/learning-workspace/connections') if x['id']==cid);assert connection['enabled']
     arguments={'q':'循环语法'};encoded=json.dumps(arguments,ensure_ascii=False,separators=(',',':'));ad=hashlib.sha256(json.dumps({'arguments':arguments,'tool':'lookup'},ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
     sql(c,f"INSERT INTO assistant_external_consents(conversation_id,connection_id,connection_version,catalogue_digest,argument_digest,tool_name,arguments) VALUES ({int(conv)},'{cid}',{connection['version']},'{digest}','{ad}','lookup',CONVERT(0x{encoded.encode().hex()} USING utf8mb4));")
     page.goto(c.site['origin']+'/app/assistant#'+conv);expect(page.get_by_role('button',name='允许这些参数并准备继续')).to_be_visible();expect(page.locator('.agent-consent pre')).to_contain_text('循环语法');page.get_by_role('button',name='允许这些参数并准备继续').click();expect(page.get_by_role('status').filter(has_text='已允许这些具体参数')).to_be_visible()
     assert not c.api('/api/v1/learning-workspace/'+conv+'/consents');page.locator('.agent-steps summary').first.click();expect(page.locator('.agent-steps ol').first).to_be_visible();page.reload();expect(page.locator('.agent-steps').first).to_be_visible()
     page.goto(c.site['origin']+'/app/assistant/settings');page.get_by_role('button',name='学习记忆',exact=True).click();page.get_by_role('button',name='纠正或确认').first.click();page.get_by_label('知识点',exact=True).fill('同分母分数相加');page.get_by_label('你实际的情况').fill('分母不变，只把分子相加；需要再练习。');page.get_by_role('button',name='保存并确认').click();expect(page.locator('.learned-topics')).to_contain_text('你已确认');page.reload();page.get_by_role('button',name='学习记忆',exact=True).click();expect(page.locator('.learned-topics')).to_contain_text('同分母分数相加')
    for route in ('tools','assistant/settings','assistant',''):
     page.goto(c.site['origin']+'/app'+('/'+route if route else ''));expect(page.locator('.desk-rail')).to_be_visible()
     if route=='assistant/settings':page.get_by_role('button',name='技能与工具').click()
     for width in (360,1440,1920):
      page.set_viewport_size({'width':width,'height':1000});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),f'{role} {route} {width} overflow'
      page.screenshot(path=str(out/(role+'-'+(route.replace('/','-') or 'desk')+'-'+str(width)+'.png')),full_page=True);report['viewports'].append([role,route,width])
    page.set_viewport_size({'width':720,'height':500});page.locator('body').evaluate("e=>e.style.zoom='2'");assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.locator('body').evaluate("e=>e.style.zoom='1'")
    page.goto(c.site['origin']+'/app/tools');card=page.locator('.external-connections article').filter(has=page.get_by_role('heading',name='浏览器验收 '+role+' '+marker))
    if role=='student':card.get_by_role('button',name='停用',exact=True).click();expect(page.locator('.external-connections').get_by_role('status')).to_contain_text('已停用')
    card.get_by_role('button',name='删除',exact=True).click();expect(page.locator('.external-connections').get_by_role('status')).to_contain_text('已删除');page.reload();assert all(x['id']!=cid for x in c.api('/api/v1/learning-workspace/connections',role))
 report.update(success=not errors and report['model_sends']==0,page_errors=errors,history_refresh=True,scope_isolated=True,exact_parameters_confirmed=True,memory_correction_persisted=True)
 (out/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8');assert report['success'];print(json.dumps(report,ensure_ascii=False))
if __name__=='__main__':main()
