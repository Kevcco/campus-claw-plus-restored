"""VI-04 real trusted Firefox: auto upload, editing, reload, submit, teacher read.
One image transcription and one ordinary grading submission; no paid replay.
"""
import json,subprocess,sys,tempfile,time
from pathlib import Path
from datetime import datetime,timedelta,timezone
from playwright.sync_api import sync_playwright,expect
from local_classroom_rehearsal import firefox_executable
import visual_acceptance_client as clients

def main():
 work=Path(sys.argv[1]).resolve();clients.WORK=work;c=clients.Client()
 folder=work/'transcription-browser-v1';folder.mkdir(exist_ok=False)
 report={'success':False,'budget_before':c.budget(),'image_send_started':False,'submit_started':False}
 def save():(folder/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
 save();a=c.api('/api/v1/assignments','teacher',{'title':'图片上传页面验收','description':'把376厘米换算成米，并写出换算过程。','deadline':(datetime.now(timezone.utc)+timedelta(hours=12)).isoformat(timespec='milliseconds').replace('+00:00','Z')},want=201)
 report['assignment']=a['id'];save()
 c.api('/api/v1/assignments/'+a['id']+'/rubric','teacher',{'assignment_version':1,'criteria':[{'criterion_id':'1','max_score':10000,'description':'过程与结果3.76米正确得10000，否则0。'}]},want=201)
 edited='1米=100厘米\n376÷100=3.76\n376厘米=3.76米\n已对照原图确认。'
 with tempfile.TemporaryDirectory(dir=work,prefix='transcription-browser-') as tmp,sync_playwright() as pw:
  binary=firefox_executable(pw);users=json.loads((work/'accounts.json').read_bytes())
  for role in ('student','teacher'):
   profile=Path(tmp)/'output/local-system'/role
   subprocess.run([sys.executable,str(clients.ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile),str(clients.ROOT/'output/classroom-local/localhost.pem')],cwd=tmp,capture_output=True,check=True)
   with pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,viewport={'width':1440,'height':1000},ignore_https_errors=False,firefox_user_prefs={'network.proxy.type':0}) as browser:
    page=browser.pages[0];errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(c.site['origin']+'/login');page.get_by_label('用户名').fill(users[role]['username']);page.locator('#password').fill(users[role]['password']);page.get_by_role('button',name='登录',exact=True).click();expect(page.locator('.desk-rail')).to_be_visible()
    if role=='student':
     page.goto(c.site['origin']+'/app/assignments/'+a['id']);expect(page.get_by_role('heading',name='提交答案')).to_be_visible()
     report['image_send_started']=True;save()
     page.locator('input[type=file]').set_input_files(str(Path(sys.argv[2]).resolve()))
     editor=page.get_by_label('识别文字（可修改）');expect(editor).to_be_visible(timeout=80000);expect(editor).to_contain_text('')
     assert '3.76' in editor.input_value() and '376' in editor.input_value()
     expect(page.get_by_text('Qwen 识别完成',exact=True)).to_be_visible()
     page.get_by_role('button',name='查看图片',exact=True).click();expect(page.locator('.answer-file-preview')).to_be_visible()
     for width,height in ((1440,1000),(390,844)):
      page.set_viewport_size({'width':width,'height':height});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=str(folder/f'student-image-{width}.png'),full_page=True)
     page.set_viewport_size({'width':1440,'height':1000});editor.fill(edited)
     expect(page.get_by_role('button',name='提交答案',exact=True)).to_be_disabled()
     page.get_by_role('button',name='保存文字',exact=True).click();expect(page.get_by_text('学生已编辑',exact=True)).to_be_visible();expect(page.get_by_role('button',name='提交答案',exact=True)).to_be_enabled()
     before_reload=c.budget();page.reload();expect(page.get_by_label('识别文字（可修改）')).to_have_value(edited)
     expect(page.get_by_role('button',name='提交答案',exact=True)).to_be_enabled();assert c.budget()==before_reload
     files=c.api('/api/v1/assignments/'+a['id']+'/files');assert len(files)==1;report['file_id']=files[0]['id'];assert files[0]['text']==edited;save()
     report['submit_started']=True;save();page.get_by_role('button',name='提交答案',exact=True).click();page.wait_for_url('**/app/submissions/*',timeout=20000)
     report['submission']=page.url.rsplit('/',1)[1];save();expect(page.locator('.submission-answer')).to_contain_text(edited)
     page.screenshot(path=str(folder/'student-submitted.png'),full_page=True)
    else:
     page.goto(c.site['origin']+'/app/submissions/'+report['submission']);expect(page.locator('.submission-answer')).to_contain_text(edited)
     expect(page.get_by_text('学生已编辑',exact=True)).to_be_visible();expect(page.get_by_label('识别文字（可修改）')).to_have_count(0)
     page.get_by_text('查看 Qwen 原始识别',exact=True).click();expect(page.locator('.file-transcription details pre')).to_contain_text('376')
     page.screenshot(path=str(folder/'teacher-final-text.png'),full_page=True)
     page.reload();expect(page.locator('.submission-answer')).to_contain_text(edited)
    assert not errors
 report['budget_after']=c.budget();assert report['budget_after'][2]==report['budget_before'][2]
 sp='/api/v1/submissions/'+report['submission'];submission=c.api(sp)
 deadline=time.monotonic()+65
 while time.monotonic()<deadline:
  task=c.api('/api/v1/tasks/'+submission['task_id'])
  if task['status'] in ('succeeded','failed','cancelled'):break
  time.sleep(.5)
 assert task['status']=='succeeded';report['task_status']=task['status']
 path='/api/v1/assignment-files/'+report['file_id']+'/transcription';state=c.api(path)
 c.api(path,'student',{'version':state['version'],'text':'late change'},method='PUT',want=409)
 for role in ('peer','visitor'):c.api(path,role,want=404)
 report.update(success=True,refresh_no_charge=True,teacher_final_text=True,submitted_edit_rejected=True,budget_after=c.budget());save()
 print(json.dumps({'success':True,'browser_roles':2,'transcriptions':1,'submissions':1,'charged_micro_cny':report['budget_after'][1]-report['budget_before'][1]}))

if __name__=='__main__':main()
