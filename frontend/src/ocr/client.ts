import { bounded, validId } from '../shared/values.ts'
import { trimSpace } from '../materials/contracts.ts'
import { parseStatus, parseSource, parseRevision, parseSearch, parseReceipt, validateReview } from './contracts.ts'
import type { ReviewWrite } from './contracts.ts'

// The caller supplies the authenticated transport. This component cannot create
// a session or access a bearer token.
export type OCRRequest = (path: string, options: { method: 'GET' | 'POST'; success: number; maximum: number; signal?: AbortSignal; body?: ReviewWrite; key?: string }) => Promise<unknown>
export function createOCRClient(request: OCRRequest, role: () => 'teacher' | 'student') {
  const id = (value: string) => { if (!validId(value)) throw new Error('资料ID无效。') }
  const revision = (n: number) => { if (!Number.isInteger(n) || n < 1 || n > 2147483647) throw new Error('版本无效。') }
  const teacher = () => { if (role() !== 'teacher') throw new Error('只有本班教师可以操作。') }
  return {
    async status(value: string, signal?: AbortSignal) { id(value); return parseStatus(await request(`/api/v1/documents/${value}/ocr`, { method: 'GET', success: 200, maximum: 65536, signal }), value) },
    async source(value: string, signal?: AbortSignal) { id(value); teacher(); return parseSource(await request(`/api/v1/documents/${value}/ocr-source`, { method: 'GET', success: 200, maximum: 8388608, signal })) },
    async revision(value: string, n: number, signal?: AbortSignal) {
      id(value); revision(n); if (n === 1) teacher()
      // body and pages duplicate text; Go's JSON encoder may escape <>& to six
      // bytes per character. A valid 2 MiB body must still be readable.
      return parseRevision(await request(`/api/v1/documents/${value}/ocr-revisions/${n}`, { method: 'GET', success: 200, maximum: 26 * 1048576, signal }), value, n)
    },
    async review(value: string, body: ReviewWrite, key: string, signal?: AbortSignal) {
      id(value); teacher(); const snapshot = validateReview(body)
      if (!/^[A-Za-z0-9_-]{16,64}$/.test(key)) throw new Error('提交标识无效。')
      return parseReceipt(await request(`/api/v1/documents/${value}/ocr-reviews`, { method: 'POST', success: 201, maximum: 65536, signal, body: snapshot, key }), value, snapshot.base_revision)
    },
    async action(value: string, action: 'start' | 'retry', signal?: AbortSignal) {
      id(value); teacher(); if (!['start', 'retry'].includes(action)) throw new Error('操作无效。')
      const v = await request(`/api/v1/documents/${value}/${action === 'start' ? 'ocr-jobs' : 'ocr-retry'}`, { method: 'POST', success: 202, maximum: 65536, signal })
      if (typeof v !== 'object' || v === null || Array.isArray(v) || Object.keys(v).length !== 2 || !('document_id' in v) || v.document_id !== value || !('status' in v) || v.status !== 'accepted') throw new Error('OCR响应格式无效。')
      return { document_id: value, status: 'accepted' as const }
    },
    async search(query: string, signal?: AbortSignal) {
      const value = trimSpace(query)
      if (!bounded(value, 1, 2000) || /[\p{Cc}\uD800-\uDFFF]/u.test(value)) throw new Error('请输入 1–2000 个有效搜索字符。')
      return parseSearch(await request(`/api/v1/ocr-search?q=${encodeURIComponent(value)}&mode=keyword&top_k=10`, { method: 'GET', success: 200, maximum: 1048576, signal }))
    },
  }
}
export type OCRClient = ReturnType<typeof createOCRClient>
