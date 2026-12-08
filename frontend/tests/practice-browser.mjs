/** Real classroom bundle and session transport, with synthetic HTTP responses. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {startPreview} from '../build.mjs'

const args=Object.fromEntries(Array.from({length:(process.argv.length-2)/2},(_,i)=>[process.argv[2*i+2],process.argv[2*i+3]]))
const {chromium}=createRequire(import.meta.url)(args['--playwright']||'playwright')
const output=resolve(args['--output']||'output/practice-browser')
await mkdir(output,{recursive:true})
process.env.CAMPUS_LEARNING_UI='1'
const server=await startPreview({mode:'development',port:0})
let browser
const origin='http://127.0.0.1:'+server.port,checks=[]
try{
  browser=await chromium.launch({headless:true,executablePath:args['--chromium']})
  for(const width of [1440,360]){
    const page=await browser.newPage({viewport:{width,height:900}})
    page.setDefaultTimeout(6000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    let actor='teacher',draft,posted=0,stale=true,generated=0,questionRequests=0,withdrawn=false
    const source={submission_id:'9',publication_version:2,criterion_id:'1',rubric_version:1,title:'随堂测验',description:'能写出通分步骤'}
    const as_of=new Date().toISOString(), student={student_id:'5',name:'练习甲',sources:[source]}
    const practice='/api/v1/learning-workspace/practice/'
    const question={text:'把两个分数化为同分母。',criterion:'通分步骤正确',max_score:1000}
    const deny=(code,message)=>({error:{code,message,fields:[],details:null},request_id:'a'.repeat(32)})
    const principal=()=>({user_id:actor==='teacher'?'4':'5',class_id:'2',role:actor,session_id:'b'.repeat(32),session_version:1,expires_at:new Date(Date.now()+900000).toISOString()})
    await page.route('**/api/v1/**',async route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname
      const reply=(json,status=200)=>route.fulfill({status,json})
      if(path.endsWith('/csrf'))return reply({csrf_token:'c'.repeat(32)})
      if(path.endsWith('/refresh'))return reply({access_token:'fixture-token',token_type:'Bearer',expires_in:900,principal:principal()})
      if(path.endsWith('/me'))return reply(principal())
      if(path==='/api/v1/classroom/context'){
        const classroom={id:'2',name:'七年级二班'}
        return reply({version:1,display_name:actor==='teacher'?'陈老师':'练习甲',current_class:classroom,classes:[classroom]})
      }
      if(path==='/api/v1/materials')return reply({page:1,total:1,page_size:20,items:[{id:'8',version:1,title:'通分讲义',size_bytes:10,index_status:'ready',created_at:as_of}]})
      if(path.endsWith('/learning-workspace/insights'))return reply({days:'7',page:1,total:0,as_of,totals:{mistakes:1,corrected:0,passed:0,needs_practice:0,uncertain:0,unreviewed:1},
        subjects:[{subject:'数学',students:1,assignments:1,mistakes:1,corrected:0}],topics:[{subject:'数学',topic:'通分',mistakes:1,corrected:0}],items:[]})
      if(path===practice+'candidates')return reply({as_of,page:1,total:1,items:[student]})
      if(path===practice+'drafts'&&req.method()==='GET')return reply({page:1,total:draft?1:0,items:draft?[draft]:[]})
      if((path===practice+'drafts'||path===practice+'drafts/7')&&req.method()!=='GET'){
        const {expected_version,...fields}=req.postDataJSON()
        assert.equal(expected_version,draft?.version||0)
        draft={...fields,id:'7',assignment_id:'',version:expected_version+1}
        return reply(draft)
      }
      if(path===practice+'drafts/7')return reply(draft)
      if(path===practice+'drafts/7/generate'){generated++;return reply({questions:[question],material_id:'8',material_version:1,excerpt:'先找到公分母。',offset:0})}
      if(path===practice+'drafts/7/publish'){
        questionRequests++
        if(stale){stale=false;return reply(deny('PRACTICE_SELECTION_CHANGED','请重新核对学生 ID 5'),409)}
        posted++;draft.assignment_id='15';return reply({assignment_id:'15'})
      }
      if(path==='/api/v1/assignments/15')return reply({id:'15',class_id:'2',teacher_id:'4',title:draft.title,description:question.text,deadline:draft.deadline,version:1,created_at:as_of})
      if(path===practice+'assignments/15')return reply({assignment_id:'15',students:[{student_id:'5',name:'练习甲',state:'published',sources:[{...source,available:!withdrawn}],submissions:[{submission_id:'10',published:true}]}]})
      if(path===practice+'from/9/2/1')return reply({items:[{assignment_id:'15',title:draft.title}]})
      if(path==='/api/v1/submissions/9/grade')return reply({submission_id:'9',published:{original_answer:'1/2',review:{version:2,reason:'还需检查公分母',items:[{criterion_id:'1',description:'通分',max_score:1000,score:500}],max_total:1000,total_score:500}}})
      if(path==='/api/v1/submissions/10')return reply({id:'10',assignment_id:'15',assignment_version:1,student_id:'5',answer:'先通分再比较。',task_id:'25',created_at:as_of})
      if(path==='/api/v1/submissions/10/grade')return reply({submission_id:'10',published:{original_answer:'先通分再比较。',review:{version:2,reason:'这次的通分过程完整。',items:[{criterion_id:'1',description:question.criterion,max_score:1000,score:1000}],max_total:1000,total_score:1000}}})
      return reply(deny('NOT_FOUND','暂无记录'),404)
    })
    await page.goto(origin+'/app/activity?view=insights')
    await page.getByRole('button',{name:/数学 · 通分/}).click()
    await page.getByRole('link',{name:/安排复练/}).click()
    await page.getByRole('button',{name:'保存草稿'}).click()
    await page.getByText(/草稿已保存/).waitFor()
    assert.deepEqual(draft.students,[]);assert.deepEqual(draft.questions,[])
    await page.reload()
    assert.ok(await page.getByRole('button',{name:'核对发布名单'}).isDisabled())
    await page.getByLabel('练习甲').check()
    await page.getByLabel('出题讲义').selectOption('8')
    await page.getByRole('button',{name:'从讲义生成题目建议'}).click()
    await page.getByRole('button',{name:'采用建议',exact:true}).click()
    await page.getByLabel('截止时间').fill('2037-12-10T12:30')
    await page.getByRole('button',{name:'保存草稿'}).click()
    await page.getByText(/草稿已保存/).waitFor()
    await page.reload()
    assert.equal(await page.getByRole('textbox',{name:'题目',exact:true}).inputValue(),question.text)
    await page.getByRole('button',{name:'核对发布名单'}).click()
    await page.getByRole('button',{name:'确认发布给这 1 人'}).click()
    await page.getByText(/请重新核对学生 ID 5.*重新核对候选名单/).waitFor()
    assert.equal(posted,0)
    assert.equal(await page.getByRole('textbox',{name:'题目',exact:true}).inputValue(),question.text)
    await page.getByRole('button',{name:'更新名单并重新选择'}).click()
    await page.getByLabel('练习甲').check()
    await page.getByRole('button',{name:'核对发布名单'}).click()
    await page.locator('.desk-topbar .classroom-name').filter({hasText:'七年级二班'}).waitFor({state:'attached'})
    assert.equal(await page.getByText('班级名称暂时无法读取。').count(),0)
    const selection=await page.getByRole('checkbox',{name:student.name}).evaluate(input=>{
      const label=input.labels[0], card=label.closest('section').getBoundingClientRect(), row=label.closest('li').getBoundingClientRect()
      const box=input.getBoundingClientRect(), range=document.createRange()
      range.selectNodeContents(label.querySelector('span'))
      const name=range.getBoundingClientRect()
      const within=(item,parent)=>item.left>=parent.left&&item.right<=parent.right&&item.top>=parent.top&&item.bottom<=parent.bottom
      return {boxWidth:box.width,boxHeight:box.height,nameLines:range.getClientRects().length,
        nameWidth:name.width,nameHeight:name.height,inside:[box,name].every(item=>within(item,card)&&within(item,row)),
        aligned:name.left>=box.right&&Math.abs((name.top+name.bottom-box.top-box.bottom)/2)<=3}
    })
    assert.ok(selection.boxWidth>=14&&selection.boxWidth<=24&&selection.boxHeight>=14&&selection.boxHeight<=24,
      'checkbox dimensions at '+width+'px: '+JSON.stringify(selection))
    assert.ok(selection.inside&&selection.aligned&&selection.nameLines===1&&selection.nameWidth>selection.nameHeight,
      'candidate name must fit beside its checkbox at '+width+'px: '+JSON.stringify(selection))
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
    await page.screenshot({path:resolve(output,'confirm-'+width+'.png'),fullPage:true})
    await page.getByRole('button',{name:'确认发布给这 1 人'}).click()
    await page.getByRole('heading',{name:'复练完成情况'}).waitFor()
    assert.equal(posted,1);assert.equal(generated,1);assert.equal(questionRequests,2)
    actor='student'
    await page.reload()
    await page.getByRole('heading',{name:'我的复练记录'}).waitFor()
    await page.getByRole('link',{name:/原错题 · 评分项/}).click()
    await page.getByRole('heading',{name:'老师安排的复练'}).waitFor()
    await page.getByRole('link',{name:'通分复练',exact:true}).click()
    await page.getByRole('heading',{name:'我的复练记录'}).waitFor()
    withdrawn=true
    await page.reload()
    await page.getByText('原错题反馈已更新或不可用').waitFor()
    assert.equal(await page.getByRole('link',{name:/原错题 · 评分项/}).count(),0)
    await page.getByRole('link',{name:/提交 10 · 查看已发布反馈/}).click()
    await page.getByText('这次的通分过程完整。',{exact:true}).waitFor()
    await page.getByRole('link',{name:'返回所属作业与提交记录'}).click()
    await page.getByRole('heading',{name:'我的复练记录'}).waitFor()
    assert.deepEqual(errors,[])
    checks.push({width,roles:['teacher','student'],selection,classroom:'七年级二班',generated,published:posted,emptyDraftRestored:true,staleConflictPreservesEdits:true,crossLinks:true,withdrawnOriginHidden:true,practiceFeedbackOpened:true})
    await page.close()
  }
  await writeFile(resolve(output,'results.json'),JSON.stringify({fixture:'synthetic HTTP',checks},null,2))
  console.log(JSON.stringify(checks))
}finally{await browser?.close();await server.close()}
