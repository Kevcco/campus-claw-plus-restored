"""Final isolated teacher/student visual pages; read-only, no model calls."""
import json,subprocess,sys,tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from local_classroom_rehearsal import firefox_executable
from visual_acceptance_client import ROOT,WORK
from evaluate_visual_quality import EVAL

def main():
 site=json.loads((WORK/'site.json').read_bytes());users=json.loads((WORK/'accounts.json').read_bytes())
 formal=json.loads((EVAL/'quality-formal-v1-post-font/result.json').read_bytes())
 cell=next(c for c in formal['cells'] if c['id']=='formal-08' and c['path']=='C')
 review=json.loads((EVAL/'teacher-page-review-v1.json').read_bytes());feedback=next(x['observation'] for x in review['cases'] if x['id']=='formal-08')
 output=ROOT/'output/visual-grading-browser/final';output.mkdir(exist_ok=False)
 result={'success':False,'paid_calls':0,'roles':[]}
 with tempfile.TemporaryDirectory(dir=WORK,prefix='browser-final-') as folder,sync_playwright() as pw:
  binary=firefox_executable(pw)
  for role in ('teacher','student'):
   profile=Path(folder)/'output/local-system'/role
   subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile),str(ROOT/'output/classroom-local/localhost.pem')],cwd=folder,capture_output=True,check=True)
   with pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,viewport={'width':1440,'height':1000},ignore_https_errors=False,firefox_user_prefs={'network.proxy.type':0}) as browser:
    page=browser.pages[0];errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(site['origin']+'/login');page.get_by_label('用户名').fill(users[role]['username']);page.locator('#password').fill(users[role]['password']);page.get_by_role('button',name='登录',exact=True).click();expect(page.locator('.desk-rail')).to_be_visible()
    page.goto(site['origin']+'/app/submissions/'+cell['public_submission']);expect(page.get_by_text(feedback,exact=True)).to_be_visible()
    if role=='teacher':
     expect(page.get_by_role('heading',name='原卷批改依据')).to_be_visible()
     expect(page.locator('.visual-evidence')).to_contain_text('qwen3-vl-plus')
     expect(page.locator('.visual-quotes blockquote')).to_contain_text('立方厘米')
     expect(page.locator('.visual-quotes article p')).to_contain_text('结果2400立方厘米')
     link=page.locator('.visual-quotes a').first;target=link.get_attribute('href');assert target.startswith('#answer-file-')
     link.click();expect(page.locator(target)).to_be_visible()
    else:expect(page.locator('.visual-evidence')).to_have_count(0)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=str(output/(role+'-feedback.png')),full_page=True)
    page.reload();expect(page.get_by_text(feedback,exact=True)).to_be_visible()
    page.set_viewport_size({'width':390,'height':844});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=str(output/(role+'-mobile.png')),full_page=True)
    assert not errors;result['roles'].append(role)
 result['success']=True;(output/'result.json').write_text(json.dumps(result),encoding='utf8');print(json.dumps(result))
if __name__=='__main__':main()
