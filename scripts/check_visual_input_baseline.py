"""VI-01: own synthetic fixtures through the current HTTPS upload path, no submissions."""
import base64
from datetime import datetime, timedelta, timezone
import hashlib
import json
import re
from pathlib import Path
import ssl
import subprocess
import time
import urllib.error
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]


def run():
    site = json.loads((ROOT / 'output/classroom-local/site.json').read_bytes())
    ready = json.loads(Path(site['ready']).read_bytes())
    users = json.loads((Path(ready['private_directory']) / 'accounts.json').read_bytes())
    source = ROOT / 'output/quality-planning-20261127'
    fixtures = json.loads((source / 'input-diagnostic.json').read_bytes())['cases']
    out = ROOT / 'output/visual-grading-baseline' / uuid.uuid4().hex
    out.mkdir(parents=True)
    tls = ssl.create_default_context(cafile=str(ROOT / 'output/classroom-local/localhost.pem'))
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=tls))
    tokens, principals = {}, {}

    def api(path, role, body=None):
        # Explicit allowlist prevents this diagnostic from submitting or generating.
        assert path in ('/api/v1/auth/login', '/api/v1/assignments') or (
            path.startswith('/api/v1/assignments/') and path.endswith('/files')) or path.startswith('/api/v1/assignment-files/')
        headers = {'Content-Type': 'application/json', 'Origin': site['origin']}
        if role in tokens:
            headers['Authorization'] = 'Bearer ' + tokens[role]
        request = urllib.request.Request(site['origin'] + path, headers=headers,
            data=json.dumps(body, ensure_ascii=False).encode() if body is not None else None)
        try:
            with opener.open(request, timeout=55) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, {'error': 'http_error'}

    def sql(query):
        command = 'set -eu; f=$(mktemp /run/mysql-tls/visual-client.XXXXXX); trap \'rm -f "$f"\' EXIT; chmod 600 "$f"; cat /input/backup-client.cnf > "$f"; mysql --defaults-extra-file="$f" --batch --skip-column-names idf_test_0'
        result = subprocess.run(['docker', 'exec', '-i', 'campus-wiring-2be121a1d299-mysql-1',
            'sh', '-c', command], input=query.encode(), capture_output=True, timeout=25)
        assert result.returncode == 0, 'Scoped database verification failed (private output withheld)'
        return result.stdout.decode().strip()

    def budget():
        code = "import sqlite3,json;d=sqlite3.connect('file:/ledger/shared.sqlite?mode=ro',uri=True);print(json.dumps(d.execute('select limit_units,charged,held,breached from budget').fetchone()))"
        result = subprocess.run(['docker', 'exec', 'campus-wiring-2be121a1d299-model-gateway-1',
            'python', '-c', code], capture_output=True, timeout=15)
        assert result.returncode == 0
        return json.loads(result.stdout)

    snapshot = "SELECT SHA2(COALESCE(GROUP_CONCAT(CONCAT(id,':',SHA2(answer,256)) ORDER BY id),''),256) FROM submissions; SELECT SHA2(COALESCE(GROUP_CONCAT(CONCAT(submission_id,':',version,':',SHA2(publication,256)) ORDER BY submission_id,version),''),256) FROM submission_publications;"
    report = {'scope': 'VI-01 public HTTPS synthetic uploads; no grading-quality claim',
        'paid_calls': 0, 'submission_attempts': 0, 'budget_before': budget(), 'cases': [], 'cleanup_complete': False}
    original = sql(snapshot)
    assignment_id = None
    title = 'visual-input-baseline-' + uuid.uuid4().hex
    try:
        for role in ('teacher', 'student'):
            status, value = api('/api/v1/auth/login', role, {k: users[role][k] for k in ('username', 'password')})
            assert status == 200, 'Test login failed'
            tokens[role] = value['access_token']
            principals[role] = value['principal']
        status, value = api('/api/v1/assignments', 'teacher', {'title': title,
            'description': 'Synthetic input diagnostic only; no submissions or grading.',
            'deadline': (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat(timespec='milliseconds').replace('+00:00', 'Z')})
        assert status == 201
        assignment_id = value['id']
        assert assignment_id.isdigit()
        for case in fixtures:
            data = (source / case['name']).read_bytes()
            assert hashlib.sha256(data).hexdigest() == case['sha256']
            started = time.monotonic()
            status, value = api('/api/v1/assignments/' + assignment_id + '/files', 'student',
                {'name': case['name'], 'data': base64.b64encode(data).decode(), 'assignment_version': 1})
            row = {'name': case['name'], 'sha256': case['sha256'], 'http': status,
                'duration_ms': round((time.monotonic() - started) * 1000), 'component_http': case['http']}
            if status == 200:
                assert value['sha256'] == case['sha256']
                row.update(text=value['text'], characters=len(value['text']))
                file_id = value['id']
                assert re.fullmatch('[0-9a-f]{32}', file_id)
                code, saved = api('/api/v1/assignment-files/' + file_id, 'student')
                assert code == 200 and base64.b64decode(saved['data']) == data
                code, removed = api('/api/v1/assignment-files/' + file_id + '/remove', 'student', {})
                assert code == 200 and removed['removed']
                row['original_download_equal'] = True
            report['cases'].append(row)
            (out / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
            print(json.dumps(row, ensure_ascii=False), flush=True)
    finally:
        if assignment_id:
            owner = principals['teacher']['user_id']
            assert owner.isdigit()
            guard = f"SET @aid=(SELECT id FROM assignments WHERE id={assignment_id} AND teacher_id={owner} AND title=CONVERT(0x{title.encode().hex()} USING utf8mb4) FOR UPDATE);"
            sql('START TRANSACTION;' + guard + 'DELETE FROM assignment_files WHERE assignment_id=@aid; DELETE FROM assignments WHERE id=@aid; COMMIT;')
            assert sql(f'SELECT COUNT(*) FROM assignments WHERE id={assignment_id}') == '0'
            report['cleanup_complete'] = True
        report['existing_answers_and_publications_preserved'] = sql(snapshot) == original
        report['budget_after'] = budget()
        report['budget_unchanged'] = report['budget_before'] == report['budget_after']
        (out / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    assert len(report['cases']) == 9
    assert report['cleanup_complete'] and report['budget_unchanged'] and report['existing_answers_and_publications_preserved']
    print('Receipt: ' + str(out / 'result.json'), flush=True)


if __name__ == '__main__':
    run()
