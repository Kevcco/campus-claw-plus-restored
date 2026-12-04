"""Check the owned HTTPS deployment through a graceful shutdown and a cold restart."""
import datetime
import json
import re
import secrets
import socket
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor


def rejected(runtime, label, args, exit_code, module, diagnostic):
    process = subprocess.run(['docker', *args], cwd=runtime.root, capture_output=True, timeout=15)
    assert process.returncode == exit_code, label
    rows = [json.loads(line) for line in process.stdout.splitlines()]
    if module == 'config':
        assert rows and all(row['module'] == module and row['request_id'] is None for row in rows)
    assert not any(row['message'] == 'server started' for row in rows)
    assert any(row['module'] == module and row['request_id'] is None and diagnostic in row['message'] for row in rows)
    return {'case': label, 'exit_code': process.returncode, 'module': module}


def events(runtime, role):
    lines = runtime.logs(role).splitlines()
    return [json.loads(line) for line in lines if role == 'backend' or line.startswith('{')]


def drain(runtime, student, task_path, backend):
    # A dedicated MySQL client holds a table lock in this disposable database.
    # EOF releases it even if an assertion fails. Scope the pending reader to
    # the specific task SELECT, since workers and health probes share the DB.
    mysql = ['docker', *runtime.compose_args, 'exec', '-T', 'mysql', 'mysql',
             '--defaults-extra-file=/run/mysql-tls/formal-client.cnf', '--batch',
             '--unbuffered', '--skip-column-names', 'idf_test_0']
    wait_query = b"""SELECT COUNT(*) FROM performance_schema.metadata_locks l
      JOIN performance_schema.threads t ON t.THREAD_ID=l.OWNER_THREAD_ID
      WHERE l.OBJECT_SCHEMA=DATABASE() AND l.OBJECT_NAME='tasks'
      AND l.LOCK_STATUS='PENDING' AND t.PROCESSLIST_INFO LIKE '%FROM submissions s JOIN assignments%'"""
    with ThreadPoolExecutor(max_workers=3) as pool, subprocess.Popen(
            mysql, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as lock:
        try:
            lock.stdin.write(b"LOCK TABLES tasks WRITE; SELECT 'locked';\n")
            lock.stdin.flush()
            assert pool.submit(lock.stdout.readline).result(5).strip() == b'locked'
            request = pool.submit(student.call, 'GET', task_path, want=200)
            until = time.monotonic() + 3
            while runtime.mysql(wait_query).strip() != b'1':
                assert not request.done() and time.monotonic() < until, 'task read did not enter lock wait'
            start = time.monotonic()
            stopping = pool.submit(runtime.compose, 'stop backend with configured grace', ['stop', 'backend'], timeout=20)
            until = start + 3
            while not any(r['message'] == 'server stopping' for r in events(runtime, 'backend')):
                assert not request.done() and time.monotonic() < until, 'shutdown did not start during read'
            assert not request.done()
        finally:
            lock.stdin.close()
            lock.wait(timeout=5)
        assert lock.returncode == 0
        reply = request.result(6)
        stopping.result(16)
        elapsed = time.monotonic() - start
    state = json.loads(runtime.run('inspect drained process', ['inspect', '--format', '{{json .State}}', backend]))
    assert elapsed < 10 and state['ExitCode'] == 0 and not state['OOMKilled'] and not state['Running']
    logs = events(runtime, 'backend')
    start_event = next(i for i, r in enumerate(logs) if r['message'] == 'server stopping')
    end_event = next(i for i, r in enumerate(logs) if r['message'] == 'server stopped')
    completed = [i for i, r in enumerate(logs) if r.get('message') == 'request completed'
                 and r.get('request_id') == reply['request_id']]
    assert len(completed) == 1 and start_event < completed[0] < end_event
    return reply, {'elapsed_seconds': round(elapsed, 3), 'exit_code': state['ExitCode'],
                   'oom': state['OOMKilled'], 'pending_sql_reader_observed': True,
                   'completion_between_stopping_and_stopped': True}


def exercise_lifecycle(runtime, actors, new_protocol):
    teacher, student, other = actors
    backend = runtime.compose('resolve own backend', ['ps', '-q', 'backend']).decode().strip()
    config = json.loads(runtime.compose('check effective lifecycle configuration', ['config', '--format', 'json'], sensitive=True))
    assert config['services']['backend']['stop_grace_period'] == '15s'
    image = runtime.config['services']['backend']['image']
    negatives = []
    for label, value in [('missing', None), ('empty', ''), ('whitespace', '   '), ('letters', 'abc'),
                         ('zero', '0'), ('negative', '-1'), ('above maximum', '65536')]:
        env = [] if value is None else ['-e', 'HTTP_PORT=' + value]
        negatives.append(rejected(runtime, label, ['run', '--rm', '--pull', 'never', '--network', 'none',
            '--label', 'com.docker.compose.project=' + runtime.id, *env, image], 2, 'config', 'HTTP_PORT'))
    negatives.append(rejected(runtime, 'occupied port', ['exec', backend, '/server'], 1, 'server', 'HTTP_PORT listen failed'))
    assert teacher.call('GET', '/health', want=200)['body']['dependencies']['mysql'] == 'up'
    deadline = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=1)
    assignment = teacher.call('POST', '/api/v1/assignments', {'title': 'Local lifecycle exercise',
        'description': 'Local isolated record.', 'deadline': deadline.isoformat(timespec='milliseconds').replace('+00:00', 'Z')}, want=201)
    path = '/api/v1/assignments/' + assignment['body']['id'] + '/submissions'
    payload = {'answer': 'Local lifecycle submission', 'assignment_version': 1}
    key = 'lifecycle-' + secrets.token_hex(8)
    accepted = student.call('POST', path, payload, key=key, want=202)
    task = '/api/v1/tasks/' + accepted['body']['task_id']
    before = student.call('GET', task, want=200)
    other.call('GET', task, want=404)
    reply, drained = drain(runtime, student, task, backend)
    assert reply['body'] == before['body'] and reply['body']['status'] == 'pending' and reply['body']['attempt'] == 0
    front, back = events(runtime, 'frontend'), events(runtime, 'backend')
    correlated = []
    for row, route in [(assignment, '/api/v1/assignments'), (accepted, '/api/v1/assignments/{id}/submissions'),
                       (reply, '/api/v1/tasks/{id}')]:
        a, b = [[r for r in logs if r.get('message') == 'request completed' and r['request_id'] == row['request_id']]
                for logs in (front, back)]
        assert len(a) == len(b) == 1 and a[0]['path'] == route and b[0]['path'] == row['path']
        assert a[0]['method'] == b[0]['method'] == row['method'].upper()
        assert int(a[0]['status']) == b[0]['status'] == row['status']
        assert float(a[0]['seconds']) >= 0 and b[0]['duration_ms'] >= 0
        correlated.append({'request_id': row['request_id'], 'route': route, 'status': row['status'],
                           'ingress_seconds': float(a[0]['seconds']), 'backend_ms': b[0]['duration_ms']})
    front_id = runtime.compose('resolve live frontend', ['ps', '-q', 'frontend']).decode().strip()
    runtime.compose('stop remaining owned site', ['stop'], timeout=60)
    assert not runtime.compose('verify no running roles', ['ps', '-q']).strip()
    try:
        with socket.create_connection(('127.0.0.1', runtime.port), timeout=2):
            raise AssertionError('Stopped site port still accepts connections')
    except (ConnectionRefusedError, TimeoutError) as exc:
        stopped_probe = type(exc).__name__
    frontend_state = json.loads(runtime.run('inspect stopped frontend', ['inspect', '--format', '{{json .State}}', front_id]))
    assert not frontend_state['Running'] and frontend_state['ExitCode'] == 0 and not frontend_state['OOMKilled']
    up = ['up', '--no-build', '--pull', 'never', '-d', '--wait', '--wait-timeout', '60']
    runtime.compose('restart database and wait for readiness', up + ['mysql'], timeout=75)
    runtime.compose('check persisted schema before serving', ['run', '--rm', '--no-deps', '-T', 'admin', 'check'])
    runtime.compose('restore owned stack', up + ['backend', 'frontend', 'model-gateway', 'document-parser', 'document-ocr'], timeout=75)
    front_id = runtime.compose('resolve restarted frontend', ['ps', '-q', 'frontend']).decode().strip()
    ports = json.loads(runtime.run('resolve restarted loopback', ['inspect', '--format', '{{json .NetworkSettings.Ports}}', front_id]))['443/tcp']
    assert len(ports) == 1 and ports[0]['HostIp'] == '127.0.0.1'
    port = int(ports[0]['HostPort'])
    if port != runtime.port:
        env = runtime.directory / 'backend.env'
        body, n = re.subn('^AUTH_TRUSTED_ORIGIN=.*$', 'AUTH_TRUSTED_ORIGIN=' + json.dumps('https://campus.test:' + str(port)),
                          env.read_text(encoding='utf-8'), flags=re.M)
        assert n == 1
        env.write_text(body, encoding='utf-8')
        runtime.compose('bind restarted test origin', up + ['--no-deps', '--force-recreate', 'backend'], timeout=75)
        runtime.port = port
    runtime.inspect_resources()
    protocol = new_protocol(runtime)
    for actor in actors:
        actor.http = protocol
    assert teacher.call('GET', '/health', want=200)['body']['dependencies']['mysql'] == 'up'
    assert student.call('GET', task, want=200)['body'] == before['body']
    other.call('GET', task, want=404)
    assert student.call('POST', path, payload, key=key, want=202)['body'] == accepted['body']
    return {'startup_rejections': negatives, 'correlated': correlated, 'drain': drained,
            'compose_grace_seconds': 15, 'stopped_port_probe': stopped_probe, 'frontend_exit_code': frontend_state['ExitCode'], 'restart_health': 200,
            'restart_task': 200, 'restart_foreign_task': 404, 'restart_same_submission': 202}
