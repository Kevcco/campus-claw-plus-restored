"""Local seven-role notification and encrypted schema-9 restore exercise on Windows."""
import datetime
import hashlib
import http.client
import json
import os
import tempfile
import re
import secrets
import shutil
import socket
import sys
import time
import threading
from queue import Queue
import traceback
from pathlib import Path

from local_mysql_backup import InvalidBackup, MAX_AGE_NS, read_for_restore
from local_daily_backup import backup_due, export_snapshot, local_dump, schedule

from local_delivery_metrics import HTTPAlerts, ingress_template, private_window
from local_delivery_lifecycle import exercise_lifecycle
from local_delivery_identity_audit import exercise_identity_audit
from local_delivery_public_audit import (activate_public_audit, exercise_public_audit,
                                         prepare_public_audit_restore, verify_public_audit_restore)
from local_delivery_alert import exercise
from local_delivery_classroom import exercise_audited_classroom
from local_delivery_security import verify_recovered_classroom
from semantic_formal_protocol import FormalHTTP
from semantic_formal_runtime import FormalRuntime

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
WORK = Path(CONFIG['work'])
assert WORK.parent == ROOT / 'output/local-delivery-drill'
PLAN = json.loads((ROOT / 'docs/contracts/semantic-v1/formal-runtime-v9.json').read_bytes())
ONGOING = ['frontend', 'backend', 'document-parser', 'document-ocr', 'model-gateway']


def digest(data):
    return hashlib.sha256(data).hexdigest()


def create_runtime(project):
    directory = ROOT / 'output/identity-wiring' / project
    # Use the existing ingress and certificate mounts. Only its access log format changes.
    template = WORK / 'metrics-nginx.conf.template'
    if not template.exists():
        template.write_text(ingress_template(), encoding='utf-8')
    services = {**CONFIG['services'], 'frontend': {**CONFIG['services']['frontend'], 'volumes': [{
        'type': 'bind', 'source': str(template), 'target': '/etc/nginx/templates/nginx.conf.template',
        'read_only': True, 'bind': {'create_host_path': False}}]}}
    return FormalRuntime(ROOT, {'project_id': project, 'real_provider': False,
        'model_private_directory': str(directory), 'prepared_directory': CONFIG['source'],
        'plan': PLAN, 'services': services}, {}, [])


def drill_http(runtime):
    return FormalHTTP(runtime.port, runtime.directory / 'ca.pem', {}, runtime.private)


def homepage(runtime, path='/'):
    origin = drill_http(runtime)
    with socket.create_connection(('127.0.0.1', runtime.port), timeout=3) as sock:
        conn = http.client.HTTPSConnection('campus.test', runtime.port, context=origin.context)
        conn.sock = origin.context.wrap_socket(sock, server_hostname='campus.test')
        try:
            conn.request('GET', path)
            reply = conn.getresponse()
            assert reply.getheader('Content-Type').startswith('text/html')
            assert b'<html' in reply.read(65536).lower()
            return reply.status
        finally:
            conn.close()


