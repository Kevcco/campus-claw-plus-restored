import {useEffect,useRef,useState,type FormEvent} from 'react'
import type {Principal} from './client'
import {AuthError} from './client'
import type {DeviceSessions} from './session-policy'
import {classroomTime} from '../components/time'
import {useCooldown} from '../components/ui'
import './session-settings.css'

export function SessionSettings({principal,client}:{principal:Principal;client:{deviceSessions:(page?:number)=>Promise<DeviceSessions>;revokeOtherSessions:(password:string)=>Promise<void>}}){
 const [data,setData]=useState<DeviceSessions>(),[password,setPassword]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0),[revision,reload]=useState(0)
 const wait=useCooldown(retry)
 const generation=useRef(0)
 useEffect(()=>{const epoch=++generation.current;setData(undefined);setError('');setPassword('');setBusy(false);void client.deviceSessions().then(v=>{if(epoch===generation.current)setData(v)}).catch(()=>{if(epoch===generation.current)setError('无法读取登录状态，请稍后重试。')});return()=>{generation.current++}},[client,principal.user_id,principal.session_id,principal.session_version,revision])
 const own=data?.current
 async function revoke(e:FormEvent){e.preventDefault();if(busy||wait)return;setBusy(true);setError('');setNotice('');const input=password,epoch=generation.current;setPassword('')
  try{await client.revokeOtherSessions(input);if(epoch!==generation.current)return;setNotice('其他设备已退出，当前会话保持登录。');const next=await client.deviceSessions();if(epoch===generation.current){setData(next)}}
  catch(e){if(epoch!==generation.current)return;setError(e instanceof AuthError&&e.status===403?'密码不正确，或当前登录已变化。请核对后重试。':e instanceof AuthError?e.message:'操作结果尚未确认，请重新读取登录状态。');if(e instanceof AuthError)setRetry(e.retryAt)}finally{if(epoch===generation.current)setBusy(false)}
 }
 return <section className="section session-settings"><div className="section-title"><h2>登录与设备</h2><button disabled={busy} onClick={()=>{setNotice('');reload(x=>x+1)}}>重新读取</button></div>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {!data&&!error&&<p role="status">正在读取登录状态…</p>}
  {own&&<p>{own.mode==='session'?'本次登录':'当前登录'}有效至 <time dateTime={own.idle_expires_at}>{classroomTime(own.idle_expires_at)}</time>。公用设备使用后请退出登录。</p>}
  {data&&<>
   {data.total>1&&<form onSubmit={revoke} className="session-revoke"><label htmlFor="revoke-password">验证当前密码，退出其他设备<input id="revoke-password" type="password" autoComplete="current-password" maxLength={128} required value={password} onChange={e=>setPassword(e.target.value)} disabled={busy}/></label><button disabled={busy||wait>0||!password}>{busy?'正在退出…':wait?`请等待 ${wait} 秒`:'退出其他设备'}</button></form>}
  </>}
 </section>
}
