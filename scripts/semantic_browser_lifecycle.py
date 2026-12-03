"""DI-SC-23/24: real sent-request shutdown and natural lease recovery.

Only the enclosing audited, single-use fixture calls this module. The ledger
observer uses SQLite mode=ro and emits counts/timestamps, never identifiers.
"""
import json
import re
import subprocess
import threading
import time
from urllib.parse import urlencode
from semantic_browser_citation import document_citation

OBSERVER = r'''
import json,sqlite3,time
def counts():
 c=sqlite3.connect('file:/ledger/shared.sqlite?mode=ro',uri=True,timeout=.2)
 try:return dict(c.execute('SELECT state,COUNT(*) FROM attempts GROUP BY state').fetchall())
 finally:c.close()
v=counts();assert v.get('sent',0)==0
print(json.dumps({'event':'ready','counts':v}),flush=True)
end=time.monotonic()+10
while time.monotonic()<end:
 v=counts()
 if v.get('sent',0)>0:
  print(json.dumps({'event':'sent','counts':v,'observed_ns':time.time_ns()}),flush=True);break
 time.sleep(.02)
else:raise SystemExit(1)
'''


def observer_event(stream):
    line = stream.readline()
    assert line, 'Sent observer ended without dispatch; preserve actual receipt and billing state'
    return json.loads(line)


