"""Exercise public audit through the disposable HTTPS application and its MySQL."""
import datetime
import json
import re
import time

from semantic_formal_protocol import closed_error


def activate_public_audit(runtime, image):
    assert re.fullmatch(r'campus-wiring-[a-f0-9]{12}', runtime.id) and not runtime.config['real_provider']
    assert re.fullmatch(r'sha256:[a-f0-9]{64}', image)
    override = json.loads((runtime.directory / 'override.json').read_bytes())
    override['services']['backend'].update(image=image, command=['--public-audit'])
    runtime.save('override.json', override)
    runtime.config['services']['backend']['image'] = image
    runtime.compose('reject missing public audit schema', ['run', '--rm', '--no-deps', '-T', 'backend'], want=2, timeout=20)
    runtime.mysql((runtime.root / 'deploy/identity/public-audit-v1.sql').read_bytes())
    runtime.compose('activate audited backend', ['up', '--no-build', '--pull', 'never', '--no-deps',
                    '--force-recreate', '-d', '--wait', '--wait-timeout', '30', 'backend'], timeout=45)
    runtime.inspect_resources()


def wait_for(check, seconds=45):
    until = time.monotonic() + seconds
    while not check():
        if time.monotonic() >= until:
            raise AssertionError('audit queue did not reach expected state')
        time.sleep(.5)


def messages(runtime):
    return [json.loads(line) for line in runtime.logs('backend').splitlines() if line.startswith('{')]


