"""One bounded development batch; no formal questions, retries, or default writes."""
import base64,hashlib,json,os,subprocess,sys,time,uuid
from pathlib import Path
from rag_query_diagnostic import ROOT,budget,docker,execute

OUT=ROOT/'output/rag-quality-20261201/development-v1'
DATA=ROOT/'document-parser/testdata/rag-quality-v1/development.json'
CAP=104*4096  # 64 source inputs and 40 single query inputs; CNY0.425984 maximum hold.
INSTRUCTION='Instruct: Given a course question, retrieve passages from the course materials that directly support its answer.\nQuery:'


def batches(data):
    assert len(data['sources'])==32 and len(data['questions'])==40
    assert all(x['split']=='development' for x in data['sources']+data['questions'])
    result=[]
    for variant in ('baseline','structure'):
        for start in range(0,32,16):
            rows=data['sources'][start:start+16]
            values=[s['text'] if variant=='baseline' else s['title']+'\n'+('表格与记录' if s['format']=='table-or-record' else '正文')+' 第'+str(s['unit'])+'段\n'+s['text'] for s in rows]
            result.append(dict(kind='source',variant=variant,ids=[s['id'] for s in rows],purpose='document',inputs=values))
    for q in data['questions']:result.append(dict(kind='query',ids=[q['id']],purpose='query',inputs=[INSTRUCTION+q['query']]))
    assert sum(len(r['inputs'])*4096 for r in result)==CAP
    return result


