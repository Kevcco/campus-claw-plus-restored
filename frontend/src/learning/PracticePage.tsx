import { useEffect, useRef, useState } from 'react'
import type { CatalogClient } from '../materials/catalog'
import type { Material } from '../materials/contracts'
import { Link, navigate } from '../components/ui'
import { classroomTime } from '../components/time'
import { validId } from '../shared/values'
import { AuthError } from '../auth/client'
import { practiceURL } from './practice'
import type { PracticeClient, PracticeDraft, PracticeForm, PracticeQuestion, PracticeScope, PracticeSuggestion, Recipient } from './practice'
import { usePracticeRead } from './PracticeLinks'
import './practice.css'

type Materials=CatalogClient['materials']
const blankQuestion=():PracticeQuestion=>({text:'',criterion:'',max_score:1000})
const blankForm=(scope:PracticeScope):PracticeForm=>({...scope,title:scope.topic+'复练',deadline:'',questions:[],students:[],material_id:'',material_version:0})
function asForm(d:PracticeDraft):PracticeForm{
  const {id:_id,version:_version,assignment_id:_assignment,...fields}=d
  return fields
}
function localDate(time:string){
  if(!time)return ''
  const date=new Date(time)
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16)
}
const newKey=()=>crypto.randomUUID().replaceAll('-','')
export function PracticePage({api,materials,search}:{api:PracticeClient;materials:Materials;search:string}){
  const params=new URLSearchParams(search),draftId=params.get('draft'),topic=params.get('topic'),subject=params.get('subject')
  if(draftId && validId(draftId))return <SavedDraft key={draftId} api={api} materials={materials} draftId={draftId}/>
  if(topic&&subject)return <PracticeEditor key={search} api={api} materials={materials}
    initial={blankForm({subject,topic,days:params.get('days')==='30'?'30':'7',as_of:''})}/>
  return <DraftList api={api}/>
}
function DraftList({api}:{api:PracticeClient}){
  const [page,setPage]=useState(1)
  const {result,retry}=usePracticeRead(s=>api.drafts(page,s),String(page))
  return <div className="practice-page"><Link to="/app/activity?view=insights">返回学科概览</Link>
    <header className="practice-title"><h1>我安排的复练</h1>
      <p>从学科概览选定知识点后，可以布置新的复练。</p></header>
    {!result?<p role="status">正在读取…</p>:result.error?<p role="alert">{result.error.message} <button onClick={retry}>重试</button></p>:
      <ul className="practice-drafts">{result.data?.items.map(d=><li key={d.id}><Link to={d.assignment_id?'/app/assignments/'+d.assignment_id:practiceURL(undefined,d.id)}>{d.title||d.topic+'复练'}</Link>
        <span>{d.assignment_id?'已发布':'草稿'} · {d.students.length} 人</span></li>)}</ul>}
    {result?.data?.total===0&&<p>还没有保存的复练。</p>}
    {result?.data&&result.data.total>20&&<div className="practice-actions"><button disabled={page===1} onClick={()=>setPage(n=>n-1)}>上一页</button><span>{page} / {Math.ceil(result.data.total/20)}</span><button disabled={page*20>=result.data.total} onClick={()=>setPage(n=>n+1)}>下一页</button></div>}
  </div>
}
function SavedDraft({api,materials,draftId}:{api:PracticeClient;materials:Materials;draftId:string}){
  const {result,retry}=usePracticeRead(s=>api.get(draftId,s),draftId)
  if(!result?.data)return <section className="practice-page"><Link to={practiceURL()}>返回我的复练</Link>
    {result?.error?<p role="alert">{result.error.message} <button onClick={retry}>重试</button></p>:<p role="status">正在读取草稿…</p>}</section>
  const d=result.data
  if(d.assignment_id)return <p>此复练已发布。 <Link to={'/app/assignments/'+d.assignment_id}>查看作业与进度</Link></p>
  return <PracticeEditor api={api} materials={materials} savedDraft={d} initial={asForm(d)}/>
}

