import { roleCopy } from '../components/role-copy'
import { SubjectField } from '../learning/AssignmentLabels'
import { validLearningLabel } from '../learning/assignment-labels'
import type { AssignmentLabelsClient } from '../learning/assignment-labels'
import { classroomTime } from '../components/time'
import { SubjectBrowser } from '../learning/SubjectBrowser'
import type { SubjectCatalogClient } from '../learning/subjects'
import { reviewReturnPath } from '../learning/review-links'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { AuthError } from '../auth/client'
import type { Principal } from '../auth/client'
import { ErrorSummary, Link, navigate, useCooldown } from '../components/ui'
import type { AssignmentClient } from './client'
import type { Assignment, Page, Submission, SubmitInput, Task } from './contracts'
import type { AnswerFile } from './contracts'
import { FileOriginal, SubmittedFiles } from './Files'
import { Transcription } from './Transcription'
import { attachmentReviewAnswer, canCancel, canRetry, createFieldError, taskLabel, validateCreate, validateSubmit } from './contracts'
import { FeedbackPanel, RubricPanel } from '../learning/Feedback'
import { AssignmentPractice } from '../learning/PracticeLinks'
import type { LearningClient } from '../learning/client'
import { FeedbackQueuePanel } from '../learning/FeedbackQueue'
import { ReviewNavigation } from '../learning/ReviewNavigation'
import './assignments.css'
import './workspace.css'

