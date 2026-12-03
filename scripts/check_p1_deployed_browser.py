"""Read-only browser check of the user's existing Docker classroom."""
import json,re,subprocess,sys,tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from local_classroom_rehearsal import firefox_executable
from visual_acceptance_client import ROOT
WORK=ROOT/'output/vision-model/p1-20261129'

def main():
 site=json.loads((ROOT/'output/classroom-local/site.json').read_bytes())
 ready=json.loads(Path(site['ready']).read_bytes());users=json.loads((Path(ready['private_directory'])/'accounts.json').read_bytes())
 output=WORK/'deployed-browser-v1';output.mkdir(exist_ok=False)
 result={'success':False,'origin':site['origin'],'paid_calls':0,'business_writes':0,'roles':[]}
 with tempfile.TemporaryDirectory(dir=WORK,prefix='classroom-browser-') as folder,sync_playwright() as pw:
  binary=firefox_executable(pw)
  for role in ('teacher','student'):
   profile=Path(folder)/'output/local-system'/role
   subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile),str(ROOT/'output/classroom-local/localhost.pem')],cwd=folder,capture_output=True,check=True)
   with pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,viewport={'width':1440,'height':1000},ignore_https_errors=False,firefox_user_prefs={'network.proxy.type':0}) as browser:
    page=browser.pages[0];errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(site['origin']+'/login');page.get_by_label('用户名').fill(users[role]['username']);page.locator('#password').fill(users[role]['password']);page.get_by_role('button',name='登录',exact=True).click();expect(page.locator('.desk-rail')).to_be_visible()
    page.goto(site['origin']+'/app/assistant/settings');page.get_by_role('button',name='讲解偏好').click();select=page.get_by_label('图片与 PDF 的讲解方式');expect(select).to_be_visible();expect(select.locator('option[value="vision"]')).to_have_text('查看原图讲解 · Qwen3-VL-Plus')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=str(output/(role+'-assistant-settings.png')),full_page=True)
    page.goto(site['origin']+'/app/assignments');expect(page.locator('a[href^="/app/assignments/"]').first).to_be_visible()
    links=page.locator('a[href^="/app/assignments/"]').evaluate_all('(xs)=>xs.map(x=>x.getAttribute("href"))');link=next(x for x in links if re.fullmatch(r'/app/assignments/[0-9]+',x));page.goto(site['origin']+link)
    if role=='teacher':
     select=page.get_by_label('选择方式');expect(select).to_be_enabled();assert select.input_value() in ('ocr','vision')
     # Firefox reports native option.disabled correctly; the generic enabled
     # matcher does not apply the option element's own disabled attribute.
     automatic=select.locator('option[value="auto"]');expect(automatic).to_have_js_property('disabled',True);expect(automatic).to_have_attribute('disabled','')
     expect(select.locator('option[value="vision"]')).to_have_text('看原卷批改 · Qwen3-VL-Plus')
    else:expect(page.get_by_label('选择方式')).to_have_count(0)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=str(output/(role+'-assignment.png')),full_page=True)
    page.reload();expect(page.locator('.desk-rail')).to_be_visible()
    for route in ('tools','assistant','materials'):
     page.goto(site['origin']+'/app/'+route);expect(page.locator('.desk-rail')).to_be_visible()
     if route=='tools':expect(page.get_by_role('button',name='添加外部服务')).to_be_visible()
    assert not errors
    result['roles'].append(role)
 result['success']=True;(output/'result.json').write_text(json.dumps(result),encoding='utf8');print(json.dumps(result))
if __name__=='__main__':main()
