import {useEffect,useRef,useState} from 'react'
import {AuthError} from '../auth/client'
import type {Recheck,RechecksClient} from './rechecks'
const recheckRequest=()=>crypto.randomUUID().replaceAll('-','')
import './rechecks.css'
const failure=(e:unknown)=>e instanceof AuthError?e.message:'复测未完成，请读取保存记录。'
const label=(r:Recheck)=>r.state==='reviewed'?({passed:'本次复测通过',needs_practice:'本次仍需练习',uncertain:'本次结果待核对'}[r.result as 'passed'|'needs_practice'|'uncertain']??'待核对'):({generating:'正在生成新题',ready:'待作答',assessing:'已保存作答，正在评阅',failed:'本次未完成，请核对',unknown:'本次结果尚未确认'}[r.state]??'待核对')
export function RecheckPanel({client,submission,publication,criterion,sourceValid}:{client:RechecksClient;submission:string;publication:number;criterion:string;sourceValid:boolean}){
 const [rows,setRows]=useState<Recheck[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false),[more,setMore]=useState(false)
 const controller=useRef(new AbortController()),lock=useRef(false),pending=useRef<string>()
 useEffect(()=>{const c=new AbortController();controller.current=c;setRows([]);setLoaded(false)
  void client.list(submission,publication,criterion,undefined,c.signal).then(v=>{if(!c.signal.aborted){setRows(v);setMore(v.length===20);setLoaded(true)}}).catch(e=>{if(!c.signal.aborted)setError(failure(e))});return()=>c.abort()
 },[client,submission,publication,criterion])
 async function load(append=false){if(lock.current)return;lock.current=true;setBusy(true);setError('');try{const v=await client.list(submission,publication,criterion,append?rows.at(-1)?.id:undefined,controller.current.signal);if(!controller.current.signal.aborted){setRows(old=>append?[...old,...v]:v);setLoaded(true);setMore(v.length===20)}}catch(e){if(!controller.current.signal.aborted)setError(failure(e))}finally{lock.current=false;if(!controller.current.signal.aborted)setBusy(false)}}
 async function create(){if(lock.current)return;lock.current=true;setBusy(true);setError('');pending.current??=recheckRequest()
  try{const v=await client.create(submission,publication,criterion,pending.current,controller.current.signal);if(!controller.current.signal.aborted){setRows(old=>[v,...old.filter(x=>x.id!==v.id)]);pending.current=undefined}}
  catch(e){if(!controller.current.signal.aborted)setError(failure(e)+' 请求标记已保留，重复读取不会再次调用模型。')}
  finally{lock.current=false;if(!controller.current.signal.aborted)setBusy(false)}
 }
 return <section className="recheck-panel" aria-label="同类题复测"><header><h2>再做一道同类题</h2><button disabled={busy} onClick={()=>void load()}>读取复测记录</button></header><p className="muted">订正记录和复测结果分别保留。一次答对说明本次表现，不代表已经稳定掌握。</p>
  {!sourceValid&&<p role="status">原反馈已更新或暂不可用。以下历史复测仍对应原反馈版本。</p>}{error&&<p role="alert" className="error-message">{error}</p>}
  <button className="primary" disabled={busy||!loaded||!sourceValid||rows.some(r=>['generating','ready','assessing'].includes(r.state)&&r.source_current)} onClick={()=>void create()}>{busy?'正在处理…':pending.current?'读取上次生成结果':'生成一道新题'}</button><p className="muted help">使用本人当前选择的模型，生成和提交评阅可能产生费用。</p>
  {!loaded&&!error&&<p role="status">正在读取复测记录…</p>}
  {rows.map(row=><RecheckItem key={row.id} client={client} value={row} replace={v=>setRows(old=>old.map(x=>x.id===v.id?v:x))}/>)}{more&&<button disabled={busy} onClick={()=>void load(true)}>更早的复测</button>}
 </section>
}
function RecheckItem({client,value,replace}:{client:RechecksClient;value:Recheck;replace:(v:Recheck)=>void}){
 const [answer,setAnswer]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const controller=useRef(new AbortController()),lock=useRef(false),pending=useRef<{key:string;version:number;answer:string}>()
 useEffect(()=>{const c=new AbortController();controller.current=c;return()=>c.abort()},[])
 async function run(submit:boolean){if(lock.current)return;if(submit&&!answer.trim()){setError('请先写出你的答案和思路。');return};lock.current=true;setBusy(true);setError('')
  try{let v:Recheck;if(submit){pending.current??={key:recheckRequest(),version:value.version,answer};const p=pending.current;v=await client.submit(value.id,p.version,p.answer,p.key,controller.current.signal)}else v=await client.get(value.id,controller.current.signal)
   if(!controller.current.signal.aborted){replace(v);if(v.answer){setAnswer('');pending.current=undefined}}}
  catch(e){if(!controller.current.signal.aborted)setError(failure(e)+' 当前输入仍保留，请先读取保存结果。')}
  finally{lock.current=false;if(!controller.current.signal.aborted)setBusy(false)}
 }
 return <article className="recheck-item"><header><h3>{label(value)}</h3><button disabled={busy} onClick={()=>void run(false)}>读取本题结果</button></header>{!value.source_current&&<p className="muted">原反馈已更新或不可用，本题仅保留为历史记录。</p>}
  {value.question&&<p className="recheck-text">{value.question}</p>}{error&&<p role="alert" className="error-message">{error}</p>}
  {value.state==='ready'&&!value.answer&&<form onSubmit={e=>{e.preventDefault();void run(true)}} aria-busy={busy}><label htmlFor={'recheck-answer-'+value.id}>你的答案与思路</label><textarea id={'recheck-answer-'+value.id} rows={5} maxLength={4000} value={answer} disabled={busy||!value.source_current||!!pending.current} onChange={e=>setAnswer(e.target.value)}/><p className="muted help">提交后本次作答会保存，不能改写；参考答案随后可见。</p><button className="primary" disabled={busy||!value.source_current}>{pending.current?'确认上次提交结果':'提交并评阅'}</button></form>}
  {value.answer&&<><h4>本次已提交的作答</h4><p className="recheck-text">{value.answer}</p>{value.feedback&&<><h4>本次判断依据</h4>{value.evidence&&<blockquote>{value.evidence}</blockquote>}<p>{value.feedback}</p><p>下一步：{value.next_step}</p></>}<details><summary>查看参考答案与评阅规则</summary><p className="recheck-text">{value.reference}</p><p className="recheck-text">{value.rule}</p></details></>}
  {(value.state==='failed'||value.state==='unknown')&&<p className="muted">未得到可靠结论，本题不会自动重试，原成绩不受影响。</p>}
 </article>
}