def check_live_metrics(runtime, teacher):
    # Send a real authenticated request. Only the client and the trusted local
    # verifier ever hold the token or the query sentinel.
    sentinel = 'private-metrics-check-' + secrets.token_hex(10)
    response = teacher.call('GET', '/api/v1/me?' + sentinel, want=200, record_body=False)
    # Public ingress serves only its ordinary static SPA here. Unknown static
    # paths must collapse to a single label even when the path itself is private.
    assert homepage(runtime, '/metrics') == 200
    assert homepage(runtime, '/static-test/' + sentinel) == 200
    end = time.time()
    ingress_logs = runtime.logs('frontend')
    backend_logs = runtime.logs('backend')
    assert sentinel not in ingress_logs and sentinel not in backend_logs
    def find(raw):
        return [r for line in raw.splitlines() if line.startswith('{')
                and (r := json.loads(line)).get('message') == 'request completed'
                and r.get('request_id') == response['request_id']]
    front, back = find(ingress_logs), find(backend_logs)
    assert len(front) == len(back) == 1
    assert front[0]['path'] == back[0]['path'] == '/api/v1/me'
    assert float(front[0]['seconds']) >= 0 and back[0]['duration_ms'] >= 0
    metrics = private_window(runtime.id, end)
    # The outage request counts once even though both proxy and Go observed it.
    ingress = [json.loads(s) for s in ingress_logs.splitlines() if s.startswith('{')]
    observed = [r for r in ingress if r.get('message') == 'request completed'
                and end - 300 < float(r['completed_at']) <= end]
    assert metrics['count'] == len(observed)
    assert metrics['server_errors'] == sum(int(r['status']) >= 500 for r in observed)
    assert any(r['route'] == 'unknown' for r in metrics['routes'])
    failures = [r for r in ingress if r.get('path') == '/api/v1/me' and r.get('status') == '503']
    assert len(failures) == 1 and metrics['server_errors'] >= len(failures)
    assert any(r['route'] == '/' and r['count'] for r in metrics['routes'])
    assert any(r['route'] == '/api/v1/me' and r['count'] >= 3 for r in metrics['routes'])
    summary = json.dumps(metrics)
    assert sentinel not in summary and response['request_id'] not in summary
    assert all(not secret or secret not in summary for secret in runtime.private)
    return {'source':'docker-local:frontend', 'window_seconds':300, 'metrics':metrics,
            'rules':HTTPAlerts().evaluate(metrics,end), 'correlated_proxy_and_backend':True,
            'public_metrics_path':'static HTML only', 'raw_ingress_count':len(observed),
            'outage_me_503_at_ingress':1, 'sensitive_values_absent':True}


