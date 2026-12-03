"""GQ-02: real role-separated browser review of phone-image regression."""
import json,re,subprocess,sys,tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from local_classroom_rehearsal import firefox_executable
ROOT=Path(__file__).resolve().parents[1]

def main():
 work=Path(sys.argv[1]).resolve();assert work.is_relative_to(ROOT/'output/vision-model')
 site=json.loads((work/'site.json').read_bytes());users=json.loads((work/'accounts.json').read_bytes())
 report=json.loads((work/'phone-live-v1/result.json').read_bytes());assert report['success']
 marker=sys.argv[2] if len(sys.argv)>2 else 'phone-browser-v1';assert re.fullmatch(r'phone-browser-v[1-9][0-9]*',marker)
 case=report['cases'][0];out=work/marker;out.mkdir(exist_ok=False)
 result={'success':False,'paid_calls':0,'roles':[]}
 with tempfile.TemporaryDirectory(dir=work,prefix='browser-phone-') as folder,sync_playwright() as pw:
  binary=firefox_executable(pw)
  for role in ('teacher','student'):
   profile=Path(folder)/'output/local-system'/role
   subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile),str(ROOT/'output/classroom-local/localhost.pem')],cwd=folder,capture_output=True,check=True)
   with pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,viewport={'width':1440,'height':1000},ignore_https_errors=False,firefox_user_prefs={'network.proxy.type':0}) as browser:
    page=browser.pages[0];errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(site['origin']+'/login');page.get_by_label('用户名').fill(users[role]['username']);page.locator('#password').fill(users[role]['password']);page.get_by_role('button',name='登录',exact=True).click();expect(page.locator('.desk-rail')).to_be_visible()
    page.goto(site['origin']+'/app/submissions/'+case['accepted']['submission_id'])
    feedback='复验已对照原件：376÷100=3.76，单位换算及过程正确。'
    expect(page.get_by_text(feedback,exact=True)).to_be_visible()
    if role=='teacher':
     expect(page.locator('.visual-quotes')).to_contain_text('376 ÷ 100 = 3.76')
     page.get_by_text('查看模型读取的完整作答',exact=True).click()
     expect(page.locator('.visual-evidence pre')).to_contain_text('376')
    else:expect(page.locator('.visual-evidence')).to_have_count(0)
    page.get_by_role('button',name='查看图片',exact=True).click();expect(page.locator('.answer-file-preview')).to_be_visible()
    for width,height in ((1440,1000),(390,844)):
     page.set_viewport_size({'width':width,'height':height})
     assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
     page.screenshot(path=str(out/f'{role}-feedback-{width}.png'),full_page=True)
    page.reload();expect(page.get_by_text(feedback,exact=True)).to_be_visible()
    page.goto(site['origin']+'/app/assignments/'+case['assignment'])
    if role=='teacher':
     control=page.get_by_label('选择方式');expect(control).to_have_value('vision')
     for width,height in ((1440,1000),(390,844)):
      page.set_viewport_size({'width':width,'height':height});control.focus()
      metrics=control.evaluate('(el)=>({height:el.getBoundingClientRect().height,font:getComputedStyle(el).fontSize,appearance:getComputedStyle(el).appearance})')
      assert metrics['height']>=48 and metrics['appearance']=='none'
      assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
      page.screenshot(path=str(out/f'teacher-mode-{width}.png'),full_page=True)
     # Exercise actual key selection without persisting a different mode.
     control.press('Home');expect(control).to_have_value('ocr');control.press('ArrowDown');expect(control).to_have_value('vision')
     failed=json.loads((work/'free-page-failure-v1/result.json').read_bytes())
     page.goto(site['origin']+'/app/submissions/'+failed['submission'])
     panel=page.locator('.visual-evidence');expect(panel).to_contain_text('本次没有将原卷交给视觉模型')
     expect(panel).not_to_contain_text('qwen3-vl-plus');expect(panel).not_to_contain_text('以上为模型从卷面读取')
     page.screenshot(path=str(out/'teacher-before-model-failure.png'),full_page=True)
    else:expect(page.get_by_label('选择方式')).to_have_count(0)
    assert not errors;result['roles'].append(role)
 result['success']=True;(out/'result.json').write_text(json.dumps(result),encoding='utf8');print(json.dumps(result))

if __name__=='__main__':main()
