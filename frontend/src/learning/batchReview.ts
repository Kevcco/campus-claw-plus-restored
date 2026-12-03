import { suggestedReview } from './adoptSuggestion.ts'
import type { Grade, LearningClient } from './client.ts'

export type ReviewPreview={id:string;grade:Grade;kind:'draft'|'suggestion';items:Array<{criterion_id:string;score:number}>;reason:string;score:number;maximum:number}
export function previewReview(id:string,grade:Grade):ReviewPreview|undefined{
 grade=structuredClone(grade)
 if(!grade.version||!grade.criteria.length)return
 if(grade.draft&&grade.draft.version===grade.version&&grade.published?.review.version!==grade.version){
  return {id,grade,kind:'draft',items:grade.draft.items.map(({criterion_id,score})=>({criterion_id,score})),reason:grade.draft.reason,score:grade.draft.total_score,maximum:grade.draft.max_total}
 }
 const suggestion=suggestedReview(grade)
 if(!suggestion||grade.published?.review.version===grade.version)return
 return {id,grade,kind:'suggestion',items:suggestion.items,reason:suggestion.reason,score:grade.suggestion!.total_score,maximum:grade.suggestion!.max_total}
}
export async function publishPreview(client:Pick<LearningClient,'grade'|'saveReview'|'publish'>,row:ReviewPreview,signal:AbortSignal){
 const latest=await client.grade(row.id,signal)
 if(JSON.stringify(latest)!==JSON.stringify(row.grade))throw new Error('内容或版本已变化，请重新预览。')
 if(signal.aborted)throw new Error('操作已停止。')
 let version=latest.version!
 if(row.kind==='suggestion'){
  const draft=await client.saveReview(row.id,version,row.items,row.reason,signal);version=draft.version
 }
 if(signal.aborted)throw new Error('草稿已保存，发布尚未确认，请查回状态。')
 return client.publish(row.id,version,signal)
}