def restored_site(target, source, data, *, classroom_images=None):
    # Copy only the synthetic fixture's TLS and DB credentials. The second
    # model gateway already has its own independent simulated wallet and token.
    for name in ('root-password', 'backup-client.cnf', 'initialize.sql', 'ca.pem',
                 'server.pem', 'server.key', 'https.pem', 'https.key', 'admin.env', 'backend.env'):
        shutil.copyfile(source.directory / name, target.directory / name)
    env = {key: json.loads(value) for key, value in
           (line.split('=', 1) for line in (source.directory / 'compose.env').read_text(encoding='utf-8').splitlines())}
    proxy, *subnets = target.subnets(8 if classroom_images else 7)
    target.run('create second isolated proxy', ['network', 'create', '--internal', '--label',
               'campus.formal.runtime=' + target.id, '--subnet', proxy, target.id])
    target.network = True
    env.update(IDENTITY_STATE_DIR=str(target.directory), IDENTITY_PROXY_NETWORK=target.id, IDENTITY_HTTPS_PORT='0',
               IDENTITY_PROXY_IP=proxy.split('/')[0].rsplit('.', 1)[0] + '.254',
               HTTPS_CERT_FILE=str(target.directory / 'https.pem'), HTTPS_KEY_FILE=str(target.directory / 'https.key'))
    overlay = json.loads((source.directory / 'override.json').read_bytes())
    target.volumes = {name: {'external': True, 'name': target.id + '-' + name} for name in ('model-budget', 'model-binding')}
    overlay['volumes'] = target.volumes
    overlay_files, active_roles = [], ONGOING
    if classroom_images:
        assert len(classroom_images) == 8 and not target.config['real_provider']
        tool_subnet = subnets.pop()
        env.update(MCP_PRIVATE_DIR=str(target.directory), MCP_NETWORK_SUBNET=tool_subnet,
                   MCP_SERVICE_IP=tool_subnet.split('/')[0].rsplit('.', 1)[0] + '.254',
                   ASSISTANT_PRIVATE_DIR=str(target.directory))
        tool_token = secrets.token_hex(32)
        target.private.append(tool_token)
        (target.directory / 'mcp.env').write_text('MCP_TOKEN=' + tool_token + '\n', encoding='utf-8')
        for name in ('generation.env', 'profile.json'):
            shutil.copyfile(source.directory / name, target.directory / name)
        target.private.extend(source.private)
        overlay_files = ['compose.assistant.yaml', 'compose.classroom-tools.yaml', 'compose.audited-classroom.yaml']
        active_roles = [*ONGOING, 'mcp']
    for net, subnet in zip(overlay['networks'].values(), subnets, strict=True):
        net['ipam'] = {'config': [{'subnet': subnet}]}
    assert overlay['networks']['semantic_egress']['internal']
    envfile = target.directory / 'compose.env'
    envfile.write_text(''.join(k + '=' + json.dumps(v) + '\n' for k, v in env.items()), encoding='utf-8')
    target.config['services']['backend']['image'] = overlay['services']['backend']['image']
    target.compose_args = ['compose', '--project-name', target.id, '--project-directory', str(ROOT),
                           '--env-file', str(envfile), '-f', str(ROOT / 'compose.yaml'),
                           '-f', str(target.save('override.json', overlay)),
                           *[arg for file in overlay_files for arg in ('-f', str(ROOT / file))]]
    target.configured = True
    up = ['up', '--no-build', '--pull', 'never', '-d', '--wait', '--wait-timeout', '60']
    target.compose('start new isolated restore DB', up + ['mysql'], timeout=75)
    assert target.mysql(b"SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE();").strip() == b'0'
    target.mysql(data)
    target.compose('validate restored schema9 with actual admin', ['run', '--rm', '--no-deps', '-T', 'admin', 'check'])
    target.compose('serve restored site', up + active_roles, timeout=75)
    cid = target.compose('resolve restored frontend', ['ps', '-q', 'frontend']).decode().strip()
    ports = json.loads(target.run('inspect restored loopback', ['inspect', '--format', '{{json .NetworkSettings.Ports}}', cid]))['443/tcp']
    assert len(ports) == 1 and ports[0]['HostIp'] == '127.0.0.1'
    target.port = int(ports[0]['HostPort'])
    backend = target.directory / 'backend.env'
    body, n = re.subn(r'^AUTH_TRUSTED_ORIGIN=.*$', 'AUTH_TRUSTED_ORIGIN=' + json.dumps('https://campus.test:' + str(target.port)),
                      backend.read_text(encoding='utf-8'), flags=re.M)
    assert n == 1
    backend.write_text(body, encoding='utf-8')
    target.compose('set restored trusted origin', up + ['--force-recreate', '--no-deps', 'backend'], timeout=75)
    if classroom_images:
        ids = target.compose('resolve restored classroom instances', ['ps', '-q']).decode().split()
        items = json.loads(target.run('inspect restored classroom', ['inspect', *ids], sensitive=True))
        assert len(items) == 7 and all(item['Config']['Labels']['com.docker.compose.project'] == target.id for item in items)
        roles = {item['Config']['Labels']['com.docker.compose.service']: item['Image'] for item in items}
        assert roles == {role: image for role, image in classroom_images.items() if role != 'admin'}
        assert overlay['services']['admin']['image'] == classroom_images['admin']
    else:
        target.inspect_resources()


def restore_backup(path, target, source, *, now_ns=None):
    sql = read_for_restore(path, now_ns=now_ns)
    restored_site(target, source, sql)
    return len(sql), digest(sql)


def principals(runtime):
    protocol = drill_http(runtime)
    users = {u['username']: u for u in runtime.seed['users']}
    teacher, student, other = [protocol.actor().login(users[name]) for name in
                              ('semantic-teacher-1', 'semantic-student', 'semantic-teacher-9')]
    outsider = runtime.mysql(b"SELECT id FROM classes WHERE stable_key='semantic-b';").decode().strip()
    other.switch(outsider)
    assert teacher.principal['class_id'] == student.principal['class_id'] != outsider
    return teacher, student, other


