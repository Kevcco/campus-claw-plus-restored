import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { canLoadMore, initialCatalog, loadCatalog } from '../materials/catalog'
import type { CatalogClient } from '../materials/catalog'
import { maxMaterialChoices, sameMaterial } from '../materials/personal-materials'
import type { MaterialChoice, PersonalMaterialsClient } from '../materials/personal-materials'
import { PersonalNotes } from '../materials/PersonalNotes'

export function MaterialPicker({ catalog, personal, selected, teacher, finish, cancel }: {
  catalog: CatalogClient; personal: PersonalMaterialsClient; selected: MaterialChoice[]; teacher: boolean
  finish: (items: MaterialChoice[]) => void; cancel: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(selected)
  const [mine, setMine] = useState(false)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => { if (element.open) element.close() }
  }, [])

  function close(action: () => void) {
    dialog.current?.close()
    action()
  }

  function choose(item: MaterialChoice, checked: boolean) {
    setDraft(old => {
      if (!checked) return old.filter(row => !sameMaterial(row, item))
      if (old.some(row => sameMaterial(row, item)) || old.length >= maxMaterialChoices) return old
      return [...old, item]
    })
  }
  function option(item: MaterialChoice, unavailable?: string) {
    const checked = draft.some(row => sameMaterial(row, item))
    return <label className="source-option">
      <input type="checkbox" checked={checked} disabled={!checked && (!!unavailable || draft.length >= maxMaterialChoices)}
        onChange={event => choose(item, event.target.checked)} />
      <span>{item.name}{unavailable && <small>{unavailable}</small>}</span>
    </label>
  }
  return <dialog className="material-picker" ref={dialog} aria-labelledby="material-picker-heading"
    onCancel={event => { event.preventDefault(); close(cancel) }}>
    <div className="picker-header"><h2 id="material-picker-heading">添加已有资料</h2>
      <button type="button" onClick={() => close(cancel)}>取消</button></div>
    <div className="material-scopes" role="group" aria-label="选择资料来源">
      <button type="button" aria-pressed={!mine} onClick={() => setMine(false)}>本班资料</button>
      <button type="button" aria-pressed={mine} onClick={() => setMine(true)}>我的笔记</button>
    </div>
    <div className="picker-content">
      {mine ? <PersonalNotes client={personal}
        renderChoice={item => option({ kind: 'personal', ...item })}
        onUploaded={item => choose({ kind: 'personal', ...item }, true)}/>
        : <ClassChoices catalog={catalog} teacher={teacher} option={option}/>}
    </div>
    <div className="picker-footer"><span role="status">已选 {draft.length} / {maxMaterialChoices}</span>
      <button className="primary" type="button" onClick={() => close(() => finish(draft))}>使用所选资料</button></div>
  </dialog>
}

type Option = (item: MaterialChoice, unavailable?: string) => ReactNode
function ClassChoices({ catalog, teacher, option }: { catalog: CatalogClient; teacher: boolean; option: Option }) {
  const [page, setPage] = useState(initialCatalog), [busy, setBusy] = useState(true), [failed, setFailed] = useState(false)
  const active = useRef<AbortController>()
  async function read(previous = initialCatalog(), retry = false) {
    active.current?.abort()
    const request = new AbortController()
    active.current = request; setBusy(true); setFailed(false)
    try {
      const result = await loadCatalog(catalog, previous, request.signal, retry)
      if (!request.signal.aborted) setPage(result)
    } catch {
      if (!request.signal.aborted) setFailed(true)
    } finally { if (!request.signal.aborted) setBusy(false) }
  }
  useEffect(() => { void read(); return () => active.current?.abort() }, [catalog])
  const failure = Object.values(page.sources).some(source => source.failure)
  return <>
    {busy && <p role="status">正在读取班级资料…</p>}
    {!busy && !failed && !failure && !page.rows.length && <p className="muted">本班还没有共享资料。</p>}
    <ul className="note-list">{page.rows.map(row => {
      const item = { kind: row.source, id: row.item.id, name: row.item.title }
      let reason: string | undefined
      if (row.source === 'text' && !teacher && row.item.index_status !== 'ready') reason = '暂不可用'
      if (row.source === 'document' && row.item.status !== 'ready') reason = row.item.status === 'failed' ? '解析失败' : '等待解析'
      return <li key={item.kind + item.id}>{row.source === 'document' && row.item.status === 'needs_ocr'
        ? <ScanChoice item={item} catalog={catalog} option={option}/> : option(item, reason)}</li>
    })}</ul>
    {(failure || failed) && <p role="alert">部分资料读取失败。 <button type="button" disabled={busy} onClick={() => void read(page, failure)}>重试加载</button></p>}
    {canLoadMore(page) && !busy && <button type="button" onClick={() => void read(page)}>更多班级资料</button>}
  </>
}

function ScanChoice({ item, catalog, option }: { item: MaterialChoice; catalog: CatalogClient; option: Option }) {
  const [status, setStatus] = useState('待核对扫描文字')
  const request = useRef<AbortController>()
  useEffect(() => () => request.current?.abort(), [])
  async function check() {
    if (!catalog.ocr?.status) return
    request.current?.abort()
    const current = new AbortController()
    request.current = current; setStatus('正在检查…')
    try {
      const result = await catalog.ocr.status(item.id, current.signal)
      if (!current.signal.aborted) setStatus(result.published_revision ? '' : '尚无已发布的扫描文字')
    } catch { if (!current.signal.aborted) setStatus('暂时无法核对') }
  }
  return <>{option(item, status)}
    {status && catalog.ocr?.status && <button type="button" disabled={status === '正在检查…'} onClick={() => void check()}>检查可用性</button>}</>
}
