import { parseCitation } from '../materials/contracts.ts'
import type { Citation } from '../materials/contracts.ts'
import { bounded, shape, object, validId } from '../shared/values.ts'

export type EvidenceSource = {label:string;kind:'class_material'|'personal_file'|'course_document'|'selected_text'|'personal_note';name:string;text:string;version:string;citation:Citation|null;unavailable:boolean;source_id?:string;document?:{id:string;name:string;version:string;text:string;start:number;end:number}}
export type AnswerCorrection = {answer_sha256:string;reason:string;correction:string;version:number;state:'pending'}
export type AnswerEvidence = {sources:EvidenceSource[];source_sha256:string;answer_sha256:string;correction:AnswerCorrection|null}
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
const fail=():never=>{throw new Error('回答依据返回格式有误。')}
// A marker proves only that the answer named a source, not that it supports the claim.
export function citedLabels(answer:string):Set<string>{
 const prose=answer.replace(/```[\s\S]*?```/g,'').replace(/`[^`\n]*`/g,'')
 return new Set([...prose.matchAll(/\[(资料[1-9][0-9]*)\]|(资料[1-9][0-9]*)(?=《)/g)].map(m=>m[1]??m[2]))
}
export function parseEvidence(value:unknown):AnswerEvidence|null{
 if(value===null)return null
 if(!shape(value,['sources','source_sha256','answer_sha256','correction'])||!hash(value.source_sha256)||!hash(value.answer_sha256)||!Array.isArray(value.sources)||value.sources.length>16)return fail()
 const sources=value.sources.map((v:unknown,i:number):EvidenceSource=>{
  if(!object(v)||!shape(v,['label','kind','name','text','version','citation','unavailable',...('document'in v?['document']:[]),...('source_id'in v?['source_id']:[])])||v.label!==`资料${i+1}`||!['class_material','personal_file','course_document','selected_text','personal_note'].includes(String(v.kind))||typeof v.unavailable!=='boolean'||!bounded(v.name,1,200)||typeof v.text!=='string'||typeof v.version!=='string')return fail()
  const selected = v.kind === 'selected_text' || v.kind === 'personal_note'
  if (selected && !v.unavailable ? !validId(v.source_id) : 'source_id' in v) return fail()
  if(v.kind!=='course_document'&&'document'in v)return fail()
  if(v.unavailable){if(v.text!==''||v.version!==''||v.citation!==null||'document'in v)return fail()}
  else {
   if(!bounded(v.text,1,2000))return fail()
   if(v.kind==='class_material') {const c=parseCitation(v.citation);if(c.quote!==v.text||c.title!==v.name||String(c.material_version)!==v.version)return fail()}
   else if(!hash(v.version)||v.citation!==null)return fail()
   if(v.kind==='course_document'){const d=v.document;if(!shape(d,['id','name','version','text','start','end'])||!validId(d.id)||d.name!==v.name||d.version!==v.version||d.text!==v.text||!Number.isSafeInteger(d.start)||Number(d.start)<0||!Number.isSafeInteger(d.end)||Number(d.end)-Number(d.start)!==Array.from(v.text).length)return fail()}
  }
  return v as EvidenceSource
 })
 const c=value.correction
 if(c!==null&&(!shape(c,['answer_sha256','reason','correction','version','state'])||!hash(c.answer_sha256)||!bounded(c.reason,1,1200)||!bounded(c.correction,1,4000)||!Number.isSafeInteger(c.version)||Number(c.version)<1||c.state!=='pending'))return fail()
 return {sources,source_sha256:value.source_sha256,answer_sha256:value.answer_sha256,correction:c as AnswerCorrection|null}
}
