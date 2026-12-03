import { useEffect, useState, useSyncExternalStore } from 'react'
import type { FormEvent } from 'react'
import { createOCRSession } from '../ocr/session'
import { OCRPage } from '../ocr/Pages'
import { ErrorSummary } from '../components/ui'
import '../app.css'
import '../polish.css'

// Test-build entry only. Authentication and every OCR operation use real APIs.
const auth = createOCRSession(), client = auth.extension!
export function OCRLive({ documentId, otherClass }: { documentId: string; otherClass?: string }) {
  const view = useSyncExternalStore(auth.subscribe, auth.snapshot)
  const [username, setUsername] = useState(''), [password, setPassword] = useState('')
  useEffect(() => { void auth.recover() }, [])
  function login(e: FormEvent) { e.preventDefault(); void auth.login(username, password); setPassword('') }
  if (view.phase !== 'authenticated' && view.phase !== 'anonymous' && view.phase !== 'recovery-error') return <main className="main-content"><p role="status">正在更新会话…</p></main>
  if (view.phase !== 'authenticated' || !view.principal) return <main className="main-content"><section className="panel"><h1>登录校对工作台</h1><form onSubmit={login}><label htmlFor="live-user">用户名</label><input id="live-user" autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} /><label htmlFor="live-password">密码</label><input id="live-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /><button className="primary" disabled={view.phase !== 'anonymous' && view.phase !== 'recovery-error'}>登录</button></form><ErrorSummary id="live-login-error" error={view.error} wait={0} /></section></main>
  const p = view.principal
  async function download() {
    const blob = await client.downloadOriginal(documentId), url = URL.createObjectURL(blob)
    const extension = blob.type === 'image/png' ? 'png' : blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'application/pdf' ? 'pdf' : 'docx'
    const link = document.createElement('a'); link.href = url; link.download = `document-${documentId}.${extension}`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <div className="sample-surface"><nav className="sample-controls" aria-label="临时验收会话"><span>{p.role === 'teacher' ? '教师' : '学生'} · 班级 {p.class_id}</span>{p.role === 'teacher' && otherClass && <button onClick={() => void auth.switchClass(otherClass)}>切换到验收二班</button>}<button onClick={() => void auth.logout()}>退出登录</button></nav><main className="main-content"><OCRPage client={client} documentId={documentId} teacher={p.role === 'teacher'} contextKey={`${p.user_id}:${p.class_id}:${p.session_id}:${p.session_version}`} downloadOriginal={download} /></main></div>
}
