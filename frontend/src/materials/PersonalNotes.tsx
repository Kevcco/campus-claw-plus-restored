import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { AuthError } from '../auth/client'
import type { PersonalMaterial, PersonalMaterialsClient } from './personal-materials'
import './note-library.css'

export function PersonalNotes({ client, renderChoice, onUploaded }: {
  client: PersonalMaterialsClient
  renderChoice?: (item: PersonalMaterial) => ReactNode
  onUploaded?: (item: PersonalMaterial) => void
}) {
  const [items, setItems] = useState<PersonalMaterial[]>([])
  const [next, setNext] = useState<string>()
  const [loading, setLoading] = useState(true), [uploading, setUploading] = useState(false)
  const [listError, setListError] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [preview, setPreview] = useState<{ id: string; name: string; text: string }>()
  const [opening, setOpening] = useState<string>()
  const listRequest = useRef<AbortController>(), uploadRequest = useRef<AbortController>(), previewRequest = useRef<AbortController>()

  async function load(before?: string) {
    listRequest.current?.abort()
    const request = new AbortController()
    listRequest.current = request
    setLoading(true); setListError('')
    try {
      const page = await client.list(request.signal, before)
      if (request.signal.aborted) return
      setItems(old => before ? [...old, ...page.items.filter(item => !old.some(row => row.id === item.id))] : page.items)
      setNext(page.next)
    } catch (e) {
      if (!request.signal.aborted) setListError(e instanceof Error ? e.message : '未能读取个人笔记。')
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    return () => { listRequest.current?.abort(); uploadRequest.current?.abort(); previewRequest.current?.abort() }
  }, [client])

  async function upload(file: File | undefined) {
    if (!file || uploadRequest.current) return
    const request = new AbortController()
    uploadRequest.current = request
    setUploading(true); setError(''); setNotice('')
    try {
      const item = await client.upload(file, request.signal)
      if (request.signal.aborted) return
      setNotice('已保存个人笔记：' + item.name)
      onUploaded?.(item)
      await load()
    } catch (e) {
      if (!request.signal.aborted) setError(e instanceof AuthError && e.status === 400
        ? '未能读取笔记，请检查文件编码、文件名和正文长度。'
        : e instanceof Error ? e.message : '笔记上传失败。')
    } finally {
      if (!request.signal.aborted) { setUploading(false); uploadRequest.current = undefined }
    }
  }

  async function read(item: PersonalMaterial) {
    previewRequest.current?.abort()
    if (preview?.id === item.id) { setPreview(undefined); return }
    const request = new AbortController()
    previewRequest.current = request
    setOpening(item.id); setError(''); setPreview(undefined)
    try {
      const detail = await client.detail(item.id, request.signal)
      if (!request.signal.aborted) setPreview(detail)
    } catch (e) {
      if (!request.signal.aborted) setError(e instanceof Error ? e.message : '未能打开笔记。')
    } finally {
      if (!request.signal.aborted) setOpening(undefined)
    }
  }

  return <section className="personal-notes" aria-label="我的笔记">
    <p className="muted">仅本人可见，可在本班的其他对话中再次使用。</p>
    <label className="note-upload">{uploading ? '正在保存…' : '上传个人笔记'}
      <input type="file" accept=".txt,.md" disabled={uploading || loading} onChange={e => {
        const file = e.target.files?.[0]; e.target.value = ''; void upload(file)
      }} />
    </label>
    <small className="note-hint">UTF-8 编码的 TXT 或 Markdown，最多 4 MiB、10 万字。</small>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="error-message">{error}</p>}
    {listError && <p role="alert">{listError} <button type="button" onClick={() => void load(next)}>重新读取</button></p>}
    {loading && <p role="status">正在读取个人笔记…</p>}
    {!items.length && !loading && !listError && <p className="muted">还没有个人笔记。</p>}
    {items.length > 0 && <ul className="note-list">{items.map(item => <li key={item.id}>
      {renderChoice ? renderChoice(item) : <span>{item.name}</span>}
      <button type="button" aria-label={(preview?.id === item.id ? '收起 ' : '查看 ') + item.name}
        disabled={opening === item.id} aria-expanded={preview?.id === item.id}
        onClick={() => void read(item)}>{preview?.id === item.id ? '收起' : opening === item.id ? '正在打开…' : '查看'}</button>
      {preview?.id === item.id && <pre className="note-preview">{preview.text}</pre>}
    </li>)}</ul>}
    {next && <button type="button" disabled={loading} onClick={() => void load(next)}>更多笔记</button>}
  </section>
}
