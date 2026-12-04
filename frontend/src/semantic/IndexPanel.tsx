import { useEffect, useRef, useState } from 'react'
import { AuthError } from '../auth/client'
import { ErrorSummary, useCooldown } from '../components/ui'
import type { SemanticClient } from './client'
import type { IndexStatus, Rebuild } from './contracts'

const states = { empty: '尚未建立智能检索', lagging: '资料有变化，需要更新检索', ready: '智能检索已就绪' }
const reasons: Record<string, string> = { model_unavailable: '模型服务暂不可用。', model_timeout: '模型响应超时。', budget_exhausted: '模型服务预算不足，请联系维护者。', billing_unconfirmed: '模型费用尚未确认，请联系维护者核对。', index_changed: '资料在处理期间发生变化，需要重新更新。', source_invalid: '资料状态异常，请联系维护者核对。', worker_interrupted: '上次处理已中断。', internal_failure: '处理暂时失败。' }
type Intent = { key: string; input: Rebuild }

export function IndexPanel({ client }: { client: SemanticClient }) {
  const [status, setStatus] = useState<IndexStatus>()
  const [error, setError] = useState<AuthError>()
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [force, setForce] = useState(false)
  const active = useRef<AbortController>()
  const intent = useRef<Intent>()
  const submitting = useRef(false)
  const wait = useCooldown(error?.retryAt)
  const working = status?.job?.state === 'queued' || status?.job?.state === 'running'

  async function refresh(jobId?: string) {
    active.current?.abort()
    const controller = new AbortController(); active.current = controller
    setBusy(true); setError(undefined)
    try {
      const next = await client.status(jobId, controller.signal)
      if (!controller.signal.aborted) setStatus(next)
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof AuthError ? e : new AuthError(0, '检索状态读取失败，请重试。')) }
    finally { if (active.current === controller && !controller.signal.aborted) setBusy(false) }
  }
  useEffect(() => { void refresh(); return () => active.current?.abort() }, [client])
  useEffect(() => {
    if (busy || !working || uncertain) return
    let timer = 0
    function schedule() {
      window.clearTimeout(timer)
      if (document.visibilityState === 'visible') timer = window.setTimeout(() => void refresh(status?.job?.job_id), 2000)
    }
    schedule(); document.addEventListener('visibilitychange', schedule)
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', schedule) }
  }, [status, busy, working, uncertain])

  async function submit(input?: Rebuild) {
    if (busy || wait || submitting.current) return
    if (input) intent.current = { key: crypto.randomUUID().replaceAll('-', ''), input: Object.freeze({ ...input }) }
    const current = intent.current
    if (!current) return
    submitting.current = true
    active.current?.abort()
    const controller = new AbortController(); active.current = controller
    setBusy(true); setError(undefined)
    try {
      const accepted = await client.rebuild(current.input, current.key, controller.signal)
      if (controller.signal.aborted) return
      intent.current = undefined; setUncertain(false)
      await refresh(accepted.job_id)
    } catch (e) {
      if (controller.signal.aborted) return
      const failure = e instanceof AuthError ? e : new AuthError(0, '提交结果尚未确认，请确认原请求。')
      // An unavailable/late/invalid response cannot prove that the server did
      // not commit. Keep the exact body/key until an original202 is recovered.
      if ([0, 401, 503, 504].includes(failure.status)) setUncertain(true)
      else { intent.current = undefined; setUncertain(false) }
      setError(failure)
    } finally { submitting.current = false; if (active.current === controller && !controller.signal.aborted) setBusy(false) }
  }

  return <section className="semantic-index" aria-labelledby="semantic-index-heading" aria-busy={busy}>
    <h2 id="semantic-index-heading">智能检索</h2>
    <p role="status">{status ? states[status.state] : busy ? '正在读取检索状态…' : '暂时无法读取检索状态'}</p>
    {working && <p>{status?.job?.state === 'queued' ? '正在排队，请稍候。' : `正在更新，已处理 ${status?.job?.processed ?? 0} 段资料${status?.job?.total === null ? '' : `，共 ${status?.job?.total} 段`}。`}</p>}
    {status?.job?.state === 'failed' && <p className="error-message">{reasons[status.job.failure_reason ?? ''] ?? '处理失败。'}</p>}
    <p className="muted">更新后，已解析资料和已发布的扫描校对内容可用于语义与混合检索。</p>
    <ErrorSummary id="semantic-index-error" error={error} wait={wait} />
    {uncertain && <p role="status">提交结果尚未确认。可以查询状态，或用原请求确认；确认前请勿发起新的更新。</p>}
    <div className="material-actions">
      <button type="button" disabled={busy || wait > 0} onClick={() => void refresh(status?.job?.job_id)}>刷新检索状态</button>
      {uncertain ? <button type="button" disabled={busy || wait > 0} onClick={() => void submit()}>确认原请求</button>
        : status?.job?.state === 'failed' && status.job.can_retry ? <button type="button" disabled={busy || wait > 0} onClick={() => void submit({ force: false, retry_job_id: status.job!.job_id })}>重试更新</button>
          : <button type="button" disabled={busy || wait > 0 || working || !status} onClick={() => void submit({ force, retry_job_id: null })}>更新检索</button>}
    </div>
    {!uncertain && !working && status && <details className="semantic-advanced"><summary>高级操作</summary><p className="muted">全部资料会重新处理，可能产生模型费用。勾选后点击“更新检索”才会执行。</p><label className="semantic-force"><input type="checkbox" checked={force} disabled={busy || wait > 0} onChange={event => setForce(event.target.checked)} />即使资料未变化，也重新建立检索索引</label></details>}
  </section>
}
