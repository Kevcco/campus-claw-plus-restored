import { roleCopy } from '../components/role-copy'
import { Icon } from '../components/Icon'
import { classroomTime, fullClassroomTime } from '../components/time'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { AuthError } from '../auth/client'
import type { Principal } from '../auth/client'
import { ErrorSummary, Link, useCooldown } from '../components/ui'
import { locationName } from '../documents/contracts'
import { DocumentStatus } from '../documents/Pages'
import { MaterialStatus } from './Pages'
import { trimSpace } from './contracts'
import { canLoadMore, initialCatalog, initialSearch, loadCatalog, resourcePath, searchCatalog, searchRows } from './catalog'
import type { CatalogClient, Match, Row } from './catalog'
import { ocrPath } from '../ocr/contracts'
import { IndexPanel } from '../semantic/IndexPanel'
import type { SearchMode, SemanticMode } from '../semantic/contracts'
import type { PersonalMaterialsClient } from './personal-materials'
import { PersonalNotes } from './PersonalNotes'
import { SubjectBrowser } from '../learning/SubjectBrowser'
import type { SubjectCatalogClient } from '../learning/subjects'

type View =
  | { kind: 'list'; catalog: ReturnType<typeof initialCatalog> }
  | { kind: 'search'; query: string; results: ReturnType<typeof initialSearch> }
  | { kind: 'semantic'; query: string; mode: SemanticMode; items: Match[] }

const initialView = (): View => ({ kind: 'list', catalog: initialCatalog() })
const formatSize = (bytes: number) => bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KiB'
const formatDate = classroomTime

type CatalogProps = { client: CatalogClient; principal: Principal; onOpen: (match?: Match) => void; personal?: PersonalMaterialsClient; subjects?: SubjectCatalogClient }

export function CatalogPage({ personal, ...props }: CatalogProps) {
  const [mine, setMine] = useState(false)
  return <div className="materials-page">
    <header className="material-title-row">
      <h1>{roleCopy(props.principal.role).materials}</h1>
      {!mine && props.principal.role === 'teacher' && <Link to="/app/materials/upload" className="material-upload-link">上传资料</Link>}
    </header>
    {personal && <div role="group" aria-label="资料范围" className="material-scopes">
      <button type="button" aria-pressed={!mine} onClick={() => setMine(false)}>本班资料</button>
      <button type="button" aria-pressed={mine} onClick={() => setMine(true)}>我的笔记</button>
    </div>}
    {mine && personal ? <PersonalNotes client={personal}/> : <ClassCatalog {...props}/>}
  </div>
}