def main():
    if sys.argv[1:]!=['--run-once']:raise RuntimeError('Explicit --run-once required')
    if OUT.exists():raise RuntimeError('Development marker exists; inspect results, never replay')
    data=json.loads(DATA.read_bytes());plan=batches(data)
    OUT.mkdir(parents=True,exist_ok=False)
    report=dict(scope='Frozen development40 only, shared query vectors for offline CPU ablation; not formal quality or HTTP p95',maximum_hold_units=CAP,responses=[],cleanup=False,paid_retry=False)
    source='campus-wiring-2be121a1d299-model-gateway-1';name='campus-rag-development-'+uuid.uuid4().hex[:12]
    envfile=OUT/'private.env';created=False;result=dict(sources={'baseline':{},'structure':{}},queries={})
    try:
        before=report['before']=budget(source);assert before[0]==20000000 and not before[3] and before[0]-before[1]-before[2]>=CAP
        original,=json.loads(docker('inspect',source));env=dict(x.split('=',1) for x in original['Config']['Env']);prepared={}
        for line in (ROOT/'output/model-gateway/runtime/gateway.env').read_text(encoding='utf8').splitlines():
            if '=' in line and not line.lstrip().startswith('#'):
                k,v=line.split('=',1);prepared[k]=json.loads(v) if v.startswith('"') else v
        assert env['MODEL_BUDGET_EXPECTED_IDENTITY']==prepared['MODEL_BUDGET_EXPECTED_IDENTITY'];env.update(prepared)
        acl=subprocess.run(['powershell.exe','-NoProfile','-NonInteractive','-File',str(ROOT/'scripts/private-budget-directory.ps1'),'-Directory',str(OUT)],capture_output=True,timeout=15);assert acl.returncode==0
        assert all('\r' not in v and '\n' not in v for v in env.values());envfile.write_text('\n'.join(k+'='+v for k,v in env.items())+'\n',encoding='utf8')
        mounts=[]
        for m in original['Mounts']:
            if m['Destination'] not in ('/ledger','/run/model-budget','/run/local/fixture.py','/run/generation/profile.json'):continue
            mounts+=['--mount','type='+m['Type']+',source='+(m.get('Name') if m['Type']=='volume' else m['Source'])+',target='+m['Destination']+(',readonly' if not m['RW'] else '')]
        network='campus-wiring-2be121a1d299_semantic_egress';assert network in original['NetworkSettings']['Networks']
        docker('create','--name',name,'--label','campus.rag.development='+name,'--network',network,'--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--memory-swap','128m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=16m','--env-file',str(envfile),*mounts,'--entrypoint','python',original['Image'],'-I','-B','/run/local/fixture.py','--personal-workspace');created=True;docker('start',name)
        for _ in range(20):
            health=subprocess.run(['docker','exec',name,'python','-I','-B','/app/gateway_main.py','--probe'],capture_output=True,timeout=3)
            if health.returncode==0:break
            time.sleep(.2)
        assert health.returncode==0
        probe=(ROOT/'model-service/development_probe.py').read_text(encoding='utf8');price=probe[probe.index('def public_metadata():'):probe.index('\ndef run(request):')]
        report['price']=execute(name,"import sys;sys.path.insert(0,'/app')\nimport hashlib,json,threading,time\nfrom decimal import Decimal\nimport embeddings as e\nfrom google_embeddings import GoogleDocumentConnection,resolve as trusted_resolve\n"+price+"\nprint(json.dumps(public_metadata()))")
        for row in plan:row['attempt_id']=uuid.uuid4().hex
        manifest=dict(dataset_file_sha256=hashlib.sha256(DATA.read_bytes()).hexdigest(),batches=plan,cap_units=CAP,source_hashes={p:hashlib.sha256((ROOT/p).read_bytes()).hexdigest() for p in ('scripts/rag_development_live.py','backend/internal/semantic/experiment.go','backend/cmd/raglab/main.go')},price=report['price'])
        with (OUT/'once.json').open('x',encoding='utf8') as f:json.dump(manifest,f,ensure_ascii=False,indent=2);f.flush();os.fsync(f.fileno())
        time.sleep(8)  # Free connection preparation, not a longer model deadline.
        errors=0
        for i,batch in enumerate(plan):
            request=dict(attempt_id=batch['attempt_id'],profile_id='c9f0e7a6e1f13670d7e123b49401ab39d167c12eda75b91c986b7e16e494066c',purpose=batch['purpose'],inputs=batch['inputs'])
            code="""import os,json,http.client,time
request=REQUEST
c=http.client.HTTPConnection('127.0.0.1',8093,timeout=12);start=time.monotonic()
try:
 c.request('POST','/internal/embeddings',json.dumps(request,ensure_ascii=False).encode(),{'Authorization':'Bearer '+os.environ['MODEL_GATEWAY_TOKEN'],'Content-Type':'application/json'})
 r=c.getresponse();raw=r.read(1048577);assert len(raw)<=1048576
 print(json.dumps({'status':r.status,'duration_ms':round((time.monotonic()-start)*1000,3),'body':json.loads(raw)}))
finally:c.close()
""".replace('request=REQUEST','request='+repr(request))
            # A transport ambiguity stops the batch; never re-send its attempt.
            response=execute(name,code);body=response.pop('body')
            response.update(attempt_id=batch['attempt_id'],kind=batch['kind'],ids=batch['ids'],usage=body.get('usage'),reason=body.get('reason'),attempt_state=body.get('attempt_state','settled' if response['status']==200 else 'unknown'))
            report['responses'].append(response)
            (OUT/'progress.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
            print('Development '+str(i+1)+'/'+str(len(plan))+' '+batch['kind']+' HTTP'+str(response['status']),flush=True)
            if response['status']!=200:
                errors+=1
                if batch['kind']=='source' or errors>=3:report['stopped_early']='source failure or three query failures; remaining calls not sent';break
                continue
            assert len(body['vectors'])==len(batch['ids']) and body['attempt_id']==batch['attempt_id']
            for key,v in zip(batch['ids'],body['vectors']):
                raw=base64.b64decode(v['f32le_base64'],validate=True);assert len(raw)==16384 and hashlib.sha256(raw).hexdigest()==v['sha256']
                target=result['sources'][batch['variant']] if batch['kind']=='source' else result['queries']
                target[key]={k:v[k] for k in ('f32le_base64','sha256')}
            (OUT/'vectors.json').write_text(json.dumps(result,ensure_ascii=False)+'\n',encoding='utf8')
        report['complete']=len(result['queries'])==40 and all(len(v)==32 for v in result['sources'].values())
    except Exception as error:report['error_type']=type(error).__name__;report['complete']=False
    finally:
        if created:
            try:
                docker('stop','--time','15',name,timeout=20)
                logs=[json.loads(x) for x in docker('logs',name).splitlines() if x.startswith(b'{')]
                report['timings']=[{k:r[k] for k in ('status','duration_ms','purpose','model_timings','attempt_state') if k in r} for r in logs if r.get('operation')=='embeddings']
                owner=docker('inspect','--format','{{index .Config.Labels "campus.rag.development"}}',name).decode().strip();assert owner==name
                docker('rm',name);report['cleanup']=True
            except Exception as error:report['cleanup_error_type']=type(error).__name__
        else:report['cleanup']=True
        if envfile.exists():envfile.unlink()
        report['after']=budget(source);report['exit_code']=0 if report.get('complete') and report['cleanup'] else 1
        (OUT/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
        print(json.dumps({k:report[k] for k in ('exit_code','complete','cleanup','before','after') if k in report}))
    return report['exit_code']


if __name__=='__main__':sys.exit(main())
