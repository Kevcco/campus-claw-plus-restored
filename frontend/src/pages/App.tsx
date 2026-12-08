import { roleCopy } from '../components/role-copy'
import { Icon } from '../components/Icon'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { createSemanticSession } from '../semantic/session'
import { OCRPage } from '../ocr/Pages'
import { ocrRoute } from '../ocr/contracts'
import type { Citation as OCRCitation } from '../ocr/contracts'
import type { AuthError, Principal } from '../auth/client'
import { Link, navigate, useCooldown, ErrorSummary } from '../components/ui'
import { materialRoute } from '../materials/contracts'
import type { Citation } from '../materials/contracts'
import { CatalogUpload, MaterialView } from '../materials/Pages'
import { CatalogPage } from '../materials/CatalogPage'
import { resourcePath, unifiedPath } from '../materials/catalog'
import { documentRoute } from '../documents/contracts'
import type { Citation as DocumentCitation } from '../documents/contracts'
import { DocumentView } from '../documents/Pages'
import { PublicHome } from './WorkspaceHome'
import { WorkspaceOverview } from '../components/WorkspaceOverview'
import { ExperienceAccounts, experienceAccounts, DemoAccounts, demoAccounts } from '../components/ExperienceAccounts'
import { assignmentRoute } from '../assignments/contracts'
import { AssignmentList, AssignmentCreate, AssignmentView, SubmissionView } from '../assignments/Pages'
import { PersonalSettings } from '../learning/PersonalSettings'
import { AssistantPage } from '../learning/Assistant'
import { TeachingActivity } from '../learning/TeachingActivity'
import {SessionSettings} from '../auth/SessionSettings'
import { ReviewPage } from '../learning/Review'
import { useClassroomContext } from '../learning/useClassroomContext'
import type { ClassroomContext } from '../learning/journeys'

declare const __LEARNING_BUILD__: boolean
const learningEnabled = typeof __LEARNING_BUILD__ !== 'undefined' && __LEARNING_BUILD__
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('campusclaw-context') : undefined
const auth = createSemanticSession(undefined, () => channel?.postMessage('context-changed'))
const catalog = { ...auth, ocr: auth.extension }
const contentRoute = (path: string) => materialRoute(path) || documentRoute(path) || ocrRoute(path)
async function downloadOCROriginal(id: string, signal?: AbortSignal) {
  const blob = await auth.documents.download(id, signal)
  signal?.throwIfAborted()
  const extension: Record<string, string> = { 'application/pdf': 'pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx', 'image/png': 'png', 'image/jpeg': 'jpg' }
  const url = URL.createObjectURL(blob)
  try {
    const link = document.createElement('a'); link.href = url; link.download = `document-${id}.${extension[blob.type]}`; link.click()
  } finally { window.setTimeout(() => URL.revokeObjectURL(url), 0) }
}
const privateContentRoute = (path: string) => contentRoute(path) || assignmentRoute(path) || learningEnabled && (['/app/activity','/app/review','/app/assistant','/app/assistant/settings','/app/skills','/app/tools'].includes(path))
const protectedRoute = (path: string) => path === '/app' || path === '/app/account' || !!privateContentRoute(path)
const authRoute = (path: string) => protectedRoute(path) || path === '/login'
const roleName = (role: Principal['role']) => role === 'teacher' ? '教师' : '学生'

