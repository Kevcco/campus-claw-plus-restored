"""Read current classroom rubrics and verify real pages without changing user work."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from local_classroom_rehearsal import ROOT, firefox_executable

site=json.loads((ROOT/'output/classroom-local/site.json').read_bytes())
ready=json.loads(Path(site['ready']).read_bytes())
users=json.loads((Path(ready['private_directory'])/'accounts.json').read_bytes())
origin=site['origin'];out=ROOT/'output/classroom-local/rubric-readback';out.mkdir(exist_ok=True)
evidence={'paid_model_calls':0,'writes':0,'assignments':[]}
with tempfile.TemporaryDirectory(dir=ROOT/'output',prefix='rubric-readback-') as tmp,sync_playwright() as pw:
    binary=firefox_executable(pw)
    for role in ('teacher','student'):
        profile=Path(tmp)/'output/local-system'/role
        subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile),
            str(ROOT/'output/classroom-local/localhost.pem')],cwd=tmp,capture_output=True,check=True)
        with pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,
            viewport={'width':1500,'height':950},firefox_user_prefs={'network.proxy.type':0}) as browser:
            page=browser.pages[0];page.goto(origin+'/login')
            page.get_by_label('用户名').fill(users[role]['username']);page.locator('#password').fill(users[role]['password'])
            with page.expect_response(lambda r:r.request.method=='POST' and r.url.endswith('/auth/login')) as login:
                page.get_by_role('button',name='登录',exact=True).click()
            token=login.value.json()['access_token'];expect(page.locator('.desk-rail')).to_be_visible()
            page.goto(origin+'/app/assignments');expect(page.locator('.assignment-list a').first).to_be_visible()
            links=page.locator('.assignment-list a').evaluate_all('(items)=>items.map(a=>a.getAttribute("href"))')
            for index,path in enumerate(links[:3] if role=='teacher' else links[:1]):
                assignment=path.rsplit('/',1)[1]
                result=page.evaluate('''async ({token,id})=>{const r=await fetch('/api/v1/assignments/'+id+'/rubric',
                  {headers:{Authorization:'Bearer '+token}});return {status:r.status,data:await r.json()}}''',{'token':token,'id':assignment})
                if role=='student':
                    assert result['status']==403
                    page.goto(origin+path);expect(page.get_by_role('heading',name='作业要求',exact=True)).to_be_visible()
                    assert page.locator('.rubric-section').count()==0
                    page.screenshot(path=out/'student-assignment.png',full_page=True)
                    continue
                assert result['status']==200
                standard=result['data'];page.goto(origin+path)
                expect(page.locator('.rubric-state')).to_have_text('已保存' if standard['rubric_version'] else '未设置')
                if standard['rubric_version']:
                    for row in standard['criteria']:
                        expect(page.locator('.saved-rubric li > span').filter(has_text=row['description'])).to_be_visible()
                    expect(page.get_by_role('button',name='保存评分标准')).to_have_count(0)
                page.reload();expect(page.locator('.rubric-state')).to_have_text('已保存' if standard['rubric_version'] else '未设置')
                page.goto(origin+'/app/assignments');page.goto(origin+path)
                expect(page.locator('.rubric-state')).to_have_text('已保存' if standard['rubric_version'] else '未设置')
                a=page.locator('.assignment-requirements').bounding_box();b=page.locator('.rubric-section').bounding_box()
                assert b['y']>=a['y']+a['height'], 'Details should flow vertically'
                if page.get_by_text('还没有提交记录。',exact=True).count():
                    expect(page.locator('.assignment-pagination')).to_have_count(0)
                page.screenshot(path=out/f'teacher-{index}-desktop.png',full_page=True)
                page.set_viewport_size({'width':390,'height':844})
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                page.screenshot(path=out/f'teacher-{index}-mobile.png',full_page=True)
                page.set_viewport_size({'width':1500,'height':950})
                if index==0 and standard['rubric_version']:
                    page.get_by_role('button',name='修改评分标准',exact=True).click()
                    rows=page.locator('.learning-rubric-row')
                    expect(rows).to_have_count(len(standard['criteria']))
                    for i,row in enumerate(standard['criteria']):
                        expect(rows.nth(i).locator('input').first).to_have_value(row['description'])
                        assert float(rows.nth(i).locator('input').nth(1).input_value())==row['max_score']/100
                    page.screenshot(path=out/'teacher-edit-desktop.png',full_page=True)
                    page.set_viewport_size({'width':390,'height':844})
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                    page.screenshot(path=out/'teacher-edit-mobile.png',full_page=True)
                    page.get_by_role('button',name='取消修改',exact=True).click()
                    page.reload();expect(page.locator('.rubric-state')).to_have_text('已保存')
                    page.set_viewport_size({'width':1500,'height':950})
                    unchanged=page.evaluate('''async ({token,id})=>{const r=await fetch('/api/v1/assignments/'+id+'/rubric',
                      {headers:{Authorization:'Bearer '+token}});return await r.json()}''',{'token':token,'id':assignment})
                    assert unchanged==standard
                    evidence['edit_prefilled_cancel_preserved']=True
                evidence['assignments'].append({'id':assignment,'saved':bool(standard['rubric_version']),
                    'items':len(standard['criteria']),'scores':[row['max_score']/100 for row in standard['criteria']],
                    'reload_and_return':True})
evidence['student_read_denied']=True
(out/'result.json').write_text(json.dumps(evidence,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(evidence,ensure_ascii=False))