function PracticeEditor({api,materials,initial,savedDraft}:{api:PracticeClient;materials:Materials;initial:PracticeForm;savedDraft?:PracticeDraft}){
  const [form,setForm]=useState(initial),[page,setPage]=useState(1)
  const [stamp,setStamp]=useState(initial.as_of),[round,newRound]=useState(0)
  const [draft,setDraft]=useState(savedDraft),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('')
  const [suggestion,setSuggestion]=useState<PracticeSuggestion>(),[confirm,setConfirm]=useState(false)
  const generationKey=useRef<{version:number;key:string}>()
  const lastSaved=useRef(savedDraft?JSON.stringify(initial):undefined)
  const lock=useRef(false),life=useRef(new AbortController()),publishKey=useRef<{version:number;key:string}>()
  const [materialPage,setMaterialPage]=useState(1)
  const guide=usePracticeRead(s=>materials.list(materialPage,s),String(materialPage))
  const [knownGuide,setKnownGuide]=useState<Material>()
  const candidates=usePracticeRead(s=>api.candidates({...initial,as_of:stamp},page,s),[initial.subject,initial.topic,initial.days,page,round].join(':'))
  const rows=candidates.result?.data
  useEffect(()=>{if(rows?.as_of&&!stamp){setStamp(rows.as_of);setForm(f=>({...f,as_of:rows.as_of}))}},[rows?.as_of,stamp])
  useEffect(()=>{life.current=new AbortController();return()=>life.current.abort()},[])
  function update<V extends keyof PracticeForm>(field:V,value:PracticeForm[V]){
    setForm(f=>({...f,[field]:value}));setConfirm(false);setError('');setMessage('')
  }
  function setQuestion(i:number,next:Partial<PracticeQuestion>){
    update('questions',form.questions.map((q,index)=>index===i?{...q,...next}:q))
  }
  function refreshCandidates(){
    setForm(f=>({...f,students:[],as_of:''}));setStamp('');setPage(1);newRound(n=>n+1)
    setConfirm(false);setMessage('请根据更新后的扣分依据重新选人。')
  }
  function choose(r:Recipient,selected:boolean){
    update('students',selected?[...form.students,r]:form.students.filter(s=>s.student_id!==r.student_id))
  }
  function publicationProblem(){
    if(!form.students.length)return '请至少选择一名学生。'
    if(!form.questions.length||form.questions.some(q=>!q.text.trim()||!q.criterion.trim()||q.max_score<1))return '请填写每道题的题目、评分标准和正数分值。'
    if(form.questions.reduce((total,q)=>total+q.max_score,0)>100000)return '两道题的满分合计须在 1000 分以内。'
    if(!form.deadline||Date.parse(form.deadline)<=Date.now())return '请选择将来的截止时间。'
    return ''
  }
  async function run(action:'save'|'generate'|'publish'){
    if(lock.current)return
    if(!form.as_of||!form.title.trim()){setError('请等待候选名单读完，并填写标题。');return}
    if(action==='generate'&&!form.material_id){setError('请先选择本班已就绪的讲义。');return}
    if(action==='publish'){const issue=publicationProblem();if(issue){setError(issue);return}}
    lock.current=true;setBusy(true);setMessage('');setError('')
    const signal=life.current.signal
    // Empty, untouched question rows are not sent as unfinished scored items.
    const input={...form,questions:form.questions.filter(q=>q.text.trim()||q.criterion.trim())}
    try{
      let current=draft
      if(!current||JSON.stringify(input)!==lastSaved.current){
        current=await api.save(current?.id??'',current?.version??0,input,signal)
        if(signal.aborted)return
        setDraft(current);lastSaved.current=JSON.stringify(input)
        if(!draft)history.replaceState(history.state,'',practiceURL(undefined,current.id))
      }
      if(action==='save')setMessage('草稿已保存，可从「我安排的复练」继续。')
      if(action==='generate'){
        setSuggestion(undefined)
        if(generationKey.current?.version!==current.version)generationKey.current={version:current.version,key:newKey()}
        const result=await api.generate(current.id,current.version,generationKey.current.key,signal)
        if(!signal.aborted){setSuggestion(result);setMessage('题目建议已生成，采用前请核对讲义依据。')}
      }
      if(action==='publish'){
        if(publishKey.current?.version!==current.version)publishKey.current={version:current.version,key:newKey()}
        const assignment=await api.publish(current.id,current.version,publishKey.current.key,signal)
        if(!signal.aborted)navigate('/app/assignments/'+assignment)
      }
    }catch(reason){
      if(!signal.aborted){
        let detail=reason instanceof Error?reason.message:'请求未完成，请重试。'
        if(reason instanceof AuthError&&reason.status===409){
          if(action==='publish')detail+=' 请重新核对候选名单。如另一窗口已保存草稿，请先复制希望保留的修改，再打开已保存版本。'
          if(action==='save')detail+=' 编辑内容仍在当前页面，可与另一窗口的已保存版本核对。'
        }
        setError(detail)
      }
    }finally{lock.current=false;if(!signal.aborted)setBusy(false)}
  }
  const selectedIds=new Set(form.students.map(r=>r.student_id))
  const guides=(guide.result?.data?.items??[]).filter(m=>m.index_status==='ready')
  const currentGuide=guides.find(m=>m.id===form.material_id)||knownGuide
  const editRow=(q:PracticeQuestion,i:number)=><fieldset className="practice-question" key={i}><legend>第 {i+1} 题</legend>
    <label>题目<textarea value={q.text} onChange={e=>setQuestion(i,{text:e.target.value})} rows={3}/></label>
    <label>评分标准<textarea value={q.criterion} onChange={e=>setQuestion(i,{criterion:e.target.value})} rows={2}/></label>
    <label>满分（分）<input type="number" min="0.01" max="1000" step="0.01" value={q.max_score/100||''} onChange={e=>setQuestion(i,{max_score:Math.round(Number(e.target.value)*100)})}/></label>
    <button type="button" onClick={()=>update('questions',form.questions.filter((_,j)=>j!==i))}>移除第 {i+1} 题</button></fieldset>
  return <div className="practice-page">
    <div className="practice-nav" role="navigation" aria-label="复练导航"><Link to="/app/activity?view=insights">学科概览</Link><Link to={practiceURL()}>我安排的复练</Link></div>
    <header className="practice-title"><h1>布置知识点复练</h1>
      <p>{form.subject} · {form.topic} · 最近 {form.days} 天的扣分反馈</p></header>
    <fieldset disabled={busy} className="practice-fields"><section className="practice-roster"><header><h2>选择学生</h2><span>已选 {form.students.length} 人</span></header>
      {!candidates.result?<p role="status">正在读取扣分依据…</p>:candidates.result.error?<p role="alert">{candidates.result.error.message} <button onClick={candidates.retry}>重试</button></p>:
        rows&&!rows.items.length?<p>这一时间范围内没有符合条件的学生。</p>:<ul className="practice-candidates">{rows?.items.map(r=><li key={r.student_id}>
          <label className="practice-recipient"><input type="checkbox" checked={selectedIds.has(r.student_id)} onChange={e=>choose(r,e.target.checked)}/><span>{r.name||'学生 '+r.student_id}</span></label>
          <details><summary>{r.sources.length} 项扣分依据</summary><ul>{r.sources.map(s=><li key={s.submission_id+':'+s.criterion_id+':'+s.publication_version}>
            <Link to={'/app/submissions/'+s.submission_id}>{s.title} · {s.description}</Link> · 反馈第 {s.publication_version} 版</li>)}</ul></details>
        </li>)}</ul>}
      {rows&&rows.total>20&&<div className="practice-actions"><button disabled={page<=1} onClick={()=>setPage(n=>n-1)}>上一页</button><span>{page} / {Math.ceil(rows.total/20)}</span><button disabled={page*20>=rows.total} onClick={()=>setPage(n=>n+1)}>下一页</button></div>}
      <button onClick={refreshCandidates}>更新名单并重新选择</button>
    </section>
    <section className="practice-compose"><h2>准备题目</h2><label>复练标题<input value={form.title} maxLength={200} onChange={e=>update('title',e.target.value)}/></label>
      <label>出题讲义（可选）<select value={form.material_id} onChange={e=>{
        const selected=guides.find(m=>m.id===e.target.value)
        setKnownGuide(selected);setSuggestion(undefined);setConfirm(false)
        setForm(f=>({...f,material_id:selected?.id??'',material_version:selected?.version??0}))
      }}><option value="">手工编题</option>{form.material_id&&!guides.some(m=>m.id===form.material_id)&&<option value={form.material_id}>{currentGuide?.title||'已选讲义 '+form.material_id}</option>}
        {guides.map(m=><option key={m.id} value={m.id}>{m.title}</option>)}</select></label>
      {guide.result?.error&&<p role="alert">{guide.result.error.message} <button onClick={guide.retry}>重试</button></p>}
      <div className="practice-actions">{materialPage>1&&<button onClick={()=>setMaterialPage(n=>n-1)}>上一页讲义</button>}
        {materialPage*20<(guide.result?.data?.total??0)&&<button onClick={()=>setMaterialPage(n=>n+1)}>下一页讲义</button>}
        <button disabled={!form.material_id||!form.as_of} onClick={()=>void run('generate')}>从讲义生成题目建议</button></div>
      {suggestion&&<aside className="practice-suggestion"><h3>待采用的建议</h3><Link to={'/app/materials/'+suggestion.material_id}>查看讲义 · 第 {suggestion.material_version} 版</Link>
        <blockquote>{suggestion.excerpt}</blockquote><ol>{suggestion.questions.map((q,i)=><li key={i}>{q.text}<p>评分标准 · {q.criterion}（{q.max_score/100} 分）</p></li>)}</ol>
        <button onClick={()=>{update('questions',suggestion.questions);setSuggestion(undefined)}}>采用建议{form.questions.length?'并替换当前题目':''}</button></aside>}
      {form.questions.map(editRow)}{form.questions.length<2&&<button onClick={()=>update('questions',[...form.questions,blankQuestion()])}>添加一道题</button>}
      <label>截止时间（本机时间）<input type="datetime-local" value={localDate(form.deadline)} onChange={e=>update('deadline',e.target.value?new Date(e.target.value).toISOString():'')}/></label>
    </section>
    <div className="practice-actions"><button disabled={!form.as_of} onClick={()=>void run('save')}>保存草稿</button>
      <button className="primary" disabled={!form.as_of||confirm||!form.students.length} onClick={()=>{const problem=publicationProblem();setError(problem);if(!problem)setConfirm(true)}}>核对发布名单</button></div>
    {confirm&&<section className="practice-confirm"><h2>确认发布</h2><p>{form.title} · {form.questions.length} 道题 · 截止 {classroomTime(form.deadline)}</p><p>{form.students.length} 名学生 · {form.students.map(s=>s.name||s.student_id).join('、')}</p>
      <div className="practice-actions"><button onClick={()=>setConfirm(false)}>返回编辑</button><button className="primary" onClick={()=>void run('publish')}>确认发布给这 {form.students.length} 人</button></div></section>}
    </fieldset>
    {busy&&<p role="status">正在处理，请稍候…</p>}{message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
  </div>
}
