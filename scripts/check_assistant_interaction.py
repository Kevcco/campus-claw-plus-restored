"""Local browser acceptance. Markdown response fixtures never call the model."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile
import io
import os
from playwright.sync_api import expect, sync_playwright
from local_classroom_rehearsal import ROOT, firefox_executable

ANSWER = """## 解题思路

**先问一句：你最想了解哪一部分？**

1. 文件类型
2. 配置方法

> 先理解问题，再动手。

| 单位 | 换算 |
| --- | --- |
| 米 | 100 厘米 |

```python
print("hello")
```

[危险链接](javascript:alert(1))

<script>globalThis.injectedByAnswer=true</script>

![远程图片](https://unrequested.invalid/pixel)

""" + ('这是供滚动检查的段落。\n\n' * 65)


def check():
    site=json.loads((ROOT/'output/classroom-local/site.json').read_bytes())
    ready=json.loads(Path(site['ready']).read_bytes())
    users=json.loads((Path(ready['private_directory'])/'accounts.json').read_bytes())
    origin=site['origin']
    output=ROOT/'output/classroom-local/interaction'
    output.mkdir(exist_ok=True)
    os.environ['NODE_EXTRA_CA_CERTS']=str(ROOT/'output/classroom-local/localhost.pem')
    with tempfile.TemporaryDirectory(dir=ROOT/'output',prefix='interaction-') as temporary, sync_playwright() as pw:
        binary=firefox_executable(pw)
        for role in ('teacher','student'):
            profile=Path(temporary)/'output/local-system'/role
            subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile),
                str(ROOT/'output/classroom-local/localhost.pem')],cwd=temporary,capture_output=True,check=True)
            with pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,
                    viewport={'width':1500,'height':950},firefox_user_prefs={'network.proxy.type':0}) as browser:
                page=browser.pages[0]
                page.goto(origin+'/login')
                page.get_by_label('用户名').fill(users[role]['username'])
                page.locator('#password').fill(users[role]['password'])
                page.get_by_role('button',name='登录',exact=True).click()
                expect(page.locator('.desk-rail')).to_be_visible()
                page.goto(origin+'/app/skills')
                name='导入验收-'+role
                expect(page.get_by_role('button',name='导入技能',exact=True)).to_be_visible()
                old=page.locator('.capability-card').filter(has=page.get_by_role('heading',name=name,exact=True))
                if old.count():
                    old.get_by_role('button',name='移除',exact=True).click()
                    expect(old).to_have_count(0)
                markdown='---\nname: '+name+'\ndescription: 根据提问循序讲解\n---\n'+('先了解思路，再给一个提示。\n'*60)
                payload=markdown.encode()
                filename='SKILL.md'
                if role=='teacher':
                    blob=io.BytesIO()
                    with zipfile.ZipFile(blob,'w',zipfile.ZIP_DEFLATED) as archive:
                        archive.writestr('tutor/SKILL.md',payload)
                        archive.writestr('tutor/scripts/helper.py','raise RuntimeError()')
                    payload=blob.getvalue(); filename='tutor.zip'
                page.get_by_role('button',name='导入技能',exact=True).click()
                dialog=page.get_by_role('dialog')
                dialog.get_by_label('选择技能文件').set_input_files({'name':filename,'mimeType':'application/octet-stream','buffer':payload})
                expect(dialog.get_by_label('技能名称')).to_have_value(name)
                dialog.get_by_role('button',name='确认导入 1 个技能').click()
                card=page.locator('.capability-card').filter(has=page.get_by_role('heading',name=name,exact=True))
                expect(card).to_contain_text('未配备')
                card.get_by_role('link',name='配置到助手').click()
                page.get_by_role('button',name='技能与工具').click()
                choice=page.locator('.equipment-choice').filter(has_text=name).get_by_role('checkbox')
                expect(choice).not_to_be_checked()
                choice.check()
                page.get_by_role('button',name='讲解偏好',exact=True).click()
                grade=page.get_by_label('我的年级',exact=True)
                original_grade=grade.input_value()
                grade.fill('分区切换草稿')
                page.get_by_role('button',name='学习记忆',exact=True).click()
                expect(page.get_by_role('heading',name='从学习记录发现的薄弱点')).to_be_visible()
                page.screenshot(path=output/(role+'-settings-memory.png'))
                page.get_by_role('button',name='讲解偏好',exact=True).click()
                expect(grade).to_have_value('分区切换草稿')
                grade.fill(original_grade)
                page.screenshot(path=output/(role+'-settings-preferences.png'))
                page.set_viewport_size({'width':390,'height':844})
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                page.screenshot(path=output/(role+'-settings-mobile.png'),full_page=True)
                page.set_viewport_size({'width':1500,'height':950})
                page.get_by_role('button',name='技能与工具').click()
                expect(choice).to_be_checked()
                page.get_by_role('button',name='保存设置',exact=True).click()
                expect(page.locator('.settings-feedback').filter(has_text='已保存，下次发送消息时生效。')).to_be_visible()
                page.reload()
                page.get_by_role('button',name='技能与工具').click()
                expect(page.locator('.equipment-choice').filter(has_text=name).get_by_role('checkbox')).to_be_checked()
                expect(page.get_by_role('group',name='配备 MCP 工具')).to_be_visible()
                page.screenshot(path=output/(role+'-equipment.png'),full_page=True)
                page.goto(origin+'/app/skills')
                card=page.locator('.capability-card').filter(has=page.get_by_role('heading',name=name,exact=True))
                expect(card).to_contain_text('已配备')
                card.get_by_role('button',name='移除',exact=True).click()
                expect(card).to_have_count(0)
                page.goto(origin+'/app/assistant')
                expect(page.locator('#assistant-question')).to_be_visible()
                form=page.locator('.learning-conversation > form')
                def bottom():
                    rect=form.bounding_box()
                    if not rect or abs((rect['y']+rect['height'])-page.viewport_size['height'])>=55:
                        page.screenshot(path=output/(role+'-layout-failure.png'))
                        print(page.locator('.chat-shell,.workspace,.desk-content,.account-content,.personal-chat,.personal-layout,.learning-conversation,.chat-scroll').evaluate_all('els => els.map(e=>({class:e.className,height:e.getBoundingClientRect().height,display:getComputedStyle(e).display,flex:getComputedStyle(e).flex,minHeight:getComputedStyle(e).minHeight}))'),flush=True)
                        raise AssertionError(str(rect))
                bottom()
                handle=page.get_by_role('separator',name='拖动调整会话历史')
                rect=handle.bounding_box()
                page.mouse.move(rect['x']+rect['width']/2,rect['y']+rect['height']/2)
                page.mouse.down();page.mouse.move(rect['x']-190,rect['y']+rect['height']/2,steps=12);page.mouse.up()
                expect(page.locator('.history-list')).to_be_hidden()
                expect(page.locator('.history-resizer button')).to_have_count(0)
                rect=handle.bounding_box()
                page.mouse.move(rect['x']+12,rect['y']+rect['height']/2)
                page.mouse.down();page.mouse.move(rect['x']+230,rect['y']+rect['height']/2,steps=12);page.mouse.up()
                expect(page.locator('.history-list')).to_be_visible()
                handle.focus();page.keyboard.press('ArrowLeft')
                expect(page.locator('.history-list')).to_be_hidden()
                page.keyboard.press('ArrowRight')
                expect(page.locator('.history-list')).to_be_visible()
                def history_fixture(route):
                    try:
                        response=route.fetch()
                    except Exception:
                        route.abort()
                        raise AssertionError('History fixture could not read the trusted HTTPS endpoint') from None
                    data=response.json()
                    if data['turns']: data['turns'][-1]['answer']=ANSWER
                    route.fulfill(response=response,json=data)
                page.route('**/learning-workspace/*/history',history_fixture)
                page.locator('.history-list button').nth(1).click()
                expect(page.locator('.assistant-answer strong').filter(has_text='先问一句')).to_be_visible()
                expect(page.locator('.assistant-answer table')).to_have_count(1)
                expect(page.locator('.answer-code pre')).to_contain_text('print("hello")')
                page.get_by_role('button',name='复制代码',exact=True).click()
                expect(page.get_by_role('button',name='已复制',exact=True)).to_be_visible()
                assert page.locator('.assistant-answer a[href^="javascript:"]').count()==0
                assert page.locator('.assistant-answer script,.assistant-answer img').count()==0
                assert page.evaluate('globalThis.injectedByAnswer === undefined')
                bottom()
                page.locator('.chat-scroll').evaluate('el => el.scrollTop = 0')
                bottom()
                page.screenshot(path=output/(role+'-markdown-fixture.png'))
                page.locator('.chat-scroll').evaluate('el => el.scrollTop = el.scrollHeight')
                bottom()
                handle.focus();page.keyboard.press('Enter')
                expect(page.locator('.history-list')).to_be_hidden()
                bottom()
                page.screenshot(path=output/(role+'-collapsed-fixture.png'))
                page.unroute('**/learning-workspace/*/history',history_fixture)
                page.set_viewport_size({'width':390,'height':844})
                page.reload()
                expect(page.locator('#assistant-question')).to_be_visible()
                bottom()
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                page.screenshot(path=output/(role+'-mobile.png'))
                print(role+' imports, equipped persistence, drag/keyboard, safe Markdown and bottom composer passed',flush=True)


if __name__=='__main__':
    check()
