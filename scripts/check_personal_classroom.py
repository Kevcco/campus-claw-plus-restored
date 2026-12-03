"""Exercise the reviewed workspace on a new, disposable classroom only."""
import datetime
import json
from pathlib import Path
import sys
import uuid
from urllib.parse import urlparse

from local_classroom_rehearsal import ROOT
from semantic_formal_protocol import FormalHTTP


def environment(run):
    path = ROOT / 'output/local-delivery-drill' / run
    assert json.loads((path / 'config.json').read_bytes())['personal_workspace']
    details = json.loads((path / 'rehearsal-ready.json').read_bytes())
    folder = Path(details['private_directory'])
    accounts = json.loads((folder / 'accounts.json').read_bytes())
    http = FormalHTTP(urlparse(details['origin']).port, folder.parent / 'ca.pem', {}, [])
    return details, folder, http, accounts


def exercise(run):
    _, _, http, accounts = environment(run)
    teacher, student, visitor = [http.actor().login(accounts[key]) for key in ('teacher', 'student', 'visitor')]
    def api(actor, method, path, data=None, want=200, **kw):
        return actor.call(method, '/api/v1/' + path, data, want=want, record_body=False, **kw)['body']
    overview = 'workspace/overview'
    pref = 'learning-workspace/'
    def notes(actor):
        return api(actor, 'GET', pref + 'notes')
    for actor in (teacher, student, visitor):
        totals = api(actor, 'GET', overview)
        assert totals['class_name'] and totals['materials'] >= 0
        assert totals['students'] > 0 if actor == teacher else totals['students'] == 0
        assert isinstance(notes(actor), list)
    api(http.actor(), 'GET', overview, want=401)
    service = {'value':'http://mcp-addon-units:8090/mcp'}
    for actor in (teacher, student):
        catalog = api(actor, 'POST', pref + 'services/discover', service)
        assert [t['name'] for t in catalog] == ['convert_length']
    api(visitor, 'POST', pref + 'services/discover', service, 403)
    title = '长度与比例 · ' + uuid.uuid4().hex[:4]
    before = [api(a, 'GET', overview) for a in (teacher, student, visitor)]
    deadline = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=3)
    assignment = api(teacher,'POST','assignments',{'title':title,'description':'写清长度和面积换算的单位。','deadline':deadline.isoformat(timespec='milliseconds').replace('+00:00','Z')},201)
    path = 'assignments/' + assignment['id']
    topic = '面积单位换算'
    api(teacher,'POST',path+'/rubric',{'assignment_version':1,'criteria':[{'criterion_id':'1','max_score':10000,'description':topic}]},201)
    submission = api(student,'POST',path+'/submissions',{'assignment_version':1,'answer':'1 平方米等于 100 平方厘米。'},202,key='classroom-ui-'+uuid.uuid4().hex)
    grade = 'submissions/' + submission['submission_id'] + '/grade'
    draft = api(teacher,'GET',grade)
    version = draft['version']
    saved = api(teacher,'PUT',grade,{'expected_version':version,'items':[{'criterion_id':'1','score':4000}],'reason':'请复习边长与面积的换算关系。'})
    assert not any(n['source'].endswith(title) for n in notes(student))
    api(teacher,'POST',grade+'/publish',{'expected_version':version+1})
    assert any(n['topic']==topic and n['source'].endswith(title) for n in notes(student))
    assert all(not any(n['source'].endswith(title) for n in notes(a)) for a in (teacher,visitor))
    after = [api(a, 'GET', overview) for a in (teacher,student,visitor)]
    for old,new in zip(before[:2],after[:2]):
        assert new['submissions']==old['submissions']+1 and new['assignments']==old['assignments']+1
        assert new['activities'][0]['id']==assignment['id'] and new['activities'][0]['submissions']==1
    assert before[2]==after[2]
    print('HTTPS verified: teacher/student/visitor scope, independent MCP discovery, live dashboard deltas, published feedback memory and unpublished feedback isolation.')


if __name__ == '__main__':
    exercise(sys.argv[1])
