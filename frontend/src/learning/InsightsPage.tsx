import { feedbackLink } from './review-links'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Principal } from '../auth/client'
import { classroomTime } from '../components/time'
import { Link, navigate } from '../components/ui'
import type { LearningClient } from './client'
import { insightParams, queryFromURL, stateNames } from './insights'
import type { HelpSource, InsightData, InsightQuery, InsightsView, InsightState } from './insights'
import './insights.css'
import { practiceURL } from './practice'
import './editorial-insights.css'

export function useLocationQuery(){
  const [query,setQuery]=useState(()=>location.search)
  useEffect(()=>{
    function changed(){setQuery(location.search)}
    addEventListener('popstate',changed)
    return ()=>removeEventListener('popstate',changed)
  },[])
  return query
}

function useInsights(client:LearningClient,principal:Principal,params:string,view:InsightsView,revision:number){
  const [result,setResult]=useState<{key:string;data?:InsightData;error?:string}>()
  const key=[principal.class_id,principal.user_id,principal.role,params,view,revision].join(':')
  useEffect(()=>{
    const controller=new AbortController()
    void client.workspace.insights(queryFromURL(new URLSearchParams(params),view),controller.signal).then(data=>{
      if(!controller.signal.aborted)setResult({key,data})
    },err=>{
      if(!controller.signal.aborted)setResult({key,error:err instanceof Error?err.message:'学情暂时无法读取。'})
    })
    return ()=>controller.abort()
  },[client,key,params,view])
  return result?.key===key?result:undefined
}

const subjectName=(name:string)=>name||'待归类学科'
const topicName=(name:string)=>name||'待归类知识点'
const points=(n:number)=>(n/100).toLocaleString('zh-CN',{maximumFractionDigits:2})
const overviewPath=(teacher:boolean)=>teacher?'/app/activity?view=insights':'/app/review?view=insights'

export function HomeInsights({client,principal}:{client:LearningClient;principal:Principal}){
  const [revision,refresh]=useState(0)
  const result=useInsights(client,principal,'days=7','insights',revision)
  const teacher=principal.role==='teacher'
  return <section className="desk-panel insight-home">
    <header><h2>{teacher?'班级学科概览':'我的学情'}</h2><Link to={overviewPath(teacher)}>查看{teacher?'学科概览':'学情分析'}</Link></header>
    {!result?<p role="status">正在读取最近 7 天的反馈…</p>:result.error?<p role="alert">{result.error} <button onClick={()=>refresh(v=>v+1)}>重试</button></p>:
      result.data&&<p>最近 7 天有 <strong>{result.data.subjects.length}</strong> 个学科分组发布了反馈，包含 <strong>{result.data.totals.mistakes}</strong> 项扣分记录。
        {!teacher&&<> 已订正 {result.data.totals.corrected} 项。 <Link to="/app/review?view=notebook">打开错题本</Link></>}</p>}
  </section>
}

type DetailRenderer=(source:HelpSource,returnURL:string)=>ReactNode
type Topic = InsightData['topics'][number]
type Drill = (changes:Partial<InsightQuery>)=>void