function ClassCatalog({ client, principal, onOpen, subjects }: CatalogProps) {
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<SearchMode>('keyword')
  const [view, setView] = useState<View>(initialView)
  const [busy, setBusy] = useState(true)
  const [invalid, setInvalid] = useState<AuthError>()
  const wait = useCooldown(invalid?.retryAt)
  const active = useRef<AbortController>()
  const resultsHeading = useRef<HTMLHeadingElement>(null)
  const teacher = principal.role === 'teacher'

  async function run(next: View, retry = false, focus = true) {
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setInvalid(undefined)
    setView(next)
    if (next.kind === 'list' && subjects) {
      setBusy(false)
      return
    }
    try {
      const updated: View = next.kind === 'list'
        ? { kind: 'list', catalog: await loadCatalog(client, next.catalog, controller.signal, retry) }
        : next.kind === 'search' ? { ...next, results: await searchCatalog(client, next.results, next.query, controller.signal, retry) }
          : { ...next, items: (await client.semantic!.search(next.query, next.mode, controller.signal)).items }
      if (active.current !== controller || controller.signal.aborted) return
      setView(updated)
      if (focus) requestAnimationFrame(() => {
        if (!controller.signal.aborted) resultsHeading.current?.focus()
      })
    } catch (error) {
      if (!controller.signal.aborted) {
        setInvalid(error instanceof AuthError ? error : new AuthError(0, '资料读取失败，请重试。'))
      }
    } finally {
      if (active.current === controller && !controller.signal.aborted) setBusy(false)
    }
  }

  useEffect(() => {
    void run(initialView(), false, false)
    return () => active.current?.abort()
  }, [client, subjects])

  const nextToRefresh = useRef(0)
  useEffect(() => {
    if (busy || view.kind !== 'list') return
    const pending = view.catalog.rows.flatMap(row => row.source === 'document' &&
      ['queued', 'processing'].includes(row.item.status) ? [row.item.id] : [])
    if (!pending.length) return
    const controller = new AbortController()
    let timer = 0
    let refreshing = false
    async function refresh() {
      if (document.visibilityState !== 'visible') return
      refreshing = true
      const id = pending[nextToRefresh.current++ % pending.length]
      try {
        const { document: item } = await client.documents.detail(id, controller.signal)
        if (controller.signal.aborted) return
        setView(current => current === view && current.kind === 'list' ? { ...current, catalog: { ...current.catalog, rows: current.catalog.rows.map(row =>
          row.source === 'document' && row.item.id === id ? { source: 'document', item } : row) } } : current)
      } catch {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 4000)
      } finally { refreshing = false }
    }
    function schedule() {
      if (refreshing) return
      window.clearTimeout(timer)
      if (document.visibilityState === 'visible') timer = window.setTimeout(refresh, 2000)
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [view, busy, client])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || wait) return
    const value = trimSpace(query)
    if (!value || [...value].length > 2000 || /[\p{Cc}\uD800-\uDFFF]/u.test(value)) {
      setInvalid(new AuthError(400, '请输入 1–2000 个有效字符的关键词。', '', 0, ['q']))
      return
    }
    void run(mode === 'keyword' ? { kind: 'search', query: value, results: initialSearch() } : { kind: 'semantic', query: value, mode, items: [] })
  }

  const failures = Object.values(view.kind === 'list' ? view.catalog.sources : view.kind === 'search' ? view.results : {})
    .filter(source => !!source.failure)
  const rows = view.kind === 'list' ? view.catalog.rows : []
  const matches = view.kind === 'semantic' ? view.items : view.kind === 'search' ? searchRows(view.results) : []
  const empty = !busy && !invalid && !failures.length && !rows.length && !matches.length
  const grouped = view.kind === 'list' && subjects

  return <>
    {teacher && client.semantic && <details className="search-management"><summary><Icon name="settings"/>搜索管理</summary><IndexPanel client={client.semantic} /></details>}
    <form className="material-search" onSubmit={submit} noValidate>
      <div className="material-search-field">
        <label htmlFor="material-query">{client.semantic ? '搜索内容' : '关键词'}</label>
        <input id="material-query" value={query} onChange={event => { setQuery(event.target.value); setInvalid(undefined) }}
          placeholder="按资料内容搜索" aria-invalid={invalid?.fields.includes('q')} aria-describedby={invalid ? 'material-list-error' : undefined} />
      </div>
      {client.semantic && <div className="semantic-mode"><label htmlFor="material-mode">检索方式</label><select id="material-mode" value={mode} disabled={busy} onChange={event => setMode(event.target.value as SearchMode)}>
        <option value="keyword">关键词</option><option value="vector">按意思查找（语义）</option><option value="hybrid">综合搜索（混合）</option>
      </select></div>}
      <div className="material-actions">
        <button className="primary" disabled={busy || wait > 0}><Icon name="search"/>搜索</button>
        <button type="button" onClick={() => { setQuery(''); void run(initialView()) }}>清除</button>
      </div>
    </form>
    {client.semantic && mode !== 'keyword' && <p className="muted">语义与混合检索覆盖已解析资料和已发布的扫描校对内容；TXT 资料请使用关键词检索。</p>}
    <ErrorSummary id="material-list-error" error={invalid} wait={wait} />
    {view.kind === 'semantic' && invalid && <button type="button" onClick={() => { setMode('keyword'); void run({ kind: 'search', query: view.query, results: initialSearch() }) }}>改用关键词搜索</button>}
    {grouped ? <SubjectBrowser api={grouped} catalog="materials" teacher={teacher} onOpen={() => onOpen()}/> : <section className="material-results" aria-busy={busy}>
      <h2 ref={resultsHeading} tabIndex={-1}>{view.kind === 'semantic' ? (view.mode === 'vector' ? '语义检索结果' : '混合检索结果') : view.kind === 'search' ? '检索结果' : '本班资料'}</h2>
      {busy && !rows.length && !matches.length && <p className="material-state" role="status">{view.kind === 'semantic' ? '正在检索…' : '正在加载资料…'}</p>}
      {rows.length > 0 && <ul className="material-list">{rows.map(row =>
        <CatalogRow key={resourcePath(row)} row={row} onOpen={() => onOpen()} />
      )}</ul>}
      {matches.length > 0 && <ul className="material-citations">{matches.map(match =>
        <CatalogCitation key={match.source + ':' + (match.source === 'ocr' ? `${match.citation.document_id}/${match.citation.revision}/${match.citation.page}/${match.citation.char_start}` : match.citation.chunk_id)} match={match} onOpen={() => onOpen(match)} />
      )}</ul>}
      {empty && <div className="material-state">
        <p>{view.kind !== 'list' ? '没有找到匹配资料' : '当前班级还没有资料'}</p>
        <p className="muted">{view.kind !== 'list' ? '请调整搜索内容，或清除查询查看列表。' : teacher ? '使用“上传资料”添加本班学习材料。' : '请等待任课教师提供资料。'}</p>
      </div>}
      {!busy && failures.length > 0 && <div className="material-state">
        <p className="error-message" role="alert">{failures.length === (view.kind === 'search' && client.ocr ? 3 : 2) ? '资料加载失败，请检查连接后重试。' : '部分资料加载失败，当前显示的结果可能不完整。'}</p>
        <button type="button" onClick={() => void run(view, true)}>重试加载</button>
      </div>}
      {view.kind === 'list' && canLoadMore(view.catalog) && <div className="material-pagination">
        <button type="button" disabled={busy} onClick={() => void run(view, false, false)}>{busy ? '正在加载…' : '加载更多'}</button>
      </div>}
    </section>}

  </>
}

