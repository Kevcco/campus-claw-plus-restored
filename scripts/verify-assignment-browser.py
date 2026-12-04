"""AFF-SC-01..06: real default HTTPS browser, disposable installation only."""
import json
import http.client
import os
import re
import socket
import ssl
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parent.parent
fixture = Path(sys.argv[1]).resolve()
assert fixture.parent == root / 'output' and fixture.name == 'assignment-frontend-fixture'
state = fixture / 'output/local-system'
info = json.loads((state / 'installation.json').read_text(encoding='utf-8'))
assert info['directory'] == str(state) and re.fullmatch(r'campus-local-[a-f0-9]{12}', info['id'])
seed = json.loads((state / 'seed.json').read_text(encoding='utf-8'))
origin = info['url']
evidence = root / 'reports/changes/06-assignment'
evidence.mkdir(parents=True, exist_ok=True)
proof = {'at': datetime.now(timezone.utc).isoformat(), 'scope': '真实默认HTTPS/Firefox/Go/MySQL；仅独立测试安装', 'cases': [], 'screenshots': [], 'exit_code': 1}
compose = ['docker', 'compose', '--project-name', info['id'], '--env-file', str(state / 'compose.env'), '-f', str(fixture / 'compose.yaml'), '-f', str(state / 'override.json'), '-f', str(state / 'seed-overlay.json')]
def command(args, **kwargs):
    result = subprocess.run(args, capture_output=True, text=True, **kwargs)
    assert result.returncode == 0, 'Isolated fixture command failed; no credential output retained'
    return result.stdout.strip()
def sql(statement):
    return command(compose + ['exec', '-T', 'mysql', 'sh', '-c', 'MYSQL_PWD="$(cat /input/root-password)" mysql --protocol=socket -uroot --database=campus_local --batch --skip-column-names'], input=statement)
def mark(name):
    proof['cases'].append(name)
    print(name, flush=True)

