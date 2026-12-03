"""One marked real grading call, then real teacher publish/student read; scoped cleanup."""
import base64
from datetime import datetime,timedelta,timezone
import hashlib
import json
from pathlib import Path
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.request
import urllib.error
import uuid
from playwright.sync_api import expect,sync_playwright
from local_classroom_rehearsal import ROOT,firefox_executable

site=json.loads((ROOT/'output/classroom-local/site.json').read_bytes())
ready=json.loads(Path(site['ready']).read_bytes())
users=json.loads((Path(ready['private_directory'])/'accounts.json').read_bytes())
out=ROOT/'output/classroom-local/assignment-chain';out.mkdir(exist_ok=True)
assert len(sys.argv)==2 and sys.argv[1] in ('v2','v3'), 'An explicit new verification marker is required'
run_id=sys.argv[1]
with (out/('real-grading-'+run_id+'.once')).open('x') as f:f.write('One explicit model-backed grading submission; never replay this marker.\n')
tls=ssl.create_default_context(cafile=str(ROOT/'output/classroom-local/localhost.pem'))
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPSHandler(context=tls))
def api(path,role,body=None,method=None,key=None):
    headers={'Content-Type':'application/json','Origin':site['origin']}
    if role in tokens:headers['Authorization']='Bearer '+tokens[role]
    if key:headers['Idempotency-Key']=key
    req=urllib.request.Request(site['origin']+path,data=json.dumps(body,ensure_ascii=False).encode() if body is not None else None,method=method,headers=headers)
    try:
        with opener.open(req,timeout=55) as r:return r.status,json.load(r)
    except urllib.error.HTTPError as e:return e.code,{}
def budget():
    code="import sqlite3,json;d=sqlite3.connect('file:/ledger/shared.sqlite?mode=ro',uri=True);print(json.dumps(d.execute('select limit_units,charged,held,breached from budget').fetchone()))"
    r=subprocess.run(['docker','exec','campus-wiring-2be121a1d299-model-gateway-1','python','-c',code],capture_output=True,timeout=10)
    assert r.returncode==0
    return json.loads(r.stdout)
def sql(query):
    command='set -eu; f=$(mktemp /run/mysql-tls/chain-client.XXXXXX); trap \'rm -f "$f"\' EXIT; chmod 600 "$f"; cat /input/backup-client.cnf > "$f"; mysql --defaults-extra-file="$f" --batch --skip-column-names idf_test_0'
    r=subprocess.run(['docker','exec','-i','campus-wiring-2be121a1d299-mysql-1','sh','-c',command],input=query.encode(),capture_output=True,timeout=20)
    assert r.returncode==0,'Scoped verification SQL failed'
    return r.stdout.decode().strip()
