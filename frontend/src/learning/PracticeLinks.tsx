import { useEffect, useRef, useState } from 'react'
import { AuthError } from '../auth/client'
import { Link } from '../components/ui'
import type { HelpSource } from './insights'
import type { PracticeClient } from './practice'

export function usePracticeRead<T>(read:(signal:AbortSignal)=>Promise<T>,key:string) {
  const request=useRef(read)
  request.current=read
  const [revision,retry]=useState(0)
  const [result,setResult]=useState<{key:string;revision:number;data?:T;error?:Error}>()
  useEffect(()=>{
    const c=new AbortController()
    void request.current(c.signal).then(data=>{if(!c.signal.aborted)setResult({key,revision,data})},
      reason=>{if(!c.signal.aborted)setResult({key,revision,error:reason instanceof Error?reason:new Error('读取失败，请重试。')})})
    return ()=>c.abort()
  },[key,revision])
  return {result:result?.key===key&&result.revision===revision?result:undefined,retry:()=>retry(n=>n+1)}
}
function sourceURL(submission:string,publication:number,criterion:string){
  return '/app/review?'+new URLSearchParams({view:'practice-source',submission,publication:String(publication),criterion})
}
export function PracticeFromMistake({api,source}:{api:PracticeClient;source:HelpSource}){
  const {result,retry}=usePracticeRead(s=>api.from(source,s),[source.submission,source.publication,source.criterion].join(':'))
  if(!result?.error&&!result?.data?.length)return null
  return <section className="practice-linked"><h3>老师安排的复练</h3>
    {result.error?<p role="alert">{result.error.message} <button onClick={retry}>重新读取</button></p>:
      <ul>{result.data?.map(a=><li key={a.assignment_id}><Link to={'/app/assignments/'+a.assignment_id}>{a.title}</Link></li>)}</ul>}
  </section>
}

export function AssignmentPractice({api,assignment,teacher}:{api:PracticeClient;assignment:string;teacher:boolean}){
  const {result,retry}=usePracticeRead(s=>api.assignment(assignment,s),assignment)
  const data=result?.data
  if(result?.error instanceof AuthError&&result.error.status===404)return null
  if(!result)return null
  if(!data)return <p role="alert">{result.error?.message} <button onClick={retry}>重新读取复练关联</button></p>
  const stateNames={pending:'未提交',submitted:'已提交待发布反馈',published:'已有发布反馈'}
  return <section className="panel practice-linked"><header><h2>{teacher?'复练完成情况':'我的复练记录'}</h2><button onClick={retry}>刷新</button></header>
    {teacher&&<p>{data.students.length} 名接收学生 · {data.students.filter(s=>s.state==='published').length} 人已有发布反馈</p>}
    <ul>{data.students.map(s=><li key={s.student_id}><strong>{teacher?(s.name||'学生 '+s.student_id)+' · ':''}{stateNames[s.state]}</strong>
      <ul>{s.sources.map(x=><li key={x.submission_id+':'+x.publication_version+':'+x.criterion_id}>
        {x.available?<Link to={teacher?'/app/submissions/'+x.submission_id:sourceURL(x.submission_id,x.publication_version,x.criterion_id)}>原错题 · 评分项 {x.criterion_id} · 反馈第 {x.publication_version} 版</Link>:<span>原错题反馈已更新或不可用</span>}</li>)}
        {s.submissions.map(entry=><li key={'attempt:'+entry.submission_id}><Link to={'/app/submissions/'+entry.submission_id}>提交 {entry.submission_id} · {entry.published?'查看已发布反馈':'查看提交'}</Link></li>)}</ul>
    </li>)}</ul>
  </section>
}
