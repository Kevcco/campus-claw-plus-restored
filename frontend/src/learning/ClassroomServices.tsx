import type { ClassroomRole } from '../components/role-copy'
import { useEffect, useState } from 'react'
import type { LearningClient } from './client'
import type { LearningNote, Preference, DiscoveredTool } from './workspace'

export function ConnectService({client,add,entries}:{client:LearningClient;add:(tool:Preference)=>void;entries:Preference[]}) {
 const [url,setUrl]=useState('http://mcp-addon-units:8090/mcp'),[tools,setTools]=useState<DiscoveredTool[]>([])
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('')
 async function discover(){
   setBusy(true);setMessage('');setTools([])
   try{const found=await client.workspace.discover(url.trim());setTools(found);setMessage(found.length?'选择需要的能力，添加后即可使用。':'服务没有提供可连接的只读工具。')}
   catch{setMessage('连接失败。请确认地址、服务已启动，并已加入当前课堂的工具网络。')}
   finally{setBusy(false)}
 }
 return <div className="connect-service"><h3>接入新服务</h3><label>课堂服务地址<input disabled={busy} value={url} onChange={e=>{setUrl(e.target.value);setTools([]);setMessage('')}}/></label>
 <p>可先试用长度换算服务，也可以填写其他课堂服务的地址。</p><button type="button" disabled={busy||!url.trim()} onClick={()=>void discover()}>{busy?'连接中…':'发现工具'}</button>
 {message&&<p role="status">{message}</p>}
 {tools.map(t=>{const ref=url.trim()+'#'+t.name;const exists=entries.some(v=>v.value===ref)
 return <article key={t.name}><strong>{t.name}</strong><p>{t.description}</p><button type="button" disabled={exists||entries.length>=16} onClick={()=>add({name:t.name,value:ref,enabled:true})}>{exists?'已添加':'添加此能力'}</button></article>})}</div>
}

export function LearnedTopics({client,role='student'}:{client:LearningClient;role?:ClassroomRole}){
 const [edit,setEdit]=useState<{note:LearningNote;topic:string;evidence:string}>()
 const [notes,setNotes]=useState<LearningNote[]>([]),[message,setMessage]=useState(''),[refresh,reload]=useState(0)
 useEffect(()=>{const c=new AbortController();setMessage('正在读取助手记忆…')
 void client.workspace.notes(c.signal).then(rows=>{if(!c.signal.aborted){setNotes(rows);setMessage(rows.length?'':role==='teacher'?'目前还没有个人助手记忆。':'目前还没有自动归纳的薄弱点。')}}).catch(()=>{if(!c.signal.aborted)setMessage('读取助手记忆失败。')})
 return ()=>c.abort()},[client,refresh,role])
 return <section className="learned-topics"><h3>{role==='teacher'?'个人教学助手记忆':'从学习记录发现的薄弱点'}</h3><p>{role==='teacher'?'这里只显示你本人对话中的知识点记录，不是学生或班级的学情汇总。':'根据你的对话和已经发布给你的作业反馈更新。'}</p>{message&&<p role="status">{message}</p>}
 {notes.map((n,i)=><article key={i}><strong>{n.topic}</strong><small>{n.source} · {n.confirmed?`你已确认 · 第 ${n.correction_version} 版`:'从记录推测，可纠正'}</small><p>{n.evidence}</p>{n.submission_id&&<a href={'/app/submissions/'+n.submission_id}>查看已发布反馈 · 第 {n.publication_version} 版</a>}
 <button type="button" onClick={()=>setEdit({note:n,topic:n.topic,evidence:n.evidence})}>纠正或确认</button><button type="button" onClick={async()=>{try{await client.workspace.forget(n.original_topic??n.topic);reload(v=>v+1)}catch{setMessage('移除失败，请重试。')}}}>忘记这个知识点</button></article>)}{edit&&<form className="external-editor" onSubmit={async e=>{e.preventDefault();try{await client.workspace.correctNote(edit.note,edit.topic,edit.evidence);setEdit(undefined);reload(v=>v+1)}catch{setMessage('保存失败，记录可能已有更新，请重新读取。')}}}><h3>{role==='teacher'?'纠正助手记忆':'纠正学习记录'}</h3><label>知识点<input required maxLength={120} value={edit.topic} onChange={e=>setEdit({...edit,topic:e.target.value})}/></label><label>你实际的情况<textarea required maxLength={320} value={edit.evidence} onChange={e=>setEdit({...edit,evidence:e.target.value})}/></label><button type="submit">保存并确认</button><button type="button" onClick={()=>setEdit(undefined)}>取消</button></form>}</section>
}
