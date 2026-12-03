"""Exercise the audited learning candidate in one disposable Compose project."""
from contextlib import contextmanager
import datetime
import hashlib
import http.client
from io import BytesIO
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
import time
from urllib.parse import urlencode

from local_delivery_public_audit import wait_for
from local_delivery_generation import ANSWER, EXPLANATION, GUIDE, LIVE_GUIDE_QUESTION, QUESTION, SOURCE_TEXT, SOURCE_TITLE
from local_delivery_security import seed_peer
from local_classroom_acceptance import capture_page
from semantic_formal_protocol import closed_error


def seed_answer_material(runtime, teacher, student):
    boundary = 'classroom-' + secrets.token_hex(12)
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="title"\r\n\r\n'
            f'{SOURCE_TITLE}\r\n--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="exercise.txt"\r\n'
            f'Content-Type: text/plain\r\n\r\n{SOURCE_TEXT}\r\n--{boundary}--\r\n').encode()
    protocol = teacher.http
    with socket.create_connection(('127.0.0.1', runtime.port), timeout=5) as raw:
        connection = http.client.HTTPSConnection('campus.test', runtime.port, context=protocol.context)
        try:
            connection.sock = protocol.context.wrap_socket(raw, server_hostname='campus.test')
            connection.request('POST', '/api/v1/materials', body, {
                'Content-Type': 'multipart/form-data; boundary=' + boundary,
                'Idempotency-Key': 'classroom-answer-source',
                'Authorization': 'Bearer ' + teacher.access, 'Origin': protocol.origin,
            })
            response = connection.getresponse()
            assert response.status == 201, 'Browser answer source upload HTTP ' + str(response.status)
            material = json.loads(response.read())['id']
        finally:
            connection.close()
    query = '/api/v1/search?' + urlencode({'q': QUESTION})
    wait_for(lambda: any(row['material_id'] == material and row['quote'] == SOURCE_TEXT
                         for row in student.call('GET', query, want=200)['body']['items']), seconds=12)
    return '/api/v1/materials/' + material


@contextmanager
def classroom_browser(runtime):
    from playwright.sync_api import sync_playwright

    origin = 'https://campus.test:' + str(runtime.port)
    with TemporaryDirectory(prefix='classroom-browser-', dir=runtime.directory) as directory, sync_playwright() as pw:
        executable = Path(pw.firefox.executable_path)
        if not executable.exists():
            executable = max(executable.parents[2].glob('firefox-*/firefox/firefox.exe'),
                             key=lambda path: int(path.parents[1].name.split('-')[1]))
        profile = Path(directory) / 'output/local-system/student'
        trust = subprocess.run([sys.executable, str(runtime.root / 'scripts/local-system-trust.py'),
                                str(executable.parent), str(profile), str(runtime.directory / 'ca.pem')],
                               cwd=directory, capture_output=True, timeout=30)
        assert trust.returncode == 0, 'Disposable Firefox CA import failed'
        context = pw.firefox.launch_persistent_context(str(profile), executable_path=str(executable), headless=True,
            ignore_https_errors=False, timeout=30000, firefox_user_prefs={'network.dns.forceResolve': '127.0.0.1',
            'network.proxy.type': 0, 'security.enterprise_roots.enabled': False})
        try:
            yield context.pages[0], origin
        finally:
            context.close()


def verify_teacher_review(runtime, submission, before_publish, *, has_advice=False):
    from playwright.sync_api import expect

    teacher = next(user for user in runtime.seed['users'] if user['username'] == 'semantic-teacher-1')
    with classroom_browser(runtime) as (page, origin):
        page.set_default_timeout(8000)
        page.goto(origin + '/login')
        page.get_by_label('用户名').fill(teacher['username'])
        page.locator('#password').fill(teacher['password'])
        page.get_by_role('button', name='登录', exact=True).click()
        expect(page.get_by_role('heading', name='班级工作台')).to_be_visible()
        page.goto(origin + '/app/submissions/' + submission)
        if has_advice:
            expect(page.get_by_role('heading', name=re.compile('^批改建议'))).to_be_visible()
        else:
            expect(page.get_by_text('暂时没有批改建议。', exact=True)).to_be_visible()
        page.get_by_label('Show the addition.的人工分数', exact=True).fill('55')
        page.get_by_label('复核理由', exact=True).fill('Include the addition steps.')
        path = '/api/v1/submissions/' + submission + '/grade'
        with page.expect_response(lambda row: row.url.endswith(path) and row.request.method == 'PUT') as saved:
            page.get_by_role('button', name='保存草稿', exact=True).click()
        assert saved.value.status == 200
        expect(page.get_by_text('人工复核已保存。', exact=True)).to_be_visible()
        before_publish()
        with page.expect_response(lambda row: row.url.endswith(path + '/publish')) as published:
            page.get_by_role('button', name='发布给学生', exact=True).click()
        assert published.value.status == 200
        expect(page.get_by_text('成绩与反馈已发布。', exact=True)).to_be_visible()
        return {'request_id': published.value.header_value('x-request-id')}


