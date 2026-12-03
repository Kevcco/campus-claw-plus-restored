import { Icon } from '../components/Icon'
import { useEffect, useRef, useState } from 'react'
import type { LearningClient } from './client'
import type { FeedbackQueue as Queue } from './workspace'
import { Link } from '../components/ui'
import { previewReview, publishPreview } from './batchReview'
import type { ReviewPreview } from './batchReview'
import './p0-workspace.css'

export const feedbackLabel:Record<string,string>={processing:'处理中',review:'待批阅',publish:'待发布',published:'已发布',failed:'需处理'}
export function FeedbackQueuePanel({client,teacher,assignment}:{client:Pick<LearningClient,'workspace'|'grade'|'saveReview'|'publish'>;teacher:boolean;assignment?:string}){
 const [data,setData]=useState<Queue>(),[error,setError]=useState(''),[revision,reload]=useState(0),[filter,setFilter]=useState('all'),[page,setPage]=useState(0)
 const [selected,setSelected]=useState<string[]>([]),[previews,setPreviews]=useState<ReviewPreview[]>([]),[results,setResults]=useState<Record<string,string>>({}),[busy,setBusy]=useState(false)
 const life=useRef(new AbortController()),lock=useRef(false),dialog=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const c=new AbortController();life.current=c;return()=>c.abort()},[])
 useEffect(()=>{const c=new AbortController();setError('');void client.workspace.feedback(c.signal).then(v=>{if(!c.signal.aborted)setData(v)}).catch(()=>{if(!c.signal.aborted)setError('反馈待办读取失败，请刷新。')});return()=>c.abort()},[client,revision])
 const all=(data?.items??[]).filter(r=>!assignment||r.assignment_id===assignment)
 const counts=teacher?['review','publish','failed']:['unread','corrections']
 const filtered=all.filter(r=>filter==='all'||filter==='unread'&&r.unread||filter==='corrections'&&r.corrections>0||r.state===filter&&(!teacher||r.can_review))
 const rows=filtered.slice(page*10,page*10+10)
 async function preview(){if(lock.current)return;lock.current=true;setBusy(true);setError('');setResults({});setPreviews([])
  const list:ReviewPreview[]=[];const messages:Record<string,string>={}
  try{for(const id of selected){if(life.current.signal.aborted)break;try{const v=previewReview(id,await client.grade(id,life.current.signal));if(v)list.push(v);else messages[id]='建议不完整或已发布，请单独查看。'}catch{messages[id]='无法读取，请刷新核对权限和版本。'}}
   if(!life.current.signal.aborted){setPreviews(list);setResults(messages);dialog.current?.showModal()}
  }finally{lock.current=false;if(!life.current.signal.aborted)setBusy(false)}
 }
 async function publish(){if(lock.current)return;lock.current=true;setBusy(true)
  try{for(const row of previews){if(life.current.signal.aborted)break;try{await publishPreview(client,row,life.current.signal);if(!life.current.signal.aborted)setResults(v=>({...v,[row.id]:'已发布'}))}catch(e){if(!life.current.signal.aborted)setResults(v=>({...v,[row.id]:e instanceof Error?e.message+' 请查回状态后重新预览。':'结果未确认，请查回状态。'}))}}
   if(!life.current.signal.aborted){setPreviews([]);setSelected([]);reload(n=>n+1)}
  }finally{lock.current=false;if(!life.current.signal.aborted)setBusy(false)}
 }
 return <section className="feedback-queue"><header className="queue-heading"><div><h2>{teacher?'批阅待办':'我的反馈与订正'}</h2></div><button className="icon-button" aria-label="刷新待办" title="刷新待办" disabled={busy} onClick={()=>reload(n=>n+1)}><Icon name="refresh"/></button></header>
 <div className="queue-filters" aria-label="反馈筛选">{['all',...counts].map(key=><button type="button" key={key} aria-pressed={filter===key} onClick={()=>{setFilter(key);setPage(0)}}>{key==='all'?'全部':key==='unread'?'新反馈':key==='corrections'?'待订正':feedbackLabel[key]} <strong>{key==='all'?all.length:all.filter(r=>key==='unread'?r.unread:key==='corrections'?r.corrections>0:r.state===key&&r.can_review).length}</strong></button>)}</div>
 {error&&<p role="alert">{error}</p>}{!data&&!error&&<p role="status">正在读取待办…</p>}
 {data&&<><ul className="queue-list">{rows.map(row=><li key={row.id}>{teacher&&<label className="queue-select"><input type="checkbox" aria-label={'选择提交 '+row.id} disabled={busy||!row.can_review||!['review','publish'].includes(row.state)||selected.length>=20&&!selected.includes(row.id)} checked={selected.includes(row.id)} onChange={e=>setSelected(v=>e.target.checked?[...v,row.id]:v.filter(id=>id!==row.id))}/></label>}
 <div><Link to={'/app/submissions/'+row.id}>{row.title}</Link><small>提交 {row.id}{teacher?` · 学生 ${row.student_id}`:''}{row.corrections?` · ${row.corrections} 项待订正`:''}</small></div><span className={'queue-state state-'+row.state}>{row.unread?'新反馈':feedbackLabel[row.state]}</span><Link to={'/app/submissions/'+row.id}>{teacher?'进入批阅':'查看反馈'}</Link></li>)}</ul>
 {!rows.length&&<p className="queue-empty">{filter==='all'?'还没有提交记录。':'当前没有这类待办。'}</p>}
 {filtered.length>10&&<nav className="assignment-pagination" aria-label="待办分页"><button disabled={!page||busy} onClick={()=>setPage(n=>n-1)}>上一页</button><span>{page+1} / {Math.ceil(filtered.length/10)}</span><button disabled={(page+1)*10>=filtered.length||busy} onClick={()=>setPage(n=>n+1)}>下一页</button></nav>}
 {teacher&&<div className="queue-batch"><span>已选 {selected.length} / 20 份</span><button className="primary" disabled={busy||!selected.length} onClick={()=>void preview()}>预览选中反馈</button></div>}</>}
 <dialog ref={dialog} className="batch-dialog" onCancel={e=>{if(busy)e.preventDefault()}}><header><h2>确认选中反馈</h2><button disabled={busy} onClick={()=>dialog.current?.close()}>关闭</button></header><p>只发布下方已预览的分数与点评，不会重新调用模型。</p>
 {previews.map(row=><article key={row.id}><h3>提交 {row.id} · {row.score/100} / {row.maximum/100} 分</h3><p>{row.kind==='draft'?'采用已保存的教师草稿':'采用 AI 建议'}</p><p className="batch-reason">{row.reason}</p></article>)}
 {Object.entries(results).map(([id,status])=><p role="status" key={id}>提交 {id}：{status}</p>)}
 <button className="primary" disabled={busy||!previews.length} onClick={()=>void publish()}>{busy?'正在逐份发布…':`确认发布 ${previews.length} 份`}</button></dialog>
 </section>
}
