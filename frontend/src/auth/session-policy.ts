import {shape} from '../shared/values.ts'
export type DeviceSession={id:string;current:boolean;mode:'session'|'remember'|'legacy';device:string;created_at:string|null;last_rotated_at:string|null;idle_expires_at:string;absolute_expires_at:string}
export type DeviceSessions={items:DeviceSession[];as_of:string;current:DeviceSession;page:number;page_size:20;total:number}
const stamp=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(x)&&Number.isFinite(Date.parse(x))
const fields=['id','current','mode','device','created_at','last_rotated_at','idle_expires_at','absolute_expires_at'] as const
export function parseDeviceSessions(v:unknown,current:string,page=1):DeviceSessions{
 const fail=():never=>{throw new Error('会话记录不完整')}
 if(!shape(v,['items','as_of','current','page','page_size','total'])||!stamp(v.as_of)||!Number.isSafeInteger(v.page)||v.page!==page||page<1||page>10000||v.page_size!==20||!Number.isSafeInteger(v.total)||Number(v.total)<1||!Array.isArray(v.items)||v.items.length!==Math.max(0,Math.min(20,Number(v.total)-(page-1)*20)))return fail()
 const asOf=v.as_of
 function row(value:unknown):DeviceSession{
  if(!shape(value,[...fields])||typeof value.id!=='string'||!/^[a-f0-9]{32}$/.test(value.id)||value.current!==(value.id===current)||!['session','remember','legacy'].includes(String(value.mode))||typeof value.device!=='string'||!value.device||[...value.device].length>80||value.created_at!==null&&!stamp(value.created_at)||value.last_rotated_at!==null&&!stamp(value.last_rotated_at)||!stamp(value.idle_expires_at)||!stamp(value.absolute_expires_at))return fail()
  if(Date.parse(value.idle_expires_at)>Date.parse(value.absolute_expires_at)||Date.parse(value.idle_expires_at)<=Date.parse(asOf)||value.created_at!==null&&Date.parse(value.created_at as string)>=Date.parse(value.absolute_expires_at))return fail()
  return value as DeviceSession
 }
 const own=row(v.current);if(!own.current)return fail()
 const items=v.items.map(row),ids=new Set(items.map(x=>x.id));if(ids.size!==items.length)return fail()
 const inPage=items.filter(x=>x.current)
 if(inPage.length!==(page===1?1:0)||inPage.some(x=>fields.some(k=>x[k]!==own[k])))return fail()
 return v as DeviceSessions
}