def contents(runtime):
    queries = {
        'documents': 'SELECT id,class_id,version,SHA2(original_bytes,256),SHA2(body,256) FROM documents ORDER BY id',
        'citations': 'SELECT id,document_id,class_id,document_version,unit,ordinal,char_start,char_end,SHA2(quote,256) FROM document_chunks ORDER BY id',
        'vectors': 'SELECT HEX(source_key),HEX(input_digest),document_id,HEX(attempt_id),SHA2(vector_bytes,256) FROM semantic_vector_artifacts ORDER BY class_id,profile_id,source_key,input_digest',
        'schema': 'SELECT version,up_sha256,down_sha256 FROM identity_migration_checksums ORDER BY version',
    }
    result = {}
    for item, query in queries.items():
        raw = runtime.mysql(query.encode())
        result[item] = {'rows': len(raw.splitlines()), 'sha256': digest(raw)}
    assert result['documents']['rows'] >= 100 and result['citations']['rows'] >= 1000
    assert result['vectors']['rows'] == 1000 and result['schema']['rows'] == 9
    assert runtime.mysql(b'SELECT version,dirty FROM schema_migrations').strip() == b'9\t0'
    return result


def check_business(actors, doc, assignment, payload, key, expected):
    teacher, student, other = actors
    document = '/api/v1/documents/' + doc
    a = teacher.call('GET', document, want=200)['body_sha256']
    assert student.call('GET', document, want=200)['body_sha256'] == a
    other.call('GET', document, want=404)
    task = student.call('GET', '/api/v1/tasks/' + expected['body']['task_id'], want=200)['body']
    assert task['status'] == 'pending' and task['attempt'] == 0
    replay = student.call('POST', '/api/v1/assignments/' + assignment + '/submissions',
                          payload, key=key, want=202)
    assert replay['body'] == expected['body']
    return {'document': a, 'cross_class': 404, 'task_state': task['status'],
            'task_attempt': task['attempt'], 'replay_202': replay['body_sha256']}


