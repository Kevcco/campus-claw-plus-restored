"""AR-01/03: compare a new prompt against recorded successful development inputs.

No retrieval replay, no formal RAG questions, no retry of unknown requests.
"""
import hashlib,json,os,sys,uuid
from pathlib import Path
from ai_reliability_live import guard
from rag_query_diagnostic import budget,execute

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output/ai-reliability-20261202/continuation-v1/answer-development-v1'
GATEWAY='campus-visual-1d666a2a02-model-gateway-1'

def workspace(role='student',sources=None):
    return dict(role=role,personal_prompt='简洁、准确地解释。',skills=[],grade='',progress='',weak_topics='',history=[],files=[],class_excerpts=sources or [],tool_observation='',learned_topics=[])

def plan():
    old=json.loads((ROOT/'output/ai-reliability-20261202/development-v5/report.json').read_bytes())
    data=json.loads((ROOT/'document-parser/testdata/ai-reliability-v1/development.json').read_bytes())
    questions={q['id']:q for q in data['questions']};cases=[]
    for q,a in zip(old['queries'],old['answers']):
        assert q['id']==a['id']
        if q['hybrid']['status']!=200:continue # Do not resend the prior timed-out query.
        assert a['status']==200 and any(f['kind']=='done' for f in a['frames'])
        sources=['[资料'+str(i+1)+'] '+h.get('title','资料')+'：'+h['quote'] for i,h in enumerate(q['hybrid']['body']['items'])]
        cases.append(dict(id=q['id'],purpose='personal-tutor',question=questions[q['id']]['query'],sources=[json.dumps(workspace(sources=sources),ensure_ascii=False)],comparison='new prompt; reuse recorded successful retrieval; no new embedding'))
    assert len(cases)==19
    prior=json.loads((ROOT/'backend/internal/teachingskills/testdata/formal-v2.json').read_bytes())
    for q in prior:
        if q['id'] in ('guide-02','guide-03'):
            cases.append(dict(id='old-failure-'+q['id'],purpose='guided-solving',question=q['question'],sources=[],expect_kind=q['kind'],required_concepts=q['required_concepts'],comparison='two explicitly retained old failure types; development only'))
    cases.extend([
        dict(id='guide-distribution',purpose='guided-solving',question='解2(x+3)=14时，我先写成2x+3=14。请指出首次错误，告诉我下一步怎么改，不给最终答案。',sources=[],expect_kind='hint',required_concepts=[['分配','乘','2×3','2*3']],forbidden=['x=4','x = 4']),
        dict(id='guide-triangle-condition',purpose='guided-solving',question='三角形的一条底边是9厘米，想求面积，但没有给其他尺寸。还需要什么？',sources=[],expect_kind='clarification',required_concepts=[['高']]),
        dict(id='teacher-class-context',purpose='personal-tutor',question='我的学生普遍把分式约分后的式子用于原来分母为零的取值。请给一个课堂提问，引导他们检查原式条件。',sources=[json.dumps(workspace('teacher'),ensure_ascii=False)])
    ])
    return old,cases

def main():
    assert sys.argv[1:]==['--run-once'];OUT.mkdir(exist_ok=False)
    old,cases=plan();before=budget(GATEWAY)
    profile=execute(GATEWAY,"import json,sys;sys.path.insert(0,'/app')\nfrom generation import Profile\nfrom pathlib import Path\np=Profile.load(Path('/run/generation/profile.json').read_bytes());print(json.dumps({'maximum':p.ceiling(p.max_input,p.max_output),'model':p.model}))")
    assert hashlib.sha256((ROOT/'model-service/generation.py').read_bytes()).hexdigest()!=json.loads((ROOT/'output/ai-reliability-20261202/development-v5/once.json').read_bytes())['generation_sha256'],'A replay without a changed candidate is prohibited'
    report=dict(success=False,scope='Development comparison only; implementation author reviews, not blind evaluation',budget_before=before,development_budget_baseline=old['before'],development_cap_units=500000,maximum_calls=len(cases),retrieval_calls=0,old_timed_out_query_not_resent=True,profile=profile,source_sha256={p:hashlib.sha256((ROOT/p).read_bytes()).hexdigest() for p in ('model-service/generation.py','scripts/ai_answer_development.py')},cells=[])
    def save():(OUT/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
    with (OUT/'plan.json').open('x',encoding='utf8') as f:json.dump(cases,f,ensure_ascii=False,indent=2);f.flush();os.fsync(f.fileno())
    save()
    try:
        for case in cases:
            guard(old['before'],budget(GATEWAY),profile['maximum'],500000)
            attempt=uuid.uuid4().hex;cell=dict(id=case['id'],attempt=attempt);report['cells'].append(cell)
            with (OUT/(case['id']+'.once')).open('x') as f:f.write(attempt);f.flush();os.fsync(f.fileno())
            save();request={k:case[k] for k in ('purpose','question','sources')};request['attempt_id']=attempt
            code="""import os,json,http.client,time
request=REQUEST
c=http.client.HTTPConnection('127.0.0.1',8093,timeout=65);start=time.monotonic()
try:
 c.request('POST','/internal/generations',json.dumps(request,ensure_ascii=False).encode(),{'Authorization':'Bearer '+os.environ['MODEL_GATEWAY_TOKEN'],'Content-Type':'application/json'})
 r=c.getresponse();raw=r.read(524289);assert len(raw)<=524288
 print(json.dumps(dict(status=r.status,duration_ms=round((time.monotonic()-start)*1000,3),frames=[json.loads(x) for x in raw.splitlines()] if r.status==200 else [])))
finally:c.close()
""".replace('request=REQUEST','request='+repr(request))
            result=execute(GATEWAY,code,timeout=70);cell.update(result)
            cell['answer']=''.join(f.get('text','') for f in result['frames'] if f['kind']=='token')
            cell['completed']=result['status']==200 and any(f['kind']=='done' for f in result['frames'])
            if cell['completed'] and case['purpose']=='guided-solving':
                reply=json.loads(cell['answer']);text=reply.get('text','')
                cell['automatic_check']=dict(kind_matches=reply.get('kind')==case['expect_kind'],concepts=all(any(word in text for word in alternatives) for alternatives in case['required_concepts']),no_forbidden=not any(word in text for word in case.get('forbidden',[])))
            cell['budget_after']=budget(GATEWAY);save();print(case['id']+': '+str(cell['completed']),flush=True)
            assert cell['completed'],'Incomplete request retained; do not retry it'
        report['success']=True
    finally:report['budget_after']=budget(GATEWAY);save()

if __name__=='__main__':main()
