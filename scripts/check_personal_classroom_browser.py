"""Browser walkthrough for a disposable classroom. Only --live will send one new chat."""
import json
from pathlib import Path
import subprocess
import sys

from playwright.sync_api import expect, sync_playwright
from check_personal_classroom import environment
from local_classroom_rehearsal import ROOT, FIREFOX_PREFS, firefox_executable

SERVICE = 'http://mcp-addon-units:8090/mcp#convert_length'
QUESTION = '我总是弄混厘米和米，能帮我算一下 376 厘米是多少米吗？请说明换算依据。'


def check(run, mode):
    assert mode in ('--live','--read-back','--offline')
    live = mode == '--live'
    details, folder, http, users = environment(run)
    origin = details['origin']
    out = ROOT / 'output/local-delivery-drill' / run / 'screens'
    out.mkdir(exist_ok=True)
    def actor(role):
        return http.actor().login(users[role])
    def get(user, path):
        return user.call('GET', '/api/v1/learning-workspace/' + path, want=200, record_body=False)['body']
    with sync_playwright() as pw:
        for role in ('teacher','student'):
            user = actor(role)
            with pw.firefox.launch_persistent_context(str(folder/'output/local-system'/role),
                    executable_path=str(firefox_executable(pw)), headless=True, firefox_user_prefs=FIREFOX_PREFS,
                    viewport={'width':1400,'height':900}) as browser:
                page=browser.pages[0]
                page.goto(origin+'/login')
                login=page.get_by_role('button', name='登录',exact=True)
                expect(login.or_(page.locator('.desk-rail'))).to_be_visible()
                if login.is_visible():
                    expect(login).to_be_visible()
                    page.screenshot(path=out/(role+'-login.png'))
                    page.get_by_label('用户名').fill(users[role]['username'])
                    page.locator('#password').fill(users[role]['password'])
                    login.click()
                    expect(page.locator('.desk-rail')).to_be_visible()
                for route in ('','/materials','/assignments','/account','/skills','/assistant','/tools'):
                    page.goto(origin+'/app'+route)
                    expect(page.locator('.desk-rail')).to_be_visible()
                    if not route:
                        expect(page.locator('.desk-stats strong')).to_have_count(4)
                        expected=user.call('GET','/api/v1/workspace/overview',want=200)['body']
                        assert page.locator('.desk-stats strong').all_text_contents()==[str(expected[k]) for k in
                            (('students' if role=='teacher' else 'outstanding'),'materials','assignments','submissions')]
                    if route in ('/skills','/tools'):
                        expect(page.get_by_role('button',name='保存更改')).to_be_visible()
                    page.screenshot(path=out/(role+'-'+(route[1:] or 'desk')+'.png'))
                page.goto(origin+'/app')
                page.set_viewport_size({'width':390,'height':844})
                expect(page.locator('.desk-stats strong')).to_have_count(4)
                assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
                page.screenshot(path=out/(role+'-mobile.png'),full_page=True)
                page.set_viewport_size({'width':1400,'height':900})
                page.get_by_role('link',name='打开最近作业').click()
                expect(page.locator('.desk-rail')).to_be_visible()
                expect(page).to_have_url(origin+'/app/assignments/'+expected['activities'][0]['id'])
                page.goto(details['material'])
                expect(page.locator('.desk-rail')).to_be_visible()
                page.goto(origin+'/app/tools')
                page.get_by_role('button',name='发现工具').click()
                expect(page.get_by_text('convert_length',exact=True)).to_be_visible()
                has_service=any(t['value']==SERVICE for t in get(user,'profile')['tools'])
                if role=='teacher':
                    assert not has_service
                    continue
                if not has_service:
                    page.get_by_role('button',name='添加此能力').click()
                    page.get_by_role('button',name='保存更改').click()
                    expect(page.get_by_text('已保存，下次发送消息时生效。')).to_be_visible()
                assert any(t['value']==SERVICE and t['enabled'] for t in get(user,'profile')['tools'])
                page.screenshot(path=out/'student-service.png')
                page.goto(origin+'/app/assistant')
                page.locator('summary').filter(has_text='助手设置和学习记忆').click()
                expect(page.get_by_text('面积单位换算',exact=True).first).to_be_visible()
                page.screenshot(path=out/'student-notes.png',full_page=True)
                if live:
                    marker=ROOT/'output/assistant-test/adaptive-classroom-agent-live-v1.claim.json'
                    page.locator('#assistant-question').fill(QUESTION)
                    with marker.open('x',encoding='utf-8') as f:
                        json.dump({'run':run,'turns':1,'maximum_provider_calls':2},f)
                    page.get_by_role('button',name='发送问题',exact=True).click()
                    expect(page.get_by_text('已完成',exact=True).last).to_be_visible(timeout=65000)
                if mode == '--read-back':
                    page.locator('.history-list').get_by_role('button',name=QUESTION).click()
                    expect(page.get_by_text('已完成',exact=True)).to_be_visible()
                if mode != '--offline':
                    reply=page.locator('.learning-turns .learning-original').last.inner_text()
                    assert '3.76' in reply
                    rows=get(user,'notes')
                    assert any(n['source'].startswith('对话') and n['evidence'] in QUESTION for n in rows)
                    container=folder.parent.name+'-units'
                    logs=subprocess.run(['docker','logs',container],capture_output=True,check=True).stdout.decode()
                    assert logs.count('classroom_mcp_call convert_length')==1
                    assert not any(n['source'].startswith('对话') for n in get(actor('teacher'),'notes'))
                    page.screenshot(path=out/'student-answer.png',full_page=True)
                    page.get_by_role('button',name='新对话',exact=True).click()
                    settings=page.locator('details').filter(has=page.locator('summary').filter(has_text='助手设置和学习记忆'))
                    if settings.get_attribute('open') is not None:
                        settings.locator('summary').click()
                    settings.locator('summary').click()
                    expect(page.get_by_text(next(n['topic'] for n in rows if n['source'].startswith('对话')),exact=True).first).to_be_visible()
    print('Role-specific pages, dashboard counts, student MCP preferences and published feedback verified.' +
          (' Natural chat, actual tool invocation, real answer and evidence retained in new chat verified.' if mode!='--offline' else ''))


if __name__=='__main__':
    check(sys.argv[1],sys.argv[2] if len(sys.argv)>2 else '--offline')