def execute(source, target, result):
    # The retained SQL is immutable. Its original short-lived test certificates
    # can expire; issue a new disposable CA/SAN pair for this drill only.
    prepared = Path(CONFIG['source']).resolve()
    base = ROOT / 'output/semantic-formal-preparation'
    assert prepared.parent == base
    with tempfile.TemporaryDirectory(prefix='delivery-', dir=base) as staging:
        stage = Path(staging)
        fixture = stage / 'new-tls'
        fixture.mkdir()
        go = json.loads((ROOT / 'scripts/toolchain.json').read_bytes())['goImage']
        source.run('issue fresh disposable TLS certificates', ['run', '--rm', '--network', 'none',
                   '-e', 'GOTOOLCHAIN=local', '-v', 'campus-claw-plus-go-modules:/go/pkg/mod',
                   '-v', 'campus-claw-plus-go-cache:/root/.cache/go-build', '--mount',
                   f'type=bind,source={ROOT / "backend"},target=/src,readonly', '--mount',
                   f'type=bind,source={fixture},target=/fixtures', '-w', '/src', go,
                   'go', 'run', './internal/integration/fixture', '/fixtures'], timeout=60, sensitive=True)
        private = stage / 'private'
        private.mkdir()
        for name in ['ca.pem', 'https.pem', 'https.key', 'server.pem', 'server.key']:
            shutil.copyfile(fixture / name, private / name)
        for name in ['root-password','backup-client.cnf','initialize.sql','test.env','document-seed.json','admin.env','backend.env']:
            shutil.copyfile(prepared / 'private' / name, private / name)
        shutil.copyfile(prepared / 'prepared.json', stage / 'prepared.json')
        checkpoint = Path(json.loads((stage / 'prepared.json').read_bytes())['checkpoint']['private_file'])
        assert checkpoint == Path('private/prepared9.sql')
        os.link(prepared / checkpoint, stage / checkpoint)
        source.config['prepared_directory'] = str(stage)
        source.setup()
    if CONFIG.get('audited_classroom'):
        security = None
        screenshots = None
        if CONFIG.get('classroom_acceptance'):
            screenshots = WORK / 'demo-captures'
            screenshots.mkdir()
        if CONFIG.get('classroom_security'):
            assert target is not None

            def security(actors, peer, paths, installed_images):
                return verify_recovered_classroom(source, target, WORK, actors, peer, paths, installed_images,
                                                  restored_site, contents, acceptance=screenshots is not None)

        result['audited_classroom'] = exercise_audited_classroom(source, CONFIG['audited_classroom'], principals,
                                                               homepage, CONFIG.get('classroom_generation_context'),
                                                               security=security, screenshots=screenshots,
                                                               rehearsal=WORK if CONFIG.get('classroom_rehearsal') else None,
                                                               live_work=WORK if CONFIG.get('classroom_live') else None,
                                                               personal=CONFIG.get('personal_workspace', False),
                                                               grading_fallback=CONFIG.get('classroom_grading_fallback', False))
        result['exit_code'] = 0
        return
    if CONFIG.get('public_audit_only'):
        activate_public_audit(source, CONFIG['audit_image'])
        result['public_audit'] = exercise_public_audit(source, principals(source))
        result['exit_code'] = 0
        return
    audit_restore = CONFIG.get('public_audit_restore', False)
    if audit_restore:
        activate_public_audit(source, CONFIG['audit_image'])
    actors = principals(source)
    if CONFIG.get('identity_audit_only'):
        result['identity_audit'] = exercise_identity_audit(source, actors[0])
        result['exit_code'] = 0
        return
    if CONFIG.get('lifecycle_only'):
        result['lifecycle'] = exercise_lifecycle(source, actors, drill_http)
        result['exit_code'] = 0
        return
    result['alert'] = exercise(source, actors[0], lambda: homepage(source), WORK / 'delivery',
                               check_failures=CONFIG.get('alert_delivery_only', False))
    result['metrics'] = check_live_metrics(source, actors[0])
    (WORK / 'alert.json').write_text(json.dumps(result['alert'], indent=2), encoding='utf-8')
    if CONFIG.get('alert_delivery_only'):
        result['exit_code'] = 0
        return
    doc = source.mysql(b'SELECT MIN(id) FROM documents WHERE class_id=' +
                       str(int(actors[0].principal['class_id'])).encode()).decode().strip()
    deadline = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=1)
    assignment = actors[0].call('POST', '/api/v1/assignments', {'title': 'Local restore exercise',
        'description': 'Isolated test record.', 'deadline': deadline.isoformat(timespec='milliseconds').replace('+00:00','Z')}, want=201)['body']['id']
    payload = {'answer': 'Local drill submission', 'assignment_version': 1}
    key = 'delivery-drill-' + secrets.token_hex(8)
    submitted = actors[1].call('POST', '/api/v1/assignments/' + assignment + '/submissions', payload, key=key, want=202)
    before = check_business(actors, doc, assignment, payload, key, submitted)
    audit_snapshot = prepare_public_audit_restore(source, actors[0]) if audit_restore else None
    source.compose('quiesce all source writers', ['stop', '--timeout', '15', *ONGOING], timeout=60)
    snapshot = time.monotonic()
    before_sql = contents(source)
    vault = WORK / 'daily.sqlite'
    notices = Queue()
    stopping = threading.Event()
    capture = lambda: local_dump(source.id)
    worker = threading.Thread(target=schedule, args=(vault, source.id, capture, stopping, notices.put))
    worker.start()
    try:
        receipt = notices.get(timeout=150)
        assert receipt['status'] == 'ready' and receipt['created'] and receipt['bytes'] > 1_000_000
        assert worker.is_alive()
        duplicate = backup_due(vault, source.id, capture)
        assert not duplicate['created'] and duplicate['sql_sha256'] == receipt['sql_sha256']
    finally:
        stopping.set()
        worker.join(130)
    assert not worker.is_alive()
    captured_ns, checksum = receipt['captured_ns'], receipt['sql_sha256']
    archive = WORK / 'backup9-v1.dpapi'
    export_snapshot(vault, receipt['day'], archive)
    result['daily_backup'] = {'schedule':'UTC midnight; catch up at startup', 'first':receipt,
                              'same_day_recheck':duplicate, 'archive_exported_encrypted':True}
    # A source-only marker committed after the backup must never appear in restore.
    marker = 'drill-' + secrets.token_hex(8)
    source.mysql(("INSERT INTO classes (stable_key,name) VALUES ('" + marker + "','After backup')").encode())
    query = ("SELECT COUNT(*) FROM classes WHERE stable_key='" + marker + "'").encode()
    assert source.mysql(query).strip() == b'1'
    start = time.monotonic()
    ciphertext = archive.read_bytes()
    damaged = bytearray(ciphertext)
    damaged[-1] ^= 1
    bad = WORK / 'damaged-backup.dpapi'
    bad.write_bytes(damaged)
    rejections = []
    try:
        for reason, path, when in [('missing', WORK / 'absent-backup.dpapi', None),
                                   ('damaged', bad, None),
                                   ('expired', archive, captured_ns + MAX_AGE_NS + 1)]:
            try:
                restore_backup(path, target, source, now_ns=when)
            except InvalidBackup as exc:
                assert str(exc) == reason
            else:
                raise AssertionError('Invalid backup accepted: ' + reason)
            assert not target.configured and not target.network
            assert source.mysql(query).strip() == b'1'
            rejections.append({'reason': reason, 'destination_started': False, 'source_marker': 1})
    finally:
        bad.unlink()
    size, restored_checksum = restore_backup(archive, target, source)
    assert restored_checksum == checksum
    after_sql = contents(target)
    assert before_sql == after_sql and target.mysql(query).strip() == b'0'
    assert source.mysql(query).strip() == b'1'
    protocol = drill_http(target)
    restored = [protocol.actor() for _ in actors]
    for old, new in zip(actors, restored):
        new.access = old.access
        new.principal = old.principal
    after = check_business(restored, doc, assignment, payload, key, submitted)
    assert after == before and restored[0].call('GET', '/health', want=200)['body']['dependencies']['mysql'] == 'up'
    rto, age = time.monotonic() - start, start - snapshot
    assert rto < 3600 and age < 86400
    result['restore'] = {'rto_seconds': round(rto,3), 'backup_age_at_declaration_seconds':round(age,3),
        'rejections':rejections, 'expiry_clock':'authenticated snapshot time + 24h + 1ns (injected validation clock only)',
        'plaintext_bytes':size, 'backup_sha256':checksum, 'encrypted_bytes':len(ciphertext),
        'ciphertext_sha256':digest(ciphertext), 'protection':'Windows current-user DPAPI',
        'source_only_marker_isolated':True,'corrupt_backup_rejected_before_import':True,
        'before_after_equal':after_sql,'business':after,'restored_sessions':3}
    if audit_snapshot is not None:
        result['public_audit_restore'] = verify_public_audit_restore(source, target, restored, audit_snapshot)
    result['exit_code'] = 0


