import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { AssignmentLabelsClient, TaggedCriterion } from './assignment-labels'
import { AuthError } from '../auth/client'

export function SubjectField({value, change, disabled}: {value:string;change:(v:string)=>void;disabled:boolean}) {
  return <label>学科<input value={value} onChange={e=>change(e.target.value)} list="assignment-subjects" disabled={disabled} placeholder="留空归入待归类"/>
    <datalist id="assignment-subjects">{['语文','数学','英语','物理','化学','生物','历史','地理','政治','信息技术'].map(s=><option key={s} value={s}/>)}</datalist></label>
}

function EditLabel({value,title,subject,save,reload}: {value:string;title:string;subject?:boolean;save:(v:string,s:AbortSignal)=>Promise<void>;reload:()=>void}) {
  const [saved,setSaved]=useState(value),[draft,setDraft]=useState(value),[busy,setBusy]=useState(false)
  const [notice,setNotice]=useState(''),[error,setError]=useState(''),[conflict,setConflict]=useState(false)
  const request=useRef<AbortController>()
  useEffect(()=>()=>request.current?.abort(),[])
  async function submit(e:FormEvent) {
    e.preventDefault()
    if(request.current || conflict) return
    const controller=new AbortController(), next=draft.trim()
    request.current=controller;setBusy(true);setError('');setNotice('')
    try {
      await save(next,controller.signal)
      if(!controller.signal.aborted){setDraft(next);setSaved(next);setNotice('已保存')}
    } catch(err) {
      if(!controller.signal.aborted){setConflict(err instanceof AuthError && err.status===409);setError(err instanceof Error?err.message:'保存失败，请重试。')}
    } finally {
      request.current=undefined
      if(!controller.signal.aborted)setBusy(false)
    }
  }
  return <form className="assignment-form" onSubmit={submit}>
    {subject?<SubjectField value={draft} change={setDraft} disabled={busy}/>:<label>{title}<input value={draft} onChange={e=>setDraft(e.target.value)} placeholder="输入知识点，留空归入待归类" disabled={busy}/></label>}
    <button disabled={busy || conflict || saved===draft.trim()}>{busy?'正在保存…':subject?'保存学科':'保存知识点'}</button>
    {notice&&<span role="status">{notice}</span>}{error&&<p role="alert">{error}</p>}
    {conflict&&<button type="button" onClick={reload}>读取最新分类</button>}
  </form>
}

export function AssignmentLabels({client,id,latest}: {client:AssignmentLabelsClient;id:string;latest?:number}) {
  const [older,setOlder]=useState<number>(), [refresh,setRefresh]=useState(0)
  const version=older??latest
  const [data,setData]=useState<{subject:string;criteria:TaggedCriterion[]}>(), [error,setError]=useState('')
  useEffect(()=>{
    const ac=new AbortController();setData(undefined);setError('')
    Promise.all([client.subject(id,ac.signal),version?client.rubric(id,version,ac.signal):Promise.resolve([])])
      .then(([subject,criteria])=>{if(!ac.signal.aborted)setData({subject,criteria})})
      .catch(e=>{if(!ac.signal.aborted)setError(e instanceof Error?e.message:'读取分类失败。')})
    return ()=>ac.abort()
  },[client,id,version,refresh])
  const reload=()=>setRefresh(n=>n+1)
  return <section className="section"><h2>学科与知识点</h2>
    {error&&<p role="alert">{error} <button type="button" onClick={reload}>重试</button></p>}
    {!error&&!data&&<p role="status">读取分类中…</p>}
    {data&&<EditLabel key={'subject-'+refresh} value={data.subject} title="学科" subject save={async(v,s)=>{await client.setSubject(id,data.subject,v,s);if(!s.aborted)setData(old=>old?{...old,subject:v}:old)}} reload={reload}/>}
    {version!==undefined&&latest!==undefined&&<div><h3>评分项知识点 · 第 {version} 版</h3>
      {latest>1&&<div><button type="button" disabled={version<=1} onClick={()=>setOlder(version-1)}>上一版</button><button type="button" disabled={version>=latest} onClick={()=>setOlder(version+1)}>下一版</button></div>}
      {data?.criteria.map(row=><EditLabel key={version+'-'+row.criterion_id+'-'+refresh} title={row.description} value={row.topic}
        save={async(v,s)=>{await client.setTopic(id,version,row.criterion_id,row.topic,v,s);if(!s.aborted)setData(old=>old?{...old,criteria:old.criteria.map(item=>item.criterion_id===row.criterion_id?{...item,topic:v}:item)}:old)}} reload={reload}/>)}</div>}
  </section>
}
