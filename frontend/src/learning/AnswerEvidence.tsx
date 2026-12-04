import {useEffect,useId,useState} from 'react'
import type {FormEvent} from 'react'
import {AuthError} from '../auth/client'
import {Link} from '../components/ui'
import type {Citation} from '../materials/contracts'
import type {LearningClient} from './client'
import type {AnswerEvidence as Evidence} from './evidence'
import {citedLabels} from './evidence'
import type {EvidenceReview} from './reliability'

export function AnswerEvidence({client,conversation,turn,status,teacher,openCitation,legacyCitations=[],answer}:{client:LearningClient;conversation:string;turn:string;status:string;teacher:boolean;openCitation:(citation:Citation)=>void;legacyCitations?:Citation[];answer:string}){
 const [value,setValue]=useState<Evidence|null>(),[error,setError]=useState(''),[saved,setSaved]=useState('')
 const [reason,setReason]=useState(''),[correction,setCorrection]=useState(''),[busy,setBusy]=useState(false),[revision,reload]=useState(0)
 const prefix=useId()
 const [review,setReview]=useState<EvidenceReview>(),[reviewError,setReviewError]=useState('')
 useEffect(()=>{
  const c=new AbortController();setReview(undefined);setReviewError('')
  if(['starting','generating'].includes(status))return()=>c.abort()
  void client.workspace.evidenceReview(conversation,turn,c.signal).then(v=>{if(!c.signal.aborted)setReview(v)}).catch(()=>{if(!c.signal.aborted)setReviewError('引用核查暂时不可用，请打开原文自行核对。')})
  return()=>c.abort()
 },[client,conversation,turn,status,revision])
 const matchingReview=review&&value&&review.answer_sha256===value.answer_sha256&&review.source_sha256===value.source_sha256
 const cited=matchingReview?new Set(review.cited_labels):citedLabels(answer)
 const unknown=value&&(matchingReview?review.unknown_labels.length>0:[...cited].some(label=>!value.sources.some(s=>s.label===label)))
 useEffect(()=>{
  const abort=new AbortController();if(revision===0)setValue(undefined);setError('');setSaved('')
  if(['starting','generating'].includes(status))return()=>abort.abort()
  void client.workspace.evidence(conversation,turn,abort.signal).then(v=>{if(!abort.signal.aborted){setValue(v);if(revision===0){setReason(v?.correction?.reason??'');setCorrection(v?.correction?.correction??'')}else{setSaved('依据已重新读取，未保存的输入仍保留。')}}}).catch(e=>{if(!abort.signal.aborted)setError(e instanceof AuthError?e.message:'暂时无法读取回答依据。')})
  return()=>abort.abort()
 },[client,conversation,turn,status,revision])
 async function save(event:FormEvent){
  event.preventDefault();if(!value||busy)return;setBusy(true);setError('');setSaved('')
  try{
   const next=await client.workspace.correctAnswer(conversation,turn,{answer_sha256:value.answer_sha256,reason:reason.trim(),correction:correction.trim(),version:value.correction?.version??0,state:'pending'})
   if(!next?.correction)throw new Error('missing receipt');setValue(next);setSaved('纠错记录已保存，待复核。')
  }catch(e){setError(e instanceof AuthError?e.message:'纠错记录未保存，请重试。')}finally{setBusy(false)}
 }
 return <section className="answer-evidence" aria-label="回答依据与纠错">
  {reviewError&&<p role="status">{reviewError}</p>}
  {review&&value&&review.answer_sha256===value.answer_sha256&&review.source_sha256===value.source_sha256&&<>
   {review.uncited&&<p role="status">本轮提供了资料，但回答没有标明引用，请核对结论的依据。</p>}
   {review.unavailable_labels.length>0&&<p role="status">部分引用已撤回或变更，当前不能据此确认回答。</p>}
   {review.cited_labels.length>0&&review.unknown_labels.length===0&&<small className="muted">引用编号已核对；原文是否支持结论，仍需结合条件判断。</small>}
  </>}
  {value===null&&legacyCitations.length>0&&<details><summary>资料出处</summary><ul>{legacyCitations.map(c=><li key={c.material_id+':'+c.chunk_id}><button type="button" onClick={()=>openCitation(c)}>{c.title}</button><blockquote>{c.quote}</blockquote></li>)}</ul></details>}
  {error&&<p role="alert">{error} {!busy&&<button type="button" onClick={()=>reload(n=>n+1)}>重新读取依据</button>}</p>}
  {value&&<>
   {unknown&&<p role="status">回答中有无法对应原文的引用，请核对后使用。</p>}
   {value.sources.length?<details><summary>查看参考资料（{value.sources.length}）</summary><ol className="answer-evidence-list">{value.sources.map(s=><li key={s.label}>
    <div className="answer-evidence-heading"><strong>{s.label}</strong>{s.citation&&!s.unavailable?<button type="button" onClick={()=>openCitation(s.citation!)}>{s.name}</button>:s.document&&!s.unavailable?<Link to={'/app/materials/documents/'+s.document.id}>{s.name}</Link>:s.kind==='selected_text'&&s.source_id?<Link to={'/app/materials/'+s.source_id}>{s.name}</Link>:<span>{s.name}</span>}</div>
    {!s.unavailable&&<><small>{cited.has(s.label)?'回答中引用':'其他参考资料'} · {s.kind==='class_material'?`片段 ${s.citation!.ordinal+1} · 第 ${s.version} 版`:s.kind==='course_document'?'所选范围资料 · 原文版本已核对':s.kind==='selected_text'?'本班资料':s.kind==='personal_note'?'我的笔记':'本会话附件'}</small><blockquote>{s.text}</blockquote></>}
    {s.unavailable&&<p className="muted">资料已撤回或发生变化，当前不能查看原文。</p>}
   </li>)}</ol></details>:<p className="muted">本轮没有参考资料。</p>}
   {teacher&&status==='completed'&&<details className="answer-correction"><summary>{value.correction?'查看纠错记录':'记录回答问题'}</summary>
    <form onSubmit={save}>
     <label htmlFor={prefix+'-reason'}>哪里有问题</label><textarea id={prefix+'-reason'} rows={2} value={reason} onChange={e=>setReason(e.target.value)} maxLength={1200} required disabled={busy}/>
     <label htmlFor={prefix+'-correction'}>正确内容或核对建议</label><textarea id={prefix+'-correction'} rows={3} value={correction} onChange={e=>setCorrection(e.target.value)} maxLength={4000} required disabled={busy}/>
     <div className="answer-correction-footer"><small>保存为待复核记录，不会改写回答或学生记忆。</small><button type="submit" disabled={busy||!reason.trim()||!correction.trim()}>{busy?'正在保存…':'保存纠错记录'}</button></div>
    </form>
   </details>}
   {saved&&<p role="status">{saved}</p>}
  </>}
 </section>
}