if __name__ == '__main__':
    runtimes = [create_runtime(pid) for pid in CONFIG['ids']]
    single_site = not CONFIG.get('classroom_security') and any(CONFIG.get(mode) for mode in (
        'alert_delivery_only', 'lifecycle_only', 'identity_audit_only', 'public_audit_only', 'audited_classroom'))
    assert len(runtimes) == (1 if single_site else 2)
    assert len(set(CONFIG['ids'])) == len(runtimes)
    source, target = runtimes[0], runtimes[-1] if len(runtimes) == 2 else None
    result = {'exit_code':1,'source':source.id,'target':target.id if target else None}
    try:
        execute(source, target, result)
    except Exception as exc:
        # Record only locations/types. HTTP bodies, SQL and fixture secrets stay private.
        result['error'] = type(exc).__name__
        result['trace'] = [(Path(f.filename).name, f.lineno, f.name) for f in traceback.extract_tb(exc.__traceback__)]
        print(result['error'], result['trace'], flush=True)
        if CONFIG.get('audited_classroom'):
            diagnostics = [step for step in source.proof.get('steps', []) if 'failure_diagnostic' in step]
            (WORK / 'local-diagnostics.json').write_text(json.dumps(diagnostics, indent=2) + '\n', encoding='utf-8')
    finally:
        for rt in reversed(runtimes):
            rt.close()
            if any(not row['ok'] for row in rt.proof['cleanup']):
                result['exit_code'] = 1
        result['runtime_steps'] = {rt.id:[{k:v for k,v in step.items() if k!='failure_diagnostic'}
            for step in rt.proof.get('steps',[])] for rt in runtimes}
        (WORK/'results.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
    sys.exit(result['exit_code'])