def verify_browser(runtime, submission, correction, generation, screenshots=None, *, live=False):
    from playwright.sync_api import expect

    student = next(user for user in runtime.seed['users'] if user['username'] == 'semantic-student')
    with classroom_browser(runtime) as (page, origin):
        page.set_default_timeout(8000)
        demo = []

        def capture(label, width=1440, height=960, focus=None):
            if screenshots:
                demo.append(capture_page(page, screenshots, label, width, height, focus=focus))

        page.goto(origin + '/login')
        expect(page.get_by_role('button', name='登录', exact=True)).to_be_visible()
        capture('01-login-desktop')
        page.get_by_label('用户名').fill(student['username'])
        page.locator('#password').fill(student['password'])
        page.get_by_role('button', name='登录', exact=True).click()
        expect(page.get_by_role('heading', name='班级工作台')).to_be_visible()
        capture('02-workspace-desktop')
        if screenshots:
            page.set_viewport_size({'width': 390, 'height': 844})
        page.goto(origin + '/app/submissions/' + submission)
        expect(page.get_by_text('Include the addition steps.', exact=True)).to_be_visible()
        page.get_by_text('查看并订正', exact=True).click()
        if generation:
            with page.expect_response(lambda r: r.url.endswith('/explanation'), timeout=65000 if live else 30000) as response:
                page.get_by_role('button', name='讲解这道错题', exact=True).click()
            assert response.value.status == 200, 'Browser explanation HTTP ' + str(response.value.status)
            explanation = EXPLANATION
            if live:
                reply = response.value.json()
                assert reply['kind'] == 'explanation' and reply['text'].strip()
                explanation = reply['text']
            expect(page.get_by_text(explanation, exact=True)).to_be_visible()
        page.get_by_label('订正文').fill(correction)
        page.get_by_role('button', name='保存订正', exact=True).click()
        expect(page.get_by_text('订正已保存。', exact=True)).to_be_visible()
        capture('03-feedback-narrow', 390, 844, page.get_by_role('heading', name='成绩与反馈'))
        if screenshots:
            page.set_viewport_size({'width': 1440, 'height': 960})
        page.get_by_role('link', name='学习助手', exact=True).click()
        page.get_by_label('一步算式').fill('84 ÷ 7 = 12')
        page.get_by_role('button', name='核对这一步', exact=True).click()
        expect(page.get_by_text('这一步成立。', exact=True)).to_be_visible()
        if generation:
            page.get_by_label('问题', exact=True).fill(QUESTION)
            with page.expect_response(lambda r: r.url.endswith('/messages')) as response:
                page.get_by_role('button', name='发送问题', exact=True).click()
            assert response.value.status == 200, 'Browser conversation HTTP ' + str(response.value.status)
            if live:
                expect(page.get_by_text('已完成', exact=True)).to_be_visible(timeout=65000)
                answer = page.locator('.learning-turns > li > p.learning-original').inner_text()
                assert answer.strip()
            else:
                answer = ANSWER
            expect(page.get_by_text(answer, exact=True)).to_be_visible()
            expect(page.get_by_role('button', name=SOURCE_TITLE, exact=True)).to_be_visible()
            page.get_by_role('button', name='读取已保存回答', exact=True).click()
            expect(page.get_by_text(answer, exact=True)).to_be_visible()
            saved = re.fullmatch(r'.*#([1-9][0-9]*):([1-9][0-9]*)', page.url)
            assert saved
            saved_path = f'/api/v1/conversations/{saved[1]}/turns/{saved[2]}'
            page.get_by_label('问题', exact=True).fill(LIVE_GUIDE_QUESTION if live else '测试引导解题')
            with page.expect_response(lambda r: r.url.endswith('/skills/guided-solving'), timeout=65000 if live else 30000) as response:
                page.get_by_role('button', name='引导解题', exact=True).click()
            assert response.value.status == 200, 'Browser guide HTTP ' + str(response.value.status)
            guide = GUIDE
            if live:
                reply = response.value.json()
                assert reply['kind'] == 'hint' and reply['text'].strip()
                guide = reply['text']
            expect(page.get_by_text(guide, exact=True)).to_be_visible()
            capture('04-assistant-desktop', focus=page.get_by_role('heading', name='学习助手'))
            sent = response.value.request
            return sent.url.removeprefix(origin), sent.post_data_json, saved_path, demo


