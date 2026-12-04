"""User DOCX upload/download on current HTTPS; no submission or paid request."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import uuid
from playwright.sync_api import expect, sync_playwright
from local_classroom_rehearsal import ROOT, firefox_executable

source = Path(sys.argv[1]).resolve(strict=True)
raw = source.read_bytes()
site = json.loads((ROOT/'output/classroom-local/site.json').read_bytes())
ready = json.loads(Path(site['ready']).read_bytes())
users = json.loads((Path(ready['private_directory'])/'accounts.json').read_bytes())
out = ROOT/'output/classroom-local/docx-link-fix'
with tempfile.TemporaryDirectory(dir=ROOT/'output', prefix='docx-link-browser-') as tmp, sync_playwright() as pw:
    binary = firefox_executable(pw)
    profile = Path(tmp)/'output/local-system/student'
    subprocess.run([sys.executable, str(ROOT/'scripts/local-system-trust.py'), str(binary.parent), str(profile), str(ROOT/'output/classroom-local/localhost.pem')], cwd=tmp, capture_output=True, check=True)
    with pw.firefox.launch_persistent_context(str(profile), executable_path=str(binary), headless=True,
            viewport={'width':1500,'height':950}, firefox_user_prefs={'network.proxy.type':0}) as browser:
        page = browser.pages[0]
        page.goto(site['origin']+'/login')
        page.get_by_label('用户名').fill(users['student']['username'])
        page.locator('#password').fill(users['student']['password'])
        with page.expect_response(lambda r:r.request.method=='POST' and r.url.endswith('/auth/login')) as login:
            page.get_by_role('button',name='登录',exact=True).click()
        token=login.value.json()['access_token']
        expect(page.locator('.desk-rail')).to_be_visible()
        for label in ('学习助手','我的技能','MCP 工具'):
            expect(page.locator('.desk-rail').get_by_role('link',name=label,exact=True)).to_be_visible()
        page.goto(site['origin']+'/app/assignments/3')
        expect(page.locator('.answer-upload input')).to_be_enabled()
        def call(path,method='GET'):
            return page.evaluate('''async ({path,method,token})=>{const r=await fetch(path,{method,
              headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
              ...(method==='POST'?{body:'{}'}:{})});return {status:r.status,data:await r.json()}}''',
              {'path':path,'method':method,'token':token})
        route='/api/v1/assignments/3/files'
        before=call(route);assert before['status']==200
        baseline={f['id'] for f in before['data']};assert len(baseline)<6,'User draft slots full; preserved'
        name='check-'+uuid.uuid4().hex[:8]+'-'+source.name
        owned=None
        try:
            with page.expect_response(lambda r:r.request.method=='POST' and r.url.endswith('/files'),timeout=60000) as upload:
                page.locator('.answer-upload input').set_input_files({'name':name,'mimeType':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','buffer':raw})
            assert upload.value.status==200,'Original DOCX upload rejected'
            f=upload.value.json();owned=f['id'];assert owned not in baseline
            assert f['sha256']==hashlib.sha256(raw).hexdigest() and len(f['text'])==27020
            expect(page.get_by_text('文件已保存并识别。全文超过自动批改的 20,000 字符范围，可提交原件由老师批阅。',exact=True)).to_be_visible()
            card=page.locator('.answer-file').filter(has_text=name)
            with page.expect_download() as downloaded:card.get_by_role('button',name='下载原件').click()
            saved=Path(tmp)/'download.docx';downloaded.value.save_as(saved);assert saved.read_bytes()==raw
            page.screenshot(path=out/'uploaded.png',full_page=True)
            page.reload();expect(card).to_be_visible()
            reread=call(route);stored=next(item for item in reread['data'] if item['id']==owned)
            assert stored['text']==f['text']
            result={'upload_status':200,'original_bytes':len(raw),'characters':len(f['text']),
                    'original_sha256':f['sha256'],'download_identical':True,'reload_persisted':True,
                    'paid_model_calls':0,'submissions_created':0,'long_content_notice':True}
        finally:
            if owned is not None and owned not in baseline:
                assert call('/api/v1/assignment-files/'+owned+'/remove','POST')['status']==200
        after=call(route);assert {f['id'] for f in after['data']}==baseline
        result['test_file_removed']=True;result['existing_drafts_preserved']=True
        assert source.read_bytes()==raw
        (out/'browser-result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
        print(json.dumps(result),flush=True)