function TeacherTopicLedger({data, filters, drill}:{data:InsightData; filters:InsightQuery; drill:Drill}) {
  const [picked, select] = useState<Topic>()
  const [expanded, expand] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const focusRef = useRef<HTMLElement>(null)
  const inScope = data.topics.filter(row =>
    (filters.subject === undefined || row.subject === filters.subject) &&
    (filters.topic === undefined || row.topic === filters.topic))
  const selected = data.topics.find(row => picked && row.subject === picked.subject && row.topic === picked.topic)
    ?? inScope.find(row => row.subject && row.topic && row.mistakes > 0) ?? inScope[0]
  const limit = 10
  const visible = expanded ? data.topics : data.topics.slice(0, limit)
  const rows = selected && !visible.includes(selected) ? [...visible, selected] : visible
  const practice = selected?.subject && selected.topic && selected.mistakes > 0 && filters.days !== 'all'
    ? practiceURL({subject:selected.subject, topic:selected.topic, days:filters.days}) : undefined

  function selectTopic(row:Topic) {
    select(row)
    const list = listRef.current, panel = focusRef.current
    if (list && panel && panel.getBoundingClientRect().top >= list.getBoundingClientRect().bottom) {
      // On a stacked layout the action can be a full screen below a long topic list.
      panel.focus()
    }
  }

  return <section className="editorial-ledger" aria-label="知识点分布">
    <div className="editorial-topic-list" ref={listRef}>
      <div className="editorial-section-title"><h2>知识点明细</h2><span>按扣分项数排序</span></div>
      {rows.length > 0 ? <table>
        <thead><tr><th scope="col">学科与知识点</th><th scope="col">扣分项</th><th scope="col">已订正</th></tr></thead>
        <tbody>{rows.map(row =>
          <tr key={JSON.stringify([row.subject,row.topic])} className={row === selected ? 'is-selected' : undefined}>
            <th scope="row"><button type="button" aria-pressed={row === selected}
              aria-label={subjectName(row.subject)+' · '+topicName(row.topic)} onClick={()=>selectTopic(row)}>
              <span>{subjectName(row.subject)}</span><strong>{topicName(row.topic)}</strong>
            </button></th><td>{row.mistakes}</td><td>{row.corrected}</td>
          </tr>)}</tbody>
      </table> : <p className="editorial-empty">所选时间内暂无扣分知识点。</p>}
      {data.topics.length > limit && <button type="button" className="editorial-more" aria-expanded={expanded}
        onClick={()=>expand(!expanded)}>{expanded ? '收起知识点' : '查看全部 '+data.topics.length+' 个分组'}</button>}
    </div>
    <aside className="editorial-topic-focus" aria-label="当前知识点" ref={focusRef} tabIndex={-1}>
      <div className="editorial-paper-art" aria-hidden="true"><div className="editorial-paper-sheet"><i/><i/><i/></div></div>
      <div className="editorial-focus-copy" aria-live="polite">
        <span className="editorial-overline">{selected ? subjectName(selected.subject)+' / 当前知识点' : '当前知识点'}</span>
        <h3>{selected ? topicName(selected.topic) : '暂无可选知识点'}</h3>
        {selected ? <>
          {selected.mistakes > 0 && <p>{selected.mistakes} 项扣分中，{selected.mistakes === selected.corrected ? '已全部订正' : '还有 '+(selected.mistakes-selected.corrected)+' 项待订正'}。</p>}
          {practice ? <Link to={practice} className="editorial-practice-action">安排复练 <span aria-hidden="true">→</span></Link>
            : <p className="editorial-unavailable">{!selected.subject || !selected.topic ? '补全学科与知识点标注后可安排复练。' : '当前范围内没有可安排复练的扣分项。'}</p>}
          <button type="button" className="editorial-details-action" onClick={()=>drill({subject:selected.subject,topic:selected.topic})}>查看扣分明细</button>
          <button type="button" className="editorial-back-to-list" onClick={()=>
            listRef.current?.querySelector<HTMLButtonElement>('button[aria-pressed=true]')?.focus()}>返回知识点列表</button>
        </> : <p>可调整统计范围，查看其他已发布的反馈。</p>}
      </div>
    </aside>
  </section>
}

