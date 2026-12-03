import { useMemo, useState } from 'react'
import { AuthError } from '../auth/client'
import { OCRPage } from '../ocr/Pages'
import { createOCRClient } from '../ocr/client'
import type { OCRStatus, OCRSource, Revision } from '../ocr/contracts'
import '../app.css'
import '../polish.css'

export function OCRSample({ state, teacher, long }: { state: string; teacher: boolean; long: boolean }) {
  const [calls, setCalls] = useState<{ path: string; key?: string; body?: string }[]>([])
  const [context, setContext] = useState(1)
  const id = '9223372036854775807'
  const client = useMemo(() => {
    const body = state === 'many-words' ? Array.from({ length: 121 }, (_, i) => `word${i}`).join(' ') : '课堂扫描校对样板\n请结合课堂材料，核对页码、符号和结论。𠮷📚' + (long ? '\n长文字对照与校对'.repeat(70) : '')
    let current: Revision = { document_id: id, original_version: 1, revision: teacher ? 1 : 2, kind: teacher ? 'ocr' : 'review', body: body + '\n\n第二页：保持原文的段落顺序。', pages: [{ page: 1, text: body }, { page: 2, text: '第二页：保持原文的段落顺序。' }] }
    const raw = current.body, texts = current.pages
    const source: OCRSource = { status: 'needs_review', engine: 'tesseract-5.5.4-fast-8741641', body: raw, quality: state === 'low-quality' ? 'low_quality' : 'acceptable_candidate', pages: texts.map((p, i) => { const start = i ? [...texts[0].text].length + 2 : 0; return { page: p.page, width: 1000, height: 1400, rotation_applied: 0, source: 'ocr', char_start: start, char_end: start + [...p.text].length, words: [{ text: p.text, char_start: start, char_end: start + [...p.text].length, bbox: [.1, .1, .9, .3], engine_confidence: state === 'low-quality' ? 41 : 92 }] } }) }
    if (state === 'many-words') source.pages[0].words = body.split(' ').map(text => ({ text, char_start: body.indexOf(text + ' ') < 0 ? body.lastIndexOf(text) : body.indexOf(text + ' '), char_end: (body.indexOf(text + ' ') < 0 ? body.lastIndexOf(text) : body.indexOf(text + ' ')) + text.length, bbox: [.1, .1, .2, .2], engine_confidence: 92 }))
    const status: OCRStatus = { document_id: id, title: '课堂扫描校对样板' + (long ? '𠮷📚'.repeat(70) : ''), format: 'pdf', original_version: 1, original_status: 'needs_ocr', page_count: 2, status: teacher ? 'needs_review' : 'ready', latest_revision: current.revision, published_revision: teacher ? null : 2, attempts: 1, failure_reason: null, can_start: false, can_retry: false }
    if (['idle', 'queued', 'processing', 'failed', 'exhausted'].includes(state)) { status.status = state === 'exhausted' ? 'failed' : state as OCRStatus['status']; status.latest_revision = null; status.published_revision = null; status.attempts = state === 'idle' ? 0 : state === 'exhausted' ? 3 : 1; status.failure_reason = status.status === 'failed' ? 'ocr_timeout' : null; status.can_start = state === 'idle'; status.can_retry = state === 'failed' }
    let lost = false, conflict = false
    const receipts = new Map<string, { document_id: string; revision: number; status: 'ready' }>()
    return createOCRClient(async (path, options) => {
      setCalls(all => [...all, { path, key: options.key, body: options.body ? JSON.stringify(options.body) : undefined }])
      if (state === 'loading') return new Promise(() => {})
      if (state === 'error') throw new AuthError(503, '识别服务暂不可用，请稍后重试。')
      if (options.signal?.aborted) throw new AuthError(0, '请求已取消。')
      if (path.endsWith('/ocr')) return structuredClone(status)
      if (path.endsWith('/ocr-source')) return structuredClone(source)
      if (path.includes('/ocr-revisions/')) return structuredClone(current)
      if (path.endsWith('/ocr-reviews')) {
        if (receipts.has(options.key!)) return receipts.get(options.key!)
        if (state === 'conflict' && !conflict) { conflict = true; current = { ...current, revision: 2, kind: 'review', body: '服务器的新版本\n\n第二页：保持原文的段落顺序。', pages: [{ page: 1, text: '服务器的新版本' }, { page: 2, text: '第二页：保持原文的段落顺序。' }] }; status.latest_revision = 2; status.published_revision = 2; status.status = 'ready'; throw new AuthError(409, '版本发生冲突，请核对最新正文。') }
        if (state === 'rate-limit') throw new AuthError(429, '操作频繁，请稍后重试。', '', Date.now() + 1500)
        const body = options.body!, receipt = { document_id: id, revision: body.base_revision + 1, status: 'ready' as const }
        current = { document_id: id, original_version: 1, kind: 'review', revision: receipt.revision, pages: body.pages, body: body.pages.map(p => p.text).join('\n\n') }; status.latest_revision = receipt.revision; status.published_revision = receipt.revision; status.status = 'ready'; receipts.set(options.key!, receipt)
        if (state === 'lost-receipt' && !lost) { lost = true; throw new AuthError(0, '网络中断，发布结果尚未确认。') }
        return receipt
      }
      status.status = 'queued'; status.can_start = false; status.can_retry = false; status.failure_reason = null
      return { document_id: id, status: 'accepted' }
    }, () => teacher ? 'teacher' : 'student')
  }, [state, teacher, long])
  return <div className="sample-surface"><div className="sample-controls"><button onClick={() => setContext(n => n + 1)}>模拟切班清理草稿</button><output data-testid="ocr-calls" data-count={calls.filter(c => c.path.endsWith('/ocr-reviews')).length} data-same-key={new Set(calls.filter(c => c.key).map(c => c.key)).size} data-same-body={new Set(calls.filter(c => c.body).map(c => c.body)).size}>隔离样板交互</output></div><main className="main-content"><OCRPage client={client} documentId={id} teacher={teacher} contextKey={'sample-' + context} /></main></div>
}
