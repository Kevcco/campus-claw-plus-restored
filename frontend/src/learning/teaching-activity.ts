import {shape,validId} from '../shared/values.ts'
import {AuthError} from '../auth/client.ts'
const kinds=['assignment','submission','publication','grading','indexing'] as const
const states=['succeeded','failed','unknown','running'] as const
export type TeachingActivityData={version:1;class_id:string;as_of:string;from:string;filters:{days:number;kind:string;state:string;page:number;page_size:number};counts:Record<'assignments'|'submissions'|'publications'|'attempts'|'succeeded'|'failed'|'unknown'|'running'|'ended'|'input_tokens'|'output_tokens'|'missing_usage',number>;undated_reviews:number;undated_publications:number;total:number;items:Array<{kind:typeof kinds[number];object_id:string;title:string;at:string;state:typeof states[number];input_tokens:number|null;output_tokens:number|null;duration_ms:number|null}>}
const int=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
const date=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(v)&&Number.isFinite(Date.parse(v))
export function parseTeachingActivity(v:unknown):TeachingActivityData{
 const fail=()=>{throw new AuthError(0,'教学活动记录不完整，请重新读取。')}
 if(!shape(v,['version','class_id','as_of','from','filters','counts','undated_reviews','undated_publications','total','items'])||v.version!==1||!validId(v.class_id)||!date(v.as_of)||!date(v.from)||!int(v.undated_reviews)||!int(v.undated_publications)||!int(v.total)||!Array.isArray(v.items))return fail()
 const f=v.filters,c=v.counts
 if(!shape(f,['days','kind','state','page','page_size'])||![7,30].includes(Number(f.days))||typeof f.days!=='number'||!['all',...kinds].includes(String(f.kind))||!['all',...states].includes(String(f.state))||!int(f.page)||f.page<1||f.page>10000||!int(f.page_size)||f.page_size<1||f.page_size>50||Date.parse(v.as_of)-Date.parse(v.from)!==f.days*86400000||v.items.length!==Math.min(f.page_size,Math.max(0,v.total-(f.page-1)*f.page_size)))return fail()
 if(!shape(c,['assignments','submissions','publications','attempts','succeeded','failed','unknown','running','ended','input_tokens','output_tokens','missing_usage'])||!Object.values(c).every(int))return fail()
 const counts=c as TeachingActivityData['counts']
 if(counts.ended!==counts.succeeded+counts.failed+counts.unknown||counts.attempts!==counts.ended+counts.running||counts.missing_usage>counts.attempts)return fail()
 for(const x of v.items)if(!shape(x,['kind','object_id','title','at','state','input_tokens','output_tokens','duration_ms'])||!kinds.includes(x.kind as typeof kinds[number])||!states.includes(x.state as typeof states[number])||!validId(x.object_id)||typeof x.title!=='string'||[...x.title].length<1||[...x.title].length>200||!date(x.at)||Date.parse(x.at)<Date.parse(v.from)||Date.parse(x.at)>=Date.parse(v.as_of)||![x.input_tokens,x.output_tokens,x.duration_ms].every(n=>n===null||int(n))||f.kind!=='all'&&x.kind!==f.kind||f.state!=='all'&&x.state!==f.state)return fail()
 return v as TeachingActivityData
}
