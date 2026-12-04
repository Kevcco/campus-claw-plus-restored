"""One-shot default HTTPS/Firefox/provider acceptance; no substituted API data."""
import hashlib
import json
import re
import sqlite3
import subprocess
import sys
import time
import traceback
import zipfile
from pathlib import Path
from urllib.parse import urlsplit
from xml.sax.saxutils import escape
from playwright.sync_api import sync_playwright, expect
from semantic_browser_citation import document_citation

config = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
root, fixture, artifacts, work = [Path(config[k]).resolve() for k in ['root', 'directory', 'artifacts', 'work']]
assert fixture.parent == root / 'output/identity-wiring'
assert artifacts.parent == root / 'output/semantic-default-browser'
assert work.parent == fixture and re.fullmatch(r'campus-wiring-[0-9a-f]{12}', config['id'])
origin, source = config['origin'], config['source']
version = config.get('version', 1)
assert version in [1, 2, 3, 4, 5, 6, 7]
assert re.fullmatch(r'https://campus\.test:[0-9]+', origin)
seed = json.loads((fixture / 'document-seed.json').read_text(encoding='utf-8'))
private = [u['password'] for u in seed['users']]
issued = []
proof = {'exit_code': 1, 'scope': 'one-shot real default HTTPS/Firefox/provider, not C3',
         'tls_errors_ignored': False, 'cases': [], 'screenshots': [], 'page_errors': [], 'responses': []}
contexts = []


def redact(value):
    text = str(value)
    for secret in private:
        text = text.replace(secret, '<private>')
    return text


def mark(value):
    proof['cases'].append(value)
    print(value, flush=True)


def compose(args, require=True):
    result = subprocess.run(['docker', 'compose', '--project-name', config['id'], '--env-file', str(fixture / 'compose.env'),
        '--file', str(root / 'compose.yaml'), '--file', str(fixture / 'network-override.json'), *args],
        cwd=root, capture_output=True, text=True, timeout=35)
    if require:
        assert result.returncode == 0, 'Own fixture compose operation failed: ' + args[0]
    return result


