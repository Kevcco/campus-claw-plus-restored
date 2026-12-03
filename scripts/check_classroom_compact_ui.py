"""Exercise the compact classroom pages against the configured localhost deployment."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

from playwright.sync_api import expect, sync_playwright
from local_classroom_rehearsal import ROOT, firefox_executable


def check():
    site = json.loads((ROOT/'output/classroom-local/site.json').read_bytes())
    ready = json.loads(Path(site['ready']).read_bytes())
    users = json.loads((Path(ready['private_directory'])/'accounts.json').read_bytes())
    origin = site['origin']
    screenshots = ROOT/'output/classroom-local/compact-ui'
    screenshots.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT/'output',prefix='compact-ui-') as temporary, sync_playwright() as pw:
        binary = firefox_executable(pw)
        for role in ('teacher','student'):
            profile=Path(temporary)/'output/local-system'/role
            subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),
                            str(profile),str(ROOT/'output/classroom-local/localhost.pem')],
                           cwd=temporary,capture_output=True,check=True)
            with pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,
                    viewport={'width':1600,'height':1000},firefox_user_prefs={'network.proxy.type':0}) as context:
                page=context.pages[0]
                page.goto(origin+'/login')
                page.get_by_label('用户名').fill(users[role]['username'])
                page.locator('#password').fill(users[role]['password'])
                page.get_by_role('button',name='登录',exact=True).click()
                expect(page.locator('.desk-rail')).to_be_visible()
                for route in ('','/assistant','/assistant/settings','/skills','/tools','/materials','/assignments'):
                    page.goto(origin+'/app'+route)
                    expect(page.locator('.desk-rail')).to_be_visible()
                    box=page.locator('.account-content').bounding_box()
                    assert box and box['width'] > 1300
                    assert page.locator('.account-content').evaluate("el => getComputedStyle(el).paddingLeft")=='20px'
                    if route in ('/skills','/tools'):
                        expect(page.locator('.capability-card').first).to_be_visible()
                        tracks=page.locator('.capability-grid').evaluate("el=>getComputedStyle(el).gridTemplateColumns.split(' ').length")
                        assert tracks>=3
                    if route=='/assistant/settings':
                        expect(page.get_by_label('系统提示词')).to_be_visible()
                    if route=='/assistant':
                        expect(page.get_by_role('link',name='助手设置',exact=True)).to_be_visible()
                    page.screenshot(path=screenshots/(role+'-'+(route[1:].replace('/','-') or 'desk')+'.png'))
                page.goto(origin+'/app/skills')
                page.get_by_role('button',name='添加技能',exact=True).click()
                dialog=page.get_by_role('dialog')
                expect(dialog).to_be_visible()
                dialog.get_by_label('名称',exact=True).fill('课堂界面验证')
                dialog.get_by_label('希望助手怎么做').fill('先问我思路，再给一个提示。')
                dialog.get_by_role('button',name='保存更改').click()
                card=page.locator('.capability-card').filter(has=page.get_by_role('heading',name='课堂界面验证',exact=True))
                expect(card).to_be_visible()
                card.get_by_role('button',name='编辑',exact=True).click()
                dialog.get_by_label('希望助手怎么做').fill('先提问，再用例子讲解。')
                dialog.get_by_role('button',name='保存更改').click()
                expect(card).to_contain_text('先提问，再用例子讲解。')
                card.get_by_role('button',name='停用',exact=True).click()
                expect(card).to_contain_text('已停用')
                card.get_by_role('button',name='移除',exact=True).click()
                expect(card).to_have_count(0)
                page.goto(origin+'/app/assistant')
                if role=='student':
                    topic=page.locator('.history-list').get_by_role('button',name='厘米与米的换算',exact=True)
                    expect(topic).to_be_visible()
                    topic.click()
                    expect(page.get_by_text('已完成',exact=True)).to_be_visible()
                    old_hash=page.evaluate('location.hash')
                    page.get_by_role('link',name='助手设置',exact=True).click()
                    expect(page.get_by_label('系统提示词')).to_be_visible()
                    page.reload()
                    expect(page.get_by_label('系统提示词')).to_be_visible()
                    page.get_by_role('link',name='返回对话').click()
                    expect(page.get_by_text('已完成',exact=True)).to_be_visible()
                    assert page.evaluate('location.hash')==old_hash
                    page.screenshot(path=screenshots/'student-chat.png',full_page=True)
                if role=='teacher' and '--live-title' in sys.argv[1:]:
                    page.goto(origin+'/app/assistant')
                    question='请帮我解释一下植物光合作用的主要过程，尤其是光照、水和二氧化碳分别起什么作用。'
                    marker=ROOT/'output/assistant-test/compact-ui-title-v1.claim.json'
                    page.locator('#assistant-question').fill(question)
                    with marker.open('x',encoding='utf8') as claimed:
                        json.dump({'turns':1,'maximum_provider_calls':2},claimed)
                    page.get_by_role('button',name='发送问题',exact=True).click()
                    expect(page.get_by_text('已完成',exact=True).last).to_be_visible(timeout=65000)
                    titles=page.locator('.history-list button').all_text_contents()[1:]
                    assert any('光合' in title and len(title)<=24 and title!=question[:24] for title in titles)
                    page.reload()
                    expect(page.locator('.history-list').get_by_role('button',name=next(t for t in titles if '光合' in t),exact=True)).to_be_visible()
                    print('Real model topic title persisted and reloaded.',flush=True)
                page.set_viewport_size({'width':390,'height':844})
                for route in ('','/assistant','/assistant/settings','/skills','/tools'):
                    page.goto(origin+'/app'+route)
                    expect(page.locator('.desk-rail')).to_be_visible()
                    assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth'),route
                    page.screenshot(path=screenshots/(role+'-mobile-'+(route[1:].replace('/','-') or 'desk')+'.png'),full_page=True)
                print(role+' wide/narrow layout, CRUD, independent settings and navigation passed',flush=True)


if __name__=='__main__':
    check()
