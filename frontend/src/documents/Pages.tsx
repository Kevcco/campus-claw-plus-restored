import { roleCopy } from '../components/role-copy'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { AuthError, createAuthClient } from '../auth/client'
import type { Principal } from '../auth/client'
import { Link, ErrorSummary, useCooldown } from '../components/ui'
import { checkCitation, locationName, retryable } from './contracts'
import { ocrPath } from '../ocr/contracts'
import type { Citation, Detail, Document } from './contracts'
import '../materials/materials.css'
import './documents.css'

type Client = ReturnType<typeof createAuthClient>['documents']
const failure = (v: unknown) => v instanceof AuthError ? v : new AuthError(0, '资料响应异常，请检查连接后重试。')
const labels = { queued: '等待解析', processing: '正在解析', ready: '可检索', needs_ocr: '扫描资料', failed: '解析失败' }
const reasons: Record<string, string> = { corrupt: '文件损坏，请重新导出后发起新上传。', encrypted: '文件有密码保护，请先移除密码。', unsupported_content: '内容暂不支持，请导出为普通文本型 PDF 或 .docx。', resource_limit: '文件超过解析资源限制，请拆分或简化后重新上传。', parse_timeout: '解析超时。', worker_interrupted: '解析服务中断。', internal_failure: '解析暂未完成。' }
export function DocumentStatus({ value }: { value: Document['status'] }) { return <span className={'document-status document-status-' + value}>{labels[value]}</span> }
export function DocumentView({ client, principal, id, citation }: { client: Client; principal: Principal; id: string; citation?: Citation }) {
  const [data, setData] = useState<Detail>(), [busy, setBusy] = useState(true), [error, setError] = useState<AuthError>(), [actionError, setActionError] = useState<AuthError>()
  const [action, setAction] = useState(''), [notice, setNotice] = useState(''), [revision, setRevision] = useState(0)
  const requests = useRef(new Set<AbortController>()), urls = useRef(new Set<string>()), alive = useRef(false), lock = useRef(false)
  const wait = useCooldown(actionError?.retryAt)
  const chars=useMemo(()=>[...(data?.body??'')],[data?.body])
  useEffect(() => {
    alive.current = true; let timer = 0; const controller = new AbortController(); requests.current.add(controller); setData(undefined); setError(undefined); setBusy(true)
    async function load() {
      try { const d = await client.detail(id, controller.signal); if (citation) checkCitation(d, citation); if (!alive.current || controller.signal.aborted) return; setData(d); setBusy(false)
        if (d.document.status === 'queued' || d.document.status === 'processing') timer = window.setTimeout(() => { void load() }, 2000)
      } catch (e) { if (alive.current && !controller.signal.aborted) { setError(failure(e)); setBusy(false) } }
    }
    void load()
    return () => { alive.current = false; window.clearTimeout(timer); requests.current.forEach(c => c.abort()); requests.current.clear(); urls.current.forEach(u => URL.revokeObjectURL(u)); urls.current.clear(); lock.current = false }
  }, [client, id, citation, revision])
  useLayoutEffect(() => {
    if (busy || !data || data.document.id !== id || !citation) return
    const source = document.getElementById('source-' + citation.location.unit)
    const target = source?.querySelector('mark') ?? source
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'start' })
  }, [busy, data, id, citation])
  async function perform(kind: 'download' | 'retry') {
    if (!data || lock.current || wait) return; lock.current = true; setAction(kind); setActionError(undefined)
    const controller = new AbortController(); requests.current.add(controller)
    try {
      if (kind === 'retry') { await client.retry(id, controller.signal); if (alive.current && !controller.signal.aborted) { setNotice('重试请求已受理，请查看最新解析状态。'); setRevision(n => n + 1) } }
      else { const blob = await client.download(id, controller.signal); if (!alive.current || controller.signal.aborted) return; const url = URL.createObjectURL(blob); urls.current.add(url); const link = document.createElement('a'); link.href = url; link.download = `document-${id}.${data.document.format}`; link.click(); window.setTimeout(() => { URL.revokeObjectURL(url); urls.current.delete(url) }, 0); setNotice('原文件已准备下载。') }
    } catch (e) { if (alive.current && !controller.signal.aborted) setActionError(failure(e)) }
    finally { requests.current.delete(controller); if (alive.current && !controller.signal.aborted) { lock.current = false; setAction('') } }
  }
  const d = data?.document
  return <div className="materials-page"><Link to="/app/materials" className="material-back">← 返回{roleCopy(principal.role).materials}</Link><h1>{d?.title ?? '资料详情'}</h1>
    {busy ? <p className="material-state" role="status">正在加载资料…</p> : error ? <div className="material-state"><ErrorSummary id="document-detail-error" error={error} wait={0} /><button onClick={() => setRevision(n => n + 1)}>重试加载</button></div> : d && data && <>
      <div className="document-metadata"><DocumentStatus value={d.status} /><span>{d.format === 'docx' ? 'Word' : d.format.toUpperCase()} · {(d.size_bytes / 1024).toFixed(1)} KiB</span><span>{d.format === 'png' || d.format === 'jpeg' ? '原件 v1' : `解析尝试 ${d.attempts} / 3 次`}</span><span>资料 ID：{d.id}</span></div>
      {notice && <p role="status" className="material-saved">{notice}</p>}
      <div className="material-actions"><button disabled={!!action || wait > 0} onClick={() => void perform('download')}>{action === 'download' ? '正在准备…' : '下载原件'}</button>{principal.role === 'teacher' && retryable(d) && <button disabled={!!action || wait > 0} onClick={() => void perform('retry')}>{action === 'retry' ? '正在提交…' : '重试解析'}</button>}</div>
      <ErrorSummary id="document-action-error" error={actionError} wait={wait} />
      {d.status === 'queued' || d.status === 'processing' ? <p role="status" className="material-state">{d.status === 'queued' ? '资料已保存，等待解析。' : '正在解析正文，完成后会自动更新。'}</p> : d.status === 'needs_ocr' ? <div className="material-state"><h2>扫描资料与校对正文</h2><p>{principal.role === 'teacher' ? '开始识别后，请逐页对照原件校对，再发布给本班学生。' : '阅读教师发布的校对正文，并按页回看出处。'}</p><Link to={ocrPath(d.id)}>{principal.role === 'teacher' ? '识别与校对' : '查看校对正文'}</Link></div> : d.status === 'failed' ? <div className="material-state"><h2>解析失败</h2><p>{reasons[d.failure_reason ?? '']}{retryable(d) && '教师可以重试。'}</p>{d.attempts >= 3 && <p>已达到重试上限，请核对原件后发起新上传。</p>}</div> : <section className="document-sources"><h2>原文与出处</h2><p className="muted">{d.format === 'pdf' ? `原件共 ${d.page_count} 页，以下保留原页码。` : '以下按正文顺序显示段落和表格逻辑块，逻辑块不是Word排版页码。'}</p>{data.locations.map(p => {
        const selected = citation?.location.unit === p.unit ? citation.location : undefined
        const content: ReactNode = selected ? <>{chars.slice(p.char_start, selected.char_start).join('')}<mark tabIndex={-1}>{chars.slice(selected.char_start, selected.char_end).join('')}</mark>{chars.slice(selected.char_end, p.char_end).join('')}</> : chars.slice(p.char_start, p.char_end).join('')
        return <section key={p.unit} id={'source-' + p.unit} className="document-source" tabIndex={-1}><h3>{locationName(p)}</h3><p className="document-body">{content}</p></section>
      })}</section>}
    </>}
  </div>
}