with sync_playwright() as pw:
    runtime = Path(pw.firefox.executable_path)
    if not runtime.exists():
        runtime = max(runtime.parents[2].glob('firefox-*/firefox/firefox.exe'), key=lambda p: int(p.parents[1].name.split('-')[1]))

    def capture(response):
        path = urlsplit(response.url).path
        if path.startswith('/api/v1/document') or path == '/api/v1/ocr-search':
            if 'application/json' in response.headers.get('content-type', ''):
                try:
                    proof['responses'].append({'method': response.request.method.lower(), 'path': path,
                        'status': response.status, 'request_id': response.headers.get('x-request-id'), 'body': response.json()})
                except Exception:
                    pass  # The awaited operation below still requires its actual valid JSON.

    def browser(name):
        profile = work / 'output/local-system' / name
        trust = subprocess.run([sys.executable, str(root / 'scripts/local-system-trust.py'), str(runtime.parent), str(profile), str(fixture / 'ca.pem')],
            cwd=work, capture_output=True, text=True, timeout=30)
        assert trust.returncode == 0, 'Isolated NSS trust import failed'
        context = pw.firefox.launch_persistent_context(str(profile), executable_path=str(runtime), headless=True,
            ignore_https_errors=False, timeout=30000, viewport={'width': 1440, 'height': 900},
            firefox_user_prefs={'network.dns.forceResolve': '127.0.0.1', 'network.proxy.type': 0, 'security.enterprise_roots.enabled': False})
        contexts.append(context)
        page = context.pages[0]
        page.set_default_timeout(20000)
        page.on('pageerror', lambda e: proof['page_errors'].append(redact(e)))
        page.on('response', capture)
        return page

    def login(page, username):
        user = next(u for u in seed['users'] if u['username'] == username)
        page.goto(origin + '/login')
        page.get_by_label('用户名').fill(username)
        page.locator('#password').fill(user['password'])
        with page.expect_response(lambda r: r.url.endswith('/auth/login') and r.status == 200) as result:
            page.get_by_role('button', name='登录', exact=True).click()
        identity = result.value.json()
        issued.append(identity['access_token']); private.append(identity['access_token'])
        expect(page.get_by_role('heading', name='班级工作台', exact=True)).to_be_visible()
        return identity

    def api(page, identity, path, method='GET', body=None):
        return page.evaluate('''async ({token,path,method,body})=>{
          const headers={Authorization:'Bearer '+token};
          if(body!==null){headers['Content-Type']='application/json';headers['Idempotency-Key']='browser_student_rejected_01';}
          const r=await fetch(path,{method,headers,...(body===null?{}:{body:JSON.stringify(body)})});
          return {status:r.status,body:await r.json()};
        }''', {'token': identity['access_token'], 'path': path, 'method': method, 'body': body})

    def catalog(page):
        page.goto(origin + '/app/materials')
        expect(page.get_by_role('heading', name='班级资料', exact=True)).to_be_visible()
        expect(page.get_by_role('button', name='搜索', exact=True)).to_be_enabled()

    def shot(page, name):
        for width in [360, 1440]:
            page.set_viewport_size({'width': width, 'height': 900})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Horizontal overflow: ' + name
            filename = name + '-' + str(width) + '.png'
            page.screenshot(path=artifacts / filename, full_page=True)
            proof['screenshots'].append(filename)
        (artifacts / (name + '.aria.txt')).write_text(redact(page.locator('body').aria_snapshot()), encoding='utf-8')

    def search(page, mode, expected_items):
        page.get_by_label('检索方式', exact=True).select_option(mode)
        page.get_by_label('搜索内容', exact=True).fill(source)
        with page.expect_response(lambda r: urlsplit(r.url).path == '/api/v1/document-search'
                and ('mode=' + mode) in urlsplit(r.url).query) as result:
            page.get_by_role('button', name='搜索', exact=True).click()
        response = result.value
        data = response.json()
        assert response.status == 200 and data['mode'] == mode
        if expected_items is not None:
            assert len(data['items']) == expected_items
        else:
            assert version == 4 and len(data['items']) <= 1
        if data['items']:
            document_citation(data['items'][0], document_id, source)
            expect(page.locator('.material-citations')).to_contain_text(source)
        else:
            expect(page.get_by_text('没有找到匹配资料', exact=True)).to_be_visible()
        return data

    def upload_only(page, identity, title, prefix=''):
        page.goto(origin + '/app/materials/upload')
        page.get_by_label('标题').fill(title)
        page.get_by_label('资料文件').set_input_files(str(document))
        with page.expect_response(lambda r: r.request.method == 'POST' and urlsplit(r.url).path == '/api/v1/documents' and r.status == 202) as uploaded:
            page.get_by_role('button', name='上传资料', exact=True).click()
        identifier = uploaded.value.json()['id']
        expect(page.locator('.document-status-ready')).to_be_visible(timeout=40000)
        expect(page.get_by_role('heading', name='原文与出处', exact=True)).to_be_visible()
        shot(page, prefix + 'parsed-original')
        with page.expect_download() as downloaded:
            page.get_by_role('button', name='下载原件', exact=True).click()
        assert hashlib.sha256(Path(downloaded.value.path()).read_bytes()).hexdigest() == original_sha
        detail = api(page, identity, '/api/v1/documents/' + identifier)
        assert detail['status'] == 200 and detail['body']['body'] == source
        original = {'id': identifier, 'title': title, 'sha256': original_sha, 'format': 'docx', 'parsed_body_equal': True}
        proof.setdefault('originals', []).append(original)
        proof['original'] = original
        mark(prefix + '真实默认页面上传、原生解析、持久正文及原件SHA一致')
        return identifier

    def upload_and_index(page, identity, title, prefix=''):
        identifier = upload_only(page, identity, title, prefix)
        catalog(page)
        expect(page.get_by_role('button', name='更新检索', exact=True)).to_be_enabled()
        with page.expect_response(lambda r: r.request.method == 'POST' and urlsplit(r.url).path == '/api/v1/document-index/rebuilds' and r.status == 202):
            page.get_by_role('button', name='更新检索', exact=True).click()
        expect(page.get_by_text('智能检索已就绪', exact=True)).to_be_visible(timeout=30000)
        shot(page, prefix + 'index-ready')
        mark(prefix + '教师显式更新持久向量索引并真实就绪')
        return identifier

    def zoom(page, name, value):
        context = page.context
        context.close(); contexts.remove(context)
        profile = work / 'output/local-system' / name
        with sqlite3.connect(profile / 'content-prefs.sqlite') as prefs:
            assert prefs.execute('PRAGMA user_version').fetchone()[0] == 6
            for table, label in [('settings', 'browser.content.full-zoom'), ('groups', 'campus.test')]:
                if not prefs.execute('SELECT id FROM ' + table + ' WHERE name=?', (label,)).fetchone():
                    prefs.execute('INSERT INTO ' + table + '(name) VALUES (?)', (label,))
            setting = prefs.execute('SELECT id FROM settings WHERE name=?', ('browser.content.full-zoom',)).fetchone()[0]
            group = prefs.execute('SELECT id FROM groups WHERE name=?', ('campus.test',)).fetchone()[0]
            prefs.execute('DELETE FROM prefs WHERE groupID=? AND settingID=?', (group, setting))
            prefs.execute('INSERT INTO prefs(groupID,settingID,value) VALUES (?,?,?)', (group, setting, value))
        resumed = browser(name)
        resumed.goto(origin + '/app/materials')
        expect(resumed.get_by_role('heading', name='班级资料', exact=True)).to_be_visible()
        resumed.wait_for_function('innerWidth === ' + str(1440 // value))
        return resumed

    try:
        # A normal standards-based DOCX, parsed by the actual default parser.
        document = fixture / 'browser-source.docx'
        with zipfile.ZipFile(document, 'w', zipfile.ZIP_DEFLATED) as z:
            z.writestr('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
            z.writestr('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
            z.writestr('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>' + escape(source) + '</w:t></w:r></w:p></w:body></w:document>')
        original_sha = hashlib.sha256(document.read_bytes()).hexdigest()
        teacher = browser('d' if version == 4 else 't'); teacher_identity = login(teacher, 'semantic-empty-teacher')
        document_id = upload_and_index(teacher, teacher_identity, config['control_title'] if version in [5, 6, 7] else '真实智能检索浏览器验收资料', 'diagnostic-' if version == 4 else '')
        if version == 4:
            diagnostic = search(teacher, 'vector', None)
            proof['diagnostic'] = {'primary_document_id': document_id, 'primary_items': len(diagnostic['items']),
                'original_expected_one_met': len(diagnostic['items']) == 1, 'not_a_replacement_pass': True}
            shot(teacher, 'diagnostic-vector')
            mark('原title诊断仅记录实际命中，不将空结果改写为原预期一条已通过')
            assert config['control_title'] == '合成运行管线'
            teacher = browser('t'); teacher_identity = login(teacher, 'semantic-control-teacher')
            document_id = upload_and_index(teacher, teacher_identity, config['control_title'])
            proof['positive_control'] = {'document_id': document_id, 'title': config['control_title'], 'expected_items': 1}
        if version == 5:
            assert config['control_title'] == '合成运行管线'
            proof['positive_control'] = {'document_id': document_id, 'title': config['control_title'], 'expected_items': 1}
        if version in [6, 7]:
            from semantic_browser_lifecycle import run_lifecycle
            run_lifecycle({'root': root, 'fixture': fixture, 'artifacts': artifacts, 'id': config['id'],
                'page': teacher, 'identity': teacher_identity, 'compose': compose, 'proof': proof,
                'process_only': version == 7, 'lifecycle_path': config['lifecycle'], 'baseline_ready_at': time.monotonic(),
                'document_id': document_id, 'source': source, 'upload': upload_only,
                'catalog': catalog, 'shot': shot, 'mark': mark})
        else:
            search(teacher, 'vector', 1); shot(teacher, 'teacher-vector')
            search(teacher, 'hybrid', 1); shot(teacher, 'teacher-hybrid')
            teacher.locator('.material-citations a').first.focus(); teacher.keyboard.press('Enter')
            expect(teacher.get_by_role('heading', name='原文与出处', exact=True)).to_be_visible()
            expect(teacher.locator('mark')).to_have_text(source)
            mark('教师vector/hybrid真实原文出处与键盘阅读')
            student = browser('a'); student_identity = login(student, 'semantic-control-student' if version == 4 else 'semantic-empty-student'); catalog(student)
            assert student.get_by_role('button', name='更新检索', exact=True).count() == 0
            search(student, 'vector', 1); shot(student, 'student-vector')
            denied = api(student, student_identity, '/api/v1/document-index/rebuilds', 'POST', {'force': False, 'retry_job_id': None})
            assert denied['status'] == 403
            mark('同班学生真实vector出处及禁止教师写操作')
            other_teacher = browser('o'); login(other_teacher, 'semantic-other-teacher'); catalog(other_teacher)
            with other_teacher.expect_response(lambda r: r.request.method == 'POST' and urlsplit(r.url).path == '/api/v1/document-index/rebuilds' and r.status == 202):
                other_teacher.get_by_role('button', name='更新检索', exact=True).click()
            expect(other_teacher.get_by_text('智能检索已就绪', exact=True)).to_be_visible(timeout=20000)
            other = browser('b'); other_identity = login(other, 'semantic-other-student'); catalog(other)
            absent = api(other, other_identity, '/api/v1/documents/' + document_id)
            assert absent['status'] == 404 and source not in json.dumps(absent, ensure_ascii=False)
            search(other, 'vector', 0); shot(other, 'other-class-empty')
            mark('外班真实404和空索引零泄露且无模型发送')
            catalog(teacher)
            teacher = zoom(teacher, 't', 2)
            assert teacher.evaluate("getComputedStyle(document.documentElement).zoom") in ['1', 'normal']
            assert teacher.evaluate('document.documentElement.scrollWidth <= innerWidth')
            teacher.screenshot(path=artifacts / 'native-200.png', full_page=True); proof['screenshots'].append('native-200.png')
            teacher = zoom(teacher, 't', 1)
            proof['native_zoom'] = {'setting': 'browser.content.full-zoom', 'value': 2, 'before_css_width': 1440,
                'after_css_width': 720, 'css_zoom': 1, 'restored_css_width': 1440, 'profile_isolated': True}
            mark('默认真实页面原生200%及恢复100%，无横向溢出')
            compose(['stop', '--timeout', '15', 'model-gateway'])
            teacher.get_by_label('检索方式', exact=True).select_option('vector'); teacher.get_by_label('搜索内容', exact=True).fill(source)
            with teacher.expect_response(lambda r: urlsplit(r.url).path == '/api/v1/document-search' and 'mode=vector' in urlsplit(r.url).query) as unavailable:
                teacher.get_by_role('button', name='搜索', exact=True).click()
            assert unavailable.value.status in [503, 504]
            teacher.get_by_role('button', name='改用关键词搜索', exact=True).click()
            expect(teacher.locator('.material-citations')).to_contain_text(source)
            shot(teacher, 'model-down-explicit-keyword')
            compose(['start', 'model-gateway'])
            for _ in range(30):
                if compose(['exec', '-T', 'model-gateway', 'python', '-I', '-B', '/app/gateway_main.py', '--probe'], require=False).returncode == 0:
                    break
                time.sleep(.2)
            else:
                raise AssertionError('Gateway health did not recover without provider dispatch')
            mark('真实模型网关停机明确失败，用户显式关键词可用，网关探针恢复')
        assert proof['page_errors'] == []
        proof['exit_code'] = 0
    except Exception as error:
        proof['error'] = redact(error)
        (artifacts / 'failure.txt').write_text(redact(traceback.format_exc()), encoding='utf-8')
        for i, context in enumerate(contexts):
            try:
                if context.pages:
                    filename = 'failure-' + str(i) + '.png'
                    context.pages[0].screenshot(path=artifacts / filename, full_page=True)
                    proof['screenshots'].append(filename)
            except Exception:
                pass
        print(redact(error), flush=True)
    finally:
        (fixture / 'semantic-browser-private.json').write_text(json.dumps(issued), encoding='utf-8')
        for context in contexts:
            try:
                context.close()
            except Exception:
                pass
        (artifacts / 'results.json').write_text(json.dumps(proof, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
sys.exit(proof['exit_code'])
