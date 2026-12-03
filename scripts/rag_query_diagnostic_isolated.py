"""Fresh two-query diagnostic of repaired classroom routing in an owned container.

Uses the existing image and prepared real embedding configuration. Does not
restart or change the holder's classroom, nor replay the v1 rejected queries.
"""
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import subprocess
import uuid

from rag_query_diagnostic import ROOT, budget, docker, execute

OUT = ROOT/'output/rag-quality-20261201/query-diagnostic-v2'
PREPARE_SECONDS = 0  # v2 records cold startup; v3 explicitly waits for free TLS preparation.
QUERIES = ('计算长方形面积时，应当怎样统一题目里长度的单位？',
           '请从学习资料中查找解释平均速度和总路程关系的段落。')


def main():
    if OUT.exists():
        raise RuntimeError('Single-use v2 diagnostic exists; do not replay')
    OUT.mkdir(parents=True, exist_ok=False)
    source = 'campus-wiring-2be121a1d299-model-gateway-1'
    name = 'campus-rag-diagnostic-'+uuid.uuid4().hex[:12]
    private = OUT/'runtime.env'
    report = dict(scope='Isolated repaired entrypoint; two fresh development embeddings, not RAG quality admission',
                  maximum_attempts=2, reservation_ceiling_units=8192, responses=[], cleanup=False)
    created = False
    try:
        before = report['before'] = budget(source)
        assert before[0] == 20000000 and not before[3] and before[0]-before[1]-before[2] >= 8192
        original, = json.loads(docker('inspect', source))
        env = dict(x.split('=',1) for x in original['Config']['Env'])
        prepared = {}
        for line in (ROOT/'output/model-gateway/runtime/gateway.env').read_text(encoding='utf8').splitlines():
            if '=' in line and not line.lstrip().startswith('#'):
                key,value=line.split('=',1);prepared[key]=json.loads(value) if value.startswith('"') else value
        assert env['MODEL_BUDGET_EXPECTED_IDENTITY'] == prepared['MODEL_BUDGET_EXPECTED_IDENTITY']
        report['classroom_embedding_config_matches_prepared'] = env['MODEL_SERVICE_EMBEDDING_API_KEY'] == prepared['MODEL_SERVICE_EMBEDDING_API_KEY']
        env.update(prepared)
        # Limit the private file ACL before it receives credentials.
        acl = subprocess.run(['powershell.exe','-NoProfile','-NonInteractive','-File',str(ROOT/'scripts/private-budget-directory.ps1'),'-Directory',str(OUT)],capture_output=True,timeout=15)
        assert acl.returncode == 0
        assert all('\n' not in value and '\r' not in value for value in env.values())
        private.write_text('\n'.join(k+'='+v for k,v in env.items())+'\n',encoding='utf8')
        mounts = []
        for mount in original['Mounts']:
            if mount['Destination'] not in ('/ledger','/run/model-budget','/run/local/fixture.py','/run/generation/profile.json'):
                continue
            location = mount.get('Name') if mount['Type']=='volume' else mount['Source']
            mounts += ['--mount','type='+mount['Type']+',source='+location+',target='+mount['Destination']+(',readonly' if not mount['RW'] else '')]
        report['image_id'] = original['Image']
        report['entrypoint_sha256'] = hashlib.sha256((ROOT/'scripts/local_delivery_generation.py').read_bytes()).hexdigest()
        network = 'campus-wiring-2be121a1d299_semantic_egress'
        assert network in original['NetworkSettings']['Networks']
        docker('create','--name',name,'--label','campus.rag.diagnostic='+name,'--network',network,
               '--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges',
               '--memory','128m','--memory-swap','128m','--cpus','1','--pids-limit','32',
               '--tmpfs','/tmp:rw,noexec,nosuid,size=16m','--env-file',str(private),*mounts,
               '--entrypoint','python',original['Image'],'-I','-B','/run/local/fixture.py','--personal-workspace')
        created = True
        docker('start',name)
        # Docker health probe itself does not call any provider.
        import time
        for _ in range(20):
            probe=subprocess.run(['docker','exec',name,'python','-I','-B','/app/gateway_main.py','--probe'],capture_output=True,timeout=3)
            if probe.returncode == 0:break
            time.sleep(.2)
        assert probe.returncode == 0
        if PREPARE_SECONDS:
            time.sleep(PREPARE_SECONDS)
        ids = [uuid.uuid4().hex for _ in QUERIES]
        with (OUT/'once.json').open('x',encoding='utf8') as stream:
            json.dump(dict(attempt_ids=ids,query_sha256=[hashlib.sha256(q.encode()).hexdigest() for q in QUERIES],before=before,ceiling_units=8192),stream)
            stream.flush();os.fsync(stream.fileno())
        for query,identifier in zip(QUERIES,ids):
            code="""import sys;sys.path.insert(0,'/app')
import os,json,http.client,time
from gateway_core import PROFILE,INSTRUCTION
from embeddings import input_bound
query,identifier=INPUT
request=dict(attempt_id=identifier,profile_id=PROFILE,purpose='query',inputs=[INSTRUCTION+query])
assert input_bound(request['inputs'],purpose='query')==4096
c=http.client.HTTPConnection('127.0.0.1',8093,timeout=12)
t=time.monotonic()
try:
 c.request('POST','/internal/embeddings',json.dumps(request,ensure_ascii=False).encode('utf8'),{'Authorization':'Bearer '+os.environ['MODEL_GATEWAY_TOKEN'],'Content-Type':'application/json'})
 r=c.getresponse();body=json.loads(r.read(1048577))
 print(json.dumps(dict(status=r.status,duration_ms=round((time.monotonic()-t)*1000,3),reason=body.get('reason','ok'),usage=body.get('usage'),vectors=len(body.get('vectors',[])),attempt_state=body.get('attempt_state','settled' if r.status==200 else 'absent'))))
finally:c.close()
""".replace('query,identifier=INPUT','query,identifier='+repr((query,identifier)))
            report['responses'].append(execute(name,code))
        report['completed'] = True
    except Exception as error:
        report['completed'] = False
        report['error_type'] = type(error).__name__
    finally:
        if created:
            try:
                docker('stop','--time','15',name,timeout=20)
                raw=docker('logs',name)
                logs=[json.loads(line) for line in raw.splitlines() if line.startswith(b'{')]
                logs=[r for r in logs if r.get('operation')=='embeddings' and r.get('purpose')=='query']
                report['timings']=[{k:r[k] for k in ('status','duration_ms','reason','model_timings','attempt_state') if k in r} for r in logs]
                state=json.loads(docker('inspect','--format','{{json .State}}',name))
                report['clean_shutdown']=state['ExitCode']==0 and not state['OOMKilled']
                owner=docker('inspect','--format','{{index .Config.Labels "campus.rag.diagnostic"}}',name).decode().strip()
                assert owner==name
                docker('rm',name);report['cleanup']=True
            except Exception as error:report['cleanup_error_type']=type(error).__name__
        else:report['cleanup']=True
        if private.exists():private.unlink()
        try:
            after=report['after']=budget(source);before=report['before']
            report['budget_boundary_held']=after[0]==20000000 and not after[3] and after[1]>=before[1] and after[2]>=before[2] and after[1]+after[2]-before[1]-before[2]<=8192
        except Exception as error:report['budget_read_error_type']=type(error).__name__
        report['queries_succeeded']=len(report['responses'])==2 and all(r['status']==200 and r['vectors']==1 for r in report['responses'])
        (OUT/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
        print(json.dumps(report,ensure_ascii=True))
    return 0 if report.get('queries_succeeded') and report.get('cleanup') and report.get('budget_boundary_held') else 1


if __name__=='__main__':
    import sys
    if sys.argv[1:] != ['--run-two-new-development-queries']:
        raise SystemExit('Explicit --run-two-new-development-queries required')
    raise SystemExit(main())
