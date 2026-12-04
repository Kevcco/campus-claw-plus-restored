import { Icon } from '../components/Icon'
import {useEffect,useState} from 'react'
import type {LearningClient} from './client'
import type {ConnectionInput,ExternalConnection} from './workspace'
import {AuthError} from '../auth/client'
import './agent-workspace.css'

const labels:Record<string,string>={untested:'等待检查',ready:'连接正常',auth_failed:'凭据已失效',unavailable:'暂时无法连接',unsupported:'服务或工具格式暂不支持',catalogue_changed:'工具有变化，请重新选择'}
const empty=():ConnectionInput=>({id:crypto.randomUUID().replaceAll('-',''),version:0,name:'',endpoint:'',credential:{mode:'none',header:'',secret:''}})
export function ExternalConnections({client}:{client:LearningClient}){
 const [rows,setRows]=useState<ExternalConnection[]>([]),[edit,setEdit]=useState<ConnectionInput>(),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
 const load=async(signal?:AbortSignal)=>{const v=await client.workspace.connections(signal);if(!signal?.aborted)setRows(v)}
 useEffect(()=>{const c=new AbortController();void load(c.signal).catch(()=>{if(!c.signal.aborted)setMessage('外部服务暂不可用，请稍后重新加载。')});return()=>c.abort()},[client])
 async function action(run:()=>Promise<unknown>,success:string){if(busy)return;setBusy(true);setMessage('');try{await run();await load();setMessage(success)}catch(e){setMessage(e instanceof AuthError&&e.status===409?'连接已在别处更新，请重新加载后操作。':'操作未完成，请检查服务地址、凭据和连接状态。')}finally{setBusy(false)}}
 return <section className="external-connections"><header><div><h2>外部服务</h2><p>仅供你在当前班级的助手使用。</p></div><div className="page-actions"><button className="icon-button" type="button" aria-label="重新加载外部服务" title="重新加载外部服务" disabled={busy} onClick={()=>void action(()=>load(),'已重新加载。')}><Icon name="refresh"/></button><button type="button" disabled={busy||rows.length>=16} onClick={()=>setEdit(empty())}>添加外部服务</button></div></header>
 {message&&<p role="status">{message}</p>}
 {edit&&<form className="external-editor" onSubmit={e=>{e.preventDefault();void action(async()=>{await client.workspace.saveConnection(edit);setEdit(undefined)},'连接已保存，下一步检查服务并选择工具。')}}><fieldset disabled={busy}><legend>{edit.version?'编辑连接':'1. 填写连接'}</legend>
 <label>名称<input required maxLength={60} value={edit.name} onChange={e=>setEdit({...edit,name:e.target.value})} placeholder="例如：技术文档检索"/></label>
 <label>服务地址<input required type="url" maxLength={2048} value={edit.endpoint} onChange={e=>setEdit({...edit,endpoint:e.target.value})} placeholder="https://服务域名/mcp"/><small>填写服务方提供的 HTTPS MCP 地址；课堂内网服务使用上方入口。</small></label>
 <label>认证方式<select value={edit.credential?.mode??'keep'} onChange={e=>setEdit({...edit,credential:e.target.value==='keep'?undefined:{mode:e.target.value,header:e.target.value==='api_key'?'x-api-key':'',secret:''}})}>{edit.version>0&&<option value="keep">保留已保存凭据</option>}<option value="none">无需认证</option><option value="bearer">Bearer 令牌</option><option value="api_key">API Key</option></select></label>
 {edit.credential?.mode==='api_key'&&<label>凭据字段<select value={edit.credential.header} onChange={e=>setEdit({...edit,credential:{...edit.credential!,header:e.target.value}})}><option value="x-api-key">x-api-key</option><option value="api-key">api-key</option></select></label>}
 {edit.credential&&edit.credential.mode!=='none'&&<label>密钥<input type="password" autoComplete="new-password" required maxLength={4096} value={edit.credential.secret} onChange={e=>setEdit({...edit,credential:{...edit.credential!,secret:e.target.value}})}/><small>仅加密保存，不会在列表中显示。更换地址时请重新提供凭据。</small></label>}
 <div className="page-actions"><button type="submit" className="primary">保存连接</button><button type="button" onClick={()=>setEdit(undefined)}>取消</button></div></fieldset></form>}
 <div className="capability-grid">{rows.map(c=><article className="capability-card" key={c.id}><header><h3>{c.name}</h3><span className={'capability-state'+(c.enabled?' enabled':'')}>{c.enabled?'已配备':labels[c.state]??c.state}</span></header><p className="service-address">{c.endpoint}</p>
 {c.tools.length>0&&<fieldset disabled={busy}><legend>2. 选择当前助手可用的工具</legend>{c.tools.map(t=><label className="external-tool" key={t.name}><input type="checkbox" checked={c.selected.includes(t.name)} onChange={e=>void action(()=>client.workspace.selectConnection(c,e.target.checked?[...c.selected,t.name]:c.selected.filter(x=>x!==t.name),false),'选择已保存，点击“配备给助手”生效。')}/><span><strong>{t.name}</strong><small>{t.description}</small></span></label>)}</fieldset>}
 {!c.tools.length&&c.state==='ready'&&<p>服务已连接，但没有符合当前只读要求的工具。</p>}
 <footer><button type="button" disabled={busy} onClick={()=>void action(()=>client.workspace.testConnection(c),'检查完成，请查看连接状态；重新检查后需确认工具选择。')}>检查连接</button><button type="button" disabled={busy||!c.selected.length} onClick={()=>void action(()=>client.workspace.selectConnection(c,c.selected,!c.enabled),c.enabled?'已停用。':'已配备给当前助手。')}>{c.enabled?'停用':'配备给助手'}</button><button type="button" disabled={busy} onClick={()=>setEdit({id:c.id,version:c.version,name:c.name,endpoint:c.endpoint})}>编辑</button><button type="button" disabled={busy} onClick={()=>void action(()=>client.workspace.deleteConnection(c),'连接及保存的凭据已删除。')}>删除</button></footer></article>)}</div>
</section>
}
