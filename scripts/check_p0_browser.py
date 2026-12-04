"""P0 real Firefox walkthrough on the owned classroom, with one marked skill trial."""
import json,subprocess,sys,tempfile,time,urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from local_classroom_rehearsal import firefox_executable
import visual_acceptance_client as protocol
protocol.WORK=protocol.ROOT/'output/vision-model/p0-20261128'
ROOT,WORK=protocol.ROOT,protocol.WORK

def main():
 c=protocol.Client();site=c.site;users=c.users;live=json.loads((WORK/'live-v1/result.json').read_bytes())
 output=ROOT/'output/playwright/p0-20261128';output.mkdir(parents=True,exist_ok=True)
 report={'success':False,'roles':[],'viewport_checks':[]};errors=[]
 with tempfile.TemporaryDirectory(dir=WORK,prefix='browser-') as folder,sync_playwright() as pw:
  binary=firefox_executable(pw)
  for role in ('student','teacher'):
   profile=Path(folder)/'output/local-system'/role
   subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile),str(ROOT/'output/classroom-local/localhost.pem')],cwd=folder,capture_output=True,check=True)
   with pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,viewport={'width':1440,'height':1000},ignore_https_errors=False,firefox_user_prefs={'network.proxy.type':0}) as browser:
    page=browser.pages[0];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(site['origin']+'/login');page.get_by_label('用户名').fill(users[role]['username']);page.locator('#password').fill(users[role]['password']);page.get_by_role('button',name='登录',exact=True).click();expect(page.locator('.desk-rail')).to_be_visible()
    for route in ('skills','tools','assistant/settings',''):
     page.goto(site['origin']+'/app'+('/'+route if route else ''));expect(page.locator('.desk-rail')).to_be_visible()
     if route=='skills':expect(page.get_by_role('button',name='试用技能').first).to_be_visible()
     if route=='tools':expect(page.get_by_role('button',name='检查工具').first).to_be_visible()
     if route=='assistant/settings':expect(page.get_by_role('button',name='保存设置')).to_be_visible()
     if not route:expect(page.get_by_role('heading',name='批阅待办' if role=='teacher' else '我的反馈与订正')).to_be_visible()
     for width in (360,1440,1920):
      page.set_viewport_size({'width':width,'height':1000})
      assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),f'overflow {role} {route} {width}'
      page.screenshot(path=str(output/(role+'-'+(route.replace('/','-') or 'desk')+'-'+str(width)+'.png')),full_page=True)
      report['viewport_checks'].append([role,route,width])
    page.set_viewport_size({'width':1440,'height':1000})
    if role=='student':
     page.goto(site['origin']+'/app/skills');card=page.locator('.capability-card').first
     title=card.locator('h2').inner_text();card.get_by_role('button',name='编辑',exact=True).click()
     expect(page.get_by_label('适合做什么')).to_be_visible();page.get_by_label('适合做什么').fill('讲解知识点，用例子帮助理解。版本 '+str(time.time_ns()))
     page.get_by_role('button',name='保存更改',exact=True).click();expect(page.locator('dialog')).not_to_be_visible();expect(page.get_by_role('status')).to_contain_text('技能已保存')
     profile_now=c.api('/api/v1/learning-workspace/profile','student');item=next(x for x in profile_now['skills'] if x['name']==title)
     assert item['package']['version']>item['package']['equipped_version']
     page.goto(site['origin']+'/app/assistant/settings');page.get_by_role('button',name='技能与工具').click();page.get_by_role('button',name='升级装备版本').first.click();page.get_by_role('button',name='保存设置').click();expect(page.get_by_role('status')).to_contain_text('已保存');page.reload();page.get_by_role('button',name='技能与工具').click();expect(page.get_by_role('button',name='升级装备版本')).to_have_count(0)
     assert all(x['name']!=title or x.get('package',{}).get('description')!='讲解知识点，用例子帮助理解。' for x in c.api('/api/v1/learning-workspace/profile','teacher')['skills'])
     trial_marker=WORK/'live-v1/browser-skill-trial.once'
     if not trial_marker.exists():
      before_notes=c.api('/api/v1/learning-workspace/notes');before_history=c.api('/api/v1/learning-workspace/history')
      page.goto(site['origin']+'/app/skills');page.locator('.capability-card').first.get_by_role('button',name='试用技能').click();expect(page.locator('.skill-trial')).to_contain_text('真实模型调用计入现有预算')
      trial_marker.write_text('One real browser skill trial. Never replay on test rerun.\n')
      page.get_by_role('button',name='开始试用',exact=True).click();expect(page.locator('.skill-trial')).to_contain_text('试用完成',timeout=65000)
      assert c.api('/api/v1/learning-workspace/notes')==before_notes and c.api('/api/v1/learning-workspace/history')==before_history
      page.screenshot(path=str(output/'student-skill-trial.png'),full_page=True);page.get_by_role('button',name='关闭',exact=True).click()
      (WORK/'live-v1/trial-result.json').write_text(json.dumps({'success':True,'memory_unchanged':True,'history_unchanged':True}))
     chat_marker=WORK/'live-v1/browser-chat.once'
     if not chat_marker.exists():
      (WORK/'live-v1/chat-freeze.json').write_text(json.dumps({'maximum_additional_model_calls':2,'overall_batch_allowance_micro_cny':250000,'one_user_turn':True,'no_retry':True,'budget_before':c.budget()}))
      page.goto(site['origin']+'/app/assistant');page.get_by_label('发消息',exact=True).fill('请用引导式讲题解释，为什么 1 米等于 100 厘米？不需要工具，简短回答。')
      chat_marker.write_text('One real personal conversation turn, at most planner and answer; never replay.\n')
      page.get_by_role('button',name='发送问题',exact=True).click();expect(page.locator('.learning-turns')).to_contain_text('已完成',timeout=65000)
      expect(page.locator('.loaded-skills')).to_be_visible();page.locator('.loaded-skills summary').click();expect(page.locator('.loaded-skills')).to_contain_text('引导式讲题')
      address=page.url;page.reload();expect(page.locator('.loaded-skills')).to_be_visible();page.locator('.loaded-skills summary').click();expect(page.locator('.loaded-skills')).to_contain_text('引导式讲题')
      (WORK/'live-v1/chat-result.json').write_text(json.dumps({'success':True,'version_metadata_survived_refresh':True,'address':address}))
    else:
     batch=WORK/'live-v1/batch-result.json'
     if not batch.exists():
      for case in live['cases']:
       path='/api/v1/submissions/'+case['submission_id']+'/grade';g=c.api(path,'teacher')
       if g.get('published') and g['published']['review']['version']==g['version']:
        old=g['published']['review'];c.api(path,'teacher',{'expected_version':g['version'],'items':[{'criterion_id':x['criterion_id'],'score':x['score']} for x in old['items']],'reason':old['reason']},method='PUT')
      page.goto(site['origin']+'/app/assignments/'+live['assignment']);expect(page.get_by_role('heading',name='批阅待办')).to_be_visible()
      for case in live['cases']:page.get_by_label('选择提交 '+case['submission_id'],exact=True).check()
      page.get_by_role('button',name='预览选中反馈').click();expect(page.locator('dialog')).to_be_visible();expect(page.get_by_role('button',name='确认发布 2 份')).to_be_enabled()
      peer=next(x for x in live['cases'] if x['role']=='peer');path='/api/v1/submissions/'+peer['submission_id']+'/grade';g=c.api(path,'teacher')
      c.api(path,'teacher',{'expected_version':g['version'],'items':[{'criterion_id':'1','score':3500}],'reason':'教师重新核对：应除以 100，补充换算依据。'},method='PUT')
      page.get_by_role('button',name='确认发布 2 份').click();expect(page.locator('dialog')).to_contain_text('内容或版本已变化',timeout=15000);expect(page.locator('dialog')).to_contain_text('已发布')
      page.get_by_role('button',name='关闭',exact=True).click();page.get_by_label('选择提交 '+peer['submission_id'],exact=True).check();page.get_by_role('button',name='预览选中反馈').click();expect(page.get_by_role('button',name='确认发布 1 份')).to_be_enabled()
      def lose_receipt(route):
       req=urllib.request.Request(route.request.url,data=route.request.post_data.encode(),headers=route.request.all_headers(),method='POST')
       with c.opener.open(req,timeout=20) as response:assert response.status==200;response.read()
       route.abort('failed')
      page.route('**'+path+'/publish',lose_receipt,times=1)
      page.get_by_role('button',name='确认发布 1 份').click();expect(page.locator('dialog')).to_contain_text('查回状态',timeout=15000)
      assert c.api(path,'peer')['published']['review']['total_score']==3500
      batch.write_text(json.dumps({'success':True,'partial_success_conflict':True,'lost_receipt_persisted':True,'automatic_retry':False}))
      page.get_by_role('button',name='关闭',exact=True).click()
    for case in live['cases'][:1]:
     page.goto(site['origin']+'/app/submissions/'+case['submission_id']);expect(page.get_by_role('heading',name='批改与复核' if role=='teacher' else '成绩与反馈')).to_be_visible()
     if role=='teacher':
      expect(page.get_by_role('navigation',name='同作业连续批阅')).to_be_visible()
      summary=page.locator('.manual-review summary');summary.click();page.get_by_label('复核理由',exact=False).fill('暂未保存的改动')
      page.once('dialog',lambda dialog:dialog.dismiss());page.get_by_role('button',name='上一份',exact=True).click();assert page.url.endswith('/'+case['submission_id'])
     for width in (360,1440,1920):
      page.set_viewport_size({'width':width,'height':1000});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),f'grading overflow {width}'
      page.screenshot(path=str(output/(role+'-grading-'+str(width)+'.png')),full_page=True)
     page.reload();expect(page.locator('.desk-rail')).to_be_visible()
    assert not errors,errors
    report['roles'].append(role)
 # Students see the final publication, and read acknowledgement survives a new request.
 own=next(x for x in live['cases'] if x['role']=='student')['submission_id'];q=c.api('/api/v1/learning-workspace/feedback')
 assert any(x['id']==own and x['publication_version']>=2 for x in q['items'])
 c.api('/api/v1/learning-workspace/feedback/read',body={'submission_id':own,'publication_version':c.api('/api/v1/submissions/'+own+'/grade')['published']['review']['version']})
 assert not next(x for x in c.api('/api/v1/learning-workspace/feedback')['items'] if x['id']==own)['unread']
 report.update(success=True,budget_after=c.budget());(output/'result.json').write_text(json.dumps(report,indent=2));print(json.dumps({'success':True,'roles':report['roles'],'viewport_checks':len(report['viewport_checks'])}))

if __name__=='__main__':main()
