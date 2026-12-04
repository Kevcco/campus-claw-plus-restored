// AFF-SC-01..06: real production routes with synthetic HTTP faults; visual samples isolated.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
const args=Object.fromEntries(Array.from({length:(process.argv.length-2)/2},(_,i)=>[process.argv[2+i*2],process.argv[3+i*2]]))
const {chromium}=createRequire(import.meta.url)(args['--playwright'])
const origin=args['--origin']??'http://127.0.0.1:5173'
const sampleOrigin=args['--samples']??'http://127.0.0.1:5174'
const output=resolve(args['--output']??'reports/changes/06-assignment')
await mkdir(output,{recursive:true});await mkdir('output/assignment-browser',{recursive:true})
const extension=resolve('output/assignment-browser/extension');await mkdir(extension,{recursive:true})
await writeFile(resolve(extension,'manifest.json'),JSON.stringify({manifest_version:3,name:'Assignment native zoom verification',version:'1.0',permissions:['tabs'],host_permissions:['http://127.0.0.1/*'],background:{service_worker:'worker.js'}}))
await writeFile(resolve(extension,'worker.js'),'chrome.runtime.onInstalled.addListener(()=>{});')
const profile=await mkdtemp(resolve('output/assignment-browser/profile-'))
const context=await chromium.launchPersistentContext(profile,{executablePath:args['--chromium'],headless:true,args:['--disable-extensions-except='+extension,'--load-extension='+extension]})
const worker=context.serviceWorkers()[0]??await context.waitForEvent('serviceworker')
const fixture=JSON.parse(await readFile('docs/contracts/fixtures/assignment-semantic-cases.json','utf8'))
const report={at:new Date().toISOString(),browser:context.browser().version(),scope:'production routes with synthetic HTTP; samples explicitly separated; native browser zoom',checks:[],screenshots:[],files:{},exit_code:1}
for(const file of ['frontend/src/assignments/contracts.ts','frontend/src/assignments/client.ts','frontend/src/assignments/Pages.tsx','frontend/src/assignments/assignments.css','frontend/src/auth/client.ts','frontend/src/pages/App.tsx']) report.files[file]=createHash('sha256').update(await readFile(file)).digest('hex')
const errors=[]
try {
  for(const width of [360,1440]) for(const pageName of ['assignments','assignment-new','assignment-detail','submission-detail']) for(const state of ['normal','loading','empty','error']) {
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message))
    await page.setViewportSize({width,height:900})
    await page.goto(sampleOrigin+'/samples.html?'+new URLSearchParams({page:pageName,state,role:pageName==='assignment-detail'||pageName==='submission-detail'?'student':'teacher',long:'1'}))
    await page.locator('main').waitFor()
    if(state==='normal'||state==='empty')await page.getByRole('heading').first().waitFor()
    if(state==='error'&&pageName!=='assignment-new')await page.getByRole('alert').first().waitFor()
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${pageName}/${state}/${width}`)
    const file=`sample-${pageName}-${state}-${width}.png`;await page.screenshot({path:resolve(output,file),fullPage:true});report.screenshots.push(file)
    await page.close()
  }
  report.checks.push('32 isolated sample screenshots: four pages, normal/loading/empty/error where applicable, 360/1440, long text and 19-digit IDs')
  for(const [width,zoom] of [[360,1],[1440,1],[1440,2]]) {
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.setViewportSize({width,height:900})
    let role='teacher',classId='2',mode='normal',taskMode='normal',submitStatus=202,createUncertain=false,created=0,submitted=0
    // Match the real 900-second token lifetime; a multi-year synthetic expiry
    // exceeds browser setTimeout's signed 32-bit delay and refreshes immediately.
    let task={...fixture.Task},principal=()=>({user_id:'4',class_id:classId,role,session_id:'b'.repeat(32),session_version:1,expires_at:new Date(Date.now()+900000).toISOString()})
    const assignment={...fixture.Assignment,title:'作业长标题𠮷📚'.repeat(20),deadline:'2030-11-20T15:00:00.000Z'}
    const submission={...fixture.Submission,answer:'  原答案\n\t𠮷📚 <script>alert(1)</script>\n'+ 'longword'.repeat(100)}
    const deny=status=>({error:{code:({400:'VALIDATION_ERROR',404:'NOT_FOUND',409:'CONFLICT',429:'RATE_LIMITED',503:'DEPENDENCY_UNAVAILABLE'})[status],message:'合成故障',fields:[],details:null},request_id:'a'.repeat(32)})
    await page.route('**/api/v1/**',async route=>{
      const request=route.request(),path=new URL(request.url()).pathname
      const json=(data,status=200,headers={})=>route.fulfill({status,json:data,headers})
      if(path.endsWith('/csrf'))return json({csrf_token:'c'.repeat(32)})
      if(path.endsWith('/refresh'))return json({access_token:'synthetic-assignment-browser',token_type:'Bearer',expires_in:900,principal:principal()})
      if(path.endsWith('/me'))return json(principal())
      if(path==='/api/v1/materials'||path==='/api/v1/documents')return json({items:[],page:1,page_size:20,total:0})
      if(path==='/api/v1/assignments'&&request.method()==='POST'){created++;return createUncertain?route.abort('failed'):json(assignment,201)}
      if(path==='/api/v1/assignments') {
        if(mode==='error')return json(deny(503),503)
        if(mode==='loading')return new Promise(()=>{})
        return json({items:mode==='empty'?[]:[assignment],page:1,page_size:20,total:mode==='empty'?0:1})
      }
      if(path.endsWith('/submissions')&&request.method()==='POST'){
        submitted++;if(submitStatus!==202)return json(deny(submitStatus),submitStatus,submitStatus===429?{'Retry-After':'1'}:{})
        return json(fixture.SubmissionAccepted,202)
      }
      if(path.endsWith('/submissions'))return json({items:[submission],page:1,page_size:20,total:1})
      if(path==='/api/v1/assignments/'+assignment.id)return json(assignment)
      if(path==='/api/v1/submissions/'+submission.id)return json(submission)
      if(path==='/api/v1/tasks/'+task.task_id){if(taskMode==='error')return json(deny(503),503);return json(task)}
      if(path.endsWith('/cancel')||path.endsWith('/retry')){assert.equal(JSON.parse(request.postData()).version,task.version);return json(deny(409),409)}
      throw new Error('Unexpected business operation '+path)
    })
    await page.goto(origin+'/app/assignments');await page.getByRole('heading',{name:'本班作业',exact:true}).waitFor()
    await page.bringToFront()
    const actualZoom=await worker.evaluate(async({origin,zoom})=>{const tabs=await chrome.tabs.query({active:true,currentWindow:true});const tab=tabs.find(t=>t.url?.startsWith(origin));await chrome.tabs.setZoom(tab.id,zoom);return chrome.tabs.getZoom(tab.id)},{origin,zoom})
    assert.equal(actualZoom,zoom)
    async function shot(name){
      await page.waitForFunction(({width,zoom})=>Math.abs(document.documentElement.clientWidth-width/zoom)<=1&&Math.abs(devicePixelRatio-zoom)<.01,{width,zoom})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),name)
      const file=`browser-${name}-${width}-zoom${zoom}.png`
      if(zoom===2){const cdp=await context.newCDPSession(page);const shot=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true});await writeFile(resolve(output,file),Buffer.from(shot.data,'base64'));await cdp.detach()}
      else await page.screenshot({path:resolve(output,file),fullPage:true})
      report.screenshots.push(file)
    }
    await shot('teacher-list')
    await page.getByRole('link',{name:'布置作业',exact:true}).focus();await page.keyboard.press('Enter')
    await page.getByRole('heading',{name:'布置作业',exact:true}).waitFor()
    await page.getByLabel('标题（必填）').focus();await page.keyboard.press('Tab');assert.equal(await page.locator('#assignment-description').evaluate(el=>el===document.activeElement),true)
    await page.keyboard.press('Tab');assert.equal(await page.locator('#assignment-deadline').evaluate(el=>el===document.activeElement),true)
    await page.getByRole('button',{name:'确认布置'}).click();await page.getByRole('alert').waitFor();assert.equal(created,0);await shot('teacher-invalid')
    await page.getByLabel('标题（必填）').fill('作业')
    await page.getByLabel('作业说明（必填）').fill('阅读并回答')
    await page.getByLabel('截止时间（必填）').fill('2030-11-20T23:59')
    createUncertain=true;await page.getByRole('button',{name:'确认布置'}).click();await page.getByText('布置结果尚未确认，请返回列表核对。本页面不会再次发送。',{exact:true}).waitFor()
    assert.equal(created,1);assert.ok(await page.getByRole('button',{name:'确认布置'}).isDisabled());await shot('teacher-uncertain')
    mode='empty';await page.goto(origin+'/app/assignments');await page.getByRole('heading',{name:'当前班级还没有作业'}).waitFor();await shot('teacher-empty')
    mode='error';await page.reload();await page.getByRole('alert').waitFor();await shot('teacher-error')
    mode='normal';await page.getByRole('button',{name:'重试读取'}).click();await page.getByRole('link',{name:assignment.title,exact:true}).waitFor()
    role='student';await page.goto(origin+'/app/assignments/'+assignment.id);await page.reload();await page.getByLabel('文本答案（必填）').waitFor()
    await page.getByLabel('文本答案（必填）').fill('  草稿𠮷📚\n原样保留  ')
    submitStatus=409;await page.getByRole('button',{name:'提交答案',exact:true}).click();await page.getByRole('alert').waitFor();assert.equal(submitted,1);assert.equal(await page.getByLabel('文本答案（必填）').inputValue(),'  草稿𠮷📚\n原样保留  ');await shot('student-conflict')
    submitStatus=429;await page.getByRole('button',{name:'提交答案',exact:true}).click();await page.getByRole('alert').filter({hasText:'频繁'}).waitFor();assert.ok(await page.getByRole('button',{name:'提交答案',exact:true}).isDisabled());await shot('student-cooldown')
    await page.waitForTimeout(1250);assert.equal(submitted,2)
    submitStatus=202;await page.getByRole('button',{name:'提交答案',exact:true}).click();await page.locator('.submission-answer').waitFor()
    assert.equal(await page.locator('.submission-answer').textContent(),submission.answer);assert.equal(await page.locator('.submission-answer script').count(),0)
    await page.getByText('待处理',{exact:true}).waitFor();await shot('student-pending')
    taskMode='error';await page.getByRole('button',{name:'刷新状态',exact:true}).click();await page.getByRole('button',{name:'重试读取'}).waitFor();assert.equal(await page.locator('.submission-answer').textContent(),submission.answer);await shot('student-task-error')
    taskMode='normal';task={...task,status:'running',attempt:1,cancel_requested:true,version:3,execution_epoch:1};await page.getByRole('button',{name:'重试读取'}).click();await page.getByText('取消处理中',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'取消任务',exact:true}).count(),0);await shot('student-cancelling')
    task={...task,status:'failed',cancel_requested:false,error:{code:'EXECUTION_FAILED',message:'任务执行失败'}};await page.getByRole('button',{name:'刷新状态',exact:true}).click();await page.getByRole('button',{name:'重试任务',exact:true}).waitFor();await page.getByRole('button',{name:'重试任务',exact:true}).click();await page.getByRole('alert').filter({hasText:'状态已变化'}).waitFor();await shot('student-task-conflict')
    const before=created;await page.goto(origin+'/app/assignments/new');await page.getByRole('heading',{name:'当前不可操作'}).waitFor();assert.equal(created,before)
    await page.goto(origin+'/app/assignments/'+assignment.id);await page.getByLabel('文本答案（必填）').fill('旧班私有草稿')
    classId='3';await page.evaluate(()=>{const channel=new BroadcastChannel('campusclaw-context');channel.postMessage('context-changed');setTimeout(()=>channel.close(),50)})
    await page.getByRole('heading',{name:'班级资料',exact:true}).waitFor()
    assert.equal(await page.locator('#submission-answer').count(),0)
    assert.ok(!(await page.locator('main').textContent()).includes('旧班私有草稿'))
    assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0])
    report.checks.push({width,zoom,actualZoom,keyboard:'title -> description -> deadline; Enter link activation',passed:['teacher empty/error recovery','field validation zero writes','student 409 draft retained','429 cooldown no automatic write','task error keeps answer','cancel requested truth','task conflict no automatic action','student direct-create zero writes','context change removes old draft','original text escaped','no persistent credentials']})
    await page.close()
  }
  assert.deepEqual(errors,[])
  report.exit_code=0
} catch(error) {
  report.failure=String(error)
  report.applicationErrors=errors
  const page=context.pages().at(-1)
  if(page){report.lastUrl=page.url();report.lastText=await page.locator('body').textContent();await page.screenshot({path:resolve(output,'failure.png'),fullPage:true})}
  throw error
} finally {
  await context.close();await writeFile(resolve(output,'visual-browser.json'),JSON.stringify(report,null,2)+'\n')
}
console.log('Assignment samples and browser UI: PASS ('+report.screenshots.length+' screenshots)')
