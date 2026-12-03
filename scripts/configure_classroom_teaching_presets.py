"""Apply the explicitly selected presets to current classroom accounts; no model calls."""
import copy
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright
from local_classroom_rehearsal import ROOT, firefox_executable

PROFILE = '/api/v1/learning-workspace/profile'
TOOLS = [('核对算式', 'check-arithmetic-step'),
         ('长度单位换算', 'http://mcp-addon-units:8090/mcp#convert_length')]


def run():
    assert sys.argv[1:] == ['--apply-selected'], 'Explicit --apply-selected required'
    site = json.loads((ROOT/'output/classroom-local/site.json').read_bytes())
    origin = site['origin']
    assert urlparse(origin).hostname == 'localhost' and urlparse(origin).scheme == 'https'
    ready = json.loads(Path(site['ready']).read_bytes())
    accounts = json.loads((Path(ready['private_directory'])/'accounts.json').read_bytes())
    candidates = json.loads((ROOT/'docs/assistant-candidates/teaching-skills.json').read_bytes())['skills']
    output = ROOT/'output/classroom-local/teaching-presets'
    output.mkdir(exist_ok=True)
    evidence = {'paid_model_calls': 0, 'roles': {}}
    with tempfile.TemporaryDirectory(dir=ROOT/'output', prefix='teaching-presets-') as tmp, sync_playwright() as pw:
        binary = firefox_executable(pw)
        contexts = []
        actors = {}
        try:
            for role in ('student', 'teacher', 'visitor'):
                folder = Path(tmp)/'output/local-system'/role
                subprocess.run([sys.executable, str(ROOT/'scripts/local-system-trust.py'), str(binary.parent),
                    str(folder), str(ROOT/'output/classroom-local/localhost.pem')], cwd=tmp, capture_output=True, check=True)
                context = pw.firefox.launch_persistent_context(str(folder), executable_path=str(binary),
                    headless=True, viewport={'width':1500,'height':950}, firefox_user_prefs={'network.proxy.type':0})
                contexts.append(context)
                page = context.pages[0]
                page.goto(origin+'/login')
                page.get_by_label('用户名').fill(accounts[role]['username'])
                page.locator('#password').fill(accounts[role]['password'])
                with page.expect_response(lambda r: r.request.method=='POST' and r.url.endswith('/auth/login')) as login:
                    page.get_by_role('button', name='登录', exact=True).click()
                response = login.value
                assert response.status == 200, 'Login failed'
                token = response.json()['access_token']
                expect(page.locator('.desk-rail')).to_be_visible()
                actors[role] = (page, token)

            def api(role, method, path=PROFILE, body=None):
                page, token = actors[role]
                result = page.evaluate('''async ({token,method,path,body}) => {
                    const r=await fetch(path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
                      ...(body===null?{}:{body:JSON.stringify(body)})});
                    return {status:r.status,data:await r.json()};
                }''', {'token':token,'method':method,'path':path,'body':body})
                assert result['status'] == 200, 'Preset API failed with HTTP '+str(result['status'])
                return result['data']

            before = {role:api(role,'GET') for role in actors}
            expected = {}
            for role in ('student','teacher'):
                catalog = api(role,'POST','/api/v1/learning-workspace/services/discover',
                              {'value':'http://mcp-addon-units:8090/mcp'})
                assert any(t['name']=='convert_length' for t in catalog), 'Length tool not available'
                selected = [candidates[i] for i in ([0,1,2,5] if role=='teacher' else [0,1,2])]
                target = copy.deepcopy(before[role])
                for group in ('skills','tools'):
                    for item in target[group]: item['enabled'] = False
                for skill in selected:
                    same = [s for s in target['skills'] if s['name']==skill['name']]
                    if same:
                        assert same[0]['value']==skill['instructions'], 'Existing skill differs; retain edits'
                        same[0]['enabled'] = True
                    else:
                        target['skills'].append({'name':skill['name'],'value':skill['instructions'],'enabled':True})
                for name,value in TOOLS:
                    same = [t for t in target['tools'] if t['value']==value]
                    if same: same[0]['enabled'] = True
                    else: target['tools'].append({'name':name,'value':value,'enabled':True})
                assert len(target['skills'])<=16 and len(target['tools'])<=16
                if target != before[role]: target = api(role,'PUT',body=target)
                expected[role] = target
                assert api(role,'GET') == target, 'Saved profile differs'
                other = 'teacher' if role=='student' else 'student'
                assert api(other,'GET') == expected.get(other,before[other]), 'Other role changed'
                for field in ('prompt','grade','progress','topics'):
                    assert target[field] == before[role][field], 'Personal field changed'
                page = actors[role][0]
                page.goto(origin+'/app/assistant/settings')
                page.get_by_role('button', name='技能与工具', exact=False).click()
                for skill in selected:
                    expect(page.locator('.equipment-choice').filter(has_text=skill['name']).get_by_role('checkbox')).to_be_checked()
                expect(page.locator('.assistant-equipment input:checked')).to_have_count(len(selected)+2)
                page.reload()
                page.get_by_role('button', name='技能与工具', exact=False).click()
                expect(page.locator('.assistant-equipment input:checked')).to_have_count(len(selected)+2)
                page.screenshot(path=output/(role+'-settings.png'),full_page=True)
                evidence['roles'][role] = {'skills':[s['name'] for s in selected], 'tools':['M1','M2'],
                    'persisted':True,'browser_checked':True,'personal_fields_preserved':True}
            assert api('visitor','GET') == before['visitor'], 'Unselected account changed'
            evidence['unselected_account_unchanged'] = True
            (output/'result.json').write_text(json.dumps(evidence,ensure_ascii=False,indent=2),encoding='utf-8')
            print('Student: S1/S2/S3 + M1/M2; teacher: S1/S2/S3/S6 + M1/M2. Saved and browser-verified; no model calls.')
        finally:
            for context in reversed(contexts): context.close()


if __name__ == '__main__':
    run()
