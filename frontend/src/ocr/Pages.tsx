import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { AuthError } from '../auth/client'
import { ErrorSummary, useCooldown } from '../components/ui'
import type { OCRClient } from './client'
import type { OCRSource, OCRStatus, PageText, Revision, ReviewWrite, SourcePage, Citation } from './contracts'
import { checkCitation, ocrLabel, validateReview } from './contracts'
import './ocr.css'

const failure = (e: unknown) => e instanceof AuthError ? e : new AuthError(0, e instanceof Error ? e.message : '读取失败，请稍后重试。')
const diagnostics: Record<string, string> = { corrupt: '原件损坏，请核对原文件。', encrypted: '原件受密码保护。', unsupported_content: '原件内容暂不支持。', resource_limit: '原件超过识别资源限制。', ocr_timeout: '识别超时，可按当前状态重试。', worker_interrupted: '识别中断，可按当前状态重试。', language_missing: '识别语言包不可用，请联系管理员。', internal_failure: '识别服务暂不可用。' }
type Props = { client: OCRClient; documentId: string; teacher: boolean; contextKey: string; revision?: number; citation?: Citation; downloadOriginal?: (signal?: AbortSignal) => Promise<void> }
// Replacing the authenticated context unmounts all private text and aborts reads
// and writes. No draft or idempotency key is stored in browser persistence.
export function OCRPage(props: Props) { return <OCRView key={`${props.contextKey}/${props.documentId}/${props.revision ?? 'latest'}/${props.teacher}/${props.citation?.page ?? ''}/${props.citation?.char_start ?? ''}/${props.citation?.char_end ?? ''}/${props.citation?.quote ?? ''}`} {...props} /> }
function OCRView({ client, documentId, teacher, revision: selected, citation, downloadOriginal }: Props) {
  const [data, setData] = useState<{ status: OCRStatus; revision?: Revision; source?: OCRSource }>()
  const [busy, setBusy] = useState(true), [error, setError] = useState<AuthError>(), [tick, refresh] = useState(0)
  const [acting, setActing] = useState(false), [notice, setNotice] = useState('')
  const life = useRef<AbortController | null>(null), actionLock = useRef(false), wait = useCooldown(error?.retryAt)
  useEffect(() => {
    const c = new AbortController(); life.current = c
    return () => c.abort()
  }, [])
  useEffect(() => {
    const c = new AbortController(); setBusy(true); setError(undefined)
    void (async () => {
      const status = await client.status(documentId, c.signal)
      const n = selected ?? (teacher ? status.latest_revision : status.published_revision)
      const [revision, source] = await Promise.all([
        n === null ? undefined : client.revision(documentId, n, c.signal),
        teacher && status.latest_revision !== null ? client.source(documentId, c.signal) : undefined,
      ])
      if (citation) {
        if (!revision) throw new Error('出处版本暂时无法读取，请重试。')
        checkCitation(revision, citation, status.title)
      }
      if (!c.signal.aborted) setData({ status, revision, source })
    })().catch(e => { if (!c.signal.aborted) setError(failure(e)) }).finally(() => { if (!c.signal.aborted) setBusy(false) })
    return () => c.abort()
  }, [client, documentId, teacher, selected, citation, tick])
  async function action(kind: 'start' | 'retry') {
    if (actionLock.current || wait || !teacher || !data || !(kind === 'start' ? data.status.can_start : data.status.can_retry)) return
    actionLock.current = true; setActing(true); setError(undefined); setNotice('')
    const signal = life.current!.signal
    try { await client.action(documentId, kind, signal); if (!signal.aborted) { setNotice('操作已接收。请刷新查看识别状态。'); refresh(n => n + 1) } }
    catch (e) { if (!signal.aborted) { setError(failure(e)); setNotice('操作结果需核对，请先刷新状态。') } }
    finally { actionLock.current = false; if (!signal.aborted) setActing(false) }
  }
  async function download() {
    if (!downloadOriginal || acting) return
    setActing(true); setError(undefined)
    try { await downloadOriginal(life.current!.signal) } catch (e) { if (!life.current?.signal.aborted) setError(failure(e)) }
    finally { if (!life.current?.signal.aborted) setActing(false) }
  }
  return <div className="ocr-page">
    <header className="ocr-heading"><div><h1>{teacher ? '识别与校对' : '校对正文'}</h1><p className="muted">{data?.status.title ?? '正在读取资料'}</p></div><button disabled={busy || acting} onClick={() => refresh(n => n + 1)}>刷新状态</button></header>
    {busy && <p role="status">正在读取识别状态…</p>}
    <ErrorSummary id="ocr-load-error" error={error} wait={wait} />
    {notice && <p role="status">{notice}</p>}
    {data && <>
      <section className="panel ocr-summary" aria-label="识别状态"><div><strong>{ocrLabel(data.status.status)}</strong><p className="muted">原件 v1{data.status.page_count !== null ? `，${data.status.page_count} 页` : ''}；识别尝试 {data.status.attempts}/3 次。</p>{data.status.failure_reason && <p>{diagnostics[data.status.failure_reason]}</p>}</div>
        <div className="ocr-actions">{downloadOriginal && (teacher || data.status.original_status === 'ready' || data.status.published_revision !== null) && <button disabled={acting} onClick={() => void download()}>下载原件对照</button>}{teacher && data.status.can_start && <button className="primary" disabled={busy || acting || wait > 0} onClick={() => void action('start')}>开始识别</button>}{teacher && data.status.can_retry && <button disabled={busy || acting || wait > 0} onClick={() => void action('retry')}>重试识别</button>}</div>
      </section>
      {data.source?.quality === 'low_quality' && <p className="ocr-warning" role="status">识别质量较低，请逐页对照原件。确认发布后，本班学生才能阅读校对正文。</p>}
      {citation && data.revision && <aside className="panel" aria-label="已核对出处"><h2>检索出处 · 第 {citation.page} 页</h2><p className="material-quote">{citation.quote}</p><p className="muted">已与正文版本 {citation.revision} 逐字核对。</p></aside>}
      {data.revision ? <ReviewEditor client={client} documentId={documentId} incoming={data.revision} source={data.source} initialPage={citation?.page} editable={teacher && selected === undefined} latest={data.status.latest_revision} refresh={() => refresh(n => n + 1)} /> : <div className="panel"><h2>暂无校对正文</h2><p>{teacher ? '完成识别后，可在此核对并发布新版本。' : '教师发布后可在此阅读。'}</p></div>}
    </>}
  </div>
}
function ReviewEditor({ client, documentId, incoming, source, initialPage, editable, latest, refresh }: { client: OCRClient; documentId: string; incoming: Revision; source?: OCRSource; initialPage?: number; editable: boolean; latest: number | null; refresh: () => void }) {
  const [base, setBase] = useState(incoming.revision), [draft, setDraft] = useState<PageText[]>(() => incoming.pages.map(p => ({ ...p })))
  const [page, setPage] = useState(() => Math.max(0, incoming.pages.findIndex(p => p.page === initialPage))), [ack, setAck] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<AuthError>(), [notice, setNotice] = useState('')
  const [pending, setPending] = useState<{ body: ReviewWrite; key: string }>()
  const lock = useRef(false), life = useRef<AbortController | null>(null), wait = useCooldown(error?.retryAt)
  const current = editable ? draft[page] : incoming.pages[page] ?? incoming.pages[0]
  const sourcePage = source?.pages[page], stale = latest !== base
  useEffect(() => { const c = new AbortController(); life.current = c; return () => c.abort() }, [])
  useEffect(() => {
    if (!editable) return
    const warn = (e: BeforeUnloadEvent) => { if (pending || draft.some((p, i) => p.text !== incoming.pages[i]?.text)) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn)
  }, [draft, incoming, pending, editable])
  async function save(e?: FormEvent) {
    e?.preventDefault()
    if (lock.current || wait || !editable || (!pending && (stale || !ack))) return
    let attempt = pending
    if (!attempt) {
      try { attempt = { body: validateReview({ base_revision: base, acknowledged: true, pages: draft }), key: crypto.randomUUID().replaceAll('-', '') } }
      catch (e) { setError(failure(e)); return }
    }
    setPending(attempt); lock.current = true; setBusy(true); setError(undefined); setNotice('')
    const signal = life.current!.signal
    try {
      const receipt = await client.review(documentId, attempt.body, attempt.key, signal)
      if (!signal.aborted) { setBase(receipt.revision); setPending(undefined); setAck(false); setNotice(`版本 ${receipt.revision} 已发布，本班学生可阅读。`); refresh() }
    } catch (e) {
      if (!signal.aborted) {
        const err = failure(e); setError(err)
        if ([400, 403, 404, 409, 413, 429].includes(err.status)) setPending(undefined)
        if (err.status === 409) { setNotice('版本已变化，草稿已保留。请刷新后核对最新正文。'); refresh() }
      }
    } finally { lock.current = false; if (!signal.aborted) setBusy(false) }
  }
  function resetToLatest() {
    setBase(incoming.revision); setDraft(incoming.pages.map(p => ({ ...p }))); setPage(0); setAck(false); setError(undefined); setNotice('已载入最新正文，请重新逐页核对。')
  }
  return <section className="ocr-editor" aria-label={editable ? '逐页校对' : '已保存版本'}>
    <div className="ocr-heading"><div><h2>{editable ? '逐页校对' : `正文版本 ${incoming.revision}`}</h2><p className="muted">{editable ? `正在编辑版本 ${base}，发布会生成新版本。` : '此版本内容固定，可用于回看出处。'}</p></div><label>当前页<select value={page} disabled={busy} onChange={e => setPage(Number(e.target.value))}>{(editable ? draft : incoming.pages).map((p, i) => <option key={p.page} value={i}>第 {p.page} 页</option>)}</select></label></div>
    <div className={editable && sourcePage ? 'ocr-columns' : ''}>
      {editable && sourcePage && source && <section className="panel ocr-source"><h3>原始识别 · 第 {sourcePage.page} 页</h3><p className="muted">{sourcePage.source === 'text_layer' ? '本页来自原件文字层。请以原件为准。' : '请以原件为准。词框仅属于原始识别版本。'}</p><pre tabIndex={0} aria-label={`第 ${sourcePage.page} 页原始识别文字`}>{[...source.body].slice(sourcePage.char_start, sourcePage.char_end).join('')}</pre>{sourcePage.source === 'ocr' && <SourceWords key={sourcePage.page} page={sourcePage} />}</section>}
      <section className="panel ocr-draft"><h3>{editable ? `校对文字 · 第 ${current.page} 页` : `第 ${current.page} 页`}</h3>{editable ? <><label htmlFor="ocr-page-text">本页正文（必填）</label><textarea id="ocr-page-text" rows={16} value={current.text} disabled={busy || !!pending} onChange={e => { const text = e.target.value; setDraft(all => all.map((p, i) => i === page ? { ...p, text } : p)); setAck(false) }} aria-describedby="ocr-text-help" /><p className="help muted" id="ocr-text-help">保留原文与页码；全文合计不超过 2 MiB。发布前请核对所有页面。</p></> : <pre>{current.text}</pre>}</section>
    </div>
    {editable && <form className="panel ocr-publish" onSubmit={save} aria-busy={busy}>
      {stale && !pending && <div role="status"><p>服务器已有不同版本。当前草稿仍保留，请先核对。</p>{incoming.revision !== base && <button type="button" disabled={busy} onClick={resetToLatest}>丢弃当前草稿并载入版本 {incoming.revision}</button>}</div>}
      <label className="ocr-check"><input type="checkbox" checked={ack} disabled={busy || !!pending} onChange={e => setAck(e.target.checked)} /><span>我已逐页对照原件，确认校对内容可供本班学生阅读。</span></label>
      <ErrorSummary id="ocr-save-error" error={error} wait={wait} />
      {pending && !busy && <p role="status">提交结果尚未确认。草稿已锁定；可用原提交标识核对，避免生成重复版本。离开页面会清除本地草稿。</p>}
      {notice && <p role="status">{notice}</p>}
      <button className="primary" disabled={busy || wait > 0 || (!pending && (stale || !ack))}>{busy ? '正在发布…' : pending ? '核对原提交结果' : '确认并发布新版本'}</button>
    </form>}
  </section>
}

function SourceWords({ page }: { page: SourcePage }) {
  const [open, setOpen] = useState(false), [offset, setOffset] = useState(0)
  const end = Math.min(offset + 50, page.words.length)
  return <details open={open} onToggle={e => setOpen(e.currentTarget.open)}><summary>查看原始词框与置信度</summary>{open && <>
    <p className="help">坐标按原件宽高归一化，依次为左、上、右、下；置信度不代表内容正确。</p>
    <p role="status">第 {offset + 1}–{end} 个，共 {page.words.length} 个词框</p>
    <ul aria-label="原始词框">{page.words.slice(offset, end).map((w, i) => <li key={offset + i}><span>{w.text}</span><small>置信度 {w.engine_confidence.toFixed(1)}%，位置 {w.bbox.map(n => n.toFixed(3)).join('，')}</small></li>)}</ul>
    {page.words.length > 50 && <div className="ocr-actions"><button type="button" disabled={offset === 0} onClick={() => setOffset(n => Math.max(0, n - 50))}>上一组词框</button><button type="button" disabled={end === page.words.length} onClick={() => setOffset(n => n + 50)}>下一组词框</button></div>}
  </>}</details>
}