def exercise_public_audit(runtime, actors):
    teacher, student, other = actors
    def sql(q):
        return runtime.mysql(q.encode()).decode().strip()
    def rid(response):
        v = response['request_id']
        assert re.fullmatch('[0-9a-f]{32}', v)
        return v
    def block(name, table):
        sql(f"CREATE TRIGGER {name} BEFORE INSERT ON {table} FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='local drill'")
    def state():
        return [runtime.mysql(('SELECT * FROM '+table+' ORDER BY '+key).encode()) for table, key in
                [('sessions','id'),('access_credentials','token_hash'),('auth_audit','id'),('assignments','id')]]
    def page(actor, suffix=''):
        body = actor.call('GET','/api/v1/audits'+suffix,want=200)['body']
        assert set(body) == {'items','page','page_size','total'}
        rows = body['items']
        assert all(r['class_id'] == actor.principal['class_id'] for r in rows)
        ids = [int(r['audit_id']) for r in rows]
        assert ids == sorted(set(ids), reverse=True)
        return body

    csrf = teacher.call('GET','/api/v1/auth/csrf',want=200)['body']['csrf_token']
    runtime.private.append(csrf)
    original = teacher.call('GET','/api/v1/me',want=200)
    before_page = page(teacher)
    assert before_page['page_size'] == 20 and before_page['page'] == 1
    assert any(r['request_id'] == rid(original) for r in before_page['items'])
    for actor, status in [(teacher.http.actor(),401),(student,403)]:
        closed_error(actor.call('GET','/api/v1/audits',want=status),status)
    teacher.call('GET','/api/v1/audits?page_size=51',want=400)
    assert not any(r['request_id'] == rid(original) for r in page(other)['items'])
    before = state()
    deadline = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=1)
    assignment = {'title':'Audit rollback test','description':'Disposable classroom record.',
                  'deadline':deadline.isoformat(timespec='milliseconds').replace('+00:00','Z')}
    pending = {}
    logproof = {}
    block('delivery_primary_fault','delivery_audit')
    try:
        for method, path, params, action, result, code in [
            ('POST','auth/logout',{'csrf':csrf},'identity.logout','error',503),
            ('POST','assignments',{'body':assignment},'assignment.create','error',503),
            ('GET','me',{},'identity.read','ok',200),
            ('GET','assignments',{},'assignment.list','ok',200)]:
            got = teacher.call(method,'/api/v1/'+path,want=code,**params)
            if code == 503:
                closed_error(got,503)
            if path == 'me':
                assert got['body'] == original['body']
            key = rid(got)
            actor, classroom = teacher.principal['user_id'],teacher.principal['class_id']
            assert sql(f"SELECT action,result,actor_id,class_id FROM delivery_audit_alert WHERE request_id='{key}' AND recovered_at IS NULL") == '\t'.join([action,result,actor,classroom])
            assert sql(f"SELECT COUNT(*) FROM delivery_audit WHERE request_id='{key}'") == '0'
            pending[key] = action
        assert state() == before
        first = next(iter(pending))
        wait_for(lambda: int(sql(f"SELECT retries FROM delivery_audit_alert WHERE request_id='{first}'")) >= 1)
        records = messages(runtime)
        warnings = {r.get('request_id') for r in records if r.get('message') == 'audit persistence deferred' and r.get('level') == 'warn'}
        assert pending.keys() <= warnings
        runtime.compose('restart backend with unresolved public alerts',['restart','--timeout','15','backend'],timeout=30)
        runtime.compose('wait for restarted audit backend',['up','--no-build','--pull','never','--no-deps','-d','--wait','--wait-timeout','30','backend'],timeout=40)
        # Fill the remaining queue slots with future-due synthetic rows. No real
        # alert is overwritten and the original queue remains available for recovery.
        active = int(sql("SELECT COUNT(*) FROM delivery_audit_alert WHERE recovered_at IS NULL"))
        insert = """INSERT INTO delivery_audit_alert
            (request_id,action,object_type,result,duration_ms,created_at,retry_at)
            WITH RECURSIVE seq(n) AS (SELECT 0 UNION ALL SELECT n+1 FROM seq WHERE n<63)
            SELECT CONCAT('ffffffffffffffffffffffff',LPAD(HEX(a.n*64+b.n),8,'0')),
            'drill.capacity','drill','ok',0,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3)+INTERVAL 1 DAY
            FROM seq a CROSS JOIN seq b LIMIT """
        sql(insert+str(4096-active))
        assert sql('SELECT COUNT(*) FROM delivery_audit_alert WHERE recovered_at IS NULL') == '4096'
        closed_error(teacher.call('GET','/api/v1/me',want=503),503)
        sql("DELETE FROM delivery_audit_alert WHERE action='drill.capacity' AND object_type='drill'")
        assert int(sql('SELECT COUNT(*) FROM delivery_audit_alert WHERE recovered_at IS NULL')) == active
        block('delivery_alert_fault','delivery_audit_alert')
        try:
            refused = teacher.call('GET','/api/v1/me',want=503)
            closed_error(refused,503)
            records = messages(runtime)
            logproof = {'error':any(r.get('request_id') == rid(refused) and r.get('level') == 'error'
                and r.get('message') == 'audit alert storage unavailable' for r in records),
                'http_503':any(r.get('request_id') == rid(refused) and r.get('status') == 503 for r in records)}
            assert all(logproof.values())
        finally:
            sql('DROP TRIGGER delivery_alert_fault')
    finally:
        sql('DROP TRIGGER delivery_primary_fault')

    started = time.monotonic()
    keys = ','.join("'"+k+"'" for k in pending)
    wait_for(lambda: sql(f'SELECT COUNT(*) FROM delivery_audit_alert WHERE request_id IN ({keys}) AND recovered_at IS NOT NULL') == str(len(pending)))
    elapsed = round(time.monotonic()-started,3)
    same = ' AND '.join('a.'+c+' <=> q.'+c for c in
        ['actor_id','class_id','action','object_type','object_id','result','duration_ms','created_at'])
    assert int(sql(f'SELECT COUNT(*) FROM delivery_audit a JOIN delivery_audit_alert q USING(request_id) WHERE a.request_id IN ({keys}) AND {same}')) == len(pending)
    assert state() == before
    records = messages(runtime)
    recovered = {r.get('request_id') for r in records if r.get('message') == 'audit persistence recovered'}
    assert pending.keys() <= recovered
    listed = page(teacher,'?page=1&page_size=50')
    assert pending.keys() <= {r['request_id'] for r in listed['items']}
    assert not pending.keys() & {r['request_id'] for r in page(other)['items']}
    # Simulate a lost acknowledgement after a primary commit. Redelivery must retain one original event.
    sql(f"UPDATE delivery_audit_alert SET recovered_at=NULL,retry_at=UTC_TIMESTAMP(3) WHERE request_id='{first}'")
    wait_for(lambda: sql(f"SELECT recovered_at IS NOT NULL FROM delivery_audit_alert WHERE request_id='{first}'") == '1')
    assert sql(f"SELECT COUNT(*) FROM delivery_audit WHERE request_id='{first}'") == '1'
    # A stall in the audit dependency must have the same public semantics as a rejected insert.
    sql("CREATE TRIGGER delivery_slow_audit BEFORE INSERT ON delivery_audit FOR EACH ROW DO SLEEP(2)")
    try:
        stalled = teacher.call('POST','/api/v1/auth/logout',csrf=csrf,want=503)
        closed_error(stalled,503)
        assert state() == before
    finally:
        sql('DROP TRIGGER delivery_slow_audit')
    stalled_key = rid(stalled)
    wait_for(lambda: sql(f"SELECT result FROM delivery_audit WHERE request_id='{stalled_key}'") == 'error')
    successful = teacher.call('POST','/api/v1/assignments',assignment,want=201)
    assert sql(f"SELECT action,result FROM delivery_audit WHERE request_id='{rid(successful)}'") == 'assignment.create\tok'
    logout = teacher.call('POST','/api/v1/auth/logout',csrf=csrf,want=204)
    assert sql(f"SELECT action,result FROM auth_audit WHERE request_id='{rid(logout)}'") == 'logout\tallowed'
    assert sql(f"SELECT action,result FROM delivery_audit WHERE request_id='{rid(logout)}'") == 'identity.logout\tok'
    teacher.call('GET','/api/v1/me',want=401)
    return {'missing_extension_startup_exit':2, 'single_fault_read_http':[200,200],
        'high_risk_http':[503,503], 'sessions_credentials_legacy_audit_assignments_unchanged':True,
        'queue_capacity_tested':4096,'queue_full_read':503,'correlated_warnings':len(pending), 'restart_while_pending':True, 'double_failure':logproof,
        'recovered_events':len(pending), 'all_original_event_fields_preserved':True,
        'stalled_primary_logout':503,'stalled_write_rollback_and_error_recovery':True,
        'observed_recovery_seconds':elapsed,'duplicate_delivery_primary_rows':1,
        'explicit_assignment_and_logout':[201,204], 'revoked_bearer':401,
        'teacher_class_scope':True, 'anonymous_student':[401,403], 'oversized_page':400,
        'sample_page':listed}


