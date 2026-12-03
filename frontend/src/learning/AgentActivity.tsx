import {useEffect,useState} from 'react'
import type {LearningClient} from './client'
import type {AgentStep,ExternalConsent} from './workspace'
import './agent-workspace.css'
const states:Record<string,string>={running:'进行中',completed:'完成',failed:'未完成',interrupted:'已中断',needs_confirmation:'等待你确认',cancelled:'已取消'}
export function AgentActivity({client,conversation,turn,running}:{client:LearningClient;conversation:string;turn:string;running:boolean}){
 const [steps,setSteps]=useState<AgentStep[]>([]),[error,setError]=useState('')
 useEffect(()=>{const c=new AbortController();setSteps([]);setError('');let timer:ReturnType<typeof setTimeout>|undefined
 const load=async()=>{try{const v=await client.workspace.steps(conversation,turn,c.signal);if(!c.signal.aborted){setSteps(v);setError('')}}catch{if(!c.signal.aborted)setError('步骤记录暂不可用。')}finally{if(running&&!c.signal.aborted)timer=setTimeout(()=>void load(),1200)}}
 void load();return()=>{c.abort();clearTimeout(timer)}},[client,conversation,turn,running])
 if(!steps.length&&!error)return null
 return <details className="agent-steps"><summary>执行记录{steps.length?` · ${steps.length} 步`:''}</summary>{error&&<p>{error}</p>}<ol>{steps.map(s=><li key={s.number}><strong>{s.name}</strong> · {states[s.state]??s.state}{s.duration_ms>0&&` · ${(s.duration_ms/1000).toFixed(1)} 秒`}<small>{s.summary}</small></li>)}</ol></details>
}
export function AgentConsents({client,conversation,running,prepare}:{client:LearningClient;conversation:string;running:boolean;prepare:()=>void}){
 const [rows,setRows]=useState<ExternalConsent[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
 useEffect(()=>{const c=new AbortController();setRows([]);setMessage('');if(!running)void client.workspace.consents(conversation,c.signal).then(v=>{if(!c.signal.aborted)setRows(v)}).catch(()=>{if(!c.signal.aborted)setMessage('外部服务确认记录暂不可用。')});return()=>c.abort()},[client,conversation,running])
 async function approve(v:ExternalConsent){setBusy(true);try{await client.workspace.approveConsent(conversation,v);setRows(old=>old.filter(c=>c.digest!==v.digest||c.connection_id!==v.connection_id));setMessage('已允许这些具体参数。问题已放回输入框，点击发送后继续；不会自动重发上一轮。');prepare()}catch{setMessage('确认未保存。连接或工具可能已经变化，请重新加载。')}finally{setBusy(false)}}
 if(!rows.length&&!message)return null
 return <aside aria-label="外部工具数据确认">{rows.map(v=><div className="agent-consent" key={v.connection_id+v.digest}><strong>允许向「{v.name}」发送以下内容？</strong><p>{v.endpoint} · {v.tool}</p><pre>{JSON.stringify(v.arguments,null,2)}</pre><p>仅发送以上参数。对话历史、其他附件不会随请求一起发送。更换工具版本或参数后会重新确认。</p><button type="button" disabled={busy||running} onClick={()=>void approve(v)}>允许这些参数并准备继续</button></div>)}{message&&<p role="status">{message}</p>}</aside>
}
