import { classroomTime } from '../components/time'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { Principal } from '../auth/client'
import { AuthError } from '../auth/client'
import type { AssignmentClient } from '../assignments/client'
import type { Assignment } from '../assignments/contracts'
import { Link, navigate } from '../components/ui'
import { validId } from '../shared/values'
import type { LearningClient, Publication } from './client'
import type { JourneyPage, ProgressRecord, ReviewRecord } from './journeys'
import { CorrectionForm } from './Feedback'
import {RecheckPanel} from './RecheckPanel'
import {PracticeFromMistake} from './PracticeLinks'
import './journeys.css'
import { InsightsPage, useLocationQuery } from './InsightsPage'
import { currentMistake, helpURL } from './insights'
import { feedbackLink } from './review-links'
import './subject-browser.css'

const points=(n:number)=>(n/100).toLocaleString('zh-CN',{maximumFractionDigits:2})
const date=classroomTime
const failure=(e:unknown)=>e instanceof AuthError?e.message:'暂时无法读取，请重试。'
function selection(q:URLSearchParams){
 const submission=q.get('submission'),criterion=q.get('criterion'),publication=q.get('publication')
 return validId(submission)&&validId(criterion)&&publication&&/^[1-9]\d{0,14}$/.test(publication)&&Number(publication)>=2?{submission,criterion,publication:Number(publication)}:undefined
}
type ReviewProps={client:LearningClient;assignments:AssignmentClient;principal:Principal}
export function ReviewPage(props:ReviewProps){
 const search=useLocationQuery(),params=new URLSearchParams(search),view=params.get('view')
 if(props.principal.role!=='student')return <section className="journey-empty"><h1>我的复习</h1><p>这里是学生本人的复习空间。</p><Link to="/app">返回教学工作台</Link></section>
 const direct=selection(params)
 const current=view==='insights'?'insights':view==='grades'?'grades':'notebook'
 const legacy=view===null&&['assignment_id','from','to','state','page'].some(key=>params.has(key))
 const destination=new URLSearchParams(params)
 for(const key of ['submission','publication','criterion'])destination.delete(key)
 if(!legacy)destination.set('view',current)
 const returnURL='/app/review'+(destination.size?'?'+destination:'')
 return <div className="student-review-workspace">
  <header className="journey-heading"><h1>我的复习</h1></header>
  <nav className="review-workspace-nav" aria-label="我的复习视图">
   <Link to="/app/review?view=notebook" current={current==='notebook'}>错题本</Link>
   <Link to="/app/review?view=grades" current={current==='grades'}>成绩记录</Link>
   <Link to="/app/review?view=insights" current={current==='insights'}>学情分析</Link>
  </nav>
  {direct ? <ReviewDetail key={search} client={props.client} selection={direct} returnURL={returnURL}/>
   : current==='grades'||legacy ? <ReviewRecords {...props}/>
   : <InsightsPage key={current} client={props.client} principal={props.principal} search={search} view={current}/>}
 </div>
}
function ReviewRecords({client,assignments,principal}:ReviewProps){
 const [search,setSearch]=useState(location.search),[revision,reload]=useState(0)
 const [data,setData]=useState<JourneyPage<ReviewRecord|ProgressRecord>>(),[error,setError]=useState('')
 const [options,setOptions]=useState<Assignment[]>([]),[optionPage,setOptionPage]=useState(1),[more,setMore]=useState(false),[optionError,setOptionError]=useState('')
 const q=new URLSearchParams(search),progress=q.get('view')==='grades',chosen=selection(q)
 const base=new URLSearchParams(search);for(const name of ['submission','criterion','publication'])base.delete(name)
 const returnURL='/app/review'+(base.size?'?'+base:'')
 useEffect(()=>{const change=()=>setSearch(location.search);addEventListener('popstate',change);return()=>removeEventListener('popstate',change)},[])
 useEffect(()=>{
  if(principal.role!=='student')return
  const controller=new AbortController();setData(undefined);setError('')
  const query=new URLSearchParams(search);for(const name of ['view','submission','criterion','publication'])query.delete(name);if(progress)query.delete('state')
  void (progress?client.workspace.journeys.progress(query,controller.signal):client.workspace.journeys.review(query,controller.signal)).then(v=>{if(!controller.signal.aborted){if(v.class_id!==principal.class_id)throw new Error();setData(v)}}).catch(e=>{if(!controller.signal.aborted)setError(failure(e))})
  return()=>controller.abort()
 },[client,principal,search,revision,progress])
 useEffect(()=>{
  if(principal.role!=='student')return
  const c=new AbortController();setOptionError('');void assignments.list(optionPage,c.signal).then(v=>{if(!c.signal.aborted){setOptions(old=>optionPage===1?v.items:[...old,...v.items]);setMore(optionPage*20<v.total)}}).catch(()=>{if(!c.signal.aborted)setOptionError('作业选项读取失败，可重新打开此页。')});return()=>c.abort()
 },[assignments,principal,optionPage])
 if(principal.role!=='student')return <section className="journey-empty"><h1>我的复习</h1><p>这里是学生本人的复习空间。你可以从批阅待办查看有权批阅的提交。</p><Link to="/app">返回教学工作台</Link></section>
 function change(name:string,value:string){const next=new URLSearchParams(base);next.set(name,value);if(name!=='page')next.delete('page');navigate('/app/review?'+next)}
 function filter(event:FormEvent<HTMLFormElement>){event.preventDefault();const f=new FormData(event.currentTarget),next=new URLSearchParams();if(progress)next.set('view','grades');for(const key of ['assignment_id','state']){const value=String(f.get(key)??'');if(value&&(!progress||key!=='state'))next.set(key,value)}
  const start=String(f.get('from')??''),end=String(f.get('to')??'');if(!!start!==!!end){setError('请同时选择开始和结束日期。');return}
  if(start&&end){const a=new Date(start+'T00:00:00+08:00'),b=new Date(end+'T00:00:00+08:00');b.setTime(b.getTime()+86400000);if(a>=b||b.getTime()-a.getTime()>366*86400000){setError('时间范围须先后有序，最多一年。');return};next.set('from',a.toISOString());next.set('to',b.toISOString())}
  navigate('/app/review'+(next.size?'?'+next:''))
 }
 const localDay=(v:string|null,end=false)=>v&&Number.isFinite(Date.parse(v))?new Date(Date.parse(v)+8*3600000-(end?86400000:0)).toISOString().slice(0,10):''
 return <div className="review-workspace">
  <header className="journey-heading"><h2>{progress?'成绩记录':'错题本'}</h2><button onClick={()=>reload(v=>v+1)}>刷新记录</button></header>
  <form key={search} className="review-filters" onSubmit={filter}>
   <label>作业<select name="assignment_id" defaultValue={q.get('assignment_id')??''}><option value="">全部作业</option>{q.get('assignment_id')&&!options.some(a=>a.id===q.get('assignment_id'))&&<option value={q.get('assignment_id')!}>作业 {q.get('assignment_id')}</option>}{options.map(a=><option key={a.id} value={a.id}>{a.title}</option>)}</select></label>
   {!progress&&<label>订正状态<select name="state" defaultValue={q.get('state')??'all'}><option value="all">全部状态</option><option value="pending">待订正</option><option value="saved">已保存订正</option></select></label>}
   <label>开始日期<input name="from" type="date" defaultValue={localDay(q.get('from'))}/></label><label>结束日期<input name="to" type="date" defaultValue={localDay(q.get('to'),true)}/></label>
   <button type="submit" className="primary">筛选</button><Link to={progress?'/app/review?view=grades':'/app/review'}>清除筛选</Link>
   {more&&<button type="button" onClick={()=>setOptionPage(n=>n+1)}>加载更多作业选项</button>}
  </form>{optionError&&<p role="status">{optionError}</p>}
  {error?<div role="alert" className="journey-empty"><p>{error}</p><button onClick={()=>reload(n=>n+1)}>重新读取</button></div>:!data?<p role="status">正在读取已发布记录…</p>:<>
   <p className="journey-caption">本班本人 · 当前筛选共 {data.total} {progress?'份已发布成绩':'项失分评分项'} · 更新于 {date(data.as_of)}</p>
   <p className="journey-caption">{progress?'不同作业的满分可能不同；得分比例用于比较记录，不表示知识掌握度。':'这里按评分项整理，不等同于独立题目。保存订正不代表已经掌握。'} 历史发布时间未记录时，按提交时间筛选和排序。</p>
   {!data.items.length?<section className="journey-empty"><h2>{progress?'还没有符合筛选的成绩':'当前没有符合筛选的失分项'}</h2><p>教师发布反馈后，相关记录会出现在这里。你也可以调整筛选范围。</p><Link to="/app/assignments">查看我的作业</Link></section>:progress?<ProgressList items={data.items as ProgressRecord[]} returnURL={returnURL}/>:<div className={'review-columns'+(chosen?' has-detail':'')}>
    <ol className="review-list">{(data.items as ReviewRecord[]).map(item=>{const target=new URLSearchParams(base);target.set('submission',item.submission_id);target.set('publication',String(item.publication_version));target.set('criterion',item.criterion_id);return <li key={item.submission_id+':'+item.publication_version+':'+item.criterion_id} className={chosen?.submission===item.submission_id&&chosen.criterion===item.criterion_id?'selected':''}>
     <div className="review-row-heading"><span className={'review-state '+item.state}>{item.state==='saved'?'已保存订正':'待订正'}</span><strong>{points(item.score)} / {points(item.max_score)} 分</strong></div><h2>{item.description}</h2><p>{item.title}</p><small>提交 {item.submission_id} · 反馈第 {item.publication_version} 版 · {date(item.published_at??item.submitted_at)}{!item.published_at?'（提交时间）':''}</small><Link to={'/app/review?'+target}>{item.state==='saved'?'查看订正与讲解':'开始订正'}</Link>
    </li>})}</ol>
    {chosen&&<ReviewDetail key={chosen.submission+':'+chosen.publication+':'+chosen.criterion+':'+revision} client={client} selection={chosen} returnURL={returnURL}/>}
   </div>}
   {data.total>data.filters.page_size&&<nav className="assignment-pagination" aria-label="复习分页"><button disabled={data.filters.page<=1} onClick={()=>change('page',String(data.filters.page-1))}>上一页</button><span>第 {data.filters.page} 页 / 共 {Math.ceil(data.total/data.filters.page_size)} 页</span><button disabled={data.filters.page*data.filters.page_size>=data.total} onClick={()=>change('page',String(data.filters.page+1))}>下一页</button></nav>}
  </>}
 </div>
}
function ReviewDetail({client,selection:v,returnURL}:{client:LearningClient;selection:{submission:string;publication:number;criterion:string};returnURL:string}){
 const [publication,setPublication]=useState<Publication>(),[error,setError]=useState('')
 useEffect(()=>{const c=new AbortController();void client.grade(v.submission,c.signal).then(g=>{if(c.signal.aborted)return;const current=currentMistake(g,v);if(!current)throw new Error('changed');setPublication(current)}).catch(e=>{if(!c.signal.aborted)setError(e instanceof AuthError?e.message:'这份反馈已经更新，请返回列表并刷新记录。')});return()=>c.abort()},[client,v.submission,v.publication,v.criterion])
 return <section className="review-detail" aria-label="订正详情"><header><h2>理解这次失分</h2><Link to={returnURL}>返回列表</Link></header><Link to={feedbackLink(v.submission, '/app/review'+location.search)}>查看完整答案、附件和反馈</Link>
  {error?<p role="alert">{error}</p>:publication?<><p className="review-comment">教师反馈：{publication.review.reason}</p><Link to={helpURL(v)}>我卡住了</Link><CorrectionForm client={client} submission={v.submission} publication={v.publication} criterion={v.criterion}/></>:<p role="status">正在核对当前反馈…</p>}
  {publication&&!error&&<PracticeFromMistake api={client.workspace.practice} source={v}/>}
  <RecheckPanel key={v.submission+':'+v.publication+':'+v.criterion} client={client.workspace.rechecks} submission={v.submission} publication={v.publication} criterion={v.criterion} sourceValid={!!publication&&!error}/>
 </section>
}
function ProgressList({items,returnURL}:{items:ProgressRecord[];returnURL:string}){
 return <section className="progress-records" aria-label="已发布成绩趋势"><h2>本页成绩走势</h2><p className="journey-caption">每条保留原满分，条形长度表示得分占满分的比例。按最近记录优先显示。</p><ol>{items.map(item=><li key={item.submission_id}><div><Link to={feedbackLink(item.submission_id,returnURL)}>{item.title}</Link><small>第 {item.attempt} 次提交 · 评分标准第 {item.rubric_version} 版 · 反馈第 {item.publication_version} 版</small><small>{item.published_at?'发布于 ':'发布时间未记录；提交于 '}{date(item.published_at??item.submitted_at)}</small></div><div className="progress-score"><strong>{points(item.score)} / {points(item.max_score)} 分</strong><meter min={0} max={item.max_score} value={item.score} aria-label={item.title+'得分比例'}/></div></li>)}</ol></section>
}
