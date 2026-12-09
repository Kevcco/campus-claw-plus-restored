import type { SessionJSONRequest } from '../auth/client.ts'
import { object, validId } from '../shared/values.ts'
import type { HelpSource } from './insights.ts'

export type PracticeScope = {subject:string; topic:string; days:'7'|'30'; as_of:string}
export type PracticeSource = {
  submission_id:string; publication_version:number; criterion_id:string; rubric_version:number; title:string; description:string
}
export type Recipient = {student_id:string; name?:string; sources:PracticeSource[]}
export type PracticeQuestion = {text:string; criterion:string; max_score:number}
export type PracticeForm = PracticeScope & {
  title:string; deadline:string; questions:PracticeQuestion[]; students:Recipient[]; material_id:string; material_version:number
}
export type PracticeDraft = PracticeForm & {id:string; version:number; assignment_id:string}
export type CandidatePage = {as_of:string; page:number; total:number; items:Recipient[]}
export type PracticeSuggestion = {questions:PracticeQuestion[]; material_id:string; material_version:number; excerpt:string; offset:number}
type PracticeSubmission = {submission_id:string; published:boolean}
export type PracticeProgress = {assignment_id:string; students:Array<{
  student_id:string; name:string; state:'pending'|'submitted'|'published'
  sources:Array<{submission_id:string; publication_version:number; criterion_id:string; available:boolean}>; submissions:PracticeSubmission[]
}>}
export type PracticeLink = {assignment_id:string; title:string}

const number = (val:unknown,min=0):val is number => typeof val==='number' && Number.isSafeInteger(val) && val>=min
const date = (val:unknown):val is string => typeof val==='string' && Number.isFinite(Date.parse(val))
const bad = () => new Error('复练记录格式有误，请重新读取。')
const id = (value:string) => {if(!validId(value))throw bad();return value}
function questions(v:unknown):v is PracticeQuestion[]{
  return Array.isArray(v) && v.length<=2 && v.every(q=>object(q)&&typeof q.text==='string'&&typeof q.criterion==='string'&&number(q.max_score)&&q.max_score<=100000)
}
function recipients(v:unknown):v is Recipient[]{
  return Array.isArray(v)&&v.every(r=>object(r)&&validId(r.student_id)&&(r.name===undefined||typeof r.name==='string')&&
    Array.isArray(r.sources)&&r.sources.length>0&&r.sources.every(s=>object(s)&&validId(s.submission_id)&&number(s.publication_version,2)&&validId(s.criterion_id)&&number(s.rubric_version,1)&&typeof s.title==='string'&&typeof s.description==='string'))&&
    new Set(v.map(r=>r.student_id)).size===v.length
}
function draft(v:unknown):PracticeDraft{
  if(!object(v)||!validId(v.id)||!number(v.version,1)||(v.assignment_id!==''&&!validId(v.assignment_id))||
    ![v.subject,v.topic,v.title].every(k=>typeof k==='string')||!['7','30'].includes(String(v.days))||!date(v.as_of)||
    (v.deadline!==''&&!date(v.deadline))||!recipients(v.students)||!questions(v.questions)||
    (v.material_id!==''&&!validId(v.material_id))||!number(v.material_version))throw bad()
  return v as PracticeDraft
}
export function practiceURL(scope?:Pick<PracticeScope,'subject'|'topic'|'days'>,draftID?:string){
  const params=new URLSearchParams({view:'practice'})
  if(draftID)params.set('draft',id(draftID))
  else if(scope){params.set('subject',scope.subject);params.set('topic',scope.topic);params.set('days',scope.days)}
  return '/app/activity?'+params
}
export function practiceClient(request:SessionJSONRequest){
  const call=(path:string,method:'GET'|'POST'|'PUT',signal?:AbortSignal,body?:object)=>
    request('/api/v1/learning-workspace/practice/'+path,{method,body,signal,success:200,maximum:4*1024*1024})
  return {
    async candidates(scope:PracticeScope,page:number,signal:AbortSignal):Promise<CandidatePage>{
      const query=new URLSearchParams({subject:scope.subject,topic:scope.topic,days:scope.days,page:String(page)})
      if(scope.as_of)query.set('as_of',scope.as_of)
      const v=await call('candidates?'+query,'GET',signal)
      if(!object(v)||v.page!==page||!date(v.as_of)||!number(v.total)||!recipients(v.items)||v.items.length>20)throw bad()
      return v as CandidatePage
    },
    async drafts(page:number,signal:AbortSignal){
      const v=await call('drafts?page='+page,'GET',signal)
      if(!object(v)||v.page!==page||!number(v.total)||!Array.isArray(v.items)||v.items.length>20)throw bad()
      return {items:v.items.map(draft),total:v.total}
    },
    async get(key:string,signal:AbortSignal){return draft(await call('drafts/'+id(key),'GET',signal))},
    async save(key:string,version:number,input:PracticeForm,signal:AbortSignal){
      return draft(await call(key?'drafts/'+id(key):'drafts',key?'PUT':'POST',signal,{...input,expected_version:version}))
    },
    async generate(key:string,version:number,requestId:string,signal:AbortSignal):Promise<PracticeSuggestion>{
      const v=await call('drafts/'+id(key)+'/generate','POST',signal,{expected_version:version,request_id:requestId})
      if(!object(v)||!questions(v.questions)||!v.questions.length||!validId(v.material_id)||!number(v.material_version,1)||typeof v.excerpt!=='string'||!number(v.offset))throw bad()
      return v as PracticeSuggestion
    },
    async publish(key:string,version:number,requestId:string,signal:AbortSignal){
      const v=await call('drafts/'+id(key)+'/publish','POST',signal,{expected_version:version,request_id:requestId})
      if(!object(v)||!validId(v.assignment_id))throw bad()
      return v.assignment_id
    },
    async assignment(key:string,signal:AbortSignal):Promise<PracticeProgress>{
      const v=await call('assignments/'+id(key),'GET',signal)
      if(!object(v)||v.assignment_id!==key||!Array.isArray(v.students)||!v.students.every(r=>object(r)&&validId(r.student_id)&&typeof r.name==='string'&&
        ['pending','submitted','published'].includes(String(r.state))&&Array.isArray(r.sources)&&r.sources.every(s=>object(s)&&typeof s.available==='boolean'&&validId(s.submission_id)&&validId(s.criterion_id)&&number(s.publication_version,2))&&
        Array.isArray(r.submissions)&&r.submissions.every(s=>object(s)&&validId(s.submission_id)&&typeof s.published==='boolean')))throw bad()
      return v as PracticeProgress
    },
    async from(source:HelpSource,signal:AbortSignal):Promise<PracticeLink[]>{
      const v=await call('from/'+id(source.submission)+'/'+source.publication+'/'+id(source.criterion),'GET',signal)
      if(!object(v)||!Array.isArray(v.items)||!v.items.every(i=>object(i)&&validId(i.assignment_id)&&typeof i.title==='string'))throw bad()
      return v.items as PracticeLink[]
    }
  }
}
export type PracticeClient = ReturnType<typeof practiceClient>
