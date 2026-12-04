import type { SessionJSONRequest } from '../auth/client.ts'
import type { AssignmentClient } from '../assignments/client.ts'
import { object, validId } from '../shared/values.ts'
import type { CorrectionDetail, Grade, LearningClient } from './client.ts'

const outcomes = ['passed','needs_practice','uncertain','unreviewed'] as const
export type InsightState = typeof outcomes[number] | 'pending' | 'corrected'
export type InsightsView = 'notebook' | 'insights'
export type InsightQuery = {
  days: '7' | '30' | 'all'; page: number; subject?: string; topic?: string
  state?: InsightState; detail?: 'all'
}
export type InsightRow = {
  submission_id:string; assignment_id:string; title:string; publication_version:number; criterion_id:string
  description:string; score:number; max_score:number; subject:string; topic:string; published_at:string|null
  corrected:boolean; corrected_at:string|null; recheck_result:''|'passed'|'needs_practice'|'uncertain'; rechecked_at:string|null
}
export type InsightData = {
  as_of:string; days:InsightQuery['days']; page:number; total:number
  totals:Record<'mistakes'|'corrected'|typeof outcomes[number],number>
  subjects:Array<{subject:string;students:number;assignments:number;mistakes:number;corrected:number}>
  topics:Array<{subject:string;topic:string;mistakes:number;corrected:number}>
  items:InsightRow[]
}
export const stateNames:Record<InsightState,string> = {
  pending:'待订正',corrected:'已订正',passed:'复测通过',needs_practice:'仍需练习',uncertain:'结果待核对',unreviewed:'暂无评阅结果'
}
export function queryFromURL(params:URLSearchParams,view:InsightsView):InsightQuery {
  const d=params.get('days')
  const days=d==='30'?'30':d==='7'?'7':view==='notebook'?'all':'7'
  const page=Number(params.get('page')), state=params.get('state')
  return {
    days,page:Number.isSafeInteger(page)&&page>0?page:1,
    subject:params.get('subject')??undefined, topic:params.get('topic')??undefined,
    state:state&&Object.hasOwn(stateNames,state)?state as InsightState:undefined,
    detail:params.get('detail')==='all'?'all':undefined
  }
}
export function insightParams(filters:InsightQuery){
  const q=new URLSearchParams({days:filters.days,page:String(filters.page)})
  for(const k of ['subject','topic','state','detail'] as const) if(filters[k]!==undefined) q.set(k, filters[k]!)
  return q
}
const count=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
const text=(v:unknown)=>typeof v==='string'
const time=(v:unknown)=>text(v)&&Number.isFinite(Date.parse(v as string))
const optionalTime=(v:unknown)=>v===null||time(v)
export function parseInsights(data:unknown,query:InsightQuery):InsightData{
  const invalid=()=>new Error('学情数据不完整，请重新读取。')
  if(!object(data)||data.days!==query.days||data.page!==query.page||!count(data.total)||!time(data.as_of)||
    !object(data.totals)||!Array.isArray(data.subjects)||!Array.isArray(data.topics)||!Array.isArray(data.items)||data.items.length>20)throw invalid()
  const totals=data.totals
  if(!['mistakes','corrected',...outcomes].every(k=>count(totals[k])))throw invalid()
  if(!data.subjects.every(s=>object(s)&&text(s.subject)&&[s.students,s.assignments,s.mistakes,s.corrected].every(count))||
    !data.topics.every(t=>object(t)&&text(t.subject)&&text(t.topic)&&count(t.mistakes)&&count(t.corrected)))throw invalid()
  if(!data.items.every(r=>object(r)&&validId(r.submission_id)&&validId(r.assignment_id)&&validId(r.criterion_id)&&
    count(r.publication_version)&&Number(r.publication_version)>=2&&[r.title,r.description,r.subject,r.topic].every(text)&&
    count(r.score)&&count(r.max_score)&&Number(r.score)<=Number(r.max_score)&&typeof r.corrected==='boolean'&&
    ['',...outcomes.slice(0,3)].includes(String(r.recheck_result))&&[r.published_at,r.corrected_at,r.rechecked_at].every(optionalTime)))throw invalid()
  return data as unknown as InsightData
}
export function insightsClient(request:SessionJSONRequest){
  return async (query:InsightQuery,signal:AbortSignal)=>parseInsights(await request('/api/v1/learning-workspace/insights?'+insightParams(query),
    {method:'GET',success:200,signal,maximum:1024*1024}),query)
}
export type HelpSource={submission:string;publication:number;criterion:string}
export function readHelpSource(q:URLSearchParams):HelpSource|undefined {
  const submission=q.get('submission'),criterion=q.get('criterion'),version=q.get('publication')
  if(q.get('from')!=='mistake'||!validId(submission)||!validId(criterion)||!version||!/^\d+$/.test(version))return
  const publication=Number(version)
  if(Number.isSafeInteger(publication)&&publication>=2)return{submission,criterion,publication}
}
export function helpURL(source:HelpSource){
  return '/app/assistant?'+new URLSearchParams({from:'mistake',submission:source.submission,publication:String(source.publication),criterion:source.criterion})
}
export function currentMistake(grade:Grade,source:HelpSource){
  const published=grade.published
  if(published?.review.version===source.publication &&
    published.review.items.some(item=>item.criterion_id===source.criterion&&item.score<item.max_score))return published
}
export type HelpAssignments=Pick<AssignmentClient,'submission'|'detail'>
export async function loadHelpDraft(client:Pick<LearningClient,'grade'|'correction'>,assignments:HelpAssignments,source:HelpSource,signal:AbortSignal){
  const grade=await client.grade(source.submission,signal)
  signal.throwIfAborted()
  if(!currentMistake(grade,source))throw new Error('这份反馈已经更新。')
  const submission=await assignments.submission(source.submission,signal)
  signal.throwIfAborted()
  const [assignment,detail]=await Promise.all([
    assignments.detail(submission.assignment_id,signal),
    client.correction(source.submission,source.publication,source.criterion,signal)
  ])
  if(assignment.id!==submission.assignment_id||assignment.version!==submission.assignment_version)throw new Error('原作业版本暂不可用。')
  return buildHelpQuestion(assignment.description,detail)
}
export function buildHelpQuestion(prompt:string,detail:CorrectionDetail){
  // Use short excerpts so there is room for the student's own question.
  const excerpt=(s:string,n:number)=>{
    const normalized=s.replace(/\r\n?/g,'\n').replace(/[\p{Cc}\uD800-\uDFFF]/gu,ch=>ch==='\n'||ch==='\t'?ch:' ').trim()
    if(normalized.length<=n)return normalized
    const prefix=normalized.slice(0,n-1).replace(/[\uD800-\uDBFF]$/,'')
    return prefix+'…'
  }
  return ['我卡在这个评分项，请给我一个下一步提示。','原题：'+excerpt(prompt,400),'评分项：'+excerpt(detail.item.description,200),
    '我的原作答：'+excerpt(detail.original_answer,600),'教师反馈：'+excerpt(detail.feedback,400)].join('\n')
}
