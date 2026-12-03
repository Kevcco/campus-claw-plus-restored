"""DI-SC-13/18/19: real default images, HTTPS and Firefox; no SQL/mock page."""
import hashlib
import http.client
import importlib.metadata
import json
import socket
import sqlite3
import ssl
import subprocess
import sys
import traceback
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

config = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
root, fixture, evidence, work = [Path(config[k]).resolve() for k in ['root', 'directory', 'artifacts', 'work']]
assert fixture.parent == root / 'output/identity-wiring'
assert evidence.parent == root / 'output/playwright'
assert work.parent == fixture
origin = config['origin']
seed = json.loads((fixture / 'document-seed.json').read_text(encoding='utf-8'))
private = [u['password'] for u in seed['users']]
proof = {'exit_code': 1, 'tls_errors_ignored': False, 'scope': '真实默认生产页面/HTTPS/身份/MySQL/native OCR',
         'cases': [], 'screenshots': [], 'page_errors': [], 'replay': {}, 'playwright': importlib.metadata.version('playwright')}
contexts = []

def redact(value):
    text = str(value)
    for secret in private:
        text = text.replace(secret, '<redacted>')
    return text

def mark(value):
    proof['cases'].append(value)
    print(value, flush=True)

with sync_playwright() as pw:
    runtime = Path(pw.firefox.executable_path)
    if not runtime.exists():
        runtime = max(runtime.parents[2].glob('firefox-*/firefox/firefox.exe'), key=lambda p: int(p.parents[1].name.split('-')[1]))

    def browser(name):
        profile = work / 'output/local-system' / name[0]
        trust = subprocess.run([sys.executable, str(root / 'scripts/local-system-trust.py'), str(runtime.parent), str(profile), str(fixture / 'ca.pem')], cwd=work, capture_output=True, text=True)
        assert trust.returncode == 0, 'Isolated NSS trust import failed'
        context = pw.firefox.launch_persistent_context(str(profile), executable_path=str(runtime), headless=True, ignore_https_errors=False, timeout=30000,
            viewport={'width': 1440, 'height': 900}, firefox_user_prefs={'network.dns.forceResolve': '127.0.0.1', 'network.proxy.type': 0, 'security.enterprise_roots.enabled': False})
        contexts.append(context)
        page = context.pages[0]
        page.set_default_timeout(20000)
        page.on('pageerror', lambda e: proof['page_errors'].append(redact(e)))
        return page

    def snapshot(page, name):
        (evidence / (name + '.aria.txt')).write_text(redact(page.locator('body').aria_snapshot()), encoding='utf-8')

    def login(page, username):
        user = next(u for u in seed['users'] if u['username'] == username)
        page.goto(origin + '/login')
        expect(page.get_by_role('heading', name='登录你的账号')).to_be_visible()
        snapshot(page, 'login-' + username)
        page.get_by_label('用户名').fill(user['username'])
        page.locator('#password').fill(user['password'])
        with page.expect_response(lambda r: r.url.endswith('/auth/login') and r.status == 200) as response:
            page.get_by_role('button', name='登录', exact=True).click()
        identity = response.value.json()
        private.append(identity['access_token'])
        expect(page.get_by_role('heading', name='班级工作台', exact=True)).to_be_visible()
        return identity

    def api(page, identity, path):
        return page.evaluate('''async ({token,path})=>{const r=await fetch(path,{headers:{Authorization:'Bearer '+token}});return {status:r.status,body:await r.json()}}''',
                             {'token': identity['access_token'], 'path': path})

    def restart_with_native_zoom(page, name, value):
        context = page.context
        context.close()
        contexts.remove(context)
        profile = work / 'output/local-system' / name[0]
        database = profile / 'content-prefs.sqlite'
        assert database.is_file() and profile.parent == work / 'output/local-system'
        with sqlite3.connect(database) as preferences:
            assert preferences.execute('PRAGMA user_version').fetchone()[0] == 6
            setting_name, domain = 'browser.content.full-zoom', urlsplit(origin).hostname
            setting = preferences.execute('SELECT id FROM settings WHERE name=?', (setting_name,)).fetchall()
            assert len(setting) <= 1
            if not setting:
                preferences.execute('INSERT INTO settings(name) VALUES (?)', (setting_name,))
                setting = preferences.execute('SELECT id FROM settings WHERE name=?', (setting_name,)).fetchall()
            group = preferences.execute('SELECT id FROM groups WHERE name=?', (domain,)).fetchall()
            assert len(group) <= 1
            if not group:
                preferences.execute('INSERT INTO groups(name) VALUES (?)', (domain,))
                group = preferences.execute('SELECT id FROM groups WHERE name=?', (domain,)).fetchall()
            setting, group = setting[0][0], group[0][0]
            changed = preferences.execute('UPDATE prefs SET value=? WHERE groupID=? AND settingID=?', (float(value), group, setting)).rowcount
            assert changed in (0, 1)
            if not changed:
                preferences.execute('INSERT INTO prefs(groupID,settingID,value) VALUES (?,?,?)', (group, setting, float(value)))
            assert preferences.execute('SELECT value FROM prefs WHERE groupID=? AND settingID=?', (group, setting)).fetchall() == [(value,)]
        resumed = browser(name)
        with resumed.expect_response(lambda r: r.url.endswith('/auth/refresh') and r.status == 200) as refreshed:
            resumed.goto(fixed_url)
        identity = refreshed.value.json()
        private.append(identity['access_token'])
        expect(resumed.get_by_role('heading', name='正文版本 2', exact=True)).to_be_visible()
        resumed.wait_for_function('innerWidth === ' + str(1440 // value))
        return resumed, identity

    def shot(page, name):
        for width in [360, 1440]:
            page.set_viewport_size({'width': width, 'height': 900})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Horizontal overflow: ' + name
            path = name + '-' + str(width) + '.png'
            page.screenshot(path=evidence / path, full_page=True)
            proof['screenshots'].append(path)

    def upload(page, name, title):
        page.goto(origin + '/app/materials/upload')
        expect(page.get_by_role('heading', name='上传资料', exact=True)).to_be_visible()
        page.get_by_label('标题').fill(title)
        page.get_by_label('资料文件').set_input_files(str(name))
        with page.expect_response(lambda r: r.url.endswith('/api/v1/documents') and r.status == 202) as response:
            page.get_by_role('button', name='上传资料', exact=True).click()
        doc = response.value.json()
        expect(page.get_by_role('heading', name=title, exact=True)).to_be_visible()
        return doc['id']

    def recognize(page, document_id):
        page.get_by_role('link', name='识别与校对', exact=True).click()
        expect(page.get_by_role('heading', name='识别与校对', exact=True)).to_be_visible()
        snapshot(page, 'before-ocr-' + document_id)
        page.get_by_role('button', name='开始识别', exact=True).click()
        for _ in range(150):
            if page.locator('textarea').count():
                break
            page.wait_for_timeout(300)
            refresh = page.get_by_role('button', name='刷新状态', exact=True)
            if refresh.is_enabled():
                refresh.click()
        expect(page.get_by_label('本页正文（必填）')).to_be_visible()

    def download(page, expected):
        with page.expect_download() as pending:
            page.get_by_role('button', name='下载原件对照', exact=True).click()
        assert hashlib.sha256(Path(pending.value.path()).read_bytes()).digest() == hashlib.sha256(expected.read_bytes()).digest()

    try:
        teacher_page = browser('teacher')
        teacher = login(teacher_page, 'browser-ocr-teacher')
        title = '浏览器扫描PNG ' + '课程𠮷' * 20
        png = root / 'document-parser/testdata/ocr-v1/development-positive/dev-01.png'
        document_id = upload(teacher_page, png, title)
        path = '/api/v1/documents/' + document_id
        cross = browser('other-class')
        other = login(cross, 'browser-ocr-student-b')
        cross.goto(origin + '/app/materials/documents/' + document_id + '/ocr')
        expect(cross.get_by_role('alert')).to_contain_text('不存在')
        assert cross.locator('textarea').count() == 0
        mark('默认资料上传页面真实创建PNG；跨班学生404且无校对内容')
        student_page = browser('student')
        student = login(student_page, 'browser-ocr-student-a')
        student_page.goto(origin + '/app/materials/documents/' + document_id + '/ocr')
        expect(student_page.get_by_role('alert')).to_contain_text('不存在')
        assert student_page.locator('textarea').count() == 0
        mark('本班学生在发布前也无法读取原始识别或使用教师控件')
        recognize(teacher_page, document_id)
        original = api(teacher_page, teacher, path + '/ocr-source')
        assert original['status'] == 200 and len(original['body']['pages']) == 1
        proof['original_formats'] = [{'format': 'png', 'sources': [p['source'] for p in original['body']['pages']]}]
        assert proof['original_formats'][0]['sources'] == ['ocr']
        teacher_page.get_by_text('查看原始词框与置信度', exact=True).click()
        expect(teacher_page.get_by_role('list', name='原始词框')).to_be_visible()
        download(teacher_page, png)
        shot(teacher_page, 'teacher-native-png')
        mark('默认识别页显式排队后读回真实native词框；原件下载SHA一致，360/1440无溢出')
        first = teacher_page.get_by_label('本页正文（必填）').input_value()
        corrected = '浏览器校对出处𠮷😀\n' + first
        teacher_page.get_by_label('本页正文（必填）').fill(corrected)
        teacher_page.get_by_role('checkbox').check()
        pending_review = {}

        def lose_response(route):
            body = route.request.post_data.encode('utf-8')
            pending_review.update(key=route.request.headers['idempotency-key'], body=body)
            tls = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
            tls.load_verify_locations(cafile=str(fixture / 'ca.pem'))
            connection = http.client.HTTPSConnection('campus.test', int(origin.rsplit(':', 1)[1]), timeout=15, context=tls)
            connection._create_connection = lambda address, timeout, *args: socket.create_connection(('127.0.0.1', address[1]), timeout)
            try:
                connection.request('POST', path + '/ocr-reviews', body=body, headers=route.request.headers)
                response = connection.getresponse()
                assert response.status == 201, 'Actual review commit failed'
                response.read()
            finally:
                connection.close()
            route.abort('failed')

        pattern = '**' + path + '/ocr-reviews'
        teacher_page.route(pattern, lose_response)
        teacher_page.get_by_role('button', name='确认并发布新版本', exact=True).dblclick()
        expect(teacher_page.get_by_role('button', name='核对原提交结果', exact=True)).to_be_visible()
        expect(teacher_page.get_by_label('本页正文（必填）')).to_be_disabled()
        teacher_page.unroute(pattern, lose_response)
        with teacher_page.expect_request(lambda r: r.url.endswith(path + '/ocr-reviews')) as replay:
            teacher_page.get_by_role('button', name='核对原提交结果', exact=True).click()
        proof['replay']['same_key'] = replay.value.headers['idempotency-key'] == pending_review['key']
        proof['replay']['same_body'] = replay.value.post_data.encode('utf-8') == pending_review['body']
        expect(teacher_page.get_by_text('版本 2 已发布，本班学生可阅读。', exact=True)).to_be_visible()
        state = api(teacher_page, teacher, path + '/ocr')['body']
        proof['replay']['latest_revision'] = state['latest_revision']
        assert state['latest_revision'] == 2 and api(teacher_page, teacher, path + '/ocr-revisions/3')['status'] == 404
        assert api(teacher_page, teacher, path + '/ocr-source') == original
        mark('真实201后丢回执，默认页面原键原文核对只有revision2，原始识别未改写')
        teacher_page.reload()
        expect(teacher_page.get_by_label('本页正文（必填）')).to_have_value(corrected)
        mark('默认页面用真实HttpOnly Cookie刷新恢复并找回已保存校对正文')
        teacher_page.get_by_label('本页正文（必填）').fill('切班必须卸载的私有草稿')
        teacher_page.get_by_role('navigation', name='应用导航').get_by_role('link', name='账号与班级', exact=True).click()
        teacher_page.get_by_role('button', name='切换班级', exact=True).click()
        teacher_page.get_by_label('目标班级ID').fill(other['principal']['class_id'])
        teacher_page.get_by_role('button', name='确认切换', exact=True).click()
        expect(teacher_page.get_by_role('heading', name='班级资料', exact=True)).to_be_visible()
        assert '切班必须卸载的私有草稿' not in teacher_page.locator('body').inner_text()
        assert api(teacher_page, teacher, path + '/ocr')['status'] == 401
        mark('默认账号页真实切班，旧token401，校对草稿与词框卸载')
        student_page.goto(origin + '/app/materials')
        student_page.get_by_label('关键词').fill('浏览器校对出处𠮷😀')
        student_page.get_by_role('button', name='搜索', exact=True).click()
        student_page.get_by_role('link', name=title, exact=True).click()
        expect(student_page.get_by_role('heading', name='正文版本 2', exact=True)).to_be_visible()
        expect(student_page.get_by_role('complementary', name='已核对出处')).to_be_visible()
        expect(student_page.locator('.ocr-draft pre')).to_have_text(corrected)
        assert student_page.locator('textarea').count() == 0 and student_page.get_by_role('checkbox').count() == 0
        download(student_page, png)
        shot(student_page, 'student-fixed-citation')
        mark('默认联合检索包含真实OCR结果，固定版本/页码出处逐字核对，学生无校对控件且原件SHA保持')
        fixed_url = student_page.url
        with student_page.expect_response(lambda r: r.url.endswith('/auth/refresh') and r.status == 200) as refreshed:
            student_page.reload()
        student = refreshed.value.json()
        private.append(student['access_token'])
        expect(student_page.get_by_role('heading', name='正文版本 2', exact=True)).to_be_visible()
        expect(student_page.locator('.ocr-draft pre')).to_have_text(corrected)
        assert student_page.url == fixed_url
        mark('固定版本地址刷新可回看原校对内容')
        # Firefox's own persisted site zoom. Playwright's synthetic key events
        # do not activate browser chrome shortcuts in this headless build.
        # Change only this closed, disposable profile; retain its real cookies.
        student_page.set_viewport_size({'width': 1440, 'height': 900})
        before = student_page.evaluate('innerWidth')
        student_page, student = restart_with_native_zoom(student_page, 'student', 2)
        after = student_page.evaluate('innerWidth')
        assert abs(before / after - 2) < .05, 'Native 200% zoom was not reached'
        assert student_page.evaluate("getComputedStyle(document.body).zoom === '1'")
        proof['native_zoom'] = {'setting': 'browser.content.full-zoom', 'value': 2, 'before_css_width': before, 'after_css_width': after, 'css_zoom': 1, 'profile_isolated': True}
        assert student_page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        student_page.screenshot(path=evidence / 'student-native-200.png', full_page=True)
        proof['screenshots'].append('student-native-200.png')
        student_page.keyboard.press('Tab')
        assert student_page.evaluate("document.activeElement !== document.body")
        student_page, student = restart_with_native_zoom(student_page, 'student', 1)
        assert student_page.evaluate('innerWidth') == before
        proof['native_zoom']['restored_css_width'] = before
        mark('默认完整工作台原生200%与键盘焦点通过')
        cross.goto(origin + '/app/materials/documents/' + document_id + '/ocr/revisions/2')
        expect(cross.get_by_role('alert')).to_contain_text('不存在')
        assert cross.locator('.ocr-draft').count() == 0
        mark('发布后另一班学生仍404，原始识别和正文均不暴露')
        assert api(student_page, student, path + '/ocr-source')['status'] == 403
        # Return the actual teacher session to A through the production account
        # form, then exercise both remaining original formats through the picker.
        teacher_page.get_by_role('navigation', name='应用导航').get_by_role('link', name='账号与班级', exact=True).click()
        teacher_page.get_by_role('button', name='切换班级', exact=True).click()
        teacher_page.get_by_label('目标班级ID').fill(teacher['principal']['class_id'])
        with teacher_page.expect_response(lambda r: r.url.endswith('/auth/switch-class') and r.status == 200) as switched:
            teacher_page.get_by_role('button', name='确认切换', exact=True).click()
        teacher = switched.value.json()
        private.append(teacher['access_token'])
        expect(teacher_page.get_by_role('heading', name='班级资料', exact=True)).to_be_visible()
        for file, expected_sources in [
            (root / 'document-parser/testdata/ocr-v1/development-positive/dev-02.jpg', ['ocr']),
            (root / 'document-parser/testdata/ocr-mixed-v2/mixed.pdf', ['text_layer', 'ocr', 'text_layer']),
        ]:
            extra_id = upload(teacher_page, file, '浏览器原件 ' + file.name)
            recognize(teacher_page, extra_id)
            extra_path = '/api/v1/documents/' + extra_id
            source = api(teacher_page, teacher, extra_path + '/ocr-source')
            sources = [p['source'] for p in source['body']['pages']] if source['status'] == 200 else []
            proof['original_formats'].append({'format': file.suffix[1:], 'sources': sources})
            assert source['status'] == 200 and sources == expected_sources, f'{file.suffix}: HTTP {source["status"]}, sources {sources}'
            download(teacher_page, file)
            if len(expected_sources) > 1:
                teacher_page.get_by_label('当前页').select_option('1')
                expect(teacher_page.get_by_role('heading', name='校对文字 · 第 2 页', exact=True)).to_be_visible()
            teacher_page.get_by_role('checkbox').check()
            teacher_page.get_by_role('button', name='确认并发布新版本', exact=True).click()
            expect(teacher_page.get_by_text('版本 2 已发布，本班学生可阅读。', exact=True)).to_be_visible()
            student_page.goto(origin + '/app/materials/documents/' + extra_id + '/ocr/revisions/2')
            expect(student_page.get_by_role('heading', name='正文版本 2', exact=True)).to_be_visible()
            download(student_page, file)
            shot(student_page, 'student-original-' + file.suffix[1:])
        mark('默认上传/识别/发布/学生下载覆盖JPEG及混合PDF；混合页实际文字层优先、缺文字页OCR')
        cross.get_by_role('navigation', name='应用导航').get_by_role('link', name='账号与班级', exact=True).click()
        with cross.expect_response(lambda r: r.url.endswith('/auth/logout') and r.status == 204):
            cross.get_by_role('button', name='退出登录', exact=True).click()
        expect(cross.get_by_role('heading', name='登录你的账号')).to_be_visible()
        login(cross, 'browser-ocr-teacher-b')
        cross.goto(origin + '/app/materials/documents/' + document_id + '/ocr')
        expect(cross.get_by_role('alert')).to_contain_text('不存在')
        assert cross.locator('textarea').count() == 0
        mark('另一班教师同样不能读取或校对本班资料')
        assert proof['page_errors'] == []
        proof['exit_code'] = 0
    except BaseException:
        proof['error'] = redact(traceback.format_exc())
        print(proof['error'], file=sys.stderr)
    finally:
        for context in contexts:
            context.close()
        (evidence / 'results.json').write_text(redact(json.dumps(proof, ensure_ascii=False, indent=2)) + '\n', encoding='utf-8')
if proof['exit_code'] != 0:
    raise SystemExit(1)
