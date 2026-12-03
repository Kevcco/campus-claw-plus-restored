import {AuthError} from '../auth/client.ts'
import type {SessionJSONRequest} from '../auth/client.ts'
import {object,validId} from '../shared/values.ts'
export type Recheck={id:string;submission_id:string;publication_version:number;criterion_id:string;question:string;answer:string;reference?:string;rule?:string;evidence:string;feedback:string;next_step:string;state:'generating'|'ready'|'assessing'|'reviewed'|'failed'|'unknown';result:''|'passed'|'needs_practice'|'uncertain';version:number;source_current:boolean}
const bad=()=>new AuthError(0,'复测记录不完整，请重新读取。')
export function parseRecheck(v:unknown):Recheck{
 if(!object(v)||!validId(v.id)||!validId(v.submission_id)||!validId(v.criterion_id)||!Number.isSafeInteger(v.publication_version)||Number(v.publication_version)<2||!Number.isSafeInteger(v.version)||Number(v.version)<1||typeof v.source_current!=='boolean'||!['generating','ready','assessing','reviewed','failed','unknown'].includes(String(v.state))||!['','passed','needs_practice','uncertain'].includes(String(v.result)))throw bad()
 for(const [k,max] of Object.entries({question:2000,answer:4000,evidence:2000,feedback:2000,next_step:2000}))if(typeof v[k]!=='string'||Array.from(v[k] as string).length>max)throw bad()
 if(v.answer===''){if('reference'in v||'rule'in v)throw bad()}else if(typeof v.reference!=='string'||typeof v.rule!=='string'||Array.from(v.reference).length>2000||Array.from(v.rule).length>2000)throw bad()
 return v as Recheck
}
export function rechecksClient(request:SessionJSONRequest){
 const call=(path:string,method:'GET'|'POST',signal?:AbortSignal,body?:object)=>request('/api/v1/learning-workspace/rechecks/'+path,{method,signal,body,success:200,maximum:512*1024})
 const id=(v:string)=>{if(!validId(v))throw bad();return v}
 const source=(submission:string,publication:number,criterion:string)=>{if(!Number.isSafeInteger(publication)||publication<2)throw bad();return 'from/'+id(submission)+'/'+publication+'/'+id(criterion)}
 return {
  async list(submission:string,publication:number,criterion:string,before?:string,signal?:AbortSignal){const v=await call(source(submission,publication,criterion)+(before?'?before='+id(before):''),'GET',signal);if(!Array.isArray(v)||v.length>20)throw bad();return v.map(parseRecheck)},
  async create(submission:string,publication:number,criterion:string,key:string,signal?:AbortSignal){return parseRecheck(await call(source(submission,publication,criterion),'POST',signal,{request_id:key}))},
  async get(value:string,signal?:AbortSignal){return parseRecheck(await call(id(value),'GET',signal))},
  async submit(value:string,version:number,answer:string,key:string,signal?:AbortSignal){return parseRecheck(await call(id(value)+'/submit','POST',signal,{expected_version:version,request_id:key,answer}))},
 }
}
export type RechecksClient=ReturnType<typeof rechecksClient>