def verify_classroom_secrets(runtime, roles, admin_image, credentials):
    for role, item in roles.items():
        entries = item['Config']['Env'] or []
        for name, value, owners in credentials:
            expected = [name + '=' + value] if role in owners else []
            matching = [entry for entry in entries if entry.startswith(name + '=') or value in entry]
            assert matching == expected, 'Unexpected private environment binding for ' + name + ' in ' + role

    private = tuple(value.encode('utf-8') for value in runtime.private if value)
    image_ids = [item['Image'] for item in roles.values()] + [admin_image]
    config = runtime.run('inspect exact classroom image configurations for private values',
                         ['image', 'inspect', *image_ids], sensitive=True)
    assert {image['Id'] for image in json.loads(config)} == set(image_ids)
    assert all(value not in config for value in private), 'Private value in classroom image configuration'
    assets = runtime.compose('read classroom frontend files for private values',
                             ['exec', '-T', 'frontend', 'tar', '-cf', '-', '-C', '/usr/share/nginx/html', '.'],
                             sensitive=True, timeout=15)
    with tarfile.open(fileobj=BytesIO(assets), mode='r:') as bundle:
        files = [item.name.removeprefix('./') for item in bundle.getmembers() if item.isfile()]
        assert 'index.html' in files and any(name.endswith('.js') for name in files)
    assert all(value not in assets for value in private), 'Private value in classroom frontend files'
    for role in roles:
        runtime.logs(role)
    return {
        'image_configs_checked': len(image_ids),
        'frontend_files_checked': len(files),
        'log_services_checked': sorted(roles),
        'credential_destinations': {name: sorted(owners) for name, _, owners in credentials},
        'private_values_exposed': False,
    }