def run_lifecycle(c):
    page, identity, compose, proof = [c[k] for k in ['page', 'identity', 'compose', 'proof']]
    root, fixture, artifacts = [c[k] for k in ['root', 'fixture', 'artifacts']]
    process_only = c.get('process_only', False)
    contract = json.loads((root / c.get('lifecycle_path', 'docs/contracts/semantic-v1/runtime-lifecycle-v1.json')).read_text(encoding='utf-8'))
    assert contract['budgets_ms']['lease'] == 60000
    assert contract['budgets_ms']['lease_observation_minimum'] == 61000
    assert contract['maximum_provider_attempts'] == (4 if process_only else 5)
    args = ['docker', 'compose', '--project-name', c['id'], '--env-file', str(fixture / 'compose.env'),
            '--file', str(root / 'compose.yaml'), '--file', str(fixture / 'network-override.json')]
    life = proof['lifecycle'] = {}

    def requests():
        logs = compose(['logs', '--no-color', '--no-log-prefix', 'model-gateway']).stdout
        return [e for line in logs.splitlines() if line.strip()
                for e in [json.loads(line)] if e.get('event') == 'request_complete' and e.get('operation') == 'embeddings']

    def api(path, body=None, key=None):
        return page.evaluate('''async ({token,path,body,key})=>{
          const headers={Authorization:'Bearer '+token};
          if(body!==null)headers['Content-Type']='application/json';
          if(key)headers['Idempotency-Key']=key;
          const r=await fetch(path,{method:body===null?'GET':'POST',headers,...(body===null?{}:{body:JSON.stringify(body)})});
          return {status:r.status,body:await r.json()};
        }''', {'token': identity['access_token'], 'path': path, 'body': body, 'key': key})

    def wait_job(job, state, seconds):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            result = api('/api/v1/document-index?job_id=' + job)
            assert result['status'] == 200
            row = result['body']['job']
            if row and row['state'] == state:
                return row
            assert not row or row['state'] != 'failed' or state == 'failed'
            time.sleep(2)
        raise AssertionError('Actual job did not reach required state')

    def observe():
        proc = subprocess.Popen(args + ['exec', '-T', 'model-gateway', 'python', '-I', '-B', '-c', OBSERVER],
                                cwd=root, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        timer = threading.Timer(15, proc.kill); timer.daemon = True; timer.start()
        ready = json.loads(proc.stdout.readline())
        assert ready['event'] == 'ready'
        return proc, timer, ready

    def sent(observer):
        proc, timer, ready = observer
        try:
            event = observer_event(proc.stdout)
            assert event['event'] == 'sent' and event['counts'].get('sent', 0) == 1
            assert proc.wait(timeout=2) == 0
            time.sleep(.1)
            return {'ready': ready, 'sent': event, 'signal_after_observation_ms': 100}
        finally:
            timer.cancel()
            if proc.poll() is None:
                proc.kill(); proc.wait(timeout=2)

    def snapshot():
        sql = ("SELECT COUNT(*) FROM semantic_vector_artifacts; "
               "SELECT COUNT(*) FROM semantic_embedding_attempts WHERE state='settled'; "
               "SELECT COUNT(*) FROM semantic_embedding_attempts WHERE state<>'settled'; "
               "SELECT HEX(generation_id) FROM semantic_index_heads ORDER BY class_id;")
        output = compose(['exec', '-T', 'mysql', 'mysql', '--defaults-extra-file=/input/backup-client.cnf',
                          '--batch', '--skip-column-names', 'idf_test_0', '-e', sql]).stdout.strip().splitlines()
        assert len(output) >= 4
        return {'artifacts': int(output[0]), 'settled_intents': int(output[1]),
                'uncertain_intents': int(output[2]), 'heads': output[3:]}

    baseline = snapshot()
    assert baseline['artifacts'] == baseline['settled_intents'] == 1 and baseline['uncertain_intents'] == 0
    assert len(requests()) == 1
    if not process_only:
        gateway_cid = compose(['ps', '-q', 'model-gateway']).stdout.strip()
        observer = observe()
        path = '/api/v1/document-search?' + urlencode({'q': c['source'], 'mode': 'vector'})
        page.evaluate('''({token,path})=>{window.lifecycleQuery=null;window.lifecycleQueryPromise=fetch(path,{headers:{Authorization:'Bearer '+token}})
          .then(async r=>{window.lifecycleQuery={status:r.status,body:await r.json()}})
          .catch(()=>{window.lifecycleQuery={status:0}});return true;}''', {'token': identity['access_token'], 'path': path})
        life['gateway_sent'] = sent(observer)
        began = time.monotonic()
        compose(['stop', '--timeout', '15', 'model-gateway'])
        life['gateway_stop_ms'] = (time.monotonic() - began) * 1000
        assert life['gateway_stop_ms'] < 15000
        gateway_state = json.loads(subprocess.check_output(['docker', 'inspect', '--format', '{{json .State}}', gateway_cid], cwd=root))
        assert gateway_state['ExitCode'] == 0 and gateway_state['OOMKilled'] is False and gateway_state['Running'] is False
        life['gateway_exit'] = {'exit_code': gateway_state['ExitCode'], 'oom_killed': gateway_state['OOMKilled']}
        page.wait_for_function('window.lifecycleQuery !== null', timeout=12000)
        assert page.evaluate('window.lifecycleQuery.status') in [503, 504]
        rows = requests()
        assert len(rows) == 2 and rows[1]['attempt_state'] in ['sent', 'unknown']
        assert rows[1]['model_timings']['stage'] in ['headers', 'body']
        assert rows[1]['model_timings']['send_ms'] >= 0
        compose(['start', 'model-gateway'])
        for _ in range(30):
            if compose(['exec', '-T', 'model-gateway', 'python', '-I', '-B', '/app/gateway_main.py', '--probe'], require=False).returncode == 0:
                break
            time.sleep(.2)
        else:
            raise AssertionError('Gateway did not recover')
        assert len(requests()) == 2
        c['mark']('真实query在TLS发送后SIGTERM；不确定费用保留，网关恢复零自动重发')

    previous_calls = 1 if process_only else 2

    second = c['upload'](page, identity, contract['title'], 'second-')
    assert second != c['document_id'] and snapshot() == baseline
    cid = compose(['ps', '-q', 'backend']).stdout.strip()
    owned = json.loads(subprocess.check_output(['docker', 'inspect', cid], cwd=root))[0]
    assert owned['Config']['Labels']['com.docker.compose.project'] == c['id']
    observer = observe()
    accepted = api('/api/v1/document-index/rebuilds', {'force': False, 'retry_job_id': None}, 'lifecycle_build_before_kill_01')
    assert accepted['status'] == 202 and re.fullmatch(r'[0-9]+', accepted['body']['job_id'])
    job = accepted['body']['job_id']
    if process_only:
        life['baseline_ready_to_rebuild_ms'] = (time.monotonic() - c['baseline_ready_at']) * 1000
        assert life['baseline_ready_to_rebuild_ms'] < 15000
    life['backend_sent'] = sent(observer)
    killed_at = time.monotonic()
    compose(['kill', '--signal', 'SIGKILL', 'backend'])
    state = json.loads(subprocess.check_output(['docker', 'inspect', '--format', '{{json .State}}', cid], cwd=root))
    assert state['ExitCode'] == 137 and state['OOMKilled'] is False and state['Running'] is False
    life['backend_kill'] = {'exit_code': state['ExitCode'], 'oom_killed': state['OOMKilled'], 'running': state['Running']}
    assert snapshot()['artifacts'] == 1 and snapshot()['heads'] == baseline['heads']
    for _ in range(50):
        if len(requests()) == previous_calls + 1:
            break
        time.sleep(.2)
    else:
        raise AssertionError('Killed request receipt did not reach bounded completion')
    assert requests()[previous_calls]['model_timings']['send_ms'] <= 100
    compose(['start', 'backend'])
    # The original 60-second lease expires naturally. No clock/lease UPDATE.
    end = killed_at + 61
    while time.monotonic() < end:
        assert len(requests()) == previous_calls + 1
        time.sleep(min(3, end - time.monotonic()))
    failed = wait_job(job, 'failed', 15)
    assert failed['failure_reason'] == 'worker_interrupted' and failed['can_retry'] is True
    assert len(requests()) == previous_calls + 1
    after = snapshot()
    assert after['artifacts'] == 1 and after['settled_intents'] == 1 and after['uncertain_intents'] == 1
    assert after['heads'] == baseline['heads']
    life['lease_observed_ms'] = (time.monotonic() - killed_at) * 1000
    life['automatic_model_dispatches'] = 0
    c['mark']('真实后端SIGKILL137/非OOM；自然60秒租约后失败可显式重试，原artifact/head不变且零自动发送')
    retry = api('/api/v1/document-index/rebuilds', {'force': False, 'retry_job_id': job}, 'lifecycle_build_explicit_retry_02')
    assert retry['status'] == 202 and retry['body']['job_id'] != job
    wait_job(retry['body']['job_id'], 'succeeded', 25)
    assert len(requests()) == previous_calls + 2
    after = snapshot()
    assert after['artifacts'] == 2 and after['settled_intents'] == 2 and after['uncertain_intents'] == 1
    assert after['heads'] != baseline['heads']
    c['catalog'](page)
    page.get_by_label('检索方式', exact=True).select_option('vector')
    page.get_by_label('搜索内容', exact=True).fill(c['source'])
    with page.expect_response(lambda r: '/api/v1/document-search?' in r.url and 'mode=vector' in r.url) as response:
        page.get_by_role('button', name='搜索', exact=True).click()
    result = response.value.json()
    assert response.value.status == 200 and len(result['items']) == 2
    assert {i['document_id'] for i in result['items']} == {c['document_id'], second}
    for item in result['items']:
        document_citation(item, item['document_id'], c['source'])
    c['shot'](page, 'recovered-vector')
    assert len(requests()) == previous_calls + 3
    life['final_snapshot'] = after
    c['mark']('显式新job仅补缺失artifact，既有结算复用；实际vector两条原文出处，全部调用有界')