def audit_request_id(response):
    request_id = response['request_id']
    assert re.fullmatch(r'[0-9a-f]{32}', request_id)
    return request_id


def audit_row(runtime, table, request_id):
    assert table in ('delivery_audit', 'delivery_audit_alert')
    assert re.fullmatch(r'[0-9a-f]{32}', request_id)
    return runtime.mysql(f"""SELECT actor_id,class_id,action,object_type,object_id,result,duration_ms,created_at
        FROM {table} WHERE request_id='{request_id}'""".encode())


def audit_schedule(runtime, request_id):
    assert re.fullmatch(r'[0-9a-f]{32}', request_id)
    return runtime.mysql(f"""SELECT retry_at,recovered_at FROM delivery_audit_alert
        WHERE request_id='{request_id}' AND retry_at>UTC_TIMESTAMP(3) AND recovered_at IS NULL""".encode())


def prepare_public_audit_restore(runtime, teacher):
    """Capture a committed event and a deferred read in the isolated source."""
    committed = audit_request_id(teacher.call('GET', '/api/v1/me', want=200))
    runtime.mysql(b"""CREATE TRIGGER delivery_backup_primary_fault BEFORE INSERT ON delivery_audit
        FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='local backup drill'""")
    try:
        deferred = audit_request_id(teacher.call('GET', '/api/v1/me', want=200))
        runtime.mysql(f"""UPDATE delivery_audit_alert SET retry_at=UTC_TIMESTAMP(3)+INTERVAL 1 DAY
            WHERE request_id='{deferred}' AND recovered_at IS NULL""".encode())
    finally:
        runtime.mysql(b'DROP TRIGGER delivery_backup_primary_fault')
    original = audit_row(runtime, 'delivery_audit', committed)
    queued = audit_row(runtime, 'delivery_audit_alert', deferred)
    assert original and queued and not audit_row(runtime, 'delivery_audit', deferred)
    assert queued.split(b'\t')[0:3] == [
        teacher.principal['user_id'].encode(), teacher.principal['class_id'].encode(), b'identity.read']
    scheduled = audit_schedule(runtime, deferred)
    assert scheduled
    return committed, deferred, original, queued, scheduled


def verify_public_audit_restore(source, target, actors, snapshot):
    committed, deferred, original, queued, scheduled = snapshot
    teacher, student, other = actors
    assert audit_row(target, 'delivery_audit', committed) == original
    assert audit_row(target, 'delivery_audit_alert', deferred) == queued
    assert audit_schedule(target, deferred) == scheduled
    assert not audit_row(target, 'delivery_audit', deferred)

    def page(actor):
        rows = actor.call('GET', '/api/v1/audits?page_size=50', want=200)['body']['items']
        assert all(row['class_id'] == actor.principal['class_id'] for row in rows)
        return [row['request_id'] for row in rows]

    first = page(teacher)
    assert committed in first and deferred not in first
    closed_error(student.call('GET', '/api/v1/audits', want=403), 403)
    closed_error(teacher.http.actor().call('GET', '/api/v1/audits', want=401), 401)
    assert committed not in page(other)

    def recovered():
        return target.mysql(f"""SELECT recovered_at IS NOT NULL FROM delivery_audit_alert
            WHERE request_id='{deferred}'""".encode()).strip() == b'1'

    due = f"retry_at=UTC_TIMESTAMP(3) WHERE request_id='{deferred}'".encode()
    started = time.monotonic()
    target.mysql(b'UPDATE delivery_audit_alert SET ' + due)
    wait_for(recovered)
    elapsed = round(time.monotonic() - started, 3)
    assert audit_row(target, 'delivery_audit', deferred) == queued
    assert page(teacher).count(deferred) == 1
    assert deferred not in page(other)
    target.mysql(b'UPDATE delivery_audit_alert SET recovered_at=NULL,' + due)
    wait_for(recovered)
    assert audit_row(target, 'delivery_audit', deferred) == queued
    assert page(teacher).count(deferred) == 1
    assert not audit_row(source, 'delivery_audit', deferred)
    assert audit_row(source, 'delivery_audit_alert', deferred) == queued
    assert audit_schedule(source, deferred) == scheduled
    return {'committed_event_preserved': True, 'pending_event_preserved': True,
            'original_fields_preserved': True, 'compensation_seconds': elapsed,
            'primary_rows_after_redelivery': 1, 'source_queue_unchanged': True,
            'class_scope_verified': True, 'anonymous_http': 401, 'student_http': 403}
