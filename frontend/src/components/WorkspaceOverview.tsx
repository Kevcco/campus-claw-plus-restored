import { roleCopy } from './role-copy'
import { Icon } from './Icon'
import { classroomTime, fullClassroomTime } from './time'
import { useEffect, useState } from 'react'
import type { Principal } from '../auth/client'
import type { LearningClient } from '../learning/client'
import type { Overview } from '../learning/workspace'
import { Link } from './ui'
import '../learning/journeys.css'
import { FeedbackQueuePanel } from '../learning/FeedbackQueue'
import { HomeInsights } from '../learning/InsightsPage'

export function WorkspaceOverview({ principal, client, learning }: { principal: Principal; client: { workspace: Pick<LearningClient['workspace'], 'overview'> }; learning?:LearningClient }) {
  const teacher=principal.role==='teacher'
  const [data,setData]=useState<Overview>()
  const [failed,setFailed]=useState(false),[revision,reload]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    setData(undefined);setFailed(false)
    void client.workspace.overview(controller.signal).then(v=>{if(!controller.signal.aborted)setData(v)})
      .catch(()=>{if(!controller.signal.aborted)setFailed(true)})
    return ()=>controller.abort()
  },[client,principal.user_id,principal.class_id,revision])
  const recent=data?.activities??[]
  const stats=data?[[teacher?'班级学生':'待交作业',teacher?data.students:data.outstanding],[roleCopy(principal.role).materials,data.materials],[teacher?'已布置作业':'本班作业',data.assignments],[teacher?'收到的提交':'我的提交',data.submissions]]:[]
  return <div className="desk-home"><header className="journey-heading"><div><h1>{roleCopy(principal.role).home}</h1><p>{data?.class_name || (failed?'班级名称暂不可用':data?'班级名称未设置':'正在读取班级')}</p></div><button className="icon-button" aria-label="刷新统计" title="刷新统计" onClick={()=>reload(v=>v+1)}><Icon name="refresh"/></button></header>
    {failed?<p role="alert">工作台统计暂时无法读取。请刷新重试。</p>:!data?<p role="status">正在读取课堂记录…</p>:<>
      {teacher&&<p><Link to="/app/activity">查看教学活动与调用记录</Link></p>}<div className="desk-stats">{stats.map(([label,count])=><div key={label}><span>{label}</span><strong>{count}</strong></div>)}</div>
      {learning&&<><HomeInsights client={learning} principal={principal}/><FeedbackQueuePanel client={learning} teacher={teacher}/></>}

      <div className="desk-columns"><section className="desk-panel"><header><h2>{teacher?'最近布置':'最近作业'}</h2><Link to="/app/assignments">全部作业</Link></header>
      {recent.length===0?<p>{teacher?<Link to="/app/assignments/new">布置第一份作业</Link>:'老师还没有布置作业，可以先查阅资料或向助手提问。'}</p>:<ul>{recent.map(a=><li key={a.id}><Link to={'/app/assignments/'+a.id}>{a.title}</Link><small>{teacher?a.submissions+' 份提交':a.submissions?'已提交':'未提交'} · 截止 <time dateTime={a.deadline} title={fullClassroomTime(a.deadline)}>{classroomTime(a.deadline)}</time></small></li>)}</ul>}</section>
      <section className="desk-panel"><header><h2>{teacher?'最近作业的提交记录':'我的作答记录'}</h2></header><p className="journey-caption">按最近 {recent.length} 份作业的提交次数展示，重复提交分别计数。</p>
      {recent.length===0?<p>有作业后显示真实提交记录。</p>:recent.map(a=><div className="desk-bar" key={a.id}><small>{a.title}</small><meter min="0" max={Math.max(1,...recent.map(v=>v.submissions))} value={a.submissions}/><b>{a.submissions}</b></div>)}</section></div>
    </>}
  </div>
}
