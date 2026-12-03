import {shape,validId} from '../shared/values.ts'
export type EvidenceReview={answer_sha256:string;source_sha256:string|null;cited_labels:string[];unknown_labels:string[];unavailable_labels:string[];uncited:boolean;semantic_verified:false}
export type GradingReliability={submission_id:string;submission_version:number;publication_version:number;ai_available:boolean;warnings:{code:string;criterion_id:string|null;message:string}[];items:{criterion_id:string;ai_score:number;published_score:number|null;max_score:number}[]}
const fail=()=>new Error('复核信息格式有误，请重新读取。')
const hash=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const integer=(x:unknown,min=0)=>Number.isSafeInteger(x)&&Number(x)>=min
const labels=(x:unknown)=>Array.isArray(x)&&x.length<=128&&new Set(x).size===x.length&&x.every(s=>typeof s==='string'&&/^资料[1-9][0-9]{0,8}$/.test(s))
export function parseEvidenceReview(v:unknown):EvidenceReview{
 if(!shape(v,['answer_sha256','source_sha256','cited_labels','unknown_labels','unavailable_labels','uncited','semantic_verified'])||!hash(v.answer_sha256)||v.source_sha256!==null&&!hash(v.source_sha256)||!labels(v.cited_labels)||!labels(v.unknown_labels)||!labels(v.unavailable_labels)||typeof v.uncited!=='boolean'||v.semantic_verified!==false)throw fail()
 return v as EvidenceReview
}
export function parseGradingReliability(v:unknown):GradingReliability{
 if(!shape(v,['submission_id','submission_version','publication_version','ai_available','warnings','items'])||!validId(v.submission_id)||!integer(v.submission_version,1)||!integer(v.publication_version)||typeof v.ai_available!=='boolean'||!Array.isArray(v.warnings)||v.warnings.length>100||!v.warnings.every(w=>shape(w,['code','criterion_id','message'])&&['zero_score','full_score','unreadable','missing_evidence','uncertain_symbols'].includes(String(w.code))&&(w.criterion_id===null||validId(w.criterion_id))&&typeof w.message==='string'&&w.message.length>0&&w.message.length<=400)||!Array.isArray(v.items)||v.items.length>100||!v.items.every(i=>shape(i,['criterion_id','ai_score','published_score','max_score'])&&validId(i.criterion_id)&&integer(i.ai_score)&&integer(i.max_score,1)&&Number(i.ai_score)<=Number(i.max_score)&&(i.published_score===null||integer(i.published_score)&&Number(i.published_score)<=Number(i.max_score))))throw fail()
 return v as GradingReliability
}