def exercise_audited_classroom(runtime, images, principals, homepage, generation_context=None, *, security=None,
                               screenshots=None, grading_fallback=False, rehearsal=None, live_work=None, personal=False):
    assert not runtime.config['real_provider']
    generation = generation_context is not None
    assert security is None or generation
    assert screenshots is None or (security is not None and generation)
    assert not grading_fallback or (generation and security is None)
    assert rehearsal is None or (generation and security is None and not grading_fallback)
    assert live_work is None or (generation and security is None and not grading_fallback and rehearsal is None)
    assert not personal or (rehearsal is not None and live_work is None)
    live = live_work is not None or personal
    expected_builds = {'backend', 'admin', 'frontend', 'mcp'}
    if generation:
        expected_builds.add('model-gateway')
    assert set(images) == expected_builds
    assert all(re.fullmatch('sha256:[a-f0-9]{64}', value) for value in images.values())
    subnet, = runtime.subnets(1)
    ip = subnet.split('/')[0].rsplit('.', 1)[0] + '.254'
    classroom = runtime.mysql(b"SELECT id FROM classes WHERE stable_key='semantic-a';").decode().strip()
    assert re.fullmatch('[1-9][0-9]*', classroom)
    key = secrets.token_hex(32)
    runtime.private.append(key)
    credentials = [('MCP_TOKEN', key, {'backend', 'mcp'})]
    (runtime.directory / 'mcp.env').write_text('MCP_TOKEN=' + key + '\n', encoding='utf-8')
    env_values = {'MCP_PRIVATE_DIR': str(runtime.directory), 'MCP_SERVICE_IP': ip,
                  'MCP_ENABLED_CLASS_ID': classroom, 'MCP_NETWORK_SUBNET': subnet}
    override = json.loads((runtime.directory / 'override.json').read_bytes())
    override['services']['frontend'].pop('volumes')
    for role, image in images.items():
        override['services'].setdefault(role, {})['image'] = image
    if generation:
        context = Path(generation_context).resolve()
        assert context.parent == runtime.root / 'output/model-gateway-assistant'
        assert override['networks']['semantic_egress']['internal']
        assert all(volume['name'].startswith(runtime.id + '-') for volume in override['volumes'].values())
        profile = (runtime.root / 'docs/contracts/assistant-v1/deepseek-flash.profile.json').read_bytes()
        env_values.update(ASSISTANT_GATEWAY_CONTEXT=str(context), ASSISTANT_PRIVATE_DIR=str(runtime.directory))
        (runtime.directory / 'profile.json').write_bytes(profile)
        credential = os.environ.pop('CLASSROOM_VALIDATION_CHAT_KEY') if live else secrets.token_hex(32)
        runtime.private.append(credential)
        credentials.append(('GENERATION_API_KEY', credential, {'model-gateway'}))
        assert re.fullmatch('[a-zA-Z0-9_-]{16,4096}', credential)
        (runtime.directory / 'generation.env').write_text('GENERATION_API_KEY=' + credential + '\n'
            + 'GENERATION_APPROVED_PROFILE_SHA256=' + hashlib.sha256(profile).hexdigest() + '\n', encoding='utf-8')
        gateway = override['services']['model-gateway']
        gateway['entrypoint'] = ['python', '-I', '-B', '/run/local/fixture.py']
        if grading_fallback:
            gateway['entrypoint'].append('--invalid-grading')
        gateway['volumes'] = [{'type': 'bind', 'source': str(runtime.root / 'scripts/local_delivery_generation.py'),
                               'target': '/run/local/fixture.py', 'read_only': True, 'bind': {'create_host_path': False}}]
        if live:
            identity = os.environ.pop('CLASSROOM_VALIDATION_WALLET')
            assert re.fullmatch('[a-f0-9]{32}', identity)
            runtime.private.append(identity)
            gateway.setdefault('environment', {})['MODEL_BUDGET_EXPECTED_IDENTITY'] = identity
            if personal:
                gateway['entrypoint'].append('--personal-workspace')
            else:
                gateway['entrypoint'].append('--live')
                slots = live_work / 'live-slots'
                assert slots.is_dir() and not list(slots.iterdir())
                gateway['volumes'].append({'type': 'bind', 'source': str(slots), 'target': '/run/classroom-slots',
                                           'bind': {'create_host_path': False}})
            override['volumes'] = {'model-budget': {'external': True, 'name': 'campusclaw-model-budget-v1'},
                'model-binding': {'external': True, 'name': 'campusclaw-model-runtime-binding-v1'}}
            egress = runtime.id + '_semantic_egress'
            runtime.compose('stop synthetic gateway before live switch', ['stop', 'model-gateway'])
            runtime.compose('remove owned synthetic gateway', ['rm', '-f', 'model-gateway'])
            info, = json.loads(runtime.run('verify owned synthetic egress before replacement', ['network', 'inspect', egress], sensitive=True))
            assert info['Labels']['com.docker.compose.project'] == runtime.id and info['Internal'] and not info['Containers']
            runtime.run('remove only owned synthetic egress', ['network', 'rm', egress])
            override['networks']['semantic_egress']['internal'] = False
        runtime.compose_args.extend(['-f', str(runtime.root / 'compose.assistant.yaml')])
    with (runtime.directory / 'compose.env').open('a', encoding='utf-8') as env:
        for name, value in env_values.items():
            env.write(name + '=' + json.dumps(value) + '\n')
    runtime.compose_args.extend(['-f', str(runtime.root / 'compose.classroom-tools.yaml'),
                                 '-f', str(runtime.root / 'compose.audited-classroom.yaml')])
    runtime.save('override.json', override)
    runtime.compose('validate audited classroom overlays', ['--profile', 'tools', 'config', '--quiet'])
    run_offline = ['run', '--rm', '--no-deps', '-T']
    runtime.compose('reject missing candidate tables', run_offline + ['backend'], want=2, timeout=20)
    for action in ('assistant-install', 'assignment-grading-install', 'grade-review-install'):
        runtime.compose('install ' + action + ' with candidate offline admin', run_offline + ['admin', action])
    runtime.compose('reject missing public audit tables', run_offline + ['backend'], want=2, timeout=20)
    runtime.mysql((runtime.root / 'deploy/identity/public-audit-v1.sql').read_bytes())
    runtime.compose('reject missing backend MCP token', run_offline + ['-e', 'MCP_TOKEN=', 'backend'],
                    want=2, timeout=20)
    runtime.compose('reject missing independent MCP token', run_offline + ['-e', 'MCP_TOKEN=', 'mcp'],
                    want=2, timeout=20)
    if generation:
        runtime.compose('reject missing candidate generation credential',
                        run_offline + ['-e', 'GENERATION_API_KEY=', 'model-gateway'], want=1, timeout=20)
    up = ['up', '--no-build', '--pull', 'never', '-d', '--wait', '--wait-timeout', '55']
    # Reuse the fixture's reserved loopback port when replacing its frontend.
    envfile = runtime.directory / 'compose.env'
    values = envfile.read_text(encoding='utf-8').splitlines()
    assert values.count('IDENTITY_HTTPS_PORT="0"') == 1
    envfile.write_text('\n'.join(
        'IDENTITY_HTTPS_PORT="' + str(runtime.port) + '"' if line == 'IDENTITY_HTTPS_PORT="0"' else line
        for line in values) + '\n', encoding='utf-8')
    selected = ['backend', 'frontend', 'mcp']
    if generation:
        selected.append('model-gateway')
    runtime.compose('start audited classroom, real tool and same-origin frontend',
                    up + ['--force-recreate', *selected], timeout=70)
    # Record exact running artifacts and enforce that the tool network contains
    # just the host and the tool, with no published port.
    ids = runtime.compose('resolve owned audited classroom instances', ['ps', '-q']).decode().split()
    deadline = time.monotonic() + 20
    while True:
        instances = json.loads(runtime.run('inspect owned audited classroom', ['inspect', *ids], sensitive=True, timeout=4))
        roles = {item['Config']['Labels']['com.docker.compose.service']: item for item in instances}
        assert set(roles) == {'mysql', 'backend', 'frontend', 'mcp', 'document-parser', 'document-ocr', 'model-gateway'}
        pending = {role: item['State']['Health']['Status'] for role, item in roles.items()
                   if item['State']['Health']['Status'] != 'healthy'}
        if not pending:
            break
        if time.monotonic() >= deadline:
            print('Unready classroom services:', pending, flush=True)
            raise AssertionError('Classroom deployment did not become ready')
        time.sleep(1)
    for role, item in roles.items():
        assert item['Config']['Labels']['com.docker.compose.project'] == runtime.id
        assert item['Image'] == (images[role] if role in images else runtime.config['services'][role]['image'])
    assert roles['backend']['Config']['Cmd'] == ['--audited-classroom']
    tool = roles['mcp']
    network = runtime.id + '_classroom_tools'
    assert list(tool['NetworkSettings']['Networks']) == [network]
    assert tool['NetworkSettings']['Networks'][network]['IPAddress'] == ip and not tool['HostConfig']['PortBindings']
    settings = json.loads(runtime.run('inspect the owned tool network', ['network', 'inspect', network],
                                      sensitive=True))[0]
    assert settings['Internal'] and set(settings['Containers']) == {roles['backend']['Id'], tool['Id']}
    if generation:
        gateway_role = roles['model-gateway']
        assert not gateway_role['HostConfig']['PortBindings']
        gateway_networks = gateway_role['NetworkSettings']['Networks']
        assert set(gateway_networks) == {runtime.id + '_semantic_model', runtime.id + '_semantic_egress'}
        net_rows = json.loads(runtime.run('inspect gateway network isolation',
            ['network', 'inspect', *gateway_networks], sensitive=True))
        assert all(item['Internal'] == (not live or item['Name'].endswith('_semantic_model')) for item in net_rows)
        volumes = {item['Name']: item['RW'] for item in gateway_role['Mounts'] if item['Type'] == 'volume'}
        if live:
            assert volumes == {'campusclaw-model-budget-v1': True, 'campusclaw-model-runtime-binding-v1': False}
            egress, = (item for item in net_rows if item['Name'].endswith('_semantic_egress'))
            assert set(egress['Containers']) == {gateway_role['Id']}
            runtime.compose('verify authenticated DeepSeek TLS before claiming classroom', ['exec', '-T', 'model-gateway',
                'python', '-I', '-B', '-c', 'import os,sys,time; sys.path.insert(0,"/app"); from generation_main import generation_config; from generation import Provider; c=Provider(*generation_config(os.environ)).open(time.monotonic()+8); c.abort(); c.close()'], sensitive=True)
            if not personal:
                claim_path = runtime.root / 'output/assistant-test/classroom-live-v1.claim.json'
                with claim_path.open('x', encoding='utf-8') as claim:
                    json.dump({'run_id': live_work.name, 'maximum_calls': 4, 'maximum_hold_micro_cny': 835584}, claim)
                    claim.flush()
                    os.fsync(claim.fileno())
                (slots / 'armed').touch(exist_ok=False)
        else:
            assert all(name.startswith(runtime.id + '-') for name in volumes)

    teacher, student, other = principals(runtime)
    if generation:
        material_path = seed_answer_material(runtime, teacher, student)
    if rehearsal is not None:
        from local_classroom_rehearsal import hold_classroom_rehearsal

        assert homepage(runtime) == 200
        return {
            'running_images': {role: item['Image'] for role, item in roles.items()},
            'offline_admin_image': images['admin'],
            'rehearsal': hold_classroom_rehearsal(runtime, rehearsal, teacher.http, material_path, personal=personal),
        }
    anonymous = teacher.http.actor()
    assert homepage(runtime) == 200
    read = teacher.call('GET', '/api/v1/me', want=200)
    audit = teacher.call('GET', '/api/v1/audits', want=200)['body']['items']
    assert any(row['request_id'] == read['request_id'] and row['action'] == 'identity.read' for row in audit)
    closed_error(student.call('GET', '/api/v1/audits', want=403))
    assert not any(row['request_id'] == read['request_id']
                   for row in other.call('GET', '/api/v1/audits', want=200)['body']['items'])
    assignment = teacher.call('POST', '/api/v1/assignments', {
        'title': 'Audited classroom drill', 'description': 'Compute 3 + 4.',
        'deadline': (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=1)).isoformat(
            timespec='milliseconds').replace('+00:00', 'Z')}, want=201)
    record_id = assignment['request_id']
    assert re.fullmatch('[a-f0-9]{32}', record_id)
    assert runtime.mysql(("SELECT action,result FROM delivery_audit WHERE request_id='" + record_id + "';")
                         .encode()).strip() == b'assignment.create\tok'
    assignment_path = '/api/v1/assignments/' + assignment['body']['id']
    rubric = {'assignment_version': 1, 'criteria': [{'criterion_id': '1', 'max_score': 10000,
                                                     'description': 'Show the addition.'}]}
    teacher.call('POST', assignment_path + '/rubric', rubric, want=201)
    submitted = student.call('POST', assignment_path + '/submissions', {'assignment_version': 1, 'answer': '7'},
                             key='audited-classroom-submission', want=202)['body']
    grade = '/api/v1/submissions/' + submitted['submission_id'] + '/grade'
    student.call('GET', grade, want=404)
    other.call('GET', grade, want=404)
    advice_score = None
    if generation:
        task_path = '/api/v1/tasks/' + submitted['task_id']
        wait_for(lambda: student.call('GET', task_path, want=200)['body']['status']
                 in ('failed', 'succeeded', 'cancelled'), seconds=65 if live else 30)
        task = student.call('GET', task_path, want=200)['body']
        advice = teacher.call('GET', grade, want=200)['body'].get('suggestion')
        if grading_fallback:
            assert task['status'] == 'failed' and task['attempt'] == 1 and advice is None
        else:
            assert task['status'] == 'succeeded'
            assert advice['items'][0]['criterion_id'] == '1'
            if live:
                assert len(advice['items']) == 1 and advice['max_total'] == 10000
                assert 0 <= advice['total_score'] <= 10000 and advice['items'][0]['score'] == advice['total_score']
            else:
                assert advice['total_score'] == 10000
            advice_score = advice['total_score'] / 100
        explain = grade + '/publications/2/mistakes/1/explanation'
        request = {'request_key': 'classroom-before-publication'}
        closed_error(student.call('POST', explain, request, want=404))
        closed_error(other.call('POST', explain, request, want=403))

    def rejected_publication():
        runtime.mysql(b"CREATE TRIGGER classroom_audit_fault BEFORE INSERT ON delivery_audit "
                      b"FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='local classroom drill';")
        try:
            rejected = teacher.call('POST', grade + '/publish', {'expected_version': 2}, want=503)
            closed_error(rejected)
            student.call('GET', grade, want=404)
            teacher.call('GET', grade, want=200)
        finally:
            runtime.mysql(b'DROP TRIGGER classroom_audit_fault;')
        rejected_id = rejected['request_id']
        assert re.fullmatch('[a-f0-9]{32}', rejected_id)
        wait_for(lambda: runtime.mysql(
            ("SELECT action,result FROM delivery_audit WHERE request_id='" + rejected_id + "';").encode()
        ).strip() == b'grade.publish\terror', seconds=20)

    if grading_fallback or live:
        published = verify_teacher_review(runtime, submitted['submission_id'], rejected_publication, has_advice=live)
    else:
        teacher.call('PUT', grade, {'expected_version': 1, 'items': [{'criterion_id': '1', 'score': 5500}],
                                    'reason': 'Include the addition steps.'}, want=200)
        rejected_publication()
        published = teacher.call('POST', grade + '/publish', {'expected_version': 2}, want=200)
    publish_id = published['request_id']
    assert re.fullmatch('[a-f0-9]{32}', publish_id)
    assert runtime.mysql(("SELECT action,result FROM delivery_audit WHERE request_id='" + publish_id + "';")
                         .encode()).strip() == b'grade.publish\tok'
    feedback = student.call('GET', grade, want=200)['body']
    assert feedback['published']['review']['total_score'] == 5500 and feedback.get('suggestion') is None
    correction = grade + '/publications/2/mistakes/1/correction'
    other.call('GET', correction, want=403)

    conversation = student.call('POST', '/api/v1/conversations', want=201)['body']['conversation_id']
    base = '/api/v1/conversations/' + conversation
    arithmetic = base + '/tools/check-arithmetic-step'
    body = {'question': '84 ÷ 7 = 12'}
    closed_error(anonymous.call('POST', arithmetic, body, want=401))
    closed_error(other.call('POST', arithmetic, body, want=404))
    assert student.call('POST', arithmetic, body, want=200)['body']['content'][0]['text'] == '这一步成立。'
    runtime.compose('stop only MCP', ['stop', '--timeout', '5', 'mcp'], timeout=12)
    status = runtime.run('check graceful MCP exit', ['inspect', '--format', '{{.State.ExitCode}}', tool['Id']])
    assert status.decode().strip() == '0'
    closed_error(student.call('POST', arithmetic, body, want=503))
    assert homepage(runtime) == 200
    assert teacher.call('GET', '/health', want=200)['body']['dependencies']['mysql'] == 'up'
    assert student.call('GET', grade, want=200)['body'] == feedback
    runtime.compose('restart only MCP', up + ['--no-deps', 'mcp'], timeout=70)
    assert student.call('POST', arithmetic, body, want=200)['body']['content'][0]['text'] == '这一步成立。'
    correction_text = 'I added 3 and 4 to get 7.'
    sent = verify_browser(runtime, submitted['submission_id'], correction_text, generation, screenshots, live=live)
    saved_correction = student.call('GET', correction, want=200)['body']['correction']
    assert saved_correction['body'] == correction_text
    generation_result = None
    if generation:
        guide_path, guide_input, saved_path, demo = sent
        closed_error(other.call('POST', guide_path, guide_input, want=404))
        runtime.compose('stop only classroom generation gateway', ['stop', '--timeout', '5', 'model-gateway'],
                        timeout=12)
        unavailable = student.call('POST', guide_path, {**guide_input, 'request_key': 'classroom-gateway-outage'},
                                   want=503)
        closed_error(unavailable)
        healthy = student.call('GET', '/health', want=200)
        assert healthy['body']['dependencies']['mysql'] == 'up'
        grade_read = student.call('GET', grade, want=200)
        assert grade_read['body'] == feedback
        search = student.call('GET', '/api/v1/search?' + urlencode({'q': QUESTION}), want=200)
        match, = search['body']['items']
        assert match['url'] == material_path and match['quote'] == SOURCE_TEXT
        tool_read = student.call('POST', arithmetic, body, want=200)
        assert tool_read['body']['content'][0]['text'] == '这一步成立。'
        runtime.compose('restart only classroom generation gateway', up + ['--no-deps', 'model-gateway'], timeout=70)
        ready = runtime.run('check restarted exact generation gateway',
                            ['inspect', '--format', '{{.Image}} {{.State.Health.Status}}', roles['model-gateway']['Id']])
        assert ready.decode().strip() == images['model-gateway'] + ' healthy'
        repeat = student.call('POST', guide_path, guide_input, want=429)
        closed_error(repeat)
        if live:
            purposes = [path.name for path in slots.iterdir() if path.name != 'armed']
            ledger = None
        else:
            receipt = runtime.compose('reconcile all four isolated generation attempts', ['exec', '-T', 'model-gateway',
                'python', '-I', '-B', '/run/local/fixture.py', '--receipt'], sensitive=True)
            ledger = json.loads(receipt)
            gateway_logs = runtime.logs('model-gateway')
            purposes = [row['purpose'] for line in gateway_logs.splitlines() if line.startswith('{')
                        and (row := json.loads(line)).get('event') == 'local_generation_fixture_send']
        assert sorted(purposes) == ['error-explanation', 'grading', 'guided-solving', 'materials_question']
        generation_result = {('live_claimed_purposes' if live else 'provider_fixture_sends'): sorted(purposes), 'ledger': ledger,
                             'advice_score': advice_score, 'published_score': 55, 'public_repeat_status': repeat['status'],
                             'gateway_outage': {
                                 'missing_credential_startup_exit': 1,
                                 'generation_status': unavailable['status'],
                                 'generation_ms': unavailable['duration_ms'],
                                 'health_status': healthy['status'],
                                 'health_ms': healthy['duration_ms'],
                                 'grade_status': grade_read['status'],
                                 'keyword_status': search['status'],
                                 'tool_status': tool_read['status'],
                                 'same_gateway_healthy_after_restart': True,
                             }}
    logs = runtime.logs('backend')
    assert all(text not in logs for text in (body['question'], correction_text, 'Include the addition steps.'))
    running_images = {role: item['Image'] for role, item in roles.items()}
    security_result = None
    if security is not None:
        seed = seed_peer(runtime)
        peer = teacher.http.actor().login(seed)
        assert peer.principal['class_id'] == student.principal['class_id']
        assert peer.principal['user_id'] != student.principal['user_id']
        paths = {'material': material_path, 'grade': grade, 'assignment': assignment_path,
                 'submission': grade.removesuffix('/grade'), 'task': task_path,
                 'explanation': explain, 'correction': correction, 'arithmetic': arithmetic,
                 'guide': guide_path, 'guide_input': guide_input, 'turn': saved_path}
        security_result = security((teacher, student, other, peer), seed, paths, {**running_images, 'admin': images['admin']})
    credential_boundary = verify_classroom_secrets(runtime, roles, images['admin'], credentials)
    fallback = None
    if grading_fallback:
        task_id = submitted['task_id']
        assert re.fullmatch('[1-9][0-9]*', task_id)
        row = runtime.mysql(('SELECT t.status,t.attempt,j.dispatch_epoch,j.grade_result IS NULL '
                             'FROM tasks t JOIN assignment_grading_jobs j ON j.task_id=t.id WHERE t.id=' + task_id
                             + ';').encode()).strip()
        assert row == b'failed\t1\t1\t1' and saved_correction['version'] == 1
        fallback = {'task': 'failed', 'dispatches': 1, 'suggestions': 0,
                    'teacher_saved_and_published_in_firefox': True, 'student_correction_version': saved_correction['version']}
    return {
        'running_images': running_images, 'offline_admin_image': images['admin'],
        'health': 200, 'tool': [200, 503, 200], 'tool_denials': [401, 404],
        'audit_read_write': True, 'audit_class_isolation': True, 'published_score': 55,
        'publication_blocked_recovered_and_retried': True,
        'trusted_firefox_student_login_correction_and_tool': True,
        'after_outage_homepage_and_grade': 200, 'sensitive_text_in_logs': False,
        'credential_boundary': credential_boundary,
        'generation_exercised': generation, 'generation': generation_result,
        **({'grading_fallback': fallback} if grading_fallback else {}),
        **({'security_restore': security_result} if security is not None else {}),
        **({'demo_captures': demo} if screenshots is not None else {}),
    }
