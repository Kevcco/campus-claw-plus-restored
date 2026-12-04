import {useEffect,useRef,useState} from 'react'
import type {AssignmentClient} from './client'
import type {AnswerFile,FileTranscription} from './contracts'

const reason=(state:FileTranscription)=>state.state==='running'?'视觉模型 正在识别图片，请稍候…':state.reason==='timeout'?'识别超时，原图已保存。可手动填写文字，或直接提交原图。':state.reason==='interrupted'?'本次识别已中断，不会自动重复调用。可手动填写文字，或直接提交原图。':state.state==='unreadable'?'图片中的文字无法完整辨认。可手动填写文字，或换一张清晰图片。':'本次识别未成功，原图已保存。可手动填写文字，或直接提交原图。'

export function Transcription({client,file,refresh=0,disabled=false,readOnly=false,onBlock}:{client:AssignmentClient;file:AnswerFile;refresh?:number;disabled?:boolean;readOnly?:boolean;onBlock?:(id:string,value:boolean)=>void}){
 const [data,setData]=useState<FileTranscription>(),[draft,setDraft]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[tick,setTick]=useState(0)
 const life=useRef(new AbortController()),lock=useRef(false)
 const dirty=!!data&&draft!==data.text
 useEffect(()=>{const c=new AbortController();life.current=c;return()=>c.abort()},[])
 useEffect(()=>{const c=new AbortController();let timer:ReturnType<typeof setTimeout>;setLoading(true)
  async function read(){try{const next=await client.transcription(file.id,'read',undefined,c.signal);if(c.signal.aborted)return;setData(next);setDraft(next.text);setError('');if(next.state==='running')timer=setTimeout(()=>void read(),2000)}catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'识别结果读取失败。')}finally{if(!c.signal.aborted)setLoading(false)}}
  void read();return()=>{c.abort();clearTimeout(timer)}
 },[client,file.id,refresh,tick])
 useEffect(()=>{onBlock?.(file.id,!readOnly&&(dirty||busy||loading||data?.state==='running'));return()=>onBlock?.(file.id,false)},[onBlock,file.id,readOnly,dirty,busy,loading,data?.state])
 async function action(kind:'start'|'edit'){
  if(lock.current||disabled||!data)return;lock.current=true;setBusy(true);setError('')
  try{const next=await client.transcription(file.id,kind,kind==='edit'?{version:data.version,text:draft}:undefined,life.current.signal);if(!life.current.signal.aborted){setData(next);setDraft(next.text)}}
  catch(e){if(!life.current.signal.aborted)setError(e instanceof Error?e.message:'操作结果未确认，请重新读取。')}
  finally{lock.current=false;if(!life.current.signal.aborted)setBusy(false)}
 }
 if(data?.state==='none'&&(readOnly||!data.available))return file.text.trim()?<details><summary>查看此前提取文字</summary><pre>{file.text}</pre></details>:null
 return <div className="file-transcription">
  <div className="transcription-heading"><strong>图片文字</strong>{data&&data.state!=='none'&&<span>{data.state==='edited'?'学生已编辑':data.state==='succeeded'?'视觉模型 识别完成':'视觉模型 识别'}</span>}</div>
  {(loading||busy)&&<p role="status">{busy?'正在处理，请稍候…':'正在读取识别结果…'}</p>}
  {data&&data.state==='none'&&data.available&&<><p>此图片尚未使用 视觉模型 识别。</p>{!readOnly&&data.editable&&<button type="button" disabled={busy||disabled} onClick={()=>void action('start')}>用 视觉模型 识别图片</button>}</>}
  {data&&data.state!=='none'&&<>
   {!['succeeded','edited'].includes(data.state)&&<p role="status">{reason(data)}</p>}
   {readOnly||!data.editable?<pre>{data.text||'未生成文字，请查看原图。'}</pre>:data.state!=='running'&&<>
    <label htmlFor={`transcription-${file.id}`}>识别文字（可修改）</label>
    <textarea id={`transcription-${file.id}`} value={draft} rows={Math.max(3,Math.min(12,draft.split('\n').length+1))} disabled={busy||disabled} onChange={e=>setDraft(e.target.value)} />
    <div className="transcription-footer"><p>{dirty?'修改尚未保存，保存后再提交。':'文字已保存，将随附件一起提交。'} <span>{[...draft].length.toLocaleString()} / 20,000 字</span></p><button type="button" disabled={!dirty||busy||disabled} onClick={()=>void action('edit')}>保存文字</button></div>
    <p className="muted">可点击“查看图片”对照原图；识别保留原答案，不会替你纠错。</p>
   </>}
   {data.state==='edited'&&data.model_text&&<details><summary>查看 视觉模型 原始识别</summary><pre>{data.model_text}</pre></details>}
  </>}
  {error&&<div role="alert"><p>{error}</p><button type="button" disabled={busy} onClick={()=>setTick(x=>x+1)}>{dirty?'放弃修改并重新读取':'重新读取结果'}</button></div>}
 </div>
}
