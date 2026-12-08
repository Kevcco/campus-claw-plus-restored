import type { SessionJSONRequest } from '../auth/client.ts'
import { AuthError } from '../auth/client.ts'
import { shape, validId, bounded } from '../shared/values.ts'

export function validLearningLabel(value: unknown, max: number): value is string {
  return typeof value === 'string' && value === value.trim() && value !== '待归类' &&
    Array.from(value).length <= max && !/[\p{Cc}\uD800-\uDFFF]/u.test(value)
}
const bad = () => new AuthError(0, '分类数据不完整，请重新读取。')
export type TaggedCriterion = { criterion_id: string; description: string; topic: string }

export function assignmentLabelsClient(request: SessionJSONRequest) {
  function path(id: string, rubric?: number, criterion?: string) {
    if (!validId(id) || rubric !== undefined && (!Number.isSafeInteger(rubric) || rubric < 1) || criterion !== undefined && !validId(criterion)) throw bad()
    return '/api/v1/learning-workspace/assignment-labels/' + id +
      (rubric === undefined ? '' : '/rubrics/' + rubric) + (criterion === undefined ? '' : '/' + criterion)
  }
  return {
    async subject(id: string, signal: AbortSignal) {
      const v = await request(path(id), {method:'GET',success:200,maximum:1024,signal})
      if (!shape(v,['subject']) || !validLearningLabel(v.subject,40)) throw bad()
      return v.subject
    },
    async setSubject(id: string, previous: string, subject: string, signal: AbortSignal) {
      if (!validLearningLabel(previous,40) || !validLearningLabel(subject,40)) throw new AuthError(400,'学科名称须在 40 个字符以内，不能使用「待归类」。')
      const v = await request(path(id), {method:'PUT',body:{previous,subject},success:200,maximum:1024,signal})
      if (!shape(v,['subject']) || v.subject !== subject) throw bad()
    },
    async rubric(id: string, version: number, signal: AbortSignal): Promise<TaggedCriterion[]> {
      const v = await request(path(id,version), {method:'GET',success:200,maximum:65536,signal})
      if (!shape(v,['items']) || !Array.isArray(v.items) || v.items.length > 8) throw bad()
      const seen = new Set<string>()
      return v.items.map(row => {
        if (!shape(row,['criterion_id','description','topic']) || !validId(row.criterion_id) || !bounded(row.description,1,300) || !validLearningLabel(row.topic,60) || seen.has(row.criterion_id)) throw bad()
        seen.add(row.criterion_id)
        return {criterion_id:row.criterion_id,description:row.description,topic:row.topic}
      })
    },
    async setTopic(id: string, version: number, criterion: string, previous: string, topic: string, signal: AbortSignal) {
      if (!validLearningLabel(previous,60) || !validLearningLabel(topic,60)) throw new AuthError(400,'知识点须在 60 个字符以内，不能使用「待归类」。')
      const v = await request(path(id,version,criterion), {method:'PUT',body:{previous,topic},success:200,maximum:1024,signal})
      if (!shape(v,['topic']) || v.topic !== topic) throw bad()
    }
  }
}
export type AssignmentLabelsClient = ReturnType<typeof assignmentLabelsClient>
