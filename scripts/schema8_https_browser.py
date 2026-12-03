"""Real retained8 Firefox cookie survives a separate MySQL restore; trusted NSS only."""
import hashlib,json,re,subprocess,sys
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
c=json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'));phase=sys.argv[2]
assert phase in ['before','after'];root=Path(c['root']).resolve();work=Path(c['work']).resolve()
assert work.parent.parent==root/'output/identity-wiring' and work.name=='browser'
art=Path(c['artifacts']).resolve();assert art.parent==root/'output/schema8-https-verify'
profile=work/'output/local-system/rollback8';origin=c['origin'];assert re.fullmatch(r'https://campus\.test:[0-9]+',origin)
r={'exit_code':1,'phase':phase,'tls_errors_ignored':False,'screenshots':[],'page_errors':[],'old_cookie_refresh':False}
try:
 with sync_playwright() as p:
  runtime=Path(p.firefox.executable_path)
  if not runtime.exists():runtime=max(runtime.parents[2].glob('firefox-*/firefox/firefox.exe'),key=lambda f:int(f.parents[1].name.split('-')[1]))
  if phase=='before':
   v=subprocess.run([sys.executable,str(root/'scripts/local-system-trust.py'),str(runtime.parent),str(profile),c['ca']],cwd=work,capture_output=True,timeout=30)
   assert v.returncode==0,'Isolated browser CA import failed'
  assert (profile/'cert9.db').exists()
  ctx=p.firefox.launch_persistent_context(str(profile),executable_path=str(runtime),headless=True,ignore_https_errors=False,viewport={'width':1440,'height':900},firefox_user_prefs={'network.dns.forceResolve':'127.0.0.1','network.proxy.type':0,'security.enterprise_roots.enabled':False})
  page=ctx.pages[0];page.set_default_timeout(20000);page.on('pageerror',lambda e:r['page_errors'].append('Unexpected retained8 browser error'))
  if phase=='before':
   page.goto(origin+'/login');page.get_by_label('用户名').fill(c['username']);page.locator('#password').fill(c['password'])
   with page.expect_response(lambda v:v.url.endswith('/auth/login') and v.status==200):page.get_by_role('button',name='登录',exact=True).click()
   expect(page.get_by_role('heading',name='班级工作台',exact=True)).to_be_visible()
   cookies=ctx.cookies();assert any(x['httpOnly'] and x['secure'] and x['domain']=='campus.test' for x in cookies)
   r['saved_refresh_cookie']=True
   page.goto(origin+'/app/materials/documents/'+c['word_id'])
  else:
   assert any(x['httpOnly'] and x['secure'] and x['domain']=='campus.test' for x in ctx.cookies()),'Genuine old browser cookie missing'
   with page.expect_response(lambda v:v.url.endswith('/auth/refresh') and v.status==200):page.goto(origin+'/app/materials/documents/'+c['word_id'])
   r['old_cookie_refresh']=True
  expect(page.get_by_role('heading',name=c['title'],exact=True)).to_be_visible()
  expect(page.locator('body')).to_contain_text(c['body'])
  with page.expect_download() as d:page.get_by_role('button',name='下载原件',exact=True).click()
  r['word_original_sha256']=hashlib.sha256(Path(d.value.path()).read_bytes()).hexdigest();assert r['word_original_sha256']==c['word_sha256']
  for width in [360,1440]:
   page.set_viewport_size({'width':width,'height':900});assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
   name=phase+'-'+str(width)+'.png';page.screenshot(path=art/name,full_page=True);r['screenshots'].append(name)
  assert not r['page_errors'];ctx.close();r['exit_code']=0
finally:
 (art/('browser-'+phase+'.json')).write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
