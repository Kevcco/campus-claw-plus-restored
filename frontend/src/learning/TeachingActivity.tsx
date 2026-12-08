import {useEffect,useState} from 'react'
import type {LearningClient} from './client'
import type {Principal} from '../auth/client'
import {Link} from '../components/ui'
import {classroomTime,fullClassroomTime} from '../components/time'
import {parseTeachingActivity,type TeachingActivityData} from './teaching-activity'
import './teaching-activity.css'
import { InsightsPage, useLocationQuery } from './InsightsPage'

const kinds={all:'全部活动',assignment:'布置作业',submission:'学生提交',publication:'发布反馈',grading:'批改调用',indexing:'索引调用'}
const states={all:'全部状态',succeeded:'已完成',failed:'失败',unknown:'结果未知',running:'进行中'}
import { PracticePage } from './PracticePage'
import type { CatalogClient } from '../materials/catalog'

export function TeachingActivity({client,principal,materials}:{client:LearningClient;principal:Principal;materials:CatalogClient['materials']}){
 const search=useLocationQuery()
 if(principal.role==='teacher'&&new URLSearchParams(search).get('view')==='practice')return <PracticePage api={client.workspace.practice} materials={materials} search={search}/>
 if(principal.role==='teacher'&&new URLSearchParams(search).get('view')==='insights')return <InsightsPage client={client} principal={principal} view="insights" search={search}/>
 return <ActivityLog client={client} principal={principal}/>
}
function ActivityLog({client,principal}:{client:LearningClient;principal:Principal}){
 const [days,setDays]=useState(7),[kind,setKind]=useState('all'),[state,setState]=useState('all'),[page,setPage]=useState(1),[revision,reload]=useState(0)
 const [data,setData]=useState<TeachingActivityData>(),[failed,setFailed]=useState(false)
 useEffect(()=>{
  const c=new AbortController();setData(undefined);setFailed(false)
  if(principal.role==='teacher')void client.workspace.journeys.activity(new URLSearchParams({days:String(days),kind,state,page:String(page)}),c.signal)
   .then(value=>{if(!c.signal.aborted&&value.class_id===principal.class_id)setData(parseTeachingActivity(value))})
   .catch(()=>{if(!c.signal.aborted)setFailed(true)})
  return ()=>c.abort()
 },[client,principal.user_id,principal.class_id,principal.role,days,kind,state,page,revision])
 if(principal.role!=='teacher')return <p role="alert">教学活动仅供任课教师查看。</p>
 function choose(k:string,s='all'){setKind(k);setState(s);setPage(1)}
 return <div className="teaching-activity"><header className="journey-heading"><div><h1>教学活动</h1><p>当前班级中你布置的作业，以及你发起的资料索引调用。</p></div><button onClick={()=>reload(x=>x+1)}>刷新</button></header>
  <nav className="insight-links" aria-label="教学概览"><Link to="/app/activity?view=insights">班级学科概览</Link></nav>
  <div className="review-filters"><label>时间范围<select value={days} onChange={e=>{setDays(Number(e.target.value));setPage(1)}}><option value={7}>最近 7 天</option><option value={30}>最近 30 天</option></select></label><label>活动类型<select value={kind} onChange={e=>choose(e.target.value)}>{Object.entries(kinds).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label><label>状态<select value={state} onChange={e=>choose(kind,e.target.value)}>{Object.entries(states).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label></div>
  {failed?<p role="alert">教学活动暂时无法读取，请重试。原有作业和批阅入口仍可使用。</p>:!data?<p role="status">正在读取教学记录…</p>:<>
   <p className="journey-caption">统计时间：{classroomTime(data.from)} — {classroomTime(data.as_of)}；截至本次读取。</p>
   <div className="activity-stats">{[['布置作业',data.counts.assignments,'assignment'],['收到提交',data.counts.submissions,'submission'],['发布反馈',data.counts.publications,'publication']].map(([label,n,k])=><button key={k} onClick={()=>choose(String(k))}><span>{label}</span><strong>{n}</strong><small>查看记录</small></button>)}</div>
   <section className="activity-summary"><h2>模型执行情况</h2><p>共 {data.counts.attempts} 次调用尝试；已结束 {data.counts.ended} 次，其中完成 {data.counts.succeeded} 次。完成率 {data.counts.ended?`${(100*data.counts.succeeded/data.counts.ended).toFixed(1)}%`:'暂无'}，不代表答案或评分正确率。</p><div className="activity-outcomes">{(['failed','unknown','running'] as const).map(s=><button key={s} onClick={()=>choose('all',s)}>{states[s]} {data.counts[s]} 次</button>)}</div><p className="journey-caption">已知输入 {data.counts.input_tokens} / 输出 {data.counts.output_tokens} tokens；{data.counts.missing_usage} 次用量不完整。费用与调用耗时未完整留存，显示为未知。</p></section>
   <details className="activity-definition"><summary>统计口径与历史缺失</summary><p>时间范围为最近 {days} × 24 小时，按作业、提交和当前反馈发布时间统计。调用按所属任务的创建时间归组，每个已发送尝试分别计数；同一索引任务可能对应多次调用。进行中不计入完成率分母，结果未知计入已结束且不算完成。历史批阅草稿没有可靠的保存时间，因此不推测近期批阅次数。</p><p>当前有 {data.undated_reviews} 份无保存时间的批阅草稿、{data.undated_publications} 份无发布时间的历史反馈，未计入窗口活动。个人对话和技能试用不在统计范围。</p><Link to="/app/assignments">到作业管理查看批阅记录</Link></details>
   <section className="activity-records"><h2>活动记录 <small>共 {data.total} 条</small></h2>{data.items.length===0?<p>此范围没有活动记录。</p>:<ul>{data.items.map((item,i)=><li key={`${page}:${i}`}><div><span className="activity-kind">{kinds[item.kind]}</span><Link to={item.kind==='assignment'?`/app/assignments/${item.object_id}`:item.kind==='indexing'?'/app/materials':`/app/submissions/${item.object_id}`}>{item.title}</Link><small><time dateTime={item.at} title={fullClassroomTime(item.at)}>{classroomTime(item.at)}</time> · {states[item.state]}</small></div><p>{item.kind==='grading'||item.kind==='indexing'?`输入 ${item.input_tokens??'未知'} / 输出 ${item.output_tokens??'未知'} tokens`:'业务记录'}<small>耗时 {item.duration_ms===null?'未知':`${item.duration_ms} ms`}</small></p></li>)}</ul>}<nav aria-label="活动记录分页"><button disabled={page===1} onClick={()=>setPage(x=>x-1)}>上一页</button><span>第 {page} 页</span><button disabled={page*data.filters.page_size>=data.total} onClick={()=>setPage(x=>x+1)}>下一页</button></nav></section>
  </>}
 </div>
}
