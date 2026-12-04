"""Current Docker HTTPS: owned temporary uploads only; never submit or call a model."""
import hashlib
import io
import json
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path
from PIL import Image
from playwright.sync_api import expect, sync_playwright
from local_classroom_rehearsal import ROOT, firefox_executable
from check_assignment_files_browser import fixtures

site=json.loads((ROOT/'output/classroom-local/site.json').read_bytes())
ready=json.loads(Path(site['ready']).read_bytes())
users=json.loads((Path(ready['private_directory'])/'accounts.json').read_bytes())
origin=site['origin'];out=ROOT/'output/classroom-local/answer-image-fix';out.mkdir(exist_ok=True)
evidence={'paid_model_calls':0,'submissions_created':0,'formats':[]}
blank=io.BytesIO();Image.new('RGB',(160,100),'white').save(blank,format='PNG')
with tempfile.TemporaryDirectory(dir=ROOT/'output',prefix='answer-image-check-') as tmp,sync_playwright() as pw:
    binary=firefox_executable(pw);profile=Path(tmp)/'output/local-system/student'
    subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile),
        str(ROOT/'output/classroom-local/localhost.pem')],cwd=tmp,capture_output=True,check=True)
    with pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,
        viewport={'width':1500,'height':950},firefox_user_prefs={'network.proxy.type':0}) as browser:
        page=browser.pages[0];page.set_default_timeout(15000);page.goto(origin+'/login')
        page.get_by_label('用户名').fill(users['student']['username']);page.locator('#password').fill(users['student']['password'])
        with page.expect_response(lambda r:r.request.method=='POST' and r.url.endswith('/auth/login')) as login:
            page.get_by_role('button',name='登录',exact=True).click()
        token=login.value.json()['access_token'];expect(page.locator('.desk-rail')).to_be_visible()
        page.goto(origin+'/app/assignments');page.locator('.assignment-list a').first.click()
        expect(page.locator('.answer-upload input')).to_be_enabled()
        assignment=page.url.rsplit('/',1)[1]
        def api(path,method='GET'):
            return page.evaluate('''async ({path,method,token})=>{const r=await fetch(path,{method,
              headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
              ...(method==='POST'?{body:'{}'}:{})});return {status:r.status,data:await r.json()}}''',
              {'path':path,'method':method,'token':token})
        route='/api/v1/assignments/'+assignment+'/files'
        before=api(route);assert before['status']==200
        baseline={f['id'] for f in before['data']};assert len(baseline)<6,'All draft slots in use; user files preserved'
        owned=set();prefix='local-check-'+uuid.uuid4().hex[:8]+'-'
        try:
            page.screenshot(path=out/'student-desktop.png',full_page=True)
            encoded_text=[('utf16le.txt',b'\xff\xfe'+'答案 42\r\n'.encode('utf-16-le')),
                          ('utf16be.txt',b'\xfe\xff'+'答案 42\r\n'.encode('utf-16-be'))]
            handwriting=(ROOT/'output/classroom-local/assignment-diagnostic/image-2.jpg').read_bytes()
            for name,data in fixtures()+encoded_text+[('handwriting.jpg',handwriting),('unrecognized.png',blank.getvalue())]:
                name=prefix+name
                with page.expect_response(lambda r:r.request.method=='POST' and r.url.endswith('/files'),timeout=65000) as uploaded:
                    page.locator('.answer-upload input').set_input_files(dict(name=name,mimeType='application/octet-stream',buffer=data))
                assert uploaded.value.status==200,name+' upload failed'
                f=uploaded.value.json();owned.add(f['id']);assert f['id'] not in baseline
                assert f['sha256']==hashlib.sha256(data).hexdigest()
                fallback=name.endswith('unrecognized.png')
                expected='3.76' if name.endswith('handwriting.jpg') else '42'
                assert (not f['text']) if fallback else (expected in f['text'])
                card=page.locator('.answer-file').filter(has_text=name)
                expect(card).to_be_visible();expect(page.locator('#submission-answer')).to_have_value('')
                expect(page.locator('#answer-error')).to_have_text('')
                with page.expect_download() as download: card.get_by_role('button',name='下载原件').click()
                dest=Path(tmp)/name;download.value.save_as(dest);assert dest.read_bytes()==data
                if fallback:
                    page.reload();expect(card).to_be_visible();expect(page.locator('#submission-answer')).to_have_value('')
                    expect(card).to_contain_text('需老师批阅')
                    expect(page.get_by_role('button',name='提交答案',exact=True)).to_be_enabled()
                    page.screenshot(path=out/'image-only-desktop.png',full_page=True)
                    page.set_viewport_size({'width':390,'height':844})
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                    page.screenshot(path=out/'image-only-mobile.png',full_page=True)
                    page.set_viewport_size({'width':1500,'height':950})
                card.get_by_role('button',name='移除附件').click();expect(card).to_have_count(0);owned.remove(f['id'])
                evidence['formats'].append({'format':name.rsplit('.',1)[1],'ocr_fallback':fallback,'original_bytes_equal':True,'draft_removed':True})
                print(('OCR fallback' if fallback else name.rsplit('.',1)[1])+' original/download verified',flush=True)
        finally:
            # Remove only IDs newly returned by this run, never user draft files.
            for file_id in owned:
                assert file_id not in baseline
                assert api('/api/v1/assignment-files/'+file_id+'/remove','POST')['status']==200
        after=api(route);assert after['status']==200 and {f['id'] for f in after['data']}==baseline
        evidence['existing_drafts_preserved']=True
(out/'result.json').write_text(json.dumps(evidence,ensure_ascii=False,indent=2),encoding='utf-8')
print('Current HTTPS: five formats, UTF-16 LE/BE, handwriting and unrecognized PNG; drafts preserved; zero submissions or model calls')
