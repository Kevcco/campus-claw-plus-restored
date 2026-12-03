"""GQ-02 real teacher/student pages; no new submissions or model sends."""
import json,subprocess,sys,tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from local_classroom_rehearsal import firefox_executable

ROOT=Path(__file__).resolve().parents[1]
WORK=ROOT/'output/vision-model/acceptance-v1'
def main():
 site=json.loads((WORK/'site.json').read_bytes());accounts=json.loads((WORK/'accounts.json').read_bytes())
 cases=json.loads((WORK/'chain-v1-result.json').read_bytes())['cases']
 assert cases[0].get('published_student_readback')
 output=ROOT/'output/visual-grading-browser';output.mkdir(exist_ok=True)
 result={'paid_calls':0,'roles':[]}
 with tempfile.TemporaryDirectory(dir=WORK,prefix='browser-') as folder,sync_playwright() as pw:
  binary=firefox_executable(pw)
  for role in ('teacher','student'):
   profile=Path(folder)/'output/local-system'/role
   subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile),str(ROOT/'output/classroom-local/localhost.pem')],cwd=folder,capture_output=True,check=True)
   with pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,viewport={'width':1440,'height':1000},ignore_https_errors=False,firefox_user_prefs={'network.proxy.type':0}) as browser:
    page=browser.pages[0];errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(site['origin']+'/login');page.get_by_label('用户名').fill(accounts[role]['username']);page.locator('#password').fill(accounts[role]['password']);page.get_by_role('button',name='登录',exact=True).click();expect(page.locator('.desk-rail')).to_be_visible()
    page.goto(site['origin']+'/app/submissions/'+cases[0]['submission'])
    if role=='teacher':
     expect(page.get_by_role('heading',name='原卷批改依据')).to_be_visible()
     expect(page.locator('.visual-quotes blockquote')).to_contain_text('376')
     page.get_by_role('button',name='查看图片',exact=True).click();expect(page.locator('.answer-file-preview')).to_be_visible()
    else:
     expect(page.get_by_text('视觉联验：已对照原卷；空白交人工，其余换算正确。',exact=True)).to_be_visible()
     expect(page.locator('.visual-evidence')).to_have_count(0)
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'horizontal overflow'
    page.screenshot(path=str(output/(role+'-published.png')),full_page=True)
    page.reload()
    expect(page.get_by_text('视觉联验：已对照原卷；空白交人工，其余换算正确。',exact=True)).to_be_visible()
    if role=='teacher':
     page.goto(site['origin']+'/app/assignments/'+cases[0]['assignment'])
     expect(page.get_by_label('选择方式')).to_have_value('vision')
     page.screenshot(path=str(output/'teacher-mode.png'),full_page=True)
    assert not errors, 'Browser JavaScript error'
    result['roles'].append(role)
 result['success']=True;(output/'result.json').write_text(json.dumps(result),encoding='utf8');print(json.dumps(result))
if __name__=='__main__':main()