assert any(u['username'] == 'student-a2' for u in seed['users'])
sql('START TRANSACTION; DELETE FROM submission_idempotency; DELETE FROM task_outbox; DELETE FROM tasks; DELETE FROM submissions; DELETE FROM assignments; COMMIT;')
with sync_playwright() as pw:
    runtime = Path(pw.firefox.executable_path)
    if not runtime.exists():
        runtime = max(runtime.parents[2].glob('firefox-*/firefox/firefox.exe'), key=lambda p: int(p.parents[1].name.split('-')[1]))
    profile = state / 'assignment-browser'
    command([sys.executable, str(root / 'scripts/local-system-trust.py'), str(runtime.parent), str(profile), str(state / 'ca.pem')], cwd=fixture)
    context = pw.firefox.launch_persistent_context(str(profile), executable_path=str(runtime), headless=True, ignore_https_errors=False,
        viewport={'width': 1440, 'height': 900}, firefox_user_prefs={'network.dns.forceResolve': '127.0.0.1', 'network.proxy.type': 0, 'security.enterprise_roots.enabled': False})
    context.clear_cookies()
    page = context.pages[0]
    page.set_default_timeout(15000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    def shot(name, width=1440):
        page.set_viewport_size({'width': width, 'height': 900 if width == 1440 else 800})
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Horizontal overflow: ' + name
        file = name + '-' + str(width) + '.png'
        page.screenshot(path=evidence / file, full_page=True)
        proof['screenshots'].append(file)
    def login(username, destination=None):
        user = next(u for u in seed['users'] if u['username'] == username)
        page.goto(origin + (destination or '/login'))
        expect(page.get_by_role('heading', name='登录你的账号')).to_be_visible()
        page.get_by_label('用户名').fill(user['username'])
        page.locator('#password').fill(user['password'])
        with page.expect_response(lambda r: r.url.endswith('/auth/login') and r.status == 200) as response:
            page.get_by_role('button', name='登录', exact=True).click()
        identity = response.value.json()
        if not destination:
            expect(page.get_by_role('heading', name='班级工作台', exact=True)).to_be_visible()
        return identity
    def logout():
        page.get_by_role('navigation', name='应用导航').get_by_role('link', name='账号与班级', exact=True).click()
        page.get_by_role('button', name='退出登录', exact=True).click()
        expect(page.get_by_role('heading', name='登录你的账号')).to_be_visible()
    def api(token, path, body=None, key=None):
        return page.evaluate('''async ({token,path,body,key}) => {
          const headers={Authorization:'Bearer '+token}; if(body)headers['Content-Type']='application/json';if(key)headers['Idempotency-Key']=key;
          const r=await fetch(path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined});
          return {status:r.status,value:await r.json()};
        }''', {'token': token, 'path': path, 'body': body, 'key': key})
    try:
        teacher = login('teacher')
        page.get_by_role('link', name='查看作业', exact=True).click()
        expect(page.get_by_role('heading', name='当前班级还没有作业')).to_be_visible()
        shot('teacher-empty', 360)
        page.get_by_role('link', name='布置作业', exact=True).click()
        for width in [360, 1440]: shot('teacher-create', width)
        page.get_by_role('button', name='确认布置').click()
        expect(page.get_by_role('alert')).to_contain_text('标题')
        title = '真实作业𠮷📚 · 阅读与推理 ' + '长标题'.__mul__(50)
        description = '  请阅读课堂资料。\n说明推理过程与依据。\n<script>alert(1)</script>  '
        page.get_by_label('标题（必填）').fill(title)
        page.get_by_label('作业说明（必填）').fill(description)
        page.get_by_label('截止时间（必填）').fill((datetime.now() + timedelta(days=2)).strftime('%Y-%m-%dT%H:%M'))
        with page.expect_response(lambda r: r.url.endswith('/api/v1/assignments') and r.request.method == 'POST') as response:
            page.get_by_role('button', name='确认布置').click()
        assert response.value.status == 201
        assignment = response.value.json()
        expect(page.get_by_role('heading', name=title, exact=True)).to_be_visible()
        assert page.locator('.assignment-body').text_content() == description
        assert page.locator('.assignment-body script').count() == 0
        mark('AFF-SC-01 教师真实201布置，非法字段保留，说明转义且原文不变')
        for width in [360, 1440]: shot('teacher-assignment', width)
        logout()
        student = login('student', '/app/assignments/' + assignment['id'])
        expect(page.get_by_role('heading', name=title, exact=True)).to_be_visible()
        expect(page.get_by_role('heading', name='提交答案', exact=True)).to_be_visible()
        assert page.get_by_role('link', name='布置作业', exact=True).count() == 0
        mark('FEF-SC-01 匿名作业深链登录后恢复，学生无布置入口')
        for width in [360, 1440]: shot('student-answer', width)
        answer = '  原答案𠮷📚\n\t保留空白与换行。\n<script>alert(1)</script>  '
        page.get_by_label('文本答案（必填）').fill(answer)
        posts = []
        def lost_response(route):
            posts.append({'body': route.request.post_data, 'key': route.request.headers['idempotency-key']})
            # Preserve CA/SAN checks while resolving the test host to loopback.
            tls = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
            tls.load_verify_locations(cafile=str(state / 'ca.pem'))
            assert tls.check_hostname and tls.verify_mode == ssl.CERT_REQUIRED
            conn = http.client.HTTPSConnection('campus.test', info['port'], timeout=10, context=tls)
            conn._create_connection = lambda address, timeout, *args: socket.create_connection(('127.0.0.1', address[1]), timeout)
            try:
                conn.request('POST', '/api/v1/assignments/' + assignment['id'] + '/submissions', body=route.request.post_data.encode('utf-8'), headers=route.request.headers)
                response = conn.getresponse()
                assert response.status == 202, 'Real commit failed'
                response.read()
            finally:
                conn.close()
                route.abort('failed')
        pattern = '**/api/v1/assignments/' + assignment['id'] + '/submissions'
        page.route(pattern, lost_response)
        page.get_by_role('button', name='提交答案', exact=True).dblclick()
        expect(page.get_by_role('button', name='以原内容确认提交')).to_be_visible()
        assert len(posts) == 1
        page.unroute(pattern, lost_response)
        with page.expect_response(lambda r: r.url.endswith('/submissions') and r.request.method == 'POST') as response:
            page.get_by_role('button', name='以原内容确认提交').click()
        accepted = response.value.json()
        assert response.value.status == 202
        assert response.value.request.post_data == posts[0]['body']
        assert response.value.request.headers['idempotency-key'] == posts[0]['key']
        assert sql('SELECT COUNT(*) FROM submissions WHERE assignment_id=' + assignment['id'] + ';') == '1'
        expect(page.locator('.submission-answer')).to_have_text(answer)
        expect(page.get_by_text('待处理', exact=True)).to_be_visible()
        mark('AFF-SC-02/03 真实写入后丢弃响应，双击仅一写；手动原键原文202重放只有一条记录')
        for width in [360, 1440]: shot('student-submission', width)
        page.reload()
        expect(page.locator('.submission-answer')).to_have_text(answer)
        page.get_by_role('link', name='返回所属作业与提交记录').click()
        page.get_by_role('link', name='查看提交 ' + accepted['submission_id'], exact=True).click()
        expect(page.get_by_text('待处理', exact=True)).to_be_visible()
        mark('AFF-SC-02 刷新及按作业历史找回已保存原答案与task_id')
        # Real task failure is seeded only into this disposable 05 database.
        task_id = accepted['task_id']; assert re.fullmatch('[1-9][0-9]*', task_id)
        sql("UPDATE tasks SET version=version+1 WHERE id=" + task_id + ';')
        page.get_by_role('button', name='取消任务', exact=True).click()
        expect(page.get_by_role('alert')).to_contain_text('状态已变化')
        expect(page.get_by_role('button', name='取消任务', exact=True)).to_be_enabled()
        assert api(student['access_token'], '/api/v1/tasks/' + task_id)['value']['status'] == 'pending'
        page.get_by_role('button', name='取消任务', exact=True).click()
        expect(page.get_by_text('已取消', exact=True)).to_be_visible()
        mark('AFF-SC-04 真实旧版本409只刷新，手动新版本取消成功')
        sql("UPDATE tasks SET status='failed',attempt=1,execution_epoch=1,cancel_requested=0,error_code='EXECUTION_FAILED',version=version+1 WHERE id=" + task_id + ';')
        page.get_by_role('button', name='刷新状态', exact=True).click()
        expect(page.get_by_role('button', name='重试任务', exact=True)).to_be_visible()
        page.get_by_role('button', name='重试任务', exact=True).click()
        expect(page.get_by_text('待处理', exact=True)).to_be_visible()
        assert api(student['access_token'], '/api/v1/tasks/' + task_id)['value']['attempt'] == 1
        mark('AFF-SC-04 隔离05真实failed夹具经UI显式retry恢复pending，无生产执行器')
        sql("UPDATE tasks SET status='failed',attempt=3,execution_epoch=3,error_code='RETRY_EXHAUSTED',version=version+1 WHERE id=" + task_id + ';')
        page.get_by_role('button', name='刷新状态', exact=True).click()
        expect(page.get_by_text('重试次数已用尽', exact=True)).to_be_visible()
        assert page.get_by_role('button', name='重试任务', exact=True).count() == 0
        mark('AFF-SC-04 三次耗尽不显示重试入口')
        # Restore legal pending before restart, preserving this user's original submission.
        sql("UPDATE tasks SET status='pending',attempt=1,execution_epoch=1,error_code=NULL,version=version+1 WHERE id=" + task_id + "; UPDATE task_outbox SET delivery_state='pending' WHERE task_id=" + task_id + ';')
        command(compose + ['up', '-d', '--no-deps', '--force-recreate', '--wait', '--wait-timeout', '60', 'backend', 'frontend'], timeout=120)
        page.reload(); expect(page.locator('.submission-answer')).to_have_text(answer)
        expect(page.get_by_text('待处理', exact=True)).to_be_visible()
        mark('AFF-SC-02 默认backend/frontend保留卷重建后，原答案和真实任务仍可读取')
        # Independent task fetch failure keeps the already verified submission visible.
        page.route('**/api/v1/tasks/' + task_id, lambda route: route.abort('failed'))
        page.get_by_role('button', name='刷新状态', exact=True).click()
        expect(page.get_by_role('button', name='重试读取', exact=True)).to_be_visible()
        expect(page.locator('.submission-answer')).to_have_text(answer)
        shot('task-read-error', 360)
        page.unroute('**/api/v1/tasks/' + task_id)
        page.get_by_role('button', name='重试读取', exact=True).click()
        expect(page.get_by_text('待处理', exact=True)).to_be_visible()
        mark('AFF-SC-06 任务区连接失败保留已确认原答案，手动读取恢复')
        logout()
        other = login('student-a2')
        for resource in ['submissions/' + accepted['submission_id'], 'tasks/' + task_id]:
            assert api(other['access_token'], '/api/v1/' + resource)['status'] == 404
        mine = api(other['access_token'], '/api/v1/assignments/' + assignment['id'] + '/submissions')['value']
        assert mine['total'] == 0
        mark('AFF-SC-05 同班他人私有提交/任务404，提交列表只含本人')
        logout()
        outsider = login('student-b')
        for resource in ['assignments/' + assignment['id'], 'submissions/' + accepted['submission_id'], 'tasks/' + task_id]:
            assert api(outsider['access_token'], '/api/v1/' + resource)['status'] == 404
        page.goto(origin + '/app/assignments/' + assignment['id'])
        expect(page.get_by_role('alert')).to_contain_text('记录不存在或当前不可查看')
        mark('AFF-SC-05 两班真实账号跨班作业/提交/任务均404，页面统一不可访问')
        logout(); teacher = login('teacher')
        page.goto(origin + '/app/assignments/' + assignment['id'])
        page.get_by_role('link', name='查看提交 ' + accepted['submission_id'], exact=True).click()
        expect(page.locator('.submission-answer')).to_have_text(answer)
        expect(page.get_by_text('待处理', exact=True)).to_be_visible()
        assert page.get_by_role('button', name='取消任务', exact=True).count() == 0
        mark('AFF-SC-01/04 教师按作业查看全班提交，任务只读')
        page.get_by_role('navigation', name='应用导航').get_by_role('link', name='账号与班级', exact=True).click()
        page.get_by_role('button', name='切换班级', exact=True).click()
        page.get_by_label('目标班级ID').fill(outsider['principal']['class_id'])
        page.get_by_role('button', name='确认切换', exact=True).click()
        expect(page.get_by_role('heading', name='班级资料', exact=True)).to_be_visible()
        assert page.locator('.submission-answer').count() == 0
        page.goto(origin + '/app/submissions/' + accepted['submission_id'])
        expect(page.get_by_role('alert')).to_contain_text('记录不存在或当前不可查看')
        mark('AFF-SC-05 教师真实切班清除旧提交内容，旧深链重新鉴权404')
        logout(); login('student')
        writes=[]
        def count_write(request):
            if request.method == 'POST' and '/api/v1/assignments' in request.url: writes.append(request.url)
        page.on('request', count_write)
        page.goto(origin + '/app/assignments/new')
        expect(page.get_by_role('heading', name='当前不可操作')).to_be_visible()
        assert not writes
        mark('AFF-SC-01 学生直访布置页没有业务写请求')
        assert not errors, 'Browser application exception'
        proof['browser'] = context.browser.version
        proof['exit_code'] = 0
    finally:
        context.close()
        sql('UPDATE sessions SET revoked=1;')
        (evidence / 'real-browser.json').write_text(json.dumps(proof, ensure_ascii=False, indent=2), encoding='utf-8')
