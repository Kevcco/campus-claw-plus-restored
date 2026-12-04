import { useEffect, useRef, useState } from 'react'
import type { AnswerFile } from './contracts'
import type { AssignmentClient } from './client'
import { Transcription } from './Transcription'

export function FileOriginal({ client, file }: { client: AssignmentClient; file: AnswerFile }) {
  const [preview,setPreview]=useState(''), [busy,setBusy]=useState(false),[error,setError]=useState('')
  const [page,setPage]=useState(1),[pages,setPages]=useState(1)
  const life=useRef(new AbortController()), url=useRef('')
  useEffect(()=>{const c=new AbortController();life.current=c;return()=>{c.abort();URL.revokeObjectURL(url.current)}},[])
  async function pdf(n:number){
    if(busy)return;setBusy(true);setError('')
    try{
      const p=await client.preview(file.id,n,life.current.signal)
      const bytes=Uint8Array.from(atob(p.png_base64),c=>c.charCodeAt(0))
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')
      if(p.original_sha256!==file.sha256||digest!==p.sha256)throw Error('原件预览校验失败。')
      if(life.current.signal.aborted)return
      URL.revokeObjectURL(url.current);url.current=URL.createObjectURL(new Blob([bytes],{type:'image/png'}));setPreview(url.current);setPage(n);setPages(p.total_pages)
    }catch{if(!life.current.signal.aborted)setError('暂时无法预览这一页，请重试或下载原件查看。')}
    finally{if(!life.current.signal.aborted)setBusy(false)}
  }
  async function read(show:boolean){
    if(show&&file.media_type==='application/pdf'){await pdf(1);return}
    if(busy)return;setBusy(true);setError('')
    try{
      const original=await client.file(file.id,life.current.signal)
      if(!original.data)throw Error('原文件读取失败。')
      const bytes=Uint8Array.from(atob(original.data),c=>c.charCodeAt(0))
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')
      if(bytes.length!==file.size_bytes||digest!==file.sha256)throw Error('文件校验失败，请重新读取。')
      if(life.current.signal.aborted)return
      URL.revokeObjectURL(url.current)
      const image=/^image\/(png|jpeg)$/.test(file.media_type)
      const pdf=file.media_type==='application/pdf'
      url.current=URL.createObjectURL(new Blob([bytes],{type:show&&(image||pdf)?file.media_type:'application/octet-stream'}))
      if(show&&(image||pdf))setPreview(url.current)
      else {setPreview('');const link=document.createElement('a');link.href=url.current;link.download=file.name;link.click()}
    }catch(e){if(!life.current.signal.aborted)setError(e instanceof Error?e.message:'文件读取失败。')}
    finally{if(!life.current.signal.aborted)setBusy(false)}
  }
  return <><div className="answer-file-actions">
    <button type="button" disabled={busy} onClick={()=>void read(false)}>下载原件</button>
    {(/^image\/(png|jpeg)$/.test(file.media_type)||file.media_type==='application/pdf')&&<button type="button" disabled={busy} onClick={()=>preview?setPreview(''):void read(true)}>{preview?'收起原件':file.media_type==='application/pdf'?'查看 PDF':'查看图片'}</button>}
  </div>{busy&&<p role="status">正在读取原件…</p>}{error&&<p role="alert">{error}</p>}{preview&&(file.media_type==='application/pdf'?<div className="pdf-original"><div className="answer-file-actions"><button type="button" disabled={busy||page===1} onClick={()=>void pdf(page-1)}>上一页原件</button><span>第 {page} / {pages} 页</span><button type="button" disabled={busy||page===pages} onClick={()=>void pdf(page+1)}>下一页原件</button></div><img className="answer-file-preview" src={preview} alt={file.name+' 第 '+page+' 页'}/></div>:<img className="answer-file-preview" src={preview} alt={file.name}/>)}</>
}

export function SubmittedFiles({client,id}:{client:AssignmentClient;id:string}){
 const [files,setFiles]=useState<AnswerFile[]>([]),[error,setError]=useState('')
 useEffect(()=>{const c=new AbortController();void client.files(id,true,c.signal).then(setFiles).catch(()=>{if(!c.signal.aborted)setError('附件读取失败，请刷新页面。')});return()=>c.abort()},[client,id])
 return <section className="submitted-files"><h3>提交的原文件</h3>{error&&<p role="alert">{error}</p>}
 {files.map(f=><article className="answer-file" id={`answer-file-${f.id}`} key={f.id}><strong>{f.name}</strong><small>{(f.size_bytes/1024).toFixed(1)} KB · 原文件</small><FileOriginal client={client} file={f}/>{/^image\/(png|jpeg)$/.test(f.media_type)?<Transcription client={client} file={f} readOnly/>:f.text.trim()&&<details><summary>查看提取文字</summary><pre>{f.text}</pre></details>}</article>)}
 {!files.length&&!error&&<p className="muted">本次提交没有附件。</p>}</section>
}