function CatalogRow({ row, onOpen }: { row: Row; onOpen: () => void }) {
  const { item } = row
  const format = row.source === 'text' ? 'TXT' : row.item.format === 'docx' ? 'Word' : row.item.format.toUpperCase()
  return <li>
    <div className="material-record-title"><Link to={resourcePath(row)} onFollow={onOpen}>{item.title}</Link>
      <p className="material-id muted" title={'资料 ID：'+item.id}>{format}</p></div>
    {row.source === 'text' ? <MaterialStatus value={row.item.index_status} /> : <DocumentStatus value={row.item.status} />}
    <span className="muted">{formatSize(item.size_bytes)}</span>
    <time className="muted" dateTime={item.created_at} title={fullClassroomTime(item.created_at)}>{formatDate(item.created_at)}</time>
  </li>
}

function CatalogCitation({ match, onOpen }: { match: Match; onOpen: () => void }) {
  const { citation } = match
  const path = match.source === 'ocr' ? ocrPath(match.citation.document_id, match.citation.revision) : match.source === 'text' ? '/app/materials/' + match.citation.material_id
    : '/app/materials/documents/' + match.citation.document_id
  const location = match.source === 'ocr' ? `校对版本 ${match.citation.revision} · 第 ${match.citation.page} 页` : match.source === 'text' ? 'TXT · 出处 ' + (match.citation.ordinal + 1)
    : (match.citation.location.kind === 'pdf_page' ? 'PDF' : 'Word') + ' · ' + locationName(match.citation.location)
  return <li><Link to={path} onFollow={onOpen}>{citation.title}</Link>
    <p className="material-id muted">{location}</p><p className="material-quote">{citation.quote}</p>
  </li>
}
