"""Verify classroom authorization and recovered state using disposable sites."""
import hashlib
import http.client
import json
import re
import secrets
import socket
import time
from urllib.parse import urlencode

from local_daily_backup import backup_due, export_snapshot, local_dump
from local_classroom_acceptance import sample_read_load
from local_delivery_generation import QUESTION, SOURCE_TEXT
from local_delivery_public_audit import prepare_public_audit_restore, verify_public_audit_restore
from local_mysql_backup import read_for_restore
from semantic_formal_protocol import FormalHTTP, closed_error


def seed_peer(runtime):
    peer = {'username': 'security-classroom-peer', 'password': secrets.token_urlsafe(24),
            'role': 'student', 'class_keys': ['semantic-a']}
    runtime.private.append(peer['password'])
    seed = {'classes': [{'key': 'semantic-a', 'name': 'Semantic A'}], 'users': [peer]}
    runtime.compose('initialize isolated peer account', ['run', '--rm', '--no-deps', '-T', 'admin', 'initialize'],
                    input=json.dumps(seed).encode(), sensitive=True)
    return peer


def download_original(actor, path):
    protocol = actor.http
    with socket.create_connection(('127.0.0.1', protocol.port), timeout=5) as raw:
        connection = http.client.HTTPSConnection('campus.test', protocol.port, context=protocol.context)
        try:
            connection.sock = protocol.context.wrap_socket(raw, server_hostname='campus.test')
            connection.request('GET', path, headers={'Authorization': 'Bearer ' + actor.access, 'Origin': protocol.origin})
            response = connection.getresponse()
            assert response.status == 200 and response.getheader('Content-Type') == 'text/plain; charset=utf-8'
            assert response.getheader('Cache-Control') == 'no-store'
            assert re.fullmatch('[a-f0-9]{32}', response.getheader('X-Request-ID') or '')
            return response.read(65536)
        finally:
            connection.close()


def course_reads(actors, paths):
    teacher, student, outsider, peer = actors
    read = lambda who, path: who.call('GET', path, want=200)['body']
    document = read(student, paths['material'])
    assert document == read(peer, paths['material']) == read(teacher, paths['material'])
    assert document['body'] == SOURCE_TEXT
    assert download_original(student, paths['material'] + '/download') == SOURCE_TEXT.encode()
    query = '/api/v1/search?' + urlencode({'q': QUESTION})
    matches = read(student, query)['items']
    assert len(matches) == 1 and matches[0]['quote'] == SOURCE_TEXT and matches[0]['url'] == paths['material']
    assert read(outsider, query)['items'] == []
    readbacks = {key: read(student, paths[key]) for key in ('submission', 'grade', 'task', 'correction', 'turn')}
    readbacks['teacher_grade'] = read(teacher, paths['grade'])
    assert readbacks['task']['status'] == 'succeeded'
    assert readbacks['grade']['published']['review']['total_score'] == 5500 and 'suggestion' not in readbacks['grade']
    assert readbacks['teacher_grade']['suggestion']['total_score'] == 10000
    for key in ('submission', 'grade', 'task', 'correction', 'turn'):
        closed_error(peer.call('GET', paths[key], want=404))
    for key in ('material', 'submission', 'grade', 'task', 'turn'):
        closed_error(outsider.call('GET', paths[key], want=404))
    closed_error(outsider.call('GET', paths['correction'], want=403))
    closed_error(outsider.call('GET', paths['material'] + '/download', want=404))
    closed_error(student.http.actor().call('GET', paths['material'], want=401))
    return readbacks


def business_fingerprints(runtime):
    # These projections exclude bearer credentials and are compared in memory.
    items = {
        'assignments': 'SELECT * FROM assignments ORDER BY id',
        'submissions': 'SELECT * FROM submissions ORDER BY id',
        'submission_receipts': 'SELECT * FROM submission_idempotency ORDER BY user_id, class_id, route, assignment_id, idempotency_key',
        'tasks': 'SELECT * FROM tasks ORDER BY id',
        'rubrics': 'SELECT * FROM assignment_rubrics ORDER BY assignment_id, rubric_version',
        'grading_jobs': 'SELECT * FROM assignment_grading_jobs ORDER BY task_id',
        'reviews': 'SELECT * FROM submission_reviews ORDER BY submission_id',
        'publications': 'SELECT * FROM submission_publications ORDER BY submission_id, version',
        'corrections': 'SELECT * FROM publication_corrections ORDER BY submission_id, publication_version, criterion_id',
        'correction_receipts': 'SELECT * FROM correction_receipts ORDER BY submission_id, publication_version, criterion_id, request_key',
        'conversations': 'SELECT * FROM assistant_conversations ORDER BY id',
        'turns': 'SELECT * FROM assistant_turns ORDER BY id',
    }
    # Emit only counts and SHA-256 of ordered database rows. Nothing from these
    # result sets is written to a report or a temporary plaintext file.
    tables = {}
    for table, query in items.items():
        data = runtime.mysql(query.encode())
        tables[table] = hashlib.sha256(data).hexdigest()
    return tables