export function InsightsPage({client,principal,view,search,renderDetail}:{
  client:LearningClient;principal:Principal;view:InsightsView;search:string;renderDetail?:DetailRenderer
}){
  const [revision,refresh]=useState(0)
  const teacher=principal.role==='teacher', notebook=view==='notebook'
  const path=teacher?'/app/activity':'/app/review'
  const params=new URLSearchParams(search), filters=queryFromURL(params,view)
  const detailOpen=params.has('submission')&&params.has('criterion')&&params.has('publication')
  const previousDetail=useRef(detailOpen)
  useEffect(()=>{
    if(previousDetail.current&&!detailOpen)refresh(v=>v+1)
    previousDetail.current=detailOpen
  },[detailOpen])
  const apiQuery=insightParams(filters).toString()
  const result=useInsights(client,principal,apiQuery,view,revision),data=result?.data
  const [showAllTopics,setShowAllTopics]=useState(false)
  const drillTarget=useRef<string>()
  useEffect(()=>{
    if(data&&drillTarget.current===apiQuery){
      document.getElementById('insight-records')?.scrollIntoView({block:'start'})
      drillTarget.current=undefined
    }
  },[data,apiQuery])
  function url(next:InsightQuery){
    const q=insightParams(next);q.set('view',view)
    return path+'?'+q
  }
  function update(changes:Partial<InsightQuery>){navigate(url({...filters,page:1,...changes}))}
  function drill(changes:Partial<InsightQuery>){
    const next={days:filters.days,page:1,...changes}
    const target=insightParams(next).toString()
    if(target===apiQuery)document.getElementById('insight-records')?.scrollIntoView({block:'start'})
    else drillTarget.current=target
    navigate(url(next))
  }
  const fresh:InsightQuery={days:filters.days,page:1}
  const records=data?.items??[]
  const chosen=records.find(r=>r.submission_id===params.get('submission')&&r.criterion_id===params.get('criterion')&&String(r.publication_version)===params.get('publication'))
  const tags=(data?.topics??[]).filter(t=>filters.subject===undefined||filters.subject===t.subject)
  const topics=[...new Set(tags.map(t=>t.topic))]
  const head=teacher?'班级学科概览':notebook?'错题本':'我的学情分析'
  return <div className={'insight-page'+(teacher?' editorial-insights':'')}>
    {teacher ? <header className="editorial-insight-heading">
      <div><p className="editorial-overline">教学活动 <span aria-hidden="true">/</span> 本班已发布反馈</p>
        <h1>{head}<span aria-hidden="true">.</span></h1></div>
      {data && <dl className="editorial-metrics">
        <div><dt>扣分项</dt><dd><button type="button" onClick={()=>drill({})} aria-label={'查看全部 '+data.totals.mistakes+' 项扣分'}>{data.totals.mistakes}</button></dd></div>
        <div><dt>已订正</dt><dd><button type="button" onClick={()=>drill({state:'corrected'})} aria-label={'查看已订正的 '+data.totals.corrected+' 项扣分'}>{data.totals.corrected}</button></dd></div>
        <div><dt>已标注知识点</dt><dd>{data.topics.filter(row=>row.topic).length}</dd></div>
      </dl>}
    </header> : <header className="journey-heading"><div><h2>{head}</h2>
      <p>{notebook?'从已发布的扣分项回看作答、订正和复测。':'根据本人已发布反馈和复测结果查看进步。'}</p></div>
      <button type="button" onClick={()=>refresh(r=>r+1)}>刷新记录</button></header>}
    {teacher && <nav className="journey-tabs" aria-label="教学活动视图">
      <Link to="/app/activity">教学活动</Link>
      <Link to={overviewPath(teacher)} current={!notebook}>{teacher?'学科概览':'学情分析'}</Link>
      {teacher&&<Link to={practiceURL()}>我安排的复练</Link>}
    </nav>}
    <div className="insight-window"><label>统计范围 <select value={filters.days} onChange={e=>{setShowAllTopics(false);navigate(url({days:e.target.value as InsightQuery['days'],page:1}))}}>
      {notebook&&<option value="all">全部时间</option>}<option value="7">最近 7 天</option><option value="30">最近 30 天</option>
    </select></label>{data&&<small>按反馈发布时间统计，学科与知识点采用教师当前标注。更新于 {classroomTime(data.as_of)}</small>}
      {teacher&&<button type="button" onClick={()=>refresh(r=>r+1)}>刷新记录</button>}</div>
    {!result?<p role="status">正在读取反馈记录…</p>:result.error?<section role="alert" className="journey-empty"><p>{result.error}</p><button onClick={()=>refresh(v=>v+1)}>重新读取</button></section>:data&&<>
      {!notebook&&<>
        {teacher&&<TeacherTopicLedger data={data} filters={filters} drill={drill}/>}
        <section className="insight-section"><h2>{teacher?'本班复测结果':'我的反馈'}</h2><div className="insight-numbers">
          {([['扣分项','mistakes'],['已订正','corrected'],['复测通过','passed'],['仍需练习','needs_practice'],['结果待核对','uncertain'],['暂无评阅结果','unreviewed']] as const).filter(([,k])=>!teacher||k!=='mistakes'&&k!=='corrected').map(([label,k])=>
            <button key={k} onClick={()=>drill({state:k==='mistakes'?undefined:k})}><span>{label}</span><strong>{data.totals[k]}</strong></button>)}
        </div><p className="insight-note">每个扣分评分项计一次，复测取该反馈版本最近一次已评阅结果。</p></section>
        <section className="insight-section"><h2>学科概览</h2>
          {!data.subjects.length?<p>所选时间内暂无已发布的学科反馈。</p>:<div className="subject-cards">{data.subjects.map(s=>
            <button key={s.subject} onClick={()=>drill({subject:s.subject,detail:'all'})} aria-label={'查看'+subjectName(s.subject)+'的评分项'}>
              <strong>{subjectName(s.subject)}</strong><span>{s.assignments} 份作业{teacher?' · '+s.students+' 名学生':''}</span>
              <span>{s.mistakes} 项扣分 · {s.corrected} 项已订正</span>
              {data.topics.some(t=>t.subject===s.subject&&t.topic&&t.mistakes>0)&&<small>{data.topics.filter(t=>t.subject===s.subject&&t.topic&&t.mistakes>0).sort((a,b)=>b.mistakes-a.mistakes).slice(0,2).map(t=>t.topic).join('、')}</small>}
            </button>)}</div>}
        </section>
        {!teacher&&data.topics.length>0&&<section className="insight-section"><h2>知识点分布</h2><div className="topic-chips">{(showAllTopics?data.topics:data.topics.slice(0,10)).map(t=>
          <button key={JSON.stringify([t.subject,t.topic])} onClick={()=>drill({subject:t.subject,topic:t.topic})}>{subjectName(t.subject)} · {topicName(t.topic)} <b>{t.mistakes} 项扣分</b></button>)}
          {data.topics.length>10&&<button onClick={()=>setShowAllTopics(v=>!v)}>{showAllTopics?'收起':'查看其余知识点'}</button>}
        </div></section>}
      </>}
      <section className="insight-section" id="insight-records"><h2>{filters.detail==='all'?'评分项明细':'扣分项明细'}</h2>
        <div className="insight-filters">
          <label>学科<select value={filters.subject===undefined?'*':'='+filters.subject} onChange={e=>update({subject:e.target.value==='*'?undefined:e.target.value.slice(1),topic:undefined})}><option value="*">全部学科</option>{data.subjects.map(s=><option key={s.subject} value={'='+s.subject}>{subjectName(s.subject)}</option>)}</select></label>
          <label>知识点<select value={filters.topic===undefined?'*':'='+filters.topic} onChange={e=>update({topic:e.target.value==='*'?undefined:e.target.value.slice(1),detail:undefined})}><option value="*">全部知识点</option>{topics.map(t=><option key={t} value={'='+t}>{topicName(t)}</option>)}</select></label>
          <label>处理状态<select value={filters.state??''} onChange={e=>update({state:e.target.value as InsightState||undefined,detail:undefined})}><option value="">全部状态</option>{Object.entries(stateNames).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
          <button onClick={()=>navigate(url(fresh))}>清除筛选</button>
        </div><p className="insight-note">当前筛选共 {data.total} 项。每一行对应一个评分项。</p>
        {!records.length?<div className="journey-empty"><h3>没有符合条件的记录</h3><p>可调整时间范围或清除筛选，再查看已发布的反馈。</p></div>:
          <ol className="insight-rows">{records.map(row=>{
            const source={submission:row.submission_id,publication:row.publication_version,criterion:row.criterion_id}
            const target=new URLSearchParams(apiQuery)
            for(const [key,v] of Object.entries(source))target.set(key,String(v))
            target.set('view',view)
            const deduction=row.score<row.max_score
            return <li key={[source.submission,source.publication,source.criterion].join(':')}><div>
              <span className="insight-subject">{subjectName(row.subject)} · {topicName(row.topic)}</span>
              <h3>{row.description}</h3><p>{row.title} · {points(row.score)} / {points(row.max_score)} 分</p>
              <small>反馈{row.published_at?'发布于 '+classroomTime(row.published_at):'发布时间未记录'} · 第 {row.publication_version} 版</small>
              {deduction&&<p className="insight-status">{row.corrected?'已订正':'待订正'}{row.corrected_at&&' · '+classroomTime(row.corrected_at)}<span>{row.recheck_result?stateNames[row.recheck_result]:'暂无已评阅复测'}{row.rechecked_at&&' · '+classroomTime(row.rechecked_at)}</span></p>}
            </div><Link to={teacher?'/app/submissions/'+source.submission:!deduction?feedbackLink(source.submission,url(filters)):path+'?'+target}>{teacher||!deduction?'查看原反馈':'查看并订正'}</Link>
            {chosen===row&&renderDetail&&!teacher&&deduction&&renderDetail(source,url(filters))}
            </li>})}</ol>}
        {data.total>20&&<nav className="assignment-pagination" aria-label="评分项分页"><button disabled={filters.page<=1} onClick={()=>update({page:filters.page-1})}>上一页</button>
          <span>第 {filters.page} / {Math.ceil(data.total/20)} 页</span><button disabled={filters.page*20>=data.total} onClick={()=>update({page:filters.page+1})}>下一页</button></nav>}
      </section>
    </>}
  </div>
}
