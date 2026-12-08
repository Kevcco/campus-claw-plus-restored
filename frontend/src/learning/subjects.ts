import type { SessionJSONRequest } from '../auth/client.ts'
import { object, validId } from '../shared/values.ts'
import { validLearningLabel } from './assignment-labels.ts'

export type SubjectCatalog = 'materials' | 'assignments'
export type SubjectGroup = { subject: string; total: number }
export type SubjectItem = {
  id: string
  kind: 'text' | 'document' | 'assignment'
  subject: string
  title: string
  created_at: string
  status?: string
  format?: string
  description?: string
  deadline?: string
}
type SubjectPage = { items: SubjectItem[]; page: number; page_size: number; total: number }

export const subjectName = (label: string) => label || '待归类'
const failure = () => new Error('学科目录返回的内容无法读取。')
const validSubject = (v: unknown): v is string => typeof v === 'string' && validLearningLabel(v, 40)
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0
const time = (s: unknown) => typeof s === 'string' && Number.isFinite(Date.parse(s))

function validRow(row: unknown, catalog: SubjectCatalog, subject: string): row is SubjectItem {
  if (!object(row) || !validId(row.id) || row.subject !== subject || typeof row.title !== 'string' || !time(row.created_at)) return false
  return catalog === 'assignments'
    ? row.kind === 'assignment' && time(row.deadline) && (row.description === undefined || typeof row.description === 'string')
    : (row.kind === 'text' || row.kind === 'document') && typeof row.status === 'string' && typeof row.format === 'string'
}

export function subjectCatalogClient(request: SessionJSONRequest) {
  const call = (path: string, signal?: AbortSignal, body?: { previous: string; subject: string }) =>
    request('/api/v1/learning-workspace/subjects/' + path, { method: body ? 'PUT' : 'GET', signal, body, maximum: 2 * 1024 * 1024, success: 200 })
  return {
    async groups(catalog: SubjectCatalog, signal: AbortSignal): Promise<SubjectGroup[]> {
      const value = await call(catalog, signal)
      if (!object(value) || !Array.isArray(value.groups) ||
          !value.groups.every(v => object(v) && validSubject(v.subject) && positive(v.total)) ||
          new Set(value.groups.map(v => v.subject)).size !== value.groups.length) throw failure()
      return value.groups
    },
    async list(catalog: SubjectCatalog, subject: string, page: number, signal: AbortSignal): Promise<SubjectPage> {
      if (!validSubject(subject) || !positive(page)) throw failure()
      const query = new URLSearchParams({ subject, page: String(page) })
      const v = await call(catalog + '?' + query, signal)
      if (!object(v) || v.page !== page || v.page_size !== 20 || typeof v.total !== 'number' ||
          !Number.isSafeInteger(v.total) || v.total < 0 || !Array.isArray(v.items) ||
          v.items.length !== Math.max(0, Math.min(20, v.total - (page - 1) * 20)) ||
          !v.items.every(item => validRow(item, catalog, subject))) throw failure()
      return { items:v.items, page, page_size:20, total:v.total }
    },
    async label(item: SubjectItem, subject: string, signal: AbortSignal) {
      if (item.kind === 'assignment' || !validId(item.id) || !validSubject(item.subject) || !validSubject(subject)) throw failure()
      const value = await call('materials/' + item.kind + '/' + item.id, signal, { previous: item.subject, subject })
      if (!object(value) || value.subject !== subject) throw failure()
    },
  }
}

export type SubjectCatalogClient = ReturnType<typeof subjectCatalogClient>
