import type { SessionJSONRequest } from '../auth/client.ts'
import { AuthError } from '../auth/client.ts'
import { shape, validId } from '../shared/values.ts'
import {parseTeachingActivity} from './teaching-activity.ts'

export type ClassroomContext = { version:1; display_name:string|null; current_class:{id:string;name:string}; classes:Array<{id:string;name:string}> }
export type ReviewFilters = {assignment_id:string;state:'all'|'pending'|'saved';from:string;to:string;page:number;page_size:number}
export type RecordBase = {submission_id:string;assignment_id:string;title:string;assignment_version:number;rubric_version:number;publication_version:number;submitted_at:string;published_at:string|null;score:number;max_score:number}
export type ReviewRecord = RecordBase & {criterion_id:string;description:string;state:'pending'|'saved';correction_version:number}
export type ProgressRecord = RecordBase & {attempt:number}
export type JourneyPage<T> = {version:1;class_id:string;as_of:string;filters:ReviewFilters;total:number;items:T[]}
const fail=()=>new AuthError(0,'课堂记录不完整，请重新读取。')
const integer=(v:unknown,min=0,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max
const text=(v:unknown,max:number,min=0):v is string=>typeof v==='string'&&[...v].length>=min&&[...v].length<=max
const timestamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(v)&&Number.isFinite(Date.parse(v))
const classroom=(v:unknown)=>shape(v,['id','name'])&&validId(v.id)&&text(v.name,128)
export function parseClassroomContext(v:unknown):ClassroomContext {
 if(!shape(v,['version','display_name','current_class','classes'])||v.version!==1||v.display_name!==null&&!text(v.display_name,120)||!classroom(v.current_class)||!Array.isArray(v.classes)||v.classes.length>200||!v.classes.every(classroom)||new Set(v.classes.map(c=>c.id)).size!==v.classes.length||!v.classes.some(c=>c.id===(v.current_class as {id:string}).id))throw fail()
 return v as ClassroomContext
}
function filters(v:unknown):v is ReviewFilters{
 return shape(v,['assignment_id','state','from','to','page','page_size'])&&(v.assignment_id===''||validId(v.assignment_id))&&['all','pending','saved'].includes(String(v.state))&&(v.from===''&&v.to===''||timestamp(v.from)&&timestamp(v.to)&&Date.parse(v.from)<Date.parse(v.to)&&Date.parse(v.to)-Date.parse(v.from)<=366*86400000)&&integer(v.page,1,10000)&&integer(v.page_size,1,50)
}
export function parseJourneyPage(v:unknown,progress=false):JourneyPage<ReviewRecord|ProgressRecord>{
 if(!shape(v,['version','class_id','as_of','filters','total','items'])||v.version!==1||!validId(v.class_id)||!timestamp(v.as_of)||!filters(v.filters)||!integer(v.total)||!Array.isArray(v.items)||v.items.length>v.filters.page_size||v.items.length!==Math.min(v.filters.page_size,Math.max(0,v.total-(v.filters.page-1)*v.filters.page_size)))throw fail()
 const base=['submission_id','assignment_id','title','assignment_version','rubric_version','publication_version','submitted_at','published_at','score','max_score']
 for(const item of v.items){
  if(!shape(item,[...base,...(progress?['attempt']:['criterion_id','description','state','correction_version'])])||!validId(item.submission_id)||!validId(item.assignment_id)||!text(item.title,200,1)||!integer(item.assignment_version,1)||!integer(item.rubric_version,1)||!integer(item.publication_version,2)||!timestamp(item.submitted_at)||item.published_at!==null&&!timestamp(item.published_at)||!integer(item.score,0,100000)||!integer(item.max_score,1,100000)||item.score>item.max_score)throw fail()
  if(progress? !integer(item.attempt,1) : !validId(item.criterion_id)||!text(item.description,300,1)||!integer(item.correction_version)||item.score>=item.max_score||item.state!==(item.correction_version?'saved':'pending'))throw fail()
 }
 if(new Set(v.items.map(i=>`${i.submission_id}:${i.publication_version}:${progress?'':i.criterion_id}`)).size!==v.items.length)throw fail()
 return v as JourneyPage<ReviewRecord|ProgressRecord>
}
export function journeysClient(request:SessionJSONRequest){
 return {
  async activity(query:URLSearchParams,signal?:AbortSignal){return parseTeachingActivity(await request('/api/v1/classroom/activity?'+query,{method:'GET',signal,success:200,maximum:262144}))},
  async context(signal?:AbortSignal){return parseClassroomContext(await request('/api/v1/classroom/context',{method:'GET',signal,success:200,maximum:262144}))},
  async review(query:URLSearchParams,signal?:AbortSignal){return parseJourneyPage(await request('/api/v1/classroom/review?'+query,{method:'GET',signal,success:200,maximum:262144})) as JourneyPage<ReviewRecord>},
  async progress(query:URLSearchParams,signal?:AbortSignal){return parseJourneyPage(await request('/api/v1/classroom/progress?'+query,{method:'GET',signal,success:200,maximum:262144}),true) as JourneyPage<ProgressRecord>},
 }
}
