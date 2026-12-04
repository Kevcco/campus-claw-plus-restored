import {useEffect,useRef,useState} from 'react'
import type {LearningClient,Criterion} from './client'

export type VisualSettings = {mode:'ocr'|'vision'|'auto';version:number;available:boolean;auto_available:boolean}
export type VisualReport = {model:string;mode:string;status:'manual_review'|'suggestion';reason:string;transcription:string;pages:{file_id:string;page:number;sha256:string;geometry?:{original_width:number;original_height:number;width:number;height:number}}[];evidence:{criterion_id:string;file_id:string;page:number;quote:string}[];usage:{input_tokens:number;output_tokens:number}|null}

export function VisualMode({client,assignment}:{client:LearningClient;assignment:string}) {
 const [saved,setSaved]=useState<VisualSettings>(),[mode,setMode]=useState('ocr'),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('')
 useEffect(()=>{const c=new AbortController();void client.visualSettings(assignment,c.signal).then(v=>{setSaved(v);setMode(v.mode)}).catch(()=>{if(!c.signal.aborted)setError('批改方式未能读取，请刷新页面。')});return()=>c.abort()},[client,assignment])
 async function save(){if(!saved||busy)return;setBusy(true);setError('');setNotice('');try{const v=await client.setVisualSettings(assignment,mode,saved.version);setSaved(v);setNotice('已保存。后续新提交采用此方式，既有批改不变。')}catch{setError('保存失败，设置可能已变化，请刷新后核对。')}finally{setBusy(false)}}
 return <div className="visual-mode"><h3>批改方式</h3><p className="muted">模型给出建议，由你复核后发布给学生。</p>
 {saved&&<><label>选择方式<select value={mode} disabled={busy||!saved.available} onChange={e=>{setMode(e.target.value);setNotice('')}}><option value="ocr">读取文字后批改</option><option value="vision">看原卷批改 · 视觉模型</option><option value="auto" disabled={!saved.auto_available}>自动选择{!saved.auto_available?'（暂不可用）':''}</option></select></label>
 <p className="muted">{mode==='vision'?'适合图片、扫描件和图表。看不清或页数超过上限时交由你人工批阅。':'适合可提取文字的作业。图片中的公式、表格需核对原件。'}</p>
 {!saved.available&&<p>视觉服务尚未启用，继续使用文字批改。</p>}
 {saved.available&&!saved.auto_available&&<p className="muted">请手动选择批改方式，核对 AI 建议后再发布给学生。</p>}
 {saved.available&&<button type="button" disabled={busy||mode===saved.mode} onClick={()=>void save()}>{busy?'正在保存…':'保存批改方式'}</button>}</>}
 {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}</div>
}

export function GradingRoutePanel({client,submission}:{client:LearningClient;submission:string}){
 const life=useRef(new AbortController())
 const [route,setRoute]=useState<Awaited<ReturnType<LearningClient['gradingRoute']>>>(),[record,setRecord]=useState<Awaited<ReturnType<LearningClient['gradingRouteRecord']>>>(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
 useEffect(()=>{const c=new AbortController();life.current=c;setBusy(false);setRoute(undefined);setRecord(undefined);setError('');setNotice('');void client.gradingRouteRecord(submission,c.signal).then(v=>{if(!c.signal.aborted)setRecord(v)}).catch(()=>{if(!c.signal.aborted)setError('批改方式未能读取，请刷新。')});return()=>c.abort()},[client,submission])
 async function check(){const signal=life.current.signal;setBusy(true);setError('');try{const next=await client.gradingRoute(submission,signal);if(!signal.aborted)setRoute(next)}catch{if(!signal.aborted)setError('附件检查未完成，请查看原件或重试。')}finally{if(!signal.aborted)setBusy(false)}}
 async function adopt(){if(!route||route.mode==='manual')return;const signal=life.current.signal;setBusy(true);setError('');try{const current=await client.visualSettings(route.assignment_id,signal);if(signal.aborted)return;await client.setVisualSettings(route.assignment_id,route.mode,current.version,signal);if(!signal.aborted)setNotice('已采用。此作业的后续新提交使用该方式；本份建议和已发布成绩保持不变。')}catch{if(!signal.aborted)setError('未能采用，请回到作业页面核对当前批改方式。')}finally{if(!signal.aborted)setBusy(false)}}
 const names:Record<string,string>={ocr:'读取文字后批改',vision:'看原卷批改',manual:'人工核对'}
 return <section className="grading-route"><header><h3>适合怎样批改</h3><button type="button" disabled={busy} onClick={()=>void check()}>{busy?'处理中…':route?'重新检查':'检查附件并推荐'}</button></header>{record&&<p>本次自动选择：{names[record.mode]}。{record.reason}</p>}{record===null&&<small>可检查附件，获取批改方式建议。</small>}{route&&<><strong>建议{names[route.mode]}</strong><p>{route.reason}</p><small>检查 {route.files} 份附件、{route.pages} 页 · 此检查不调用模型，不会重跑既有批改。</small>{route.mode!=='manual'&&<p><button type="button" disabled={busy} onClick={()=>void adopt()}>后续提交采用此方式</button></p>}</>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}</section>
}

export function VisualEvidencePanel({client,submission,criteria}:{client:LearningClient;submission:string;criteria:Criterion[]}) {
 const [report,setReport]=useState<VisualReport|null>(),[error,setError]=useState('')
 useEffect(()=>{const c=new AbortController();void client.visualReport(submission,c.signal).then(setReport).catch(()=>{if(!c.signal.aborted)setError('原卷批改依据未能读取，请刷新重试。')});return()=>c.abort()},[client,submission])
 if(error)return <p role="alert">{error}</p>;if(!report)return null
 const beforeModel=report.pages.length===0&&!report.usage&&!report.transcription&&!report.evidence.length
 const hasReading=!!report.transcription||!!report.evidence.length
 const fileLabel=(id:string)=>`附件 ${[...new Set(report.pages.map(p=>p.file_id))].indexOf(id)+1}`
 return <section className="visual-evidence"><header><h3>{beforeModel?'原卷处理未完成':'原卷批改依据'}</h3><span>{beforeModel?'未获得模型批改结果':`${report.model} · ${report.status==='suggestion'?'模型建议':'需要人工批阅'}`}</span></header><p>{report.reason}</p>
 {!!report.evidence.length&&<div className="visual-quotes">{report.evidence.map((item,i)=><article key={i}><p>{criteria.find(c=>c.criterion_id===item.criterion_id)?.description??`评分项 ${item.criterion_id}`}</p><a href={`#answer-file-${item.file_id}`}>{fileLabel(item.file_id)} · 第 {item.page} 页</a><blockquote>{item.quote}</blockquote></article>)}</div>}
 <p className="muted">{beforeModel?'附件在生成页图时未完成处理，本次没有将原卷交给视觉模型。原件仍可查看或下载。':hasReading?'以下转录和以上依据来自视觉模型，请对照原件核实。未提供精确区域定位。':'本次未返回可核验的卷面文字或依据，请查看原件批阅。'}</p>
 {!!report.transcription&&<details><summary>查看模型读取的完整作答</summary><pre>{report.transcription}</pre></details>}
 </section>
}
