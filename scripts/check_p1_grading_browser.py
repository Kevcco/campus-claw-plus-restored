"""Reuse completed real submissions; recommendation/publication/correction, no paid sends."""
import json,subprocess,sys,tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from local_classroom_rehearsal import firefox_executable
import evaluate_p1_quality as q

def main():
 c=q.Client();work=q.ROOT/'output/vision-model/p1-20261129';out=work/'grading-browser-v1';out.mkdir(exist_ok=False)
 formal=json.loads((q.EVAL/'quality-formal-v1/result.json').read_bytes());assert formal['success']
 cells=[next(x for x in formal['cells'] if x['id']==ident and x['path']=='C') for ident in ('formal-01','formal-08')]
 assert [x['validation']['score'] for x in cells]==[100,50]
 report={'success':False,'model_sends':0,'viewports':[],'budget_before':c.budget()};errors=[]
 with tempfile.TemporaryDirectory(dir=work,prefix='grading-ui-') as tmp,sync_playwright() as pw:
  binary=firefox_executable(pw)
  for role in ('teacher','student'):
   profile=Path(tmp)/'output/local-system'/role
   subprocess.run([sys.executable,str(q.ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile),str(q.ROOT/'output/classroom-local/localhost.pem')],cwd=tmp,capture_output=True,check=True)
   with pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,viewport={'width':1440,'height':1000},ignore_https_errors=False,firefox_user_prefs={'network.proxy.type':0}) as browser:
    page=browser.pages[0];page.on('pageerror',lambda e:errors.append(str(e)))
    def deny_paid(route):
     if route.request.method=='POST':report['model_sends']+=1;route.abort()
     else:route.continue_()
    for pattern in ('**/messages','**/file-submissions','**/explanation'):page.route(pattern,deny_paid)
    page.goto(c.site['origin']+'/login');page.get_by_label('用户名').fill(c.users[role]['username']);page.locator('#password').fill(c.users[role]['password']);page.get_by_role('button',name='登录',exact=True).click();expect(page.locator('.desk-rail')).to_be_visible()
    for cell in cells:
     sid=cell['public_submission'];path='/api/v1/submissions/'+sid+'/grade';page.goto(c.site['origin']+'/app/submissions/'+sid)
     if role=='teacher':
      expect(page.get_by_role('heading',name='批改与复核')).to_be_visible();panel=page.locator('.grading-route');panel.get_by_role('button',name='检查附件并推荐').click();expect(panel).to_contain_text('此检查不调用模型',timeout=15000)
      grade_before=c.api(path,'teacher');panel.get_by_role('button',name='后续提交采用此方式').click();expect(panel.get_by_role('status')).to_contain_text('已采用');assert c.api(path,'teacher')==grade_before
      recommendation=c.api('/api/v1/submissions/'+sid+'/grading-route','teacher');settings_path='/api/v1/assignments/'+recommendation['assignment_id']+'/visual-grading';settings=c.api(settings_path,'teacher');assert not settings['auto_available']
      c.api(settings_path,'teacher',{'mode':'auto','expected_version':settings['version']},method='PUT',want=503);assert c.api(settings_path,'teacher')==settings
      c.api('/api/v1/submissions/'+sid+'/grading-route',want=403);c.api('/api/v1/submissions/'+sid+'/grading-route','visitor',want=403)
      page.get_by_role('button',name='采用 AI 建议并发布',exact=True).click();expect(page.get_by_role('button',name='已采用 AI 建议并发布')).to_be_visible()
      published=c.api(path)['published'];assert published['review']['total_score']==int(cell['validation']['score']*100)
      for other in ('peer','visitor'):c.api(path,other,want=404)
     else:
      expect(page.get_by_role('heading',name='成绩与反馈')).to_be_visible();expect(page.locator('.grading-route')).to_have_count(0);expect(page.locator('.learning-published')).to_contain_text(str(int(cell['validation']['score'])))
      if cell['id']=='formal-08':
       page.get_by_text('查看并订正',exact=True).click();page.get_by_label('订正文',exact=True).fill('18和24的公因数是1、2、3、6，最大公约数是6；上次漏写了公因数列表。');page.get_by_role('button',name='保存订正',exact=True).click();expect(page.get_by_role('status').filter(has_text='订正已保存')).to_be_visible()
     for width in (360,1440,1920):
      page.set_viewport_size({'width':width,'height':1000});page.evaluate('scrollTo(0,0)');assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=str(out/(role+'-'+cell['id']+'-'+str(width)+'.png')),full_page=True);report['viewports'].append([role,cell['id'],width])
     page.reload();expect(page.get_by_role('heading',name='批改与复核' if role=='teacher' else '成绩与反馈')).to_be_visible()
 report.update(success=not errors and report['model_sends']==0,budget_after=c.budget(),page_errors=errors,publication_and_student_readback=True,correction_refresh=True)
 assert report['budget_before']==report['budget_after'];(out/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8');assert report['success'];print('Grading browser complete')
if __name__=='__main__':main()
