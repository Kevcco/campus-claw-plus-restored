"""Real React interactions/layout, with explicitly synthetic component clients."""
import json,sqlite3,sys
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

config=json.loads(Path(sys.argv[1]).read_text(encoding='utf8'))
directory=Path(config['directory']);origin=config['origin']
proof={'exit_code':1,'scope':'real Firefox/React with synthetic clients only','cases':[],'screenshots':[]}
errors=[]
with sync_playwright() as pw:
    executable=Path(pw.firefox.executable_path)
    if not executable.exists():executable=max(executable.parents[2].glob('firefox-*/firefox/firefox.exe'),key=lambda p:int(p.parents[1].name.split('-')[1]))
    profile=directory/'browser-profile'
    def launch():return pw.firefox.launch_persistent_context(str(profile),executable_path=str(executable),headless=True,ignore_https_errors=False,viewport={'width':1440,'height':1000})
    context=launch();page=context.pages[0];page.on('pageerror',lambda e:errors.append(str(e)));page.set_default_timeout(10000)
    def shot(name):
        for width in [360,1440]:
            page.set_viewport_size({'width':width,'height':1000})
            path=name+'-'+str(width)+'.png';page.screenshot(path=directory/path,full_page=True);proof['screenshots'].append(path)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),name+': overflow'
    try:
        page.goto(origin)
        expect(page.locator('.search-management')).not_to_have_attribute('open','')
        page.get_by_text('搜索管理',exact=True).click()
        expect(page.get_by_text('尚未建立智能检索',exact=True)).to_be_visible();shot('teacher-empty')
        page.evaluate("fixture.status={...fixture.status,state:'ready',index_version:'b'.repeat(64)}")
        page.get_by_role('button',name='刷新检索状态',exact=True).click();expect(page.get_by_text('智能检索已就绪',exact=True)).to_be_visible()
        page.get_by_label('搜索内容',exact=True).focus();page.keyboard.press('Tab');expect(page.get_by_label('检索方式',exact=True)).to_be_focused()
        page.get_by_label('检索方式',exact=True).select_option('hybrid');page.get_by_label('搜索内容',exact=True).fill('如何理解变化率')
        page.get_by_role('button',name='搜索',exact=True).click();expect(page.get_by_role('heading',name='混合检索结果')).to_be_visible()
        assert page.locator('.material-citations li a').all_text_contents()==['扫描讲义：变化率练习','微积分：从变化率理解导数']
        assert page.locator('.material-citations li a').first.get_attribute('href')=='/app/materials/documents/3/ocr/revisions/2'
        assert page.evaluate('fixture.keywordCalls')==0;shot('hybrid-results');proof['cases'].append('server rank and parsed/reviewed protected source routes; no keyword fallback')
        page.evaluate('fixture.emptyQuery=true');page.get_by_role('button',name='搜索',exact=True).click();expect(page.get_by_text('没有找到匹配资料',exact=True)).to_be_visible();shot('no-answer')
        page.evaluate('fixture.emptyQuery=false;fixture.failQuery=true');page.get_by_role('button',name='搜索',exact=True).click();expect(page.get_by_role('button',name='改用关键词搜索',exact=True)).to_be_visible()
        assert page.locator('.material-citations li').count()==0;assert page.evaluate('fixture.keywordCalls')==0;shot('dependency-error')
        page.get_by_role('button',name='改用关键词搜索',exact=True).click();expect(page.get_by_role('heading',name='检索结果',exact=True)).to_be_visible();assert page.evaluate('fixture.keywordCalls')==3
        proof['cases'].append('empty and503 stay distinct; old results removed; explicit keyword selection only')
        page.evaluate("(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent==='更新检索');b.click();b.click()})()")
        expect(page.get_by_role('button',name='确认原请求',exact=True)).to_be_visible();shot('uncertain-rebuild')
        assert page.evaluate('fixture.rebuildCalls.length')==1
        page.get_by_role('button',name='刷新检索状态',exact=True).click();expect(page.get_by_role('button',name='确认原请求',exact=True)).to_be_enabled();assert page.evaluate('fixture.rebuildCalls.length')==1
        page.get_by_role('button',name='确认原请求',exact=True).click();expect(page.get_by_text('智能检索已就绪',exact=True)).to_be_visible()
        assert page.evaluate('fixture.rebuildCalls.length===2&&fixture.rebuildCalls[0].key===fixture.rebuildCalls[1].key&&JSON.stringify(fixture.rebuildCalls[0].input)===JSON.stringify(fixture.rebuildCalls[1].input)')
        proof['cases'].append('lost receipt does not auto replay; status read preserves original key/body for manual confirmation')
        page.evaluate("fixture.status={...fixture.status,state:'lagging',job:{job_id:'7',state:'failed',processed:0,total:1,failure_reason:'worker_interrupted',can_retry:true}}")
        page.get_by_role('button',name='刷新检索状态',exact=True).click();expect(page.get_by_role('button',name='重试更新',exact=True)).to_be_visible();shot('failed-rebuild')
        page.get_by_role('button',name='重试更新',exact=True).click();expect(page.get_by_text('智能检索已就绪',exact=True)).to_be_visible()
        assert page.evaluate("fixture.rebuildCalls.at(-1).input.retry_job_id==='7'&&fixture.rebuildCalls.at(-1).input.force===false")
        proof['cases'].append('failed retry uses addressed failed job and a new explicit request')
        page.evaluate("fixture.status={...fixture.status,state:'lagging',job:{job_id:'8',state:'running',processed:1,total:2,failure_reason:null,can_retry:false}}")
        page.get_by_role('button',name='刷新检索状态',exact=True).click();expect(page.get_by_text('正在更新，已处理 1 段资料，共 2 段。',exact=True)).to_be_visible();expect(page.get_by_role('button',name='更新检索',exact=True)).to_be_disabled();shot('running-rebuild')
        page.locator('#fixture-role').select_option('student');expect(page.get_by_label('检索方式',exact=True)).to_be_enabled();assert page.locator('.semantic-index').count()==0;shot('student')
        page.evaluate('fixture.failQuery=false;fixture.delayQuery=2500');page.get_by_label('检索方式',exact=True).select_option('vector');page.get_by_label('搜索内容',exact=True).fill('旧上下文内容')
        page.get_by_role('button',name='搜索',exact=True).click();expect(page.get_by_text('正在检索…',exact=True)).to_be_visible();shot('loading-search');page.locator('#fixture-context').click();page.wait_for_timeout(2600)
        assert page.locator('.material-citations li').count()==0;proof['cases'].append('student has no teacher writes; context remount discards delayed semantic results')
        page.set_viewport_size({'width':1440,'height':1000});assert page.evaluate('innerWidth')==1440;context.close()
        with sqlite3.connect(profile/'content-prefs.sqlite') as preferences:
            assert preferences.execute('PRAGMA user_version').fetchone()[0]==6
            name='browser.content.full-zoom';domain='127.0.0.1'
            if not preferences.execute('SELECT id FROM settings WHERE name=?',(name,)).fetchone():preferences.execute('INSERT INTO settings(name) VALUES (?)',(name,))
            if not preferences.execute('SELECT id FROM groups WHERE name=?',(domain,)).fetchone():preferences.execute('INSERT INTO groups(name) VALUES (?)',(domain,))
            setting=preferences.execute('SELECT id FROM settings WHERE name=?',(name,)).fetchone()[0];group=preferences.execute('SELECT id FROM groups WHERE name=?',(domain,)).fetchone()[0]
            preferences.execute('DELETE FROM prefs WHERE groupID=? AND settingID=?',(group,setting));preferences.execute('INSERT INTO prefs(groupID,settingID,value) VALUES (?,?,2)',(group,setting))
        context=launch();page=context.pages[0];page.goto(origin);expect(page.get_by_label('检索方式',exact=True)).to_be_enabled();page.wait_for_function('innerWidth===720')
        assert page.evaluate('Number(getComputedStyle(document.documentElement).zoom||1)')==1;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.screenshot(path=directory/'native-200.png',full_page=True);proof['screenshots'].append('native-200.png');proof['native_zoom']={'setting':'browser.content.full-zoom','value':2,'before_css_width':1440,'after_css_width':720,'css_zoom':1,'profile_isolated':True}
        proof['cases'].append('keyboard mode control,360/1440 all states and real browser200% without CSS zoom')
        assert not errors,errors;proof['exit_code']=0
    finally:
        context.close();(directory/'browser-proof.json').write_text(json.dumps(proof,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'exit_code':proof['exit_code'],'cases':len(proof['cases'])}))
