import { bounded, shape, validId } from '../shared/values.ts'

export type OCRStatus = { document_id: string; title: string; format: 'pdf' | 'docx' | 'png' | 'jpeg'; original_version: 1; original_status: 'queued' | 'processing' | 'ready' | 'needs_ocr' | 'failed'; page_count: number | null; status: 'not_required' | 'idle' | 'queued' | 'processing' | 'failed' | 'needs_review' | 'ready'; latest_revision: number | null; published_revision: number | null; attempts: number; failure_reason: string | null; can_start: boolean; can_retry: boolean }
export type PageText = { page: number; text: string }
export type Revision = { document_id: string; original_version: 1; revision: number; kind: 'ocr' | 'review'; body: string; pages: PageText[] }
export type SourceWord = { text: string; char_start: number; char_end: number; bbox: [number, number, number, number]; engine_confidence: number }
export type SourcePage = { page: number; width: number; height: number; rotation_applied: 0 | 90 | 180 | 270; source: 'ocr' | 'text_layer'; char_start: number; char_end: number; words: SourceWord[] }
export type OCRSource = { status: 'needs_review'; engine: 'tesseract-5.5.4-fast-8741641' | 'tesseract-5.5.4-fast-8741641-osd6-script'; body: string; pages: SourcePage[]; quality: 'acceptable_candidate' | 'low_quality' }
export type ReviewWrite = { base_revision: number; acknowledged: true; pages: PageText[] }
export type Receipt = { document_id: string; revision: number; status: 'ready' }
export type Citation = { document_id: string; title: string; revision: number; page: number; char_start: number; char_end: number; quote: string; url: string }
export function ocrPath(id: string, revision?: number) {
  if (!validId(id) || (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 1 || revision > 2147483647))) return bad()
  return `/app/materials/documents/${id}/ocr` + (revision === undefined ? '' : `/revisions/${revision}`)
}
export function ocrRoute(path: string): { id: string; revision?: number } | undefined {
  const match = /^\/app\/materials\/documents\/([1-9][0-9]*)\/ocr(?:\/revisions\/([1-9][0-9]*))?$/.exec(path)
  if (!match || !validId(match[1])) return
  const revision = match[2] === undefined ? undefined : Number(match[2])
  if (revision !== undefined && (!Number.isSafeInteger(revision) || revision > 2147483647)) return
  return { id: match[1], revision }
}
const int = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= lo && v <= hi
const finite = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const bad = (): never => { throw new Error('OCR响应格式无效，请刷新后重试。') }
const bytes = (v: string) => new TextEncoder().encode(v).length
const content = (v: unknown): v is string => bounded(v, 1, 2097152) && !/[\p{Cc}\uD800-\uDFFF]/u.test(v.replaceAll('\n', '').replaceAll('\t', '')) && bytes(v) <= 2097152
const title = (v: unknown): v is string => bounded(v, 1, 200)
const reasons = ['corrupt', 'encrypted', 'unsupported_content', 'resource_limit', 'ocr_timeout', 'worker_interrupted', 'language_missing', 'internal_failure']
export const ocrLabel = (s: OCRStatus['status']) => ({ not_required: '原资料状态', idle: '尚未识别', queued: '等待识别', processing: '正在识别', failed: '识别失败', needs_review: '待教师校对', ready: '已发布校对版本' })[s]
export function parseStatus(v: unknown, id: string): OCRStatus {
  if (!shape(v, ['document_id', 'title', 'format', 'original_version', 'original_status', 'page_count', 'status', 'latest_revision', 'published_revision', 'attempts', 'failure_reason', 'can_start', 'can_retry']) || !validId(v.document_id) || v.document_id !== id || !title(v.title) || !['pdf', 'docx', 'png', 'jpeg'].includes(v.format as string) || v.original_version !== 1 || !['queued', 'processing', 'ready', 'needs_ocr', 'failed'].includes(v.original_status as string) || (v.page_count !== null && !int(v.page_count, 1, 200)) || !['not_required', 'idle', 'queued', 'processing', 'failed', 'needs_review', 'ready'].includes(v.status as string) || (v.latest_revision !== null && !int(v.latest_revision, 1, 2147483647)) || (v.published_revision !== null && !int(v.published_revision, 2, 2147483647)) || !int(v.attempts, 0, 3) || (v.failure_reason !== null && !reasons.includes(v.failure_reason as string)) || typeof v.can_start !== 'boolean' || typeof v.can_retry !== 'boolean') return bad()
  const s = v as OCRStatus
  if ((s.status === 'ready' && (s.published_revision === null || s.latest_revision === null || s.failure_reason !== null || s.can_start || s.can_retry)) || (s.published_revision !== null && (s.status !== 'ready' || s.latest_revision === null || s.latest_revision < s.published_revision)) || (s.status === 'needs_review' && (s.latest_revision === null || s.published_revision !== null)) || (s.status === 'failed' ? s.failure_reason === null : s.failure_reason !== null) || (s.can_start && (s.status !== 'idle' || s.original_status !== 'needs_ocr')) || (s.can_retry && (s.status !== 'failed' || s.attempts >= 3 || !['ocr_timeout', 'worker_interrupted', 'internal_failure'].includes(s.failure_reason ?? '')))) return bad()
  return s
}
function pages(v: unknown): PageText[] {
  if (!Array.isArray(v) || v.length < 1 || v.length > 100 || v.some((p, i) => !shape(p, ['page', 'text']) || p.page !== i + 1 || !content(p.text))) return bad()
  const result = v as PageText[]
  if (bytes(result.map(p => p.text).join('\n\n')) > 2097152) return bad()
  return result
}
export function parseRevision(v: unknown, id: string, revision: number): Revision {
  if (!shape(v, ['document_id', 'original_version', 'revision', 'kind', 'body', 'pages']) || v.document_id !== id || !validId(v.document_id) || v.original_version !== 1 || v.revision !== revision || !int(revision, 1, 2147483647) || (revision === 1 ? v.kind !== 'ocr' : v.kind !== 'review') || !content(v.body)) return bad()
  const result = pages(v.pages)
  if (v.body !== result.map(p => p.text).join('\n\n')) return bad()
  return { ...v, pages: result } as Revision
}
export function validateReview(v: ReviewWrite): ReviewWrite {
  if (!shape(v, ['base_revision', 'acknowledged', 'pages']) || !int(v.base_revision, 1, 2147483646) || v.acknowledged !== true) throw new Error('请核对全部页面，并勾选确认后发布。')
  let result: PageText[]
  try { result = pages(v.pages) } catch { throw new Error('每页须保留文字，总正文不超过 2 MiB；请检查页号和特殊字符。') }
  if (bytes(JSON.stringify(v)) > 12648448) throw new Error('提交内容过大，请缩短正文。')
  return { base_revision: v.base_revision, acknowledged: true, pages: result.map(p => ({ ...p })) }
}
export function parseReceipt(v: unknown, id: string, base: number): Receipt {
  if (!shape(v, ['document_id', 'revision', 'status']) || v.document_id !== id || !int(v.revision, base + 1, base + 1) || v.status !== 'ready') return bad()
  return v as Receipt
}
export function parseSource(v: unknown): OCRSource {
  if (!shape(v, ['status', 'engine', 'body', 'pages', 'quality']) || v.status !== 'needs_review' || (v.engine !== 'tesseract-5.5.4-fast-8741641' && v.engine !== 'tesseract-5.5.4-fast-8741641-osd6-script') || !content(v.body) || !['acceptable_candidate', 'low_quality'].includes(v.quality as string) || !Array.isArray(v.pages) || v.pages.length < 1 || v.pages.length > 100) return bad()
  const chars = [...v.body]; let end = 0, count = 0
  for (const [i, p] of v.pages.entries()) {
    if (!shape(p, ['page', 'width', 'height', 'rotation_applied', 'source', 'char_start', 'char_end', 'words']) || p.page !== i + 1 || !int(p.width, 1, 20000000) || !int(p.height, 1, 20000000) || p.width * p.height > 20000000 || ![0, 90, 180, 270].includes(p.rotation_applied as number) || !['ocr', 'text_layer'].includes(p.source as string) || p.char_start !== end + (i ? 2 : 0) || (i && chars.slice(end, end + 2).join('') !== '\n\n') || !int(p.char_end, (p.char_start as number) + 1, chars.length) || !Array.isArray(p.words) || p.words.length > 20000 || (p.source === 'ocr' && !p.words.length)) return bad()
    let wordEnd = p.char_start as number
    if (p.source === 'text_layer' && (v.engine !== 'tesseract-5.5.4-fast-8741641-osd6-script' || p.words.length !== 0 || p.rotation_applied !== 0)) return bad()
    for (const w of p.words) {
      if (!shape(w, ['text', 'char_start', 'char_end', 'bbox', 'engine_confidence']) || !bounded(w.text, 1, 2000) || !int(w.char_start, wordEnd, p.char_end - 1) || !int(w.char_end, w.char_start + 1, p.char_end) || chars.slice(w.char_start, w.char_end).join('') !== w.text || !Array.isArray(w.bbox) || w.bbox.length !== 4 || !w.bbox.every(n => finite(n, 0, 1)) || w.bbox[0] >= w.bbox[2] || w.bbox[1] >= w.bbox[3] || !finite(w.engine_confidence, 0, 100) || ++count > 100000) return bad()
      wordEnd = w.char_end
    }
    end = p.char_end
  }
  if (end !== chars.length) return bad()
  return v as OCRSource
}
export function parseSearch(v: unknown): { mode: 'keyword'; items: Citation[] } {
  if (!shape(v, ['mode', 'items']) || v.mode !== 'keyword' || !Array.isArray(v.items) || v.items.length > 10) return bad()
  const seen = new Set<string>()
  for (const c of v.items) {
    if (!shape(c, ['document_id', 'title', 'revision', 'page', 'char_start', 'char_end', 'quote', 'url']) || !validId(c.document_id) || !title(c.title) || !int(c.revision, 2, 2147483647) || !int(c.page, 1, 100) || !int(c.char_start, 0, 2097151) || !int(c.char_end, c.char_start + 1, 2097152) || !bounded(c.quote, 1, 4096) || !content(c.quote) || [...c.quote].length !== c.char_end - c.char_start || c.url !== `/api/v1/documents/${c.document_id}/ocr-revisions/${c.revision}`) return bad()
    const key = `${c.document_id}/${c.revision}/${c.page}/${c.char_start}/${c.char_end}`
    if (seen.has(key)) return bad()
    seen.add(key)
  }
  return v as { mode: 'keyword'; items: Citation[] }
}
export function checkCitation(r: Revision, c: Citation, expectedTitle?: string) {
  let start = 0
  const p = r.pages.find(page => { if (page.page === c.page) return true; start += [...page.text].length + 2; return false })
  if ((expectedTitle !== undefined && c.title !== expectedTitle) || r.kind !== 'review' || r.document_id !== c.document_id || r.revision !== c.revision || !p || c.char_start < start || c.char_end > start + [...p.text].length || [...r.body].slice(c.char_start, c.char_end).join('') !== c.quote) return bad()
}
