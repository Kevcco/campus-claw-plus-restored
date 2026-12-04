"""Two new development queries against the existing gateway; no retry/formal replay.

Run explicitly with --run-two-development-queries. Does not change classroom
content, indexes, configuration, credentials or old budget records.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import subprocess
import uuid

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT/'output/rag-quality-20261201/query-diagnostic-v1'
QUERIES = ('如何根据课本例题检查分数除法中取倒数的步骤？',
           '课堂资料中哪些例子解释了单位换算时小数点的移动？')
CEILING = 8192  # Two frozen per-query reservations of 4096 micro-yuan.


def docker(*args, stdin=None, timeout=25):
    result = subprocess.run(['docker', *args], input=stdin, capture_output=True, timeout=timeout)
    if result.returncode:
        raise RuntimeError('Docker diagnostic step failed; private stderr not exported')
    return result.stdout


def execute(container, code, timeout=25):
    return json.loads(docker('exec', '-i', container, 'python', '-B', '-', stdin=code.encode('utf8'), timeout=timeout))


def budget(container):
    return execute(container, "import sqlite3,json\nc=sqlite3.connect('file:/ledger/shared.sqlite?mode=ro',uri=True)\n"
                   "print(json.dumps(list(c.execute('select limit_units,charged,held,breached from budget').fetchone())))")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run-two-development-queries', action='store_true', required=True)
    parser.parse_args()
    site = json.loads((ROOT/'output/classroom-local/site.json').read_bytes())
    if site['project'] != 'campus-wiring-2be121a1d299':
        raise RuntimeError('Unexpected classroom project')
    container = site['project']+'-model-gateway-1'
    if OUT.exists():
        raise RuntimeError('Single-use diagnostic already exists; inspect it, never replay it')
    OUT.mkdir(parents=True, exist_ok=False)
    report = dict(scope='Two fresh development embeddings only; not retrieval, quality or p95 admission',
                  maximum_attempts=2, reservation_ceiling_units=CEILING, responses=[], provider_calls_retried=0)
    started = datetime.now(timezone.utc).isoformat()
    try:
        report['before'] = before = budget(container)
        if before[0] != 20000000 or before[3] or before[0]-before[1]-before[2] < CEILING:
            raise RuntimeError('Project budget unavailable')
        # Verify the deployed observer is the inspected source; no image update.
        names = ('gateway_core.py', 'gateway_http.py', 'embeddings.py')
        actual = execute(container, "import hashlib,pathlib,json\nprint(json.dumps({n:hashlib.sha256((pathlib.Path('/app')/n).read_bytes()).hexdigest() for n in "+repr(names)+"}))")
        if any(actual[n] != hashlib.sha256((ROOT/'model-service'/n).read_bytes()).hexdigest() for n in names):
            raise RuntimeError('Deployed diagnostic sources differ')
        report['deployed_source_sha256'] = actual
        # Reuse the existing read-only public endpoint/price guard, without
        # importing its paid probe entrypoint or private ledger identity.
        probe = (ROOT/'model-service/development_probe.py').read_text(encoding='utf8')
        price_function = probe[probe.index('def public_metadata():'):probe.index('\ndef run(request):')]
        code = "import sys;sys.path.insert(0,'/app')\nimport hashlib,json,threading,time\nfrom decimal import Decimal\nimport embeddings as e\nfrom google_embeddings import GoogleDocumentConnection,resolve as trusted_resolve\n"
        report['provider'] = execute(container, code+price_function+"\nprint(json.dumps(public_metadata()))")
        ids = [uuid.uuid4().hex for _ in QUERIES]
        with (OUT/'once.json').open('x', encoding='utf8') as stream:
            json.dump(dict(attempt_ids=ids, queries_sha256=[hashlib.sha256(q.encode()).hexdigest() for q in QUERIES],
                           before=before, ceiling_units=CEILING), stream)
            stream.flush(); os.fsync(stream.fileno())
        for query, identifier in zip(QUERIES, ids):
            code = """import sys;sys.path.insert(0,'/app')
import os,json,http.client,time
from gateway_core import PROFILE,INSTRUCTION
from embeddings import input_bound
query,identifier=INPUT
request=dict(attempt_id=identifier,profile_id=PROFILE,purpose='query',inputs=[INSTRUCTION+query])
assert input_bound(request['inputs'],purpose='query')==4096
c=http.client.HTTPConnection('127.0.0.1',8093,timeout=12)
started=time.monotonic()
try:
 c.request('POST','/internal/embeddings',json.dumps(request,ensure_ascii=False).encode('utf8'),{'Authorization':'Bearer '+os.environ['MODEL_GATEWAY_TOKEN'],'Content-Type':'application/json'})
 r=c.getresponse();body=json.loads(r.read(1048577))
 print(json.dumps(dict(status=r.status,duration_ms=round((time.monotonic()-started)*1000,3),reason=body.get('reason','ok'),usage=body.get('usage'),vectors=len(body.get('vectors',[])),attempt_state=body.get('attempt_state','settled' if r.status==200 else 'absent'))))
finally:c.close()
""".replace('query,identifier=INPUT', 'query,identifier='+repr((query, identifier)))
            response = execute(container, code)
            report['responses'].append(response)
            (OUT/'partial.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
            # A failed attempt is recorded, not resent. The other query is new.
        report['completed'] = True
    except Exception as error:
        report['completed'] = False
        report['error_type'] = type(error).__name__
    finally:
        try:
            report['after'] = after = budget(container)
            before = report['before']
            report['budget_boundary_held'] = (after[0] == before[0] == 20000000 and not after[3] and
                after[1] >= before[1] and after[2] >= before[2] and
                after[1]+after[2]-before[1]-before[2] <= CEILING)
            raw = docker('logs', '--since', started, container)
            logs = [json.loads(line) for line in raw.splitlines() if line.startswith(b'{')]
            logs = [r for r in logs if r.get('operation') == 'embeddings' and r.get('purpose') == 'query']
            # Never claim per-request correlation if another classroom query ran.
            report['unambiguous_log_window'] = len(logs) == len(report['responses'])
            if report['unambiguous_log_window']:
                report['timings'] = [{k:r[k] for k in ('status','duration_ms','reason','model_timings','attempt_state') if k in r} for r in logs]
        except Exception as error:
            report['finalization_error_type'] = type(error).__name__
        (OUT/'report.json').write_text(json.dumps(report, indent=2, ensure_ascii=False)+'\n', encoding='utf8')
        print(json.dumps(report, ensure_ascii=True))
    return 0 if (report.get('completed') and report.get('budget_boundary_held') and
                 len(report['responses']) == 2 and all(r['status'] == 200 and r['vectors'] == 1 for r in report['responses'])) else 1


if __name__ == '__main__':
    raise SystemExit(main())
