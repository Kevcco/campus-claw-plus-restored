"""DI-SC-11/13/18/19: real HTTPS browser on an owned, disposable OCR candidate."""
import hashlib
import http.client
import json
import socket
import ssl
import subprocess
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

config = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
root, run, evidence, state = [Path(config[k]) for k in ['root', 'dir', 'evidence', 'state']]
origin = config['origin']
info = json.loads((evidence / 'ready.json').read_text(encoding='utf-8'))
proof = {'exit_code': 1, 'tls_errors_ignored': False, 'cases': [], 'screenshots': []}
errors = []
def mark(value):
    proof['cases'].append(value)
    print(value, flush=True)

with sync_playwright() as pw:
    runtime = Path(pw.firefox.executable_path)
    if not runtime.exists():
        runtime = max(runtime.parents[2].glob('firefox-*/firefox/firefox.exe'), key=lambda p: int(p.parents[1].name.split('-')[1]))
    profile = state / 'ocr-browser'
    trust = subprocess.run([sys.executable, str(root / 'scripts/local-system-trust.py'), str(runtime.parent), str(profile), str(state / 'ca.pem')], cwd=run, capture_output=True, text=True)
    assert trust.returncode == 0, 'Isolated Firefox trust import failed'
    context = pw.firefox.launch_persistent_context(str(profile), executable_path=str(runtime), headless=True, ignore_https_errors=False,
        viewport={'width': 1440, 'height': 900}, firefox_user_prefs={'network.dns.forceResolve': '127.0.0.1', 'network.proxy.type': 0, 'security.enterprise_roots.enabled': False})
    page = context.pages[0]
    page.set_default_timeout(20000)
    page.on('pageerror', lambda e: errors.append(str(e)))
    def visit(document=None):
        page.goto(origin + '/samples.html?page=ocr-live&document=' + (document or info['document_id']) + '&other_class=' + info['class_b'])
    def login(user):
        visit()
        expect(page.get_by_role('heading', name='登录校对工作台')).to_be_visible()
        page.get_by_label('用户名').fill(user)
        page.get_by_label('密码').fill('test-only-' + user)
        with page.expect_response(lambda r: r.url.endswith('/auth/login') and r.status == 200) as result:
            page.get_by_role('button', name='登录', exact=True).click()
        return result.value.json()
    def logout():
        page.get_by_role('button', name='退出登录', exact=True).click()
        expect(page.get_by_role('heading', name='登录校对工作台')).to_be_visible()
    def shot(name):
        for width in [360, 1440]:
            page.set_viewport_size({'width': width, 'height': 900})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), name + ': horizontal overflow'
            path = name + '-' + str(width) + '.png'
            page.screenshot(path=evidence / path, full_page=True)
            proof['screenshots'].append(path)
    def api(identity, suffix):
        return page.evaluate('''async ({token,path}) => {const r=await fetch(path,{headers:{Authorization:'Bearer '+token}});return {status:r.status,body:await r.json()}}''',
            {'token': identity['access_token'], 'path': '/api/v1/documents/' + info['document_id'] + '/' + suffix})
    def download(file):
        with page.expect_download() as pending:
            page.get_by_role('button', name='下载原件对照').click()
        data = Path(pending.value.path()).read_bytes()
        assert hashlib.sha256(data).digest() == hashlib.sha256((run / 'fixtures' / file).read_bytes()).digest()
    try:
        student = login('student-a')
        expect(page.get_by_role('alert')).to_contain_text('不存在')
        assert page.locator('textarea').count() == 0
        assert api(student, 'ocr')['status'] == 404
        mark('DI-SC-11/18 同班学生在核对发布前真实404，无教师写控件')
        logout()
        teacher = login('teacher-a')
        expect(page.get_by_role('button', name='开始识别', exact=True)).to_be_visible()
        download('development-positive.pdf')
        page.get_by_role('button', name='开始识别', exact=True).click()
        expect(page.get_by_text('操作已接收。请刷新查看识别状态。')).to_be_visible()
        for _ in range(100):
            if page.locator('textarea').count(): break
            page.wait_for_timeout(300)
            refresh = page.get_by_role('button', name='刷新状态', exact=True)
            if refresh.is_enabled(): refresh.click()
        expect(page.get_by_label('本页正文（必填）')).to_be_visible()
        original = api(teacher, 'ocr-source')
        assert original['status'] == 200 and len(original['body']['pages']) == 4
        mark('DI-SC-13/19 浏览器显式开始识别，经真实native私有HTTP/Go worker/SQL读回四页及原始词框')
        shot('teacher-native-source')
        first_text = page.get_by_label('本页正文（必填）').input_value()
        corrected = '  教师真实核对𠮷📚\n' + first_text
        page.get_by_label('本页正文（必填）').fill(corrected)
        page.get_by_role('checkbox').check()
        (evidence / 'drop-review').write_text('', encoding='utf-8')
        def lose_committed_response(route):
            tls = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
            tls.load_verify_locations(cafile=str(state / 'ca.pem'))
            assert tls.check_hostname and tls.verify_mode == ssl.CERT_REQUIRED
            port = int(origin.rsplit(':', 1)[1])
            connection = http.client.HTTPSConnection('campus.test', port, timeout=15, context=tls)
            connection._create_connection = lambda address, timeout, *args: socket.create_connection(('127.0.0.1', address[1]), timeout)
            try:
                connection.request('POST', '/api/v1/documents/' + info['document_id'] + '/ocr-reviews', body=route.request.post_data.encode('utf-8'), headers=route.request.headers)
                response = connection.getresponse()
                assert response.status == 201, 'Actual review did not commit'
                response.read()
            finally:
                connection.close()
            route.abort('failed')
        review_pattern = '**/api/v1/documents/' + info['document_id'] + '/ocr-reviews'
        page.route(review_pattern, lose_committed_response)
        page.get_by_role('button', name='确认并发布新版本').dblclick()
        expect(page.get_by_role('button', name='核对原提交结果')).to_be_visible()
        expect(page.get_by_label('本页正文（必填）')).to_be_disabled()
        assert api(teacher, 'ocr-revisions/2')['status'] == 200
        shot('committed-response-lost')
        page.unroute(review_pattern, lose_committed_response)
        page.get_by_role('button', name='核对原提交结果').click()
        expect(page.get_by_text('版本 2 已发布，本班学生可阅读。', exact=True)).to_be_visible()
        assert api(teacher, 'ocr-source') == original
        assert api(teacher, 'ocr-revisions/1')['body']['pages'][0]['text'] == first_text
        assert api(teacher, 'ocr-revisions/3')['status'] == 404
        mark('DI-SC-18 真实201保存后丢回执，手动原键原文重放只有版本2，原始识别与旧版本不漂移')
        page.reload()
        expect(page.get_by_label('本页正文（必填）')).to_have_value(corrected)
        mark('DI-SC-13 真实HttpOnly刷新Cookie恢复会话并回看已保存正文')
        page.get_by_label('本页正文（必填）').fill('切班后不得残留的私有草稿')
        page.get_by_role('button', name='切换到验收二班').click()
        expect(page.get_by_role('alert')).to_contain_text('不存在')
        assert page.locator('textarea').count() == 0
        assert '切班后不得残留的私有草稿' not in page.locator('body').inner_text()
        mark('DI-SC-11 真实身份切班使旧班资料404，卸载校对草稿及旧词框')
        logout()
        student = login('student-a')
        expect(page.get_by_role('heading', name='正文版本 2')).to_be_visible()
        expect(page.locator('.ocr-draft pre')).to_have_text(corrected)
        assert page.locator('textarea').count() == 0 and page.get_by_role('checkbox').count() == 0
        assert api(student, 'ocr-source')['status'] == 403
        assert page.get_by_role('button', name='下载原件对照').count() == 0
        shot('student-published')
        mark('DI-SC-11/18 学生读取真实发布版本，原始识别403且无校对控件；未ready的PDF不展示不可用下载')
        logout()
        login('student-b')
        expect(page.get_by_role('alert')).to_contain_text('不存在')
        assert page.locator('.ocr-draft').count() == 0
        mark('DI-SC-11 另一班学生真实404，不暴露正文或版本存在性')
        logout()
        login('teacher-a')
        for image in info['images']:
            visit(image['id'])
            expect(page.get_by_role('button', name='开始识别', exact=True)).to_be_visible()
            download(image['file'])
            page.get_by_role('button', name='开始识别', exact=True).click()
            expect(page.get_by_text('操作已接收。请刷新查看识别状态。')).to_be_visible()
            for _ in range(60):
                if page.locator('textarea').count(): break
                page.wait_for_timeout(300)
                refresh = page.get_by_role('button', name='刷新状态', exact=True)
                if refresh.is_enabled(): refresh.click()
            expect(page.get_by_label('本页正文（必填）')).to_be_visible()
            assert page.get_by_label('本页正文（必填）').input_value()
            shot('native-image-' + image['file'].split('.')[-1])
            page.get_by_role('checkbox').check()
            page.get_by_role('button', name='确认并发布新版本').click()
            expect(page.get_by_text('版本 2 已发布，本班学生可阅读。', exact=True)).to_be_visible()
        mark('DI-SC-13/16 PNG及JPEG真实原件下载SHA一致，显式识别后读回native词框/正文')
        logout()
        login('student-a')
        for image in info['images']:
            visit(image['id'])
            expect(page.get_by_role('heading', name='正文版本 2')).to_be_visible()
            assert page.locator('textarea').count() == 0
            download(image['file'])
        mark('DI-SC-11/18 图片经教师核对发布后，同班学生真实PNG/JPEG下载逐字SHA一致')
        assert errors == [], 'Browser page errors'
        proof['exit_code'] = 0
    finally:
        proof['page_errors'] = errors
        (evidence / 'browser-results.json').write_bytes((json.dumps(proof, ensure_ascii=False, indent=2) + '\n').encode())
        context.close()
if proof['exit_code'] != 0: raise SystemExit(1)