const failure = (e: unknown) => e instanceof AuthError ? e : new AuthError(0, e instanceof Error ? e.message : '读取失败，请重试。')
export const localTime = classroomTime
function useResource<T>(load: (signal: AbortSignal) => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<AuthError>()
  const [busy, setBusy] = useState(true)
  const [revision, update] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setBusy(true); setError(undefined); setData(undefined)
    void load(controller.signal).then(value => { if (!controller.signal.aborted) setData(value) }, e => { if (!controller.signal.aborted) setError(failure(e)) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [...deps, revision])
  return { data, error, busy, refresh: () => update(n => n + 1) }
}
function useLifetime() {
  const ref = useRef(new AbortController())
  useEffect(() => { const controller = new AbortController(); ref.current = controller; return () => controller.abort() }, [])
  return ref
}
function ReadState({ busy, error, retry }: { busy: boolean; error?: AuthError; retry: () => void }) {
  return <>{busy && <p role="status">正在加载…</p>}<ErrorSummary id="assignment-read-error" error={error} />{error && <button onClick={retry} disabled={busy}>重试读取</button>}</>
}
export function Pager({ data, busy, change }: { data: Page<unknown>; busy: boolean; change: (n: number) => void }) {
  if (data.total === 0) return null
  const pages = Math.max(1, Math.ceil(data.total / data.page_size))
  return <nav className="assignment-pagination" aria-label="分页">{pages > 1 && <button disabled={busy || data.page === 1} onClick={() => change(data.page - 1)}>上一页</button>}
    <span>第 {data.page} 页 · 共 {pages} 页</span>{pages > 1 && <button disabled={busy || data.page >= pages} onClick={() => change(data.page + 1)}>下一页</button>}</nav>
}
export function AssignmentList({ client, principal, className, subjects }: { client: AssignmentClient; principal: Principal; className?: string; subjects?: SubjectCatalogClient }) {
  if (!subjects) return <LegacyAssignmentList client={client} principal={principal} className={className}/>
  return <div className="assignment-page">
    <header className="assignment-heading"><div><p className="muted">{className || '当前班级'}</p><h1>{roleCopy(principal.role).assignments}</h1></div>
      {principal.role === 'teacher' && <Link className="primary" to="/app/assignments/new">布置作业</Link>}
    </header>
    <SubjectBrowser api={subjects} catalog="assignments" teacher={principal.role === 'teacher'}/>
  </div>
}
function LegacyAssignmentList({ client, principal, className }: { client: AssignmentClient; principal: Principal; className?: string }) {
  const [page, setPage] = useState(1)
  const result = useResource(signal => client.list(page, signal), [page])
  return <div className="assignment-page"><header className="assignment-heading"><div><p className="muted">{className || '当前班级'}</p><h1>{roleCopy(principal.role).assignments}</h1></div>
    {principal.role === 'teacher' && <Link className="primary" to="/app/assignments/new">布置作业</Link>}</header>
    <ReadState {...result} retry={result.refresh} />
    {result.data && !result.busy && !result.error && <>{result.data.items.length === 0 ? <section className="panel"><h2>当前班级还没有作业</h2><p>{principal.role === 'teacher' ? '布置第一份作业，填写要求和截止时间。' : '教师布置后，可在这里阅读要求并提交答案。'}</p></section> :
      <ul className="assignment-list">{result.data.items.map(a => <li key={a.id}><Link to={'/app/assignments/' + a.id}>{a.title}</Link><p className="muted">截止 {localTime(a.deadline)}</p><p className="assignment-excerpt">{a.description}</p></li>)}</ul>}
      <Pager data={result.data} busy={result.busy} change={setPage} /></>}
  </div>
}
export function AssignmentCreate({ client, principal, className, labels }: { client: AssignmentClient; principal: Principal; className?: string; labels?: AssignmentLabelsClient }) {
  const [subject,setSubject]=useState(''),[created,setCreated]=useState('')
  const [title, setTitle] = useState(''), [description, setDescription] = useState(''), [deadline, setDeadline] = useState('')
  const [error, setError] = useState<AuthError>(), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false)
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const titleError = touched.title ? createFieldError('title', title) : ''
  const descriptionError = touched.description ? createFieldError('description', description) : ''
  const deadlineError = touched.deadline && (!deadline || !Number.isFinite(Date.parse(deadline))) ? '请选择有效的截止时间。' : ''
  const lock = useRef(false), lifetime = useLifetime(), wait = useCooldown(error?.retryAt)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (lock.current || wait || uncertain || principal.role !== 'teacher') return
    const signal = lifetime.current.signal
    if (labels && !validLearningLabel(subject.trim(),40)) {setError(new AuthError(400,'请输入 40 个字符以内的学科名称，留空表示待归类。'));return}
    setTouched({ title: true, description: true, deadline: true })
    let body
    try { body = validateCreate({ title, description, deadline: deadline ? new Date(deadline).toISOString() : '' }) }
    catch (e) { setError(new AuthError(400, e instanceof Error ? e.message : '请选择有效的截止时间。')); return }
    lock.current = true; setBusy(true); setError(undefined)
    let id = created
    try {
      if (!id) {
        id=(await client.create(body,signal)).id
        if (signal.aborted) return
        setCreated(id)
      }
      if(labels && subject.trim()) await labels.setSubject(id,'',subject.trim(),signal)
      if(!signal.aborted) navigate('/app/assignments/'+id)
    } catch (e) {
      if(!signal.aborted) { const err=failure(e);setError(err);setUncertain(!id && [0,401,503,504].includes(err.status)) }
    }
    finally { lock.current = false; if (!signal.aborted) setBusy(false) }
  }
  if (principal.role !== 'teacher') return <><h1>当前不可操作</h1><p>只有本班教师可以布置作业。</p><Link to="/app/assignments">返回{roleCopy(principal.role).assignments}</Link></>
  if(created) return <section className="section"><h1>作业已创建</h1><p role="status">{busy?'正在保存学科…':'学科标注尚未确认。'}</p>
    <ErrorSummary id="assignment-subject-error" error={error} wait={wait}/><form onSubmit={submit}><button disabled={busy||wait>0}>重试保存学科</button></form><Link to={'/app/assignments/'+created}>打开已创建的作业</Link></section>
  return <div className="assignment-page"><Link to="/app/assignments">返回{roleCopy(principal.role).assignments}</Link><h1>布置作业</h1><p className="muted">发布给{className || '当前班级'}。</p>
    <form className="panel assignment-form" noValidate onSubmit={submit} aria-busy={busy}>
      {labels && <SubjectField value={subject} change={setSubject} disabled={busy||uncertain}/>}
      <label htmlFor="assignment-title">标题（必填）</label><input id="assignment-title" required value={title} disabled={busy || uncertain} onChange={e => setTitle(e.target.value)} onBlur={() => setTouched(t => ({ ...t, title: true }))} aria-invalid={!!titleError} aria-describedby="title-help title-error" /><p id="title-help" className="help muted">1–200 个字符。</p><p id="title-error" className="error-message">{titleError}</p>
      <label htmlFor="assignment-description">作业说明（必填）</label><textarea id="assignment-description" rows={8} required value={description} disabled={busy || uncertain} onChange={e => setDescription(e.target.value)} onBlur={() => setTouched(t => ({ ...t, description: true }))} aria-invalid={!!descriptionError} aria-describedby="description-help description-error" /><p id="description-help" className="help muted">1–20000 个字符，请说明题目和提交要求。</p><p id="description-error" className="error-message">{descriptionError}</p>
      <label htmlFor="assignment-deadline">截止时间（必填）</label><input id="assignment-deadline" type="datetime-local" required value={deadline} disabled={busy || uncertain} onChange={e => setDeadline(e.target.value)} onBlur={() => setTouched(t => ({ ...t, deadline: true }))} aria-invalid={!!deadlineError} aria-describedby="deadline-help deadline-error" /><p id="deadline-help" className="help muted">按本地时区 {Intl.DateTimeFormat().resolvedOptions().timeZone} 填写。{deadline && Number.isFinite(Date.parse(deadline)) ? '截止 ' + localTime(new Date(deadline).toISOString()) : ''}</p><p id="deadline-error" className="error-message">{deadlineError}</p>
      <ErrorSummary id="assignment-create-error" error={error} wait={wait} />
      {uncertain && <p role="status">布置结果尚未确认，请返回列表核对。本页面不会再次发送。</p>}
      <button className="primary" disabled={busy || wait > 0 || uncertain}>{busy ? '正在布置…' : '确认布置'}</button>
    </form>
  </div>
}
function SubmissionHistory({ client, id, teacher }: { client: AssignmentClient; id: string; teacher: boolean }) {
  const [page, setPage] = useState(1)
  const result = useResource(signal => client.submissions(id, page, signal), [id, page])
  return <section className="section"><div className="assignment-heading"><h2>{teacher ? '本班提交' : '我的提交记录'}</h2><button onClick={result.refresh} disabled={result.busy}>刷新提交记录</button></div>
    <ReadState {...result} retry={result.refresh} />
    {result.data && !result.busy && !result.error && <>{!result.data.items.length ? <p>还没有提交记录。</p> : <ul className="assignment-list">{result.data.items.map(s => <li key={s.id}><Link to={'/app/submissions/' + s.id}>查看提交 {s.id}</Link>{teacher && <p>学生 {s.student_id}</p>}<p className="muted">提交于 {localTime(s.created_at)}</p></li>)}</ul>}
      <Pager data={result.data} busy={result.busy} change={setPage} /></>}
  </section>
}
function AnswerForm({ client, assignment, refresh }: { client: AssignmentClient; assignment: Assignment; refresh: () => void }) {
  const [answer, setAnswer] = useState(''), [pending, setPending] = useState<{ body: SubmitInput; key: string }>()
  const [files,setFiles]=useState<AnswerFile[]>([]),[filesReady,setFilesReady]=useState(false),[notice,setNotice]=useState('')
  const [fileError,setFileError]=useState<AuthError>()
  const [transcriptionRefresh,setTranscriptionRefresh]=useState(0),[blockedFiles,setBlockedFiles]=useState<Record<string,boolean>>({})
  const blockFile=useCallback((id:string,value:boolean)=>setBlockedFiles(old=>old[id]===value?old:{...old,[id]:value}),[])
  const filesBlocked=Object.values(blockedFiles).some(Boolean)
  const [error, setError] = useState<AuthError>(), [busy, setBusy] = useState(false)
  const [touched, setTouched] = useState(false)
  let answerError = ''
  if (touched) { try { validateSubmit({ answer, assignment_version: assignment.version, ...(files.length?{file_ids:files.map(f=>f.id)}:{}) }) } catch (e) { answerError = e instanceof Error ? e.message : '请检查答案。' } }
  const lock = useRef(false), lifetime = useLifetime(), wait = useCooldown(error?.retryAt)
  useEffect(()=>{const c=new AbortController();setFilesReady(false)
    void client.files(assignment.id,false,c.signal).then(rows=>{if(!c.signal.aborted){setFiles(rows);setFilesReady(true)}}).catch(e=>{if(!c.signal.aborted)setError(failure(e))})
    return()=>c.abort()
  },[client,assignment.id])
  function addText(file:AnswerFile){
    const next=(answer?answer+'\n\n':'')+'【'+file.name+'】\n'+file.text
    try {validateSubmit({answer:next,assignment_version:assignment.version});setAnswer(next);setNotice('已加入识别文字，请核对后提交。')}
    catch {setNotice('识别内容较长，请展开查看并将需要的答案整理到输入框中。')}
  }
  async function upload(file?:File){
    if(!file||lock.current||pending||!filesReady||filesBlocked)return
    lock.current=true;setBusy(true);setError(undefined);setFileError(undefined);setNotice('正在保存原文件并识别文字…')
    let originalSaved=false
    try{const saved=await client.upload(assignment.id,assignment.version,file,lifetime.current.signal)
      originalSaved=true
      if(!lifetime.current.signal.aborted){
        setFiles(old=>old.some(f=>f.id===saved.id)?old:[...old,saved])
        if(/^image\/(png|jpeg)$/.test(saved.media_type)){
          const state=await client.transcription(saved.id,'read',undefined,lifetime.current.signal)
          if(state.available&&state.editable&&state.state==='none'){
            setNotice('原图已保存，视觉模型 正在识别图片中的文字…')
            const result=await client.transcription(saved.id,'start',undefined,lifetime.current.signal)
            if(!lifetime.current.signal.aborted)setNotice(result.state==='succeeded'?'视觉模型 识别完成，文字已显示在附件下方。':'原图已保存，请查看下方识别状态。')
          }else setNotice('原图已保存，正在读取已有识别结果。')
          if(!lifetime.current.signal.aborted)setTranscriptionRefresh(x=>x+1)
        }else setNotice([...saved.text].length>20000?'文件已保存。全文较长，可提交原件由老师批阅。':saved.text.trim()?'文件已保存，文字可展开查看。':'原件已保存，可补充文字或直接提交。')
      }}
    catch(e){if(!lifetime.current.signal.aborted){const err=failure(e);if(originalSaved)setNotice('原图已保存，识别结果尚未确认。下方会读取已有结果，不会重复调用模型。');else{setFileError(err);setNotice('')}}}
    finally{lock.current=false;if(!lifetime.current.signal.aborted){setBusy(false);if(originalSaved)setTranscriptionRefresh(x=>x+1)}}
  }
  async function remove(file:AnswerFile){
    if(lock.current||pending)return;lock.current=true;setBusy(true);setError(undefined)
    try{await client.removeFile(file.id,lifetime.current.signal);if(!lifetime.current.signal.aborted){setFiles(old=>old.filter(f=>f.id!==file.id));setNotice('附件已移除。已加入的答案文字可在输入框中自行修改。')}}
    catch(e){if(!lifetime.current.signal.aborted)setError(failure(e))}
    finally{lock.current=false;if(!lifetime.current.signal.aborted)setBusy(false)}
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (lock.current || wait || !filesReady || filesBlocked) return
    const signal = lifetime.current.signal
    setTouched(true)
    let snapshot = pending
    try { if (!snapshot) snapshot = { body: validateSubmit({ answer, assignment_version: assignment.version, ...(files.length?{file_ids:files.map(f=>f.id)}:{}) }), key: crypto.randomUUID() } }
    catch (e) { setError(new AuthError(400, e instanceof Error ? e.message : '请检查答案。')); return }
    setPending(snapshot); lock.current = true; setBusy(true); setError(undefined)
    try {
      const accepted = await client.submit(assignment.id, snapshot.body, snapshot.key, signal)
      if (!signal.aborted) navigate('/app/submissions/' + accepted.submission_id)
    } catch (e) {
      if (!signal.aborted) { const err = failure(e); setError(err); if ([400, 403, 404, 409, 413, 429].includes(err.status)) setPending(undefined) }
    } finally { lock.current = false; if (!signal.aborted) setBusy(false) }
  }
  return <section className="section answer-section"><header className="answer-heading"><div><h2>提交答案</h2><p>填写文字或上传文件，任选一种即可。</p></div><span className="answer-private">仅你与本班教师可见</span></header><form noValidate onSubmit={submit} aria-busy={busy}>
    <div className="answer-upload"><label className="answer-upload-button"><span aria-hidden="true">＋ </span>上传答案文件<input className="visually-hidden" type="file" accept=".png,.jpg,.jpeg,.docx,.pdf,.txt" disabled={busy||!!pending||!filesReady||files.length>=6||filesBlocked} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void upload(file)}}/></label>
    <p>图片、Word、PDF、TXT · 每个不超过 4 MB · 最多 6 个<br/>原文件随答案保存，老师可以查看或下载。</p></div>
    <div className="answer-file-grid">{files.map(file=><article className="answer-file" key={file.id}><header><div><strong>{file.name}</strong><small>{(file.size_bytes/1024).toFixed(1)} KB · 原文件已保存</small></div><button type="button" disabled={busy||!!pending||blockedFiles[file.id]} onClick={()=>void remove(file)}>移除附件</button></header><FileOriginal client={client} file={file}/>
      {/^image\/(png|jpeg)$/.test(file.media_type)?<Transcription client={client} file={file} refresh={transcriptionRefresh} disabled={busy||!!pending} onBlock={blockFile}/>:file.text.trim()&&<details><summary>查看提取文字</summary><pre>{file.text}</pre><button type="button" disabled={busy||!!pending} onClick={()=>addText(file)}>加入文字答案</button></details>}</article>)}</div>
    {notice&&<p className="answer-notice" role="status">{notice}</p>}
    {fileError&&<div className="error-message" role="alert"><p>{fileError.status===400?'文件未上传成功。请检查文件是否损坏、格式是否受支持，并确认每个文件不超过 4 MB。':fileError.status===409?'文件未上传成功。请检查附件数量及作业是否已截止或更新。':fileError.message}</p>{fileError.requestId&&<p>请求编号 <code>{fileError.requestId}</code></p>}</div>}
    <label htmlFor="submission-answer">{files.length?'补充文字（选填）':'文字答案'}</label><textarea id="submission-answer" rows={files.length?4:6} placeholder={files.length?'可以补充解题过程或给老师的说明，也可以留空。':'在这里写下答案和解题过程，也可以只上传作答文件。'} value={answer} required={!files.length} disabled={busy || !!pending} onChange={e => setAnswer(e.target.value)} aria-invalid={!!answerError} aria-describedby="answer-help answer-error" />
    <p id="answer-help" className="help muted">{files.length?`已添加 ${files.length} 个文件，可直接提交。`:'文字与文件可一同提交。'}<span>{[...answer].length.toLocaleString()} / 20,000 字</span></p>
    <p className="help muted">自动批改需同时读取题目、答案和评分标准；合并内容过长时保留原答卷，由老师批阅。</p>
    <p id="answer-error" className="error-message">{answerError}</p>
    <ErrorSummary id="submission-error" error={error} wait={wait} />
    {pending && !busy && <p role="status">提交结果尚未确认。请先核对下方记录；再次确认会沿用这次提交，不会重复创建。</p>}
    {error?.status === 409 && <p>请核对已有记录并刷新作业要求、版本与截止时间。</p>}
    {filesBlocked&&!busy&&<p role="status">请等待识别完成，并保存修改后的图片文字再提交。</p>}
    <div className="auth-actions answer-submit"><button type="button" disabled={busy||filesBlocked} onClick={refresh}>刷新作业要求</button><button className="primary" disabled={busy || wait > 0 || !filesReady||filesBlocked}>{busy ? '正在处理…' : pending ? '以原内容确认提交' : '提交答案'}</button></div>
  </form></section>
}
export function AssignmentView({ client, principal, id, learning }: { client: AssignmentClient; principal: Principal; id: string; learning?: LearningClient }) {
  const result = useResource(signal => client.detail(id, signal), [id])
  return <div className={'assignment-page'+(principal.role==='student'?' student-assignment':'')}><Link to="/app/assignments">返回{roleCopy(principal.role).assignments}</Link><ReadState {...result} retry={result.refresh} />
    {result.data && <><header className="assignment-detail-heading"><h1>{result.data.title}</h1><p className="muted">截止 {localTime(result.data.deadline)}</p></header><div className="assignment-detail-stack"><section className="panel assignment-requirements"><h2>作业要求</h2><div className="assignment-body">{result.data.description}</div></section><div className="assignment-work">
      {principal.role === 'student' && <AnswerForm client={client} assignment={result.data} refresh={result.refresh} />}
      {learning && principal.role === 'teacher' && result.data.teacher_id === principal.user_id && <RubricPanel client={learning} assignment={result.data} />}
      </div></div>
      {learning&&<AssignmentPractice api={learning.workspace.practice} assignment={id} teacher={principal.role==='teacher'}/> }
      {learning&&principal.role==='teacher'?<FeedbackQueuePanel client={learning} teacher assignment={id}/>:<SubmissionHistory client={client} id={id} teacher={principal.role === 'teacher'} />}</>}
  </div>
}
function TaskStatus({ client, submission, principal }: { client: AssignmentClient; submission: Submission; principal: Principal }) {
  const attachments=useResource(signal=>client.files(submission.id,true,signal),[submission.id])
  const manual=submission.answer===attachmentReviewAnswer
  const result = useResource(async signal => {
    const t = await client.task(submission.task_id, signal)
    if (t.submission_id !== submission.id) throw new Error('任务与提交不匹配。')
    return t
  }, [submission.id])
  const [error, setError] = useState<AuthError>(), [busy, setBusy] = useState(false), [notice, setNotice] = useState('')
  const lock = useRef(false), lifetime = useLifetime(), wait = useCooldown(error?.retryAt)
  const own = principal.role === 'student' && principal.user_id === submission.student_id
  async function action(kind: 'retry' | 'cancel', task: Task) {
    if (lock.current || wait) return
    const signal = lifetime.current.signal
    lock.current = true; setBusy(true); setError(undefined); setNotice('')
    try { await client.action(task.task_id, kind, task.version, signal); if (!signal.aborted) setNotice('操作已受理，正在读取最新状态。') }
    catch (e) { if (!signal.aborted) setError(failure(e)) }
    finally { lock.current = false; if (!signal.aborted) { setBusy(false); result.refresh() } }
  }
  const task = result.data
  return <section className="section"><div className="assignment-heading"><h2>处理进度</h2><button disabled={busy || result.busy || wait > 0} onClick={() => { setError(undefined); setNotice(''); result.refresh() }}>刷新状态</button></div>
    <ReadState {...result} retry={result.refresh} />
    {task && <><p className="assignment-status" role="status">{manual&&task.status==='succeeded'?'已收件 · 等待老师批阅':task.status==='succeeded'?'处理完成 · 请查看下方批改反馈':taskLabel(task)}</p><p className="muted">更新于 {localTime(task.updated_at)}</p>
      {manual&&task.status==='succeeded'&&<p>本次附件已转交老师人工批阅，未生成自动评分。老师可根据原文件批阅，评分请查看教师反馈。</p>}
      {!manual&&attachments.data?.some(f=>!f.text.trim())&&<p>未提取到文字的附件：{attachments.data.filter(f=>!f.text.trim()).map(f=>f.name).join('、')}。这不代表视觉模型已读取原件，请以批改依据和原文件核对。</p>}
      {task.status === 'pending' && <p>答案已受理，正在等待处理。</p>}{task.error && <p>{task.error.message}</p>}
      {own && !result.error && !result.busy && <div className="auth-actions">{canCancel(task) && <button disabled={busy || wait > 0} onClick={() => void action('cancel', task)}>取消任务</button>}{canRetry(task) && <button disabled={busy || wait > 0} onClick={() => void action('retry', task)}>重试任务</button>}</div>}</>}
    {notice && <p role="status">{notice}</p>}<ErrorSummary id="task-action-error" error={error} wait={wait} />
  </section>
}
export function SubmissionView({ client, principal, id, learning }: { client: AssignmentClient; principal: Principal; id: string; learning?: LearningClient }) {
  const [panel,setPanel]=useState<'original'|'feedback'>('feedback')
  const result = useResource(signal => client.submission(id, signal), [id])
  const assignmentId = result.data?.assignment_id
  const teacher = principal.role === 'teacher'
  const owner = useResource(signal => learning && teacher && assignmentId ? client.detail(assignmentId, signal) : Promise.resolve(undefined),
    [learning, teacher, assignmentId])
  const reviewReturn = !teacher ? reviewReturnPath(new URLSearchParams(location.search).get('review')) : undefined
  return <div className="assignment-page"><Link to={reviewReturn ?? '/app/assignments'}>{reviewReturn ? '返回我的复习' : '返回'+roleCopy(principal.role).assignments}</Link><h1>{teacher ? '作业批阅' : '作答与反馈'}</h1><ReadState {...result} retry={result.refresh} />
    {result.data && <>{teacher&&learning&&<ReviewNavigation client={learning} assignment={result.data.assignment_id} current={id}/>}<p role="status">答案已受理</p><dl className="submission-meta"><div><dt>提交编号</dt><dd>{result.data.id}</dd></div><div><dt>学生编号</dt><dd>{result.data.student_id}</dd></div><div><dt>提交时间</dt><dd>{localTime(result.data.created_at)}</dd></div></dl>
      <Link to={'/app/assignments/' + result.data.assignment_id}>返回所属作业与提交记录</Link><nav className="review-mobile-tabs" aria-label={teacher ? '批阅面板' : '作答与反馈'}><button aria-pressed={panel==='original'} onClick={()=>setPanel('original')}>原件与答案</button><button aria-pressed={panel==='feedback'} onClick={()=>setPanel('feedback')}>{teacher ? '批改与复核' : '成绩与反馈'}</button></nav><div className="assignment-detail-grid submission-detail-grid" data-active-panel={panel}><section className="panel"><h2>{teacher ? '学生作答' : '我的作答'}</h2><p className="muted">以下包含提交文字与附件识别文字，请以原文件为准。</p><div className="assignment-body submission-answer">{result.data.answer}</div><SubmittedFiles client={client} id={result.data.id}/></section><div className="assignment-work">
      <TaskStatus key={result.data.id} client={client} principal={principal} submission={result.data} />
      {learning && teacher && owner.data?.teacher_id === principal.user_id &&
        <Link to={'/app/assignments/' + result.data.assignment_id}>标注本作业的学科与评分项知识点</Link>}
      {learning && <FeedbackPanel key={id} client={learning} principal={principal} submission={id}
        canReview={teacher ? owner.data?.teacher_id === principal.user_id : undefined} />}</div></div></>}
  </div>
}