function Login({ error, notice, busy }: { error?: AuthError; notice?: string; busy: boolean }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [remember,setRemember]=useState(false)
  const [seedCsrf, setSeedCsrf] = useState('')
  const [demoAvailable, setDemoAvailable] = useState(false)
  const [seedUnavailable, setSeedUnavailable] = useState(false)
  const wait = useCooldown(error?.retryAt)
  useEffect(() => {
    if (!document.querySelector('meta[name="campus-local-seed"][content="1"]')) return
    const controller = new AbortController()
    async function readOptions() {
      try {
        const response = await fetch('/local-seed/options', { credentials: 'same-origin', cache: 'no-store',
          redirect: 'error', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]) })
        if (!response.ok) throw new Error()
        const value = await response.json()
        if (!Array.isArray(value?.aliases) || value.aliases.length !== experienceAccounts.length ||
          !experienceAccounts.every(({ alias }, index) => alias === value.aliases[index]) ||
          typeof value.csrf !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value.csrf)) throw new Error()
        if (!controller.signal.aborted) { setSeedCsrf(value.csrf); setSeedUnavailable(false) }
      } catch {
        if (!controller.signal.aborted) { setSeedCsrf(''); setSeedUnavailable(true) }
      }
    }
    void readOptions()
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (!learningEnabled) return
    const controller = new AbortController()
    void fetch('/api/v1/auth/demo-options', {headers:{'X-Demo-Login':'1'}, credentials:'same-origin', cache:'no-store', redirect:'error', signal:AbortSignal.any([controller.signal,AbortSignal.timeout(4000)])})
      .then(async response => {
        if (!response.ok) return
        const data=await response.json()
        if (!controller.signal.aborted && Array.isArray(data.aliases) && data.aliases.length===demoAccounts.length && demoAccounts.every((a,i)=>data.aliases[i]===a.alias)) setDemoAvailable(true)
      }).catch(()=>{})
    return ()=>controller.abort()
  }, [])
  function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || wait) return
    void auth.login(username, password,learningEnabled?remember:undefined)
    setPassword('')
  }
  return <main className="login-layout"><div className="login-content">
    <Brand />
    <h1>登录你的账号</h1>
    {notice && <p role="status">{notice}</p>}
    <form className="panel" onSubmit={submit} noValidate aria-busy={busy}>
      <label htmlFor="username">用户名 <span className="muted">（必填）</span></label>
      <input id="username" name="username" autoComplete="username" required value={username}
        onChange={e => setUsername(e.target.value)} disabled={busy} aria-invalid={error?.fields.includes('username')}
        aria-describedby={error ? 'login-error' : undefined} />
      <label htmlFor="password">密码 <span className="muted">（必填）</span></label>
      <input id="password" name="password" type="password" autoComplete="current-password" required value={password}
        onChange={e => setPassword(e.target.value)} disabled={busy} aria-invalid={error?.fields.includes('password')}
        aria-describedby={error ? 'login-error' : undefined} />
      {learningEnabled&&<><label className="remember-device"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)} disabled={busy}/>在此设备保持登录</label><p className="muted help">{remember?'连续 7 天未续期或登录满 30 天后，需要重新登录。':'本次登录最长 8 小时。公用设备请在用完后退出登录。'}</p></>}
      <button className="primary" disabled={busy || wait > 0}>{busy ? '正在登录…' : '登录'}</button>
      <p className="muted help">请使用本班提供的账号。登录遇到问题时，请联系任课教师。</p>
    </form>
    <ErrorSummary id="login-error" error={error} wait={wait} />
    {demoAvailable && <DemoAccounts disabled={busy || wait > 0} onSelect={alias=>{setPassword('');void auth.loginWithDemo(alias,remember)}}/>}
    {!demoAvailable && seedCsrf && error?.status !== 403 && <ExperienceAccounts disabled={busy || wait > 0} onSelect={alias => {
      setPassword('')
      void auth.loginWithSeed(alias, seedCsrf)
    }} />}
    {seedUnavailable && <p className="help muted">如需使用体验账号，请从「打开系统」启动本机浏览器。</p>}
  </div></main>
}
function Brand() { return <span className="app-brand"><Link to="/">CampusClawPlus</Link></span> }
function Identity({ principal }: { principal: Principal }) {
  return <dl><dt>账号ID</dt><dd>{principal.user_id}</dd><dt>角色</dt><dd>{roleName(principal.role)}</dd>
    <dt>当前班级ID</dt><dd>{principal.class_id}</dd></dl>
}
function Account({ principal, error, notice, target, setTarget, display }: { principal: Principal; error?: AuthError; notice?: string; target: string; setTarget: (value: string) => void; display?:ClassroomContext }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const selection = useRef<HTMLSelectElement>(null)
  const wait = useCooldown(error?.retryAt)
  const expanded = open || !!error
  function toggle() {
    if (expanded && error) auth.clearError()
    setOpen(!expanded)
    requestAnimationFrame(() => (expanded ? trigger : display ? selection : input).current?.focus())
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (wait) return
    const previous = principal.class_id
    await auth.switchClass(target)
    if (auth.snapshot().principal?.class_id !== undefined && auth.snapshot().principal?.class_id !== previous) {
      setTarget('')
      navigate('/app/materials', true)
    }
  }
  return <><h1>账号与班级</h1>
    {learningEnabled&&<SessionSettings principal={principal} client={auth}/>}
    {learningEnabled && <section className="section"><h2>模型与助手</h2><Link to="/app/assistant/settings">管理个人模型和助手设置</Link></section>}
    <section className="section account-identity"><h2>当前身份</h2>{display&&<p className="classroom-name">{display.current_class.name || '当前班级'} · {display.display_name||roleName(principal.role)}</p>}{learningEnabled?<details><summary>账号详情</summary><Identity principal={principal}/></details>:<Identity principal={principal}/>}</section>
    {principal.role === 'teacher' && <section className="section">
      <div className="section-title"><h2>切换班级</h2><button ref={trigger} type="button" onClick={toggle}
        aria-expanded={expanded} aria-controls={expanded ? 'switch-form' : undefined}>{expanded ? '收起' : '切换班级'}</button></div>
      <p className="muted">{display?'选择你有权进入的班级，切换后只显示该班级的课堂记录。':'请输入你任教班级的ID，由服务端核验权限。'}</p>
      {expanded && <form id="switch-form" noValidate onSubmit={submit}>
        <label htmlFor="class-id">{display?'选择任教班级':'目标班级ID'} <span className="muted">（必填）</span></label>
        {display?<select ref={selection} id="class-id" required value={target} onChange={e=>setTarget(e.target.value)}><option value="">请选择班级</option>{display.classes.map(c=><option key={c.id} value={c.id}>{c.name||'名称未设置'}{(!c.name||display.classes.filter(other=>other.name===c.name).length>1)?`（编号 ${c.id}）`:''}</option>)}</select>:<input ref={input} id="class-id" required inputMode="numeric" value={target} onChange={e => setTarget(e.target.value)}
          aria-invalid={error?.fields.includes('class_id')} aria-describedby={error ? 'class-help class-error' : 'class-help'} />}
        <p id="class-help" className="muted help">{display?'这里只列出你有权进入的班级。重名时可通过编号区分。':'请向任课教师确认班级ID，无需输入班级名称。'}</p>
        <ErrorSummary id="class-error" error={error} wait={wait} />
        {notice && <p role="status">{notice}</p>}
        <button className="primary" disabled={wait > 0}>确认切换</button>
      </form>}
    </section>}
    <section className="section signout"><h2>结束会话</h2>
      <p className="muted">退出后，需要重新验证身份才能访问班级内容。</p>
      <button type="button" onClick={() => void auth.logout()} disabled={wait > 0}>退出登录</button>
    </section>
  </>
}
function Shell({ path, principal, children, display }: { path: string; principal: Principal; children: ReactNode; display?:ClassroomContext }) {
  return <div className={"account-layout" + (path === "/app/assistant" ? " chat-shell" : "")}>
    
    <div className="workspace"><aside className="desk-rail"><Brand /><div className="desk-class">{roleCopy(principal.role).space}<small>{display?.current_class.name||'当前班级 · '+principal.class_id}</small></div><nav aria-label="应用导航">
      <Link to="/app" current={path === '/app'}><Icon name="home"/>{roleCopy(principal.role).home}</Link>
      <Link to="/app/materials" current={!!contentRoute(path)}><Icon name="book"/>{roleCopy(principal.role).materials}</Link>
      <Link to="/app/assignments" current={!!assignmentRoute(path)}><Icon name="task"/>{roleCopy(principal.role).assignments}</Link>
      {learningEnabled&&principal.role==='teacher'&&<Link to="/app/activity" current={path==='/app/activity'}><Icon name="task"/>教学活动</Link>}
      {learningEnabled&&principal.role==='student'&&<Link to="/app/review" current={path==='/app/review'}><Icon name="review"/>我的复习</Link>}
      {learningEnabled && <Link to="/app/assistant" current={path.startsWith('/app/assistant')}><Icon name="chat"/>{roleCopy(principal.role).assistant}</Link>}
      {learningEnabled && <><Link to="/app/skills" current={path==='/app/skills'}><Icon name="skill"/>{roleCopy(principal.role).skills}</Link><Link to="/app/tools" current={path==='/app/tools'}><Icon name="plug"/>{roleCopy(principal.role).tools}</Link></>}
      <Link to="/app/account" current={path === '/app/account'}><Icon name="account"/>账号与班级</Link>
    </nav></aside><div className="desk-content"><header className="desk-topbar"><span className="classroom-name">{display?.current_class.name||'课堂空间'}</span><Link to="/app/account">{display?.display_name||roleName(principal.role)} · 账号与班级</Link></header><main className="account-content">{children}</main></div></div>
  </div>
}
function PublicPanel({ title, children, busy = false }: { title: string; children: ReactNode; busy?: boolean }) {
  return <main className="login-layout"><div className="login-content"><Brand /><h1>{title}</h1>
    <div className="panel" aria-busy={busy}>{children}</div></div></main>
}