tokens={};principals={};aid=None
evidence={'success':False,'model_submission_attempts':0,'budget_before':budget()}
assert evidence['budget_before'][0]-sum(evidence['budget_before'][1:3])>100000 and not evidence['budget_before'][3]
title='local-chain-check-'+uuid.uuid4().hex[:12]
try:
    for role in ['student','teacher']:
        code,value=api('/api/v1/auth/login',role,{k:users[role][k] for k in ['username','password']})
        assert code==200;tokens[role]=value['access_token'];principals[role]=value['principal']
    # Snapshot existing user submissions/publications as digests, never publish their content.
    original=sql("SELECT SHA2(COALESCE(GROUP_CONCAT(CONCAT(id,':',SHA2(answer,256)) ORDER BY id),''),256) FROM submissions; SELECT SHA2(COALESCE(GROUP_CONCAT(CONCAT(submission_id,':',version,':',SHA2(publication,256)) ORDER BY submission_id,version),''),256) FROM submission_publications;")
    deadline=(datetime.now(timezone.utc)+timedelta(hours=1)).isoformat(timespec='milliseconds').replace('+00:00','Z')
    code,a=api('/api/v1/assignments','teacher',{'title':title,'description':'把 376 厘米换算成米，并说明换算过程。','deadline':deadline});assert code==201
    aid=a['id'];assert aid.isdigit()
    criteria=[{'criterion_id':'1','max_score':10000,'description':'正确换算为 3.76 米，并说明除以 100 的过程。'}]
    code,_=api('/api/v1/assignments/'+aid+'/rubric','teacher',{'assignment_version':1,'criteria':criteria});assert code==201
    photo=(ROOT/'output/classroom-local/assignment-diagnostic/image-2.jpg').read_bytes()
    files=[]
    fixtures=[('handwriting.jpg',photo,True),('steps.txt','376 厘米 ÷ 100 = 3.76 米。'.encode(),True)]
    if run_id=='v3':
        from PIL import Image
        from io import BytesIO
        blank=BytesIO();Image.new('RGB',(160,100),'white').save(blank,format='PNG')
        fixtures.append(('unreadable.png',blank.getvalue(),False))
    for name,raw,readable in fixtures:
        code,f=api('/api/v1/assignments/'+aid+'/files','student',{'name':name,'data':base64.b64encode(raw).decode(),'assignment_version':1})
        assert code==200 and bool(f['text'].strip())==readable and f['sha256']==hashlib.sha256(raw).hexdigest()
        files.append(f);print(name+' recognized: '+str(len(f['text']))+' chars',flush=True)
    evidence['recognized_files']=[{'type':f['media_type'],'characters':len(f['text'])} for f in files]
    evidence['model_submission_attempts']=1
    code,accepted=api('/api/v1/assignments/'+aid+'/file-submissions','student',{'answer':'','assignment_version':1,'file_ids':[f['id'] for f in files]},key='chain-live-'+uuid.uuid4().hex)
    assert code==202
    sid,tid=accepted['submission_id'],accepted['task_id'];assert sid.isdigit() and tid.isdigit()
    start=time.monotonic()
    while time.monotonic()-start<65:
        code,task=api('/api/v1/tasks/'+tid,'student');assert code==200
        if task['status'] in ['succeeded','failed','cancelled']:break
        time.sleep(.5)
    evidence['task_status']=task['status'];evidence['duration_ms']=round((time.monotonic()-start)*1000)
    assert task['status']=='succeeded','Real grading failed; no automatic replay'
    code,grade=api('/api/v1/submissions/'+sid+'/grade','teacher');assert code==200 and grade.get('suggestion') and not grade.get('published')
    evidence['suggested_score']=grade['suggestion']['total_score'];evidence['max_score']=grade['suggestion']['max_total']
    assert api('/api/v1/submissions/'+sid+'/grade','student')[0]==404
    print('Real model grading suggestion persisted; unpublished result hidden from student',flush=True)
    with tempfile.TemporaryDirectory(dir=ROOT/'output',prefix='chain-browser-') as tmp,sync_playwright() as pw:
        binary=firefox_executable(pw);contexts=[];pages={}
        try:
            for role in ['student','teacher']:
                profile=Path(tmp)/'output/local-system'/role
                subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile),str(ROOT/'output/classroom-local/localhost.pem')],cwd=tmp,capture_output=True,check=True)
                browser=pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,viewport={'width':1500,'height':950},firefox_user_prefs={'network.proxy.type':0});contexts.append(browser)
                page=browser.pages[0];pages[role]=page;page.goto(site['origin']+'/login')
                page.get_by_label('用户名').fill(users[role]['username']);page.locator('#password').fill(users[role]['password']);page.get_by_role('button',name='登录',exact=True).click();expect(page.locator('.desk-rail')).to_be_visible()
                page.goto(site['origin']+'/app/submissions/'+sid)
            student,teacher=pages['student'],pages['teacher']
            expect(student.get_by_text('教师还没有发布本次提交的反馈。')).to_be_visible()
            teacher.get_by_role('button',name='填入建议分数',exact=True).click()
            teacher.get_by_label('复核理由').fill('本机联验：换算结果与过程已核对。')
            teacher.get_by_role('button',name='发布给学生',exact=True).click()
            expect(teacher.get_by_text('成绩与反馈已发布。',exact=True)).to_be_visible()
            expect(student.get_by_text('本机联验：换算结果与过程已核对。',exact=True)).to_be_visible(timeout=15000)
            screenshots=out/run_id;screenshots.mkdir(exist_ok=True)
            student.screenshot(path=screenshots/'student-published.png',full_page=True);teacher.screenshot(path=screenshots/'teacher-published.png',full_page=True)
            student.reload();expect(student.get_by_text('本机联验：换算结果与过程已核对。',exact=True)).to_be_visible()
            evidence['teacher_publish_student_auto_refresh_and_reload']=True
        finally:
            for c in reversed(contexts):c.close()
    code,published=api('/api/v1/submissions/'+sid+'/grade','student');assert code==200
    evidence['published_score']=published['published']['review']['total_score'];evidence['success']=True
finally:
    if aid:
        owner=principals['teacher']['user_id'];assert owner.isdigit()
        guard=f"SET @aid=(SELECT id FROM assignments WHERE id={aid} AND teacher_id={owner} AND title=CONVERT(0x{title.encode().hex()} USING utf8mb4) FOR UPDATE);"
        sub='SELECT id FROM submissions WHERE assignment_id=@aid'
        statements=["START TRANSACTION",guard,
          f'DELETE FROM correction_receipts WHERE submission_id IN ({sub})',f'DELETE FROM publication_corrections WHERE submission_id IN ({sub})',
          f'DELETE FROM submission_publications WHERE submission_id IN ({sub})',f'DELETE FROM submission_reviews WHERE submission_id IN ({sub})',
          'DELETE FROM assignment_files WHERE assignment_id=@aid','DELETE FROM assignment_grading_jobs WHERE assignment_id=@aid',
          f'DELETE FROM task_outbox WHERE task_id IN (SELECT id FROM tasks WHERE submission_id IN ({sub}))',
          'DELETE FROM submission_idempotency WHERE assignment_id=@aid',f'DELETE FROM tasks WHERE submission_id IN ({sub})',
          'DELETE FROM submissions WHERE assignment_id=@aid','DELETE FROM assignment_rubrics WHERE assignment_id=@aid','DELETE FROM assignments WHERE id=@aid','COMMIT']
        sql(';\n'.join(statements)+';');assert sql(f'SELECT COUNT(*) FROM assignments WHERE id={aid}')=='0'
        evidence['own_test_resources_removed']=True
        after=sql("SELECT SHA2(COALESCE(GROUP_CONCAT(CONCAT(id,':',SHA2(answer,256)) ORDER BY id),''),256) FROM submissions; SELECT SHA2(COALESCE(GROUP_CONCAT(CONCAT(submission_id,':',version,':',SHA2(publication,256)) ORDER BY submission_id,version),''),256) FROM submission_publications;")
        assert after==original,'Existing user records changed during test';evidence['existing_answers_and_publications_preserved']=True
    evidence['budget_after']=budget()
    (out/('result-'+run_id+'.json')).write_text(json.dumps(evidence,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(evidence,ensure_ascii=False),flush=True)
