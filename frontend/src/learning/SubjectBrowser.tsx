import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { AuthError } from '../auth/client'
import { classroomTime } from '../components/time'
import { Link } from '../components/ui'
import { validLearningLabel } from './assignment-labels'
import { subjectName } from './subjects'
import type { SubjectCatalog, SubjectCatalogClient, SubjectGroup, SubjectItem } from './subjects'
import './subject-browser.css'

type Props = {
  api: SubjectCatalogClient
  catalog: SubjectCatalog
  teacher: boolean
  onOpen?: () => void
}

const status: Record<string, string> = {
  ready: '可检索', pending: '待入库', indexing: '索引中', queued: '排队中',
  processing: '处理中', needs_ocr: '待扫描校对', failed: '处理失败',
}

export function SubjectBrowser(props: Props) {
  const { api, catalog } = props
  const [groups, setGroups] = useState<SubjectGroup[]>()
  const [selected, select] = useState<string>()
  const [revision, invalidate] = useState(0)
  const [error, setError] = useState(false)
  const refresh = () => invalidate(v => v + 1)
  const selector = useId()
  useEffect(() => {
    const controller = new AbortController()
    setError(false)
    void api.groups(catalog, controller.signal).then(items => {
      if (!controller.signal.aborted) setGroups(items)
    }).catch(() => {
      if (!controller.signal.aborted) setError(true)
    })
    return () => controller.abort()
  }, [api, catalog, revision])
  const visible = selected === undefined ? groups : groups?.filter(item => item.subject === selected)
  const selectValue = selected === undefined ? 'all' : '=' + selected
  return <section className="subject-browser" aria-label="按学科浏览">
    {groups && (groups.length > 0 || selected !== undefined) && <div className="subject-picker">
      <label htmlFor={selector}>按学科浏览</label>
      <select id={selector} value={selectValue} onChange={event => select(event.target.value === 'all' ? undefined : event.target.value.slice(1))}>
        <option value="all">全部学科</option>
        {selected !== undefined && !groups.some(group => group.subject === selected) && <option value={selectValue}>{subjectName(selected)}</option>}
        {groups.map(group => <option value={'=' + group.subject} key={group.subject}>{subjectName(group.subject)}（{group.total}）</option>)}
      </select>
    </div>}
    {!groups && !error && <p role="status">正在加载学科目录…</p>}
    {error && <div role="alert">学科目录暂时无法读取。 <button type="button" onClick={refresh}>重试</button></div>}
    {visible?.length === 0 && !error && <p>{selected === undefined ? '本班还没有可浏览的内容。' : '当前学科暂无内容。'}</p>}
    {visible?.map((group, index) =>
      <SubjectSection key={selectValue + ':' + group.subject} {...props} group={group}
        initiallyOpen={index === 0} revision={revision} refresh={refresh} labels={groups ?? []}/>)}
  </section>
}

function SubjectSection({api, catalog, teacher, onOpen, group, initiallyOpen, revision, refresh, labels}:
  Props & { group: SubjectGroup; initiallyOpen: boolean; revision: number; refresh: () => void; labels: SubjectGroup[] }) {
  const [open, setOpen] = useState(initiallyOpen)
  const [page, setPage] = useState(1)
  const [data, setData] = useState<Awaited<ReturnType<SubjectCatalogClient['list']>>>()
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setData(undefined)
    setError(false)
    void api.list(catalog, group.subject, page, controller.signal).then(value => {
      if (controller.signal.aborted) return
      const last = Math.max(1, Math.ceil(value.total / value.page_size))
      if (page > last) setPage(last)
      else setData(value)
    }).catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [api, catalog, group.subject, page, open, revision, retry])
  const pending = data?.items.some(item => item.kind === 'document' && (item.status === 'queued' || item.status === 'processing'))
  useEffect(() => {
    if (!open || !pending) return
    const timer = window.setTimeout(() => {
      if (document.visibilityState === 'visible') setRetry(v => v + 1)
    }, 5000)
    return () => window.clearTimeout(timer)
  }, [open, pending, data])
  return <details className="subject-section" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><strong>{subjectName(group.subject)}</strong><span>{group.total} {catalog === 'materials' ? '份资料' : '份作业'}</span></summary>
    {open && <>
      {!data && !error && <p role="status">正在加载…</p>}
      {error && <div role="alert">暂时无法读取{subjectName(group.subject)}。 <button type="button" onClick={() => setRetry(v => v + 1)}>重试</button></div>}
      {data && data.items.length === 0 && <p>当前学科暂无内容。</p>}
      {!!data?.items.length && <ul className="subject-items">{data.items.map(item => <li key={item.kind + ':' + item.id}>
        <Link to={(item.kind === 'assignment' ? '/app/assignments/' : item.kind === 'text' ? '/app/materials/' : '/app/materials/documents/') + item.id} onFollow={onOpen}>{item.title}</Link>
        {item.kind === 'assignment' && item.deadline
          ? <p className="muted">截止 {classroomTime(item.deadline)}</p>
          : <p className="muted">{item.format?.toUpperCase()}　{status[item.status ?? ''] ?? item.status}　{classroomTime(item.created_at)}</p>}
        {item.description && <p className="assignment-excerpt">{item.description}</p>}
        {teacher && item.kind !== 'assignment' && <SubjectEditor item={item} api={api} labels={labels} updated={refresh}/>}
      </li>)}</ul>}
      {data && data.total > data.page_size && <nav className="assignment-pagination" aria-label={subjectName(group.subject) + '分页'}>
        <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
        <span>第 {page} 页 · 共 {Math.ceil(data.total / data.page_size)} 页</span>
        <button type="button" disabled={page * data.page_size >= data.total} onClick={() => setPage(page + 1)}>下一页</button>
      </nav>}
    </>}
  </details>
}

function SubjectEditor({ item, api, labels, updated }: {
  item: SubjectItem; api: SubjectCatalogClient; labels: SubjectGroup[]; updated: () => void
}) {
  const [editing, edit] = useState(false)
  const [value, setValue] = useState(item.subject)
  const [message, show] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController>()
  const options = useId()
  useEffect(() => () => request.current?.abort(), [])
  async function save(event: FormEvent) {
    event.preventDefault()
    const subject = value.trim()
    if (request.current) return
    if (!validLearningLabel(subject, 40)) {
      show('请输入 40 个字符以内的学科名称，留空归入待归类。')
      return
    }
    const controller = new AbortController()
    request.current = controller
    show('')
    setBusy(true)
    try {
      await api.label(item, subject, controller.signal)
      if (!controller.signal.aborted) updated()
    } catch (error) {
      if (!controller.signal.aborted) show(error instanceof AuthError && error.status === 409
        ? '学科已被更新，请重新加载列表。' : '学科暂时无法保存，请重试。')
    } finally {
      request.current = undefined
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  if (!editing) return <button type="button" onClick={() => { setValue(item.subject); edit(true) }}>更改学科</button>
  return <form className="subject-editor" onSubmit={save}>
    <label>学科<input value={value} list={options} disabled={busy} placeholder="留空为待归类" onChange={e => setValue(e.target.value)}/></label>
    <datalist id={options}>{Array.from(new Set(['语文', '数学', '英语', '物理', '化学', '生物', '历史', '地理', '政治',
      ...labels.map(group => group.subject).filter(Boolean)])).map(label => <option key={label} value={label}/>)}</datalist>
    <button type="submit" disabled={busy}>保存学科</button>
    <button type="button" disabled={busy} onClick={() => { show(''); edit(false) }}>取消</button>
    {message && <p role="alert">{message}</p>}
  </form>
}