export function App() {
  const view = useSyncExternalStore(auth.subscribe, auth.snapshot)
  const [path, setPath] = useState(location.pathname)
  const classroom=useClassroomContext(auth.learning,view.phase==='authenticated'?view.principal:undefined,learningEnabled&&protectedRoute(path))
  const [target, setTarget] = useState('')
  const [checking, setChecking] = useState(authRoute(location.pathname))
  const routeVersion = useRef(0)
  const currentPath = useRef(location.pathname)
  const resume = useRef<string>()
  const citation = useRef<Citation>()
  const documentCitation = useRef<DocumentCitation>()
  const ocrCitation = useRef<OCRCitation>()
  const flash = useRef<string>()
  const previousContext = useRef<string>()
  const material = materialRoute(path)
  const doc = documentRoute(path)
  const ocr = ocrRoute(path)
  const assignment = assignmentRoute(path)
  useEffect(() => {
    let active = true
    const route = () => {
      const requested = location.pathname
      const next = unifiedPath(requested)
      if (next !== requested) history.replaceState(null, '', next + location.search + location.hash)
      const samePage = currentPath.current === next
      currentPath.current = next
      const version = ++routeVersion.current
      setPath(next)
      if (!authRoute(next)) { setChecking(false); return }
      setChecking(!(samePage && privateContentRoute(next) && auth.snapshot().phase === 'authenticated'))
      const run = auth.snapshot().phase === 'authenticated' ? auth.verify(!!privateContentRoute(next)) : auth.recover()
      void run.finally(() => { if (active && version === routeVersion.current) setChecking(false) })
    }
    const visible = () => {
      if (document.visibilityState === 'visible' && protectedRoute(location.pathname) && auth.snapshot().phase === 'authenticated') route()
    }
    const restored = (event: PageTransitionEvent) => { if (event.persisted && authRoute(location.pathname)) route() }
    const incoming = (event: MessageEvent) => { if (event.data === 'context-changed') void auth.externalChange() }
    addEventListener('popstate', route)
    addEventListener('pageshow', restored)
    document.addEventListener('visibilitychange', visible)
    channel?.addEventListener('message', incoming)
    route()
    return () => {
      active = false
      removeEventListener('popstate', route)
      removeEventListener('pageshow', restored)
      document.removeEventListener('visibilitychange', visible)
      channel?.removeEventListener('message', incoming)
    }
  }, [])
  useEffect(() => {
    if (checking) return
    if (view.phase === 'authenticated' && path === '/login') {
      const next = resume.current; resume.current = undefined
      navigate(next && privateContentRoute(next) ? next : '/app', true)
    }
    if (view.phase === 'anonymous' && protectedRoute(path)) {
      resume.current = privateContentRoute(path) ? path : undefined
      history.replaceState(null, '', '/login')
      setPath('/login')
    }
  }, [checking, path, view.phase])
  useEffect(() => {
    const current = view.principal ? view.principal.user_id + ':' + view.principal.class_id + ':' + view.principal.session_id : undefined
    if (view.phase !== 'authenticated') { citation.current = undefined; documentCitation.current = undefined; ocrCitation.current = undefined; flash.current = undefined }
    if (view.phase === 'authenticated' && previousContext.current && current !== previousContext.current && protectedRoute(path)) {
      citation.current = undefined; documentCitation.current = undefined; ocrCitation.current = undefined; flash.current = undefined; navigate('/app/materials', true)
    }
    if (view.phase === 'authenticated') previousContext.current = current
    if (view.phase === 'anonymous' || view.phase === 'recovery-error') setTarget('')
    if (view.phase === 'anonymous') previousContext.current = undefined
  }, [view.phase, view.principal, path])
  useEffect(() => {
    if (view.phase !== 'authenticated' || !view.principal || !protectedRoute(path)) return
    const expiration = Date.parse(view.principal.expires_at)
    const timer = window.setTimeout(() => {
      if (document.visibilityState === 'visible') {
        if (privateContentRoute(path)) void auth.refreshMaterialIdentity().catch(() => {})
        else void auth.recover(true)
      }
    }, Math.max(1000, expiration - Date.now() - 30000))
    return () => window.clearTimeout(timer)
  }, [view.principal?.expires_at, view.phase, path])
  if (path === '/') return <PublicHome signedIn={!!view.principal} />
  if (!authRoute(path)) return <PublicPanel title="页面不存在"><Link to="/">返回首页</Link></PublicPanel>
  if (!checking && (view.phase === 'anonymous' || view.phase === 'logging-in')) return <Login error={view.error} notice={view.notice} busy={view.phase === 'logging-in'} />
  if (view.phase === 'recovery-error') return <Recovery error={view.error} notice={view.notice} onLogin={() => {
    auth.clear()
    history.replaceState(null, '', '/login')
    setPath('/login')
    setChecking(false)
  }} />
  if (checking || view.phase !== 'authenticated' || !view.principal) {
    const status = view.phase === 'changing-class' ? '正在切换班级…' : view.phase === 'signing-out' ? '正在退出…' : '正在恢复会话…'
    return <PublicPanel title="请稍候" busy><p role="status">{status}</p></PublicPanel>
  }
  const pageKey = view.principal.user_id + ':' + view.principal.session_id + ':' + view.principal.class_id
  const contextKey = view.principal.user_id + ':' + view.principal.class_id + ':' + view.principal.session_id
  if (previousContext.current && previousContext.current !== contextKey && path !== '/app/materials') return <PublicPanel title="请稍候" busy><p role="status">正在更新班级资料…</p></PublicPanel>
  return <Shell path={path} principal={view.principal} display={classroom.value}>
    {classroom.failed&&<p role="status">班级名称暂时无法读取。<button onClick={classroom.retry}>重新读取</button></p>}
    {learningEnabled&&path==='/app/activity'?<TeachingActivity key={pageKey+':activity'} client={auth.learning} materials={auth.materials} principal={view.principal}/>:learningEnabled&&path==='/app/review'?<ReviewPage key={pageKey+':review'} client={auth.learning} assignments={auth.assignments} principal={view.principal}/>:learningEnabled && path === '/app/assistant/settings' ? <PersonalSettings key={pageKey+path} client={auth.learning} role={view.principal.role} section="profile"/> : learningEnabled && (path === '/app/skills' || path === '/app/tools') ? <PersonalSettings key={pageKey+path} client={auth.learning} role={view.principal.role} section={path==='/app/skills'?'skills':'tools'}/> : learningEnabled && path === '/app/assistant' ? <AssistantPage key={pageKey + ':assistant'} client={auth.learning} role={view.principal.role}
      assignments={auth.assignments} catalog={catalog} stream={auth.readAssistantStream} openCitation={source => {
        citation.current = source
        documentCitation.current = undefined
        ocrCitation.current = undefined
        flash.current = undefined
        navigate('/app/materials/' + source.material_id)
      }} /> : assignment ? <div key={pageKey + ':assignment:' + path}>
      {assignment.kind === 'list' ? <AssignmentList client={auth.assignments} principal={view.principal} className={classroom.value?.current_class.name} subjects={learningEnabled ? auth.learning.workspace.subjects : undefined}/> :
        assignment.kind === 'new' ? <AssignmentCreate client={auth.assignments} principal={view.principal} className={classroom.value?.current_class.name} labels={learningEnabled ? auth.learning?.workspace.assignmentLabels : undefined}/> :
        assignment.kind === 'assignment' ? <AssignmentView client={auth.assignments} principal={view.principal} id={assignment.id} learning={learningEnabled ? auth.learning : undefined} /> :
        assignment.kind === 'submission' ? <SubmissionView client={auth.assignments} principal={view.principal} id={assignment.id} learning={learningEnabled ? auth.learning : undefined} /> : null}
    </div> : ocr ? <OCRPage client={auth.extension} documentId={ocr.id} teacher={view.principal.role === 'teacher'} contextKey={pageKey} revision={ocr.revision} citation={ocrCitation.current?.document_id === ocr.id && ocrCitation.current.revision === ocr.revision ? ocrCitation.current : undefined} downloadOriginal={signal => downloadOCROriginal(ocr.id, signal)} /> : doc?.kind === 'detail' ? <DocumentView key={pageKey + ':document:' + doc.id} client={auth.documents} principal={view.principal} id={doc.id!} citation={documentCitation.current?.document_id === doc.id ? documentCitation.current : undefined} /> :
      material?.kind === 'list' ? <CatalogPage key={pageKey + ':list'} client={catalog} principal={view.principal} personal={learningEnabled ? auth.learning.workspace.personalMaterials : undefined} subjects={learningEnabled ? auth.learning.workspace.subjects : undefined} onOpen={match => {
        citation.current = match?.source === 'text' ? match.citation : undefined
        documentCitation.current = match?.source === 'document' ? match.citation : undefined
        ocrCitation.current = match?.source === 'ocr' ? match.citation : undefined
        flash.current = undefined
      }} /> :
      material?.kind === 'upload' ? <CatalogUpload key={pageKey + ':upload'} client={auth} principal={view.principal} completed={row => {
        citation.current = undefined
        documentCitation.current = undefined
        ocrCitation.current = undefined
        flash.current = row.source === 'text' ? row.item.index_status === 'ready' ? '资料已上传，可以检索。' : '资料已保存，暂时无法检索。' : undefined
        navigate(resourcePath(row))
      }} /> :
      material?.kind === 'detail' ? <MaterialView key={pageKey + ':' + material.id} client={auth.materials} principal={view.principal} id={material.id} citation={citation.current?.material_id === material.id ? citation.current : undefined} notice={flash.current} /> :
      path === '/app/account' ? <Account display={classroom.value} key={view.principal.session_id + ':' + view.principal.class_id}
      principal={view.principal} error={view.error} notice={view.notice} target={target} setTarget={setTarget} /> :
      <WorkspaceOverview key={pageKey} principal={view.principal} client={auth.learning} learning={learningEnabled?auth.learning:undefined} />}
  </Shell>
}
function Recovery({ error, notice, onLogin }: { error?: AuthError; notice?: string; onLogin: () => void }) {
  const wait = useCooldown(error?.retryAt)
  return <PublicPanel title="暂时无法确认会话">
    {notice && <p role="status">{notice}</p>}
    <ErrorSummary id="recovery-error" error={error} wait={wait} />
    <div className="auth-actions"><button className="primary" disabled={wait > 0} onClick={() => void auth.recover()}>重试恢复</button>
      <button disabled={wait > 0} onClick={onLogin}>返回登录</button></div>
  </PublicPanel>
}