def session_boundaries(runtime, actors, paths, peer_seed):
    teacher, student, outsider, _ = actors
    other_class = outsider.principal['class_id']
    old = outsider.access
    outsider.switch(teacher.principal['class_id'])
    closed_error(outsider.call('GET', '/api/v1/me', access=old, want=401))
    outsider.call('GET', paths['material'], want=200)
    switched = outsider.access
    outsider.switch(other_class)
    closed_error(outsider.call('GET', '/api/v1/me', access=switched, want=401))
    closed_error(outsider.call('GET', paths['material'], want=404))
    logged_out = teacher.http.actor().login(peer_seed)
    expired = logged_out.logout()
    closed_error(logged_out.call('GET', '/api/v1/me', access=expired, want=401))
    revoked = teacher.http.actor().login(peer_seed)
    session = revoked.principal['session_id']
    assert re.fullmatch('[a-f0-9]{32}', session)
    runtime.mysql(f"UPDATE sessions SET revoked=1 WHERE id='{session}'".encode())
    closed_error(revoked.call('GET', paths['material'], want=401))
    closed_error(revoked.call('POST', paths['guide'], paths['guide_input'], want=401))
    return expired, revoked.access


def verify_recovered_classroom(source, target, work, actors, peer_seed, paths, installed_images, restore_site, contents,
                               *, acceptance=False):
    assert source.id != target.id and not target.configured
    expired, revoked = session_boundaries(source, actors, paths, peer_seed)
    original_views = course_reads(actors, paths)
    before = business_fingerprints(source)
    teacher, student, outsider, peer = actors
    denied_tools = []
    for actor in (outsider, peer):
        closed_error(actor.call('POST', paths['guide'], paths['guide_input'], want=404))
        denied = actor.call('POST', paths['arithmetic'], {'question': '84 ÷ 7 = 12'}, want=404)
        closed_error(denied)
        denied_tools.append(denied['request_id'])
    closed_error(peer.call('POST', paths['explanation'], {'request_key': 'security-peer-explain'}, want=404))
    stale = student.call('POST', paths['assignment'] + '/submissions', {'assignment_version': 2, 'answer': '7'},
                         key='security-stale-submission', want=409)
    assert not stale['body']['error']['details']
    assert business_fingerprints(source) == before
    wallet = ['exec', '-T', 'model-gateway', 'python', '-I', '-B', '/run/local/fixture.py', '--receipt']
    assert json.loads(source.compose('verify refused requests did not reach generation', wallet, sensitive=True))['settled_chat'] == 4
    logs = [json.loads(line) for line in source.logs('backend').splitlines() if line.startswith('{')]
    for request_id in denied_tools:
        matches = [row for row in logs if row.get('request_id') == request_id and row.get('module') == 'classroom_mcp']
        assert len(matches) == 1 and matches[0]['result'] == 'denied'

    audit = prepare_public_audit_restore(source, teacher)
    source.compose('quiesce classroom writers', ['stop', '--timeout', '15', 'frontend', 'backend',
        'document-parser', 'document-ocr', 'model-gateway', 'mcp'], timeout=60)
    documents = contents(source)
    assert business_fingerprints(source) == before
    backup_dir = work / 'classroom-restore'
    backup_dir.mkdir()
    vault, archive = backup_dir / 'daily.sqlite', backup_dir / 'backup9.dpapi'
    capture = backup_due(vault, source.id, lambda: local_dump(source.id))
    assert capture['created']
    export_snapshot(vault, capture['day'], archive)
    start = time.monotonic()
    sql = read_for_restore(archive)
    assert len(sql) == capture['bytes'] and hashlib.sha256(sql).hexdigest() == capture['sql_sha256']
    restore_site(target, source, sql, classroom_images=installed_images)
    assert contents(target) == documents and business_fingerprints(target) == before
    target_http = FormalHTTP(target.port, target.directory / 'ca.pem', {}, target.private)
    restored = []
    for actor in actors:
        saved = target_http.actor()
        saved.access, saved.principal = actor.access, actor.principal
        assert saved.call('GET', '/api/v1/me', want=200)['body'] == actor.principal
        restored.append(saved)
    assert course_reads(restored, paths) == original_views
    for inactive in (expired, revoked):
        closed_error(target_http.actor().call('GET', '/api/v1/me', access=inactive, want=401))
    audit_receipt = verify_public_audit_restore(source, target, restored[:3], audit)
    assert contents(source) == documents and business_fingerprints(source) == before
    assert business_fingerprints(target) == before
    rto = time.monotonic() - start
    assert rto < 3600 and time.time_ns() - capture['captured_ns'] < 86400 * 10**9
    load = None
    if acceptance:
        load = sample_read_load(restored, paths, original_views, target.directory / 'ca.pem')
        assert business_fingerprints(target) == before
    return {'https_roles_preserved':4, 'inactive_sessions_still_denied':2,
            'same_class_private_denials':5, 'class_switch_old_tokens_refused':2,
            'anonymous_material_denied':True, 'source_material_and_provenance_preserved':True,
            'tool_denials_correlated':len(denied_tools), 'provider_calls_on_denial':0,
            'old_access_tokens_accepted':True, 'rto_seconds':round(rto,3),
            'teaching_tables_preserved': sorted(before), 'source_business_unchanged':True,
            'candidate_image_ids':installed_images, 'backup_digest':capture['sql_sha256'],
            'audit':audit_receipt,
            **({'acceptance_read_load': load} if acceptance else {})}
