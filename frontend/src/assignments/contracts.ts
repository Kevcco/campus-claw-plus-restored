import { bounded, shape, timestamp, validId } from '../shared/values.ts'
import { trimSpace } from '../materials/contracts.ts'

export type Assignment = { id: string; class_id: string; teacher_id: string; title: string; description: string; deadline: string; version: 1; created_at: string }
export type Submission = { id: string; assignment_id: string; assignment_version: number; student_id: string; answer: string; task_id: string; created_at: string }
export type Accepted = { submission_id: string; task_id: string; status: 'pending' }
export type Task = { task_id: string; submission_id: string; status: 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled'; attempt: number; execution_epoch: number; version: number; cancel_requested: boolean; created_at: string; updated_at: string; error: null | { code: 'EXECUTION_FAILED' | 'RETRY_EXHAUSTED'; message: string } }
export type Page<T> = { items: T[]; page: number; page_size: number; total: number }
export type CreateInput = Pick<Assignment, 'title' | 'description' | 'deadline'>
export type SubmitInput = { answer: string; assignment_version: number; file_ids?: string[] }
export const attachmentReviewAnswer = '已提交答案附件，请教师查看原件批阅。'
export type AnswerFile = { id: string; name: string; media_type: string; size_bytes: number; sha256: string; text: string; data?: string }
export type FileTranscription = {state:'none'|'running'|'succeeded'|'unreadable'|'failed'|'edited';version:number;text:string;model_text:string;reason:string;editable:boolean;available:boolean}
export function parseTranscription(v:unknown):FileTranscription {
  if(!shape(v,['state','version','text','model_text','reason','editable','available']) || !['none','running','succeeded','unreadable','failed','edited'].includes(String(v.state)) || !integer(v.version,0) || !bounded(v.text,0,20000) || !bounded(v.model_text,0,20000) || !['','timeout','interrupted','image_unreadable','unavailable'].includes(String(v.reason)) || typeof v.editable!=='boolean' || typeof v.available!=='boolean') return invalid()
  return v as FileTranscription
}
export function parseAnswerFile(v: unknown): AnswerFile {
  if (typeof v !== 'object' || v === null) return invalid()
  const f = v as AnswerFile
  if (!/^[a-f0-9]{32}$/.test(f.id) || typeof f.name !== 'string' || typeof f.text !== 'string' || typeof f.media_type !== 'string' || !Number.isSafeInteger(f.size_bytes) || f.size_bytes < 1 || f.size_bytes > 4*1024*1024 || !/^[a-f0-9]{64}$/.test(f.sha256) || (f.data !== undefined && typeof f.data !== 'string')) return invalid()
  return f
}
const invalid = (): never => { throw new Error('作业数据不符合合同。') }
const integer = (v: unknown, min: number, max = Number.MAX_SAFE_INTEGER): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max
const text = (v: unknown, max: number): v is string => bounded(v, 1, max) && !/[\uD800-\uDFFF]/u.test(v)
export function parseAssignment(v: unknown, id?: string): Assignment {
  if (!shape(v, ['id', 'class_id', 'teacher_id', 'title', 'description', 'deadline', 'version', 'created_at']) ||
    !validId(v.id) || (id !== undefined && v.id !== id) || !validId(v.class_id) || !validId(v.teacher_id) ||
    !text(v.title, 200) || !trimSpace(v.title) || !text(v.description, 20000) || !trimSpace(v.description) ||
    !timestamp(v.deadline) || !timestamp(v.created_at) || v.version !== 1) return invalid()
  return { ...v } as Assignment
}
export function parseSubmission(v: unknown, id?: string): Submission {
  if (!shape(v, ['id', 'assignment_id', 'assignment_version', 'student_id', 'answer', 'task_id', 'created_at']) ||
    !validId(v.id) || (id !== undefined && v.id !== id) || !validId(v.assignment_id) || !integer(v.assignment_version, 1) ||
    !validId(v.student_id) || !text(v.answer, 20000) || !validId(v.task_id) || !timestamp(v.created_at)) return invalid()
  return { ...v } as Submission
}
export function parseAccepted(v: unknown): Accepted {
  if (!shape(v, ['submission_id', 'task_id', 'status']) || !validId(v.submission_id) || !validId(v.task_id) || v.status !== 'pending') return invalid()
  return { ...v } as Accepted
}
export function parseTask(v: unknown, id?: string): Task {
  if (!shape(v, ['task_id', 'submission_id', 'status', 'attempt', 'execution_epoch', 'version', 'cancel_requested', 'created_at', 'updated_at', 'error']) ||
    !validId(v.task_id) || (id !== undefined && v.task_id !== id) || !validId(v.submission_id) ||
    !['pending', 'running', 'succeeded', 'failed', 'cancelled'].includes(v.status as string) ||
    !integer(v.attempt, 0, 3) || !integer(v.execution_epoch, 0) || !integer(v.version, 1) || typeof v.cancel_requested !== 'boolean' ||
    !timestamp(v.created_at) || !timestamp(v.updated_at)) return invalid()
  if (v.status === 'failed') {
    if (v.attempt < 1 || !shape(v.error, ['code', 'message']) ||
      !((v.error.code === 'EXECUTION_FAILED' && v.error.message === '任务执行失败') ||
        (v.error.code === 'RETRY_EXHAUSTED' && v.error.message === '重试次数已用尽' && v.attempt === 3))) return invalid()
  } else if (v.error !== null) return invalid()
  if ((v.status === 'pending' && v.attempt > 2) || (['running', 'succeeded'].includes(v.status as string) && v.attempt < 1) ||
    (v.status === 'cancelled' && !v.cancel_requested) || (['pending', 'failed', 'succeeded'].includes(v.status as string) && v.cancel_requested)) return invalid()
  return { ...v } as Task
}
export function parsePage<T extends { id: string }>(v: unknown, page: number, parse: (item: unknown) => T): Page<T> {
  if (!shape(v, ['items', 'page', 'page_size', 'total']) || !Array.isArray(v.items) || v.page !== page || v.page_size !== 20 || !integer(v.total, 0) ||
    v.items.length !== Math.max(0, Math.min(20, v.total - (page - 1) * 20))) return invalid()
  const items = v.items.map(item => parse(item))
  if (new Set(items.map(item => item.id)).size !== items.length) return invalid()
  return { items, page, page_size: 20, total: v.total }
}
export function validateCreate(v: CreateInput) {
  for (const field of ['title', 'description', 'deadline'] as const) {
    const error = createFieldError(field, v[field])
    if (error) throw new Error(error)
  }
  validateBytes(v)
  return v
}
export function createFieldError(field: keyof CreateInput, value: string) {
  if (field === 'deadline') return timestamp(value) ? '' : '请选择有效的截止时间。'
  const max = field === 'title' ? 200 : 20000
  return text(value, max) && trimSpace(value) ? '' : `${field === 'title' ? '标题' : '说明'}须为 1–${max} 个字符。`
}
export function validateSubmit(v: SubmitInput) {
  const tooLong=[...v.answer].length>20000
  if (v.file_ids && (v.file_ids.length > 6 || new Set(v.file_ids).size !== v.file_ids.length || v.file_ids.some(id => !/^[a-f0-9]{32}$/.test(id)))) throw new Error('附件列表有误，请重新读取。')
  if (!text(v.answer, 20000) && !(v.answer === '' && v.file_ids?.length)) throw new Error(tooLong ? '文字内容过长，请精简至 20,000 字以内。' : '请填写答案，或添加答案文件。')
  if (!integer(v.assignment_version, 1)) throw new Error('请刷新作业后再提交。')
  validateBytes(v)
  return v
}
export function validateBytes(v: object) {
  if (new TextEncoder().encode(JSON.stringify(v)).length > 65536) throw new Error('内容过长，请适当精简后再提交。')
}
export function assignmentRoute(path: string): { kind: 'list' | 'new' } | { kind: 'assignment' | 'submission'; id: string } | undefined {
  if (path === '/app/assignments') return { kind: 'list' }
  if (path === '/app/assignments/new') return { kind: 'new' }
  const m = /^\/app\/(assignments|submissions)\/([^/]+)$/.exec(path)
  return m && validId(m[2]) ? { kind: m[1] === 'assignments' ? 'assignment' : 'submission', id: m[2] } : undefined
}
export const taskLabel = (t: Task) => t.status === 'running' && t.cancel_requested ? '取消处理中' : ({ pending: '待处理', running: '处理中', succeeded: '处理完成', failed: '失败', cancelled: '已取消' })[t.status]
export const canCancel = (t: Task) => (t.status === 'pending' || t.status === 'running') && !t.cancel_requested
export const canRetry = (t: Task) => t.status === 'failed' && t.attempt < 3 && t.error?.code === 'EXECUTION_FAILED'
