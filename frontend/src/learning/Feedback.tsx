import { useEffect, useId, useRef, useState } from 'react'
import { AssignmentLabels } from './AssignmentLabels'
import type { FormEvent } from 'react'
import { AuthError } from '../auth/client'
import type { Principal } from '../auth/client'
import type { Assignment } from '../assignments/contracts'
import type { CorrectionDetail, Criterion, Grade, LearningClient, Publication, Rubric } from './client'
import './learning.css'
import {VisualMode,VisualEvidencePanel,GradingRoutePanel} from './VisualGrading'
import {GradingReliabilityPanel} from './GradingReliability'
import { suggestedReview, matchesSuggestion } from './adoptSuggestion'

const points = (value: number) => (value / 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })
const message = (e: unknown) => e instanceof AuthError ? e.message : '暂时无法完成，请重新读取。'
const valueOf = (text: string) => /^\d+(?:\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : NaN
const key = () => crypto.randomUUID()

function useScope() {
  const lifetime = useRef(new AbortController())
  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    return () => controller.abort()
  }, [])
  return lifetime
}

export function RubricPanel({ client, assignment }: { client: LearningClient; assignment: Assignment }) {
  const [rows, setRows] = useState([{ label: '', points: '100' }])
  const [error, setError] = useState(''), [saved, setSaved] = useState<Rubric>(), [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false), [reading, setReading] = useState(true)
  const [editing, setEditing] = useState(false), [conflict, setConflict] = useState(false)
  const lifetime = useScope()
  const locked = useRef(false)
  async function read(signal: AbortSignal) {
    setReading(true); setLoaded(false); setError('')
    try {
      const value = await client.rubric(assignment.id, signal)
      if (value.assignment_version !== assignment.version) throw new Error('作业已更新，请刷新页面后查看评分标准。')
      if (!signal.aborted) { setSaved(value.rubric_version ? value : undefined); setLoaded(true) }
    } catch (e) {
      if (!signal.aborted) setError(e instanceof AuthError ? message(e) : e instanceof Error ? e.message : '评分标准读取失败，请重试。')
    } finally { if (!signal.aborted) setReading(false) }
  }
  useEffect(() => { const controller = new AbortController(); void read(controller.signal); return () => controller.abort() }, [assignment.id, assignment.version])
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (locked.current || (saved && !editing) || !loaded || reading || conflict) return
    const signal = lifetime.current.signal
    const criteria = rows.map((row, i): Criterion => ({ criterion_id: String(i + 1), description: row.label.trim(), max_score: valueOf(row.points) }))
    const total = criteria.reduce((sum, row) => sum + row.max_score, 0)
    if (criteria.some(row => !row.description || [...row.description].length > 300 || !Number.isSafeInteger(row.max_score)) || !(total > 0 && total <= 100000)) {
      setError('请填写每项评分要求。总分须大于 0 且不超过 1000 分，分值最多两位小数。')
      return
    }
    locked.current = true; setBusy(true); setError('')
    try {
      if (saved) await client.updateRubric(assignment.id, assignment.version, saved.rubric_version, criteria, signal)
      else await client.setRubric(assignment.id, assignment.version, criteria, signal)
      if (!signal.aborted) { setEditing(false); await read(signal) }
    } catch (e) {
      if (!signal.aborted) {
        setConflict(true)
        setError(e instanceof AuthError && e.status===409 ? '评分标准已被其他页面修改。你的修改已保留，请重新读取当前标准并核对后再保存。' : '本次保存结果未确认，你的修改已保留。请重新读取当前标准后再决定是否保存。')
      }
    } finally { locked.current = false; if (!signal.aborted) setBusy(false) }
  }
  function edit(index: number, field: 'label' | 'points', text: string) {
    setRows(current => current.map((row, i) => i === index ? { ...row, [field]: text } : row))
  }
  return <><section className="section learning-section rubric-section">
    <header className="rubric-heading"><h2>评分标准</h2>{loaded && <span className={saved ? 'rubric-state saved' : 'rubric-state'}>{saved ? '已保存' : '未设置'}</span>}</header>
    {reading && <p role="status">正在读取评分标准…</p>}
    {!reading && !loaded && <><p role="alert">{error || '评分标准读取失败。'}</p><button type="button" onClick={()=>void read(lifetime.current.signal)}>重新读取评分标准</button></>}
    {loaded && saved && <div className="saved-rubric">
      <p role="status">评分标准已保存，保存后的新提交将采用以下标准。</p>
      <ol>{saved.criteria.map(row=><li key={row.criterion_id}><span>{row.description}</span><strong>{points(row.max_score)} 分</strong></li>)}</ol>
      <div className="rubric-total"><span>总分</span><strong>{points(saved.criteria.reduce((sum,row)=>sum+row.max_score,0))} 分</strong></div>
      <p className="muted">当前为第 {saved.rubric_version} 版。修改后用于后续提交，已提交的答案和成绩保留原标准。</p>
      {!editing && <button type="button" disabled={busy || reading} onClick={()=>{setRows(saved.criteria.map(row=>({label:row.description,points:String(row.max_score/100)})));setEditing(true);setError('');setConflict(false)}}>修改评分标准</button>}
    </div>}
    {loaded && (!saved || editing) && <details open={editing || undefined}><summary>{editing ? '编辑评分标准' : '设置评分标准'}</summary>
        <p className="muted">保存后用于后续提交的批改；已提交的答案和成绩不受影响。</p>
        <form onSubmit={submit} aria-busy={busy}>
          <fieldset disabled={busy}>
            <legend className="learning-legend">评分项</legend>
            {rows.map((row, i) => <div className="learning-rubric-row" key={i}>
              <label>第 {i + 1} 项评分要求<input value={row.label} maxLength={300} onChange={e => edit(i, 'label', e.target.value)} required /></label>
              <label>满分<input inputMode="decimal" value={row.points} onChange={e => edit(i, 'points', e.target.value)} required /></label>
              <button type="button" disabled={rows.length === 1} aria-label={'移除第 ' + (i + 1) + ' 项'} onClick={() => setRows(current => current.filter((_, n) => n !== i))}>移除</button>
            </div>)}
            <div className="auth-actions">
              <button type="button" disabled={rows.length >= 8} onClick={() => setRows(current => [...current, { label: '', points: '0' }])}>添加评分项</button>
              <button className="primary" disabled={conflict}>{busy ? '正在保存…' : editing ? '保存修改' : '保存评分标准'}</button>
              {editing && <button type="button" onClick={()=>{setEditing(false);setConflict(false);setError('')}}>取消修改</button>}
            </div>
          </fieldset>
        </form>
      </details>}
    {loaded && error && <p className="learning-error" role="alert">{error}</p>}
    {loaded && conflict && <button type="button" onClick={async()=>{await read(lifetime.current.signal);if(!lifetime.current.signal.aborted)setConflict(false)}}>重新读取当前标准</button>}
    {loaded&&saved&&<VisualMode client={client} assignment={assignment.id}/>}
  </section><AssignmentLabels client={client.workspace.assignmentLabels} id={assignment.id} latest={saved?.rubric_version}/></>
}

export function FeedbackPanel({ client, submission, principal, canReview }: {
  client: LearningClient; submission: string; principal: Principal; canReview?: boolean
}) {
  const [grade, setGrade] = useState<Grade>(), [error, setError] = useState(''), [busy, setBusy] = useState(true)
  const [revision, setRevision] = useState(0), [unpublished, setUnpublished] = useState(false)
  const teacher = principal.role === 'teacher'
  useEffect(()=>{if(teacher||!grade?.published)return;const c=new AbortController();void client.workspace.markRead(submission,grade.published.review.version,c.signal).catch(()=>{});return()=>c.abort()},[teacher,submission,grade?.published?.review.version,client])
  useEffect(()=>{
    if(teacher)return
    const controller=new AbortController();let loading=false
    const timer=window.setInterval(()=>{
      if(loading||document.visibilityState!=='visible')return
      loading=true
      void client.grade(submission,controller.signal).then(value=>{
        if(!controller.signal.aborted&&value.published){setGrade(value);setUnpublished(false);setError('')}
      }).catch(()=>{}).finally(()=>{loading=false})
    },10000)
    return()=>{window.clearInterval(timer);controller.abort()}
  },[client,submission,teacher])
  useEffect(() => {
    const controller = new AbortController()
    setBusy(true); setError(''); setUnpublished(false)
    void client.grade(submission, controller.signal).then(result => {
      if (!controller.signal.aborted) setGrade(result)
    }, e => {
      if (controller.signal.aborted) return
      setGrade(undefined)
      if (!teacher && e instanceof AuthError && e.status === 404) setUnpublished(true)
      else setError(message(e))
    }).finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [client, submission, teacher, revision])
  return <section className="section learning-section" aria-busy={busy}>
    <header className="assignment-heading"><h2>{teacher ? '批改与复核' : '成绩与反馈'}</h2>
      <button disabled={busy} onClick={() => setRevision(n => n + 1)}>刷新反馈</button></header>
    {busy && <p role="status">正在读取反馈…</p>}
    {error && <p className="learning-error" role="alert">{error}</p>}
    {unpublished && <p role="status">教师还没有发布本次提交的反馈。</p>}
    {!busy&&grade&&teacher&&<ol className="grading-stages" aria-label="批阅流程"><li>已接收答案</li><li>{grade.suggestion?'已生成模型建议':'暂无可用模型评分'}</li><li>{grade.draft&&grade.draft.version===grade.version?'已保存教师复核':'等待教师确认'}</li><li>{grade.published?.review.version===grade.version?'反馈已发布':grade.published?'已有旧版反馈 · 新修改未发布':'反馈尚未发布'}</li></ol>}
    {!busy && grade && (teacher ?
      <TeacherReview key={submission+':'+revision} client={client} submission={submission} grade={grade} change={setGrade} canReview={canReview} /> :
      grade.published && <StudentFeedback client={client} submission={submission} publication={grade.published} />)}
  </section>
}

function TeacherReview({ client, submission, grade, change, canReview }: {
  client: LearningClient; submission: string; grade: Grade; change: (grade: Grade) => void; canReview?: boolean
}) {
  const [scores, setScores] = useState<Record<string, string>>(() => Object.fromEntries(
    (grade.draft?.items ?? []).map(row => [row.criterion_id, String(row.score / 100)])))
  const [reason, setReason] = useState(grade.draft?.reason ?? ''), [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [dirty, setDirty] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [manualOpen, setManualOpen] = useState(!!grade.draft)
  useEffect(()=>{if(!dirty)return;const block=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''};window.addEventListener('beforeunload',block);return()=>window.removeEventListener('beforeunload',block)},[dirty])
  const lifetime = useScope(), locked = useRef(false)
  const suggested = suggestedReview(grade)
  const adopted = matchesSuggestion(grade.published?.review, suggested) && grade.published?.review.version === grade.version
  const alreadyPublished = !dirty && !!grade.draft && grade.published?.review.version === grade.draft.version
  async function write(operation: 'review' | 'publish' | 'adopt') {
    if (locked.current || uncertain || !grade.version || canReview === false) return
    if (operation === 'adopt' && (!suggested || dirty || adopted)) return
    if (operation === 'publish' && alreadyPublished) return
    const saveFirst = operation === 'adopt' ? !matchesSuggestion(grade.draft, suggested) : operation === 'review' || dirty || !grade.draft
    const items = operation === 'adopt' ? suggested!.items : grade.criteria.map(row => ({ criterion_id: row.criterion_id, score: valueOf(scores[row.criterion_id] ?? '') }))
    const feedback = operation === 'adopt' ? suggested!.reason : reason
    if (saveFirst && (!feedback.trim() || items.some((row, index) => !Number.isSafeInteger(row.score) || row.score < 0 || row.score > grade.criteria[index].max_score))) {
      setError('请填写各项分数和复核理由。每项分数须在 0 和满分之间，最多两位小数。')
      return
    }
    const signal = lifetime.current.signal
    locked.current = true; setBusy(true); setError(''); setNotice('')
    let saving = false
    try {
      let current=grade
      if (saveFirst) {
        saving = true
        const draft = await client.saveReview(submission, grade.version, items, feedback, signal)
        saving = false
        current={...grade,version:draft.version,draft}
        if (!signal.aborted) {
          change(current); setDirty(false); setScores(Object.fromEntries(draft.items.map(row=>[row.criterion_id,String(row.score/100)]))); setReason(draft.reason)
          setNotice('草稿已保存，学生暂时看不到本次修改。')
        }
      }
      if(operation!=='review'&&!signal.aborted){
        const published = await client.publish(submission, current.version!, signal)
        if (!signal.aborted) { change({ ...current, published }); setNotice('成绩与反馈已发布。') }
      }
    } catch (e) {
      if (!signal.aborted) {
        if (saving || e instanceof AuthError && e.status === 409) {
          setUncertain(true); setError(message(e) + ' 请先点击“刷新反馈”确认已保存版本，再继续操作。')
        } else setError(message(e) + ' 当前草稿已保留，可点击“发布给学生”重试。')
      }
    } finally { locked.current = false; if (!signal.aborted) setBusy(false) }
  }
  return <>
    <VisualEvidencePanel client={client} submission={submission} criteria={grade.criteria}/>
    <GradingRoutePanel client={client} submission={submission}/>
    {canReview!==false&&<GradingReliabilityPanel client={client} submission={submission} publication={grade.published?.review.version??0} criteria={grade.criteria}/>}
    {grade.suggestion ? <div className="learning-note"><h3>批改建议 {points(grade.suggestion.total_score)} / {points(grade.suggestion.max_total)} 分</h3>
      <ul>{grade.suggestion.items.map(row => <li key={row.criterion_id}>{grade.criteria.find(criterion => criterion.criterion_id === row.criterion_id)?.description ?? '评分项'}
        <span className="learning-points">{points(row.score)} / {points(row.max_score)} 分</span><p>{row.reason}</p></li>)}</ul></div> : <p className="muted">暂时没有批改建议。可根据原答案和附件人工评分并发布反馈。</p>}
    {canReview !== false && suggested && <div className="learning-note">
      <p>认可以上建议，可直接发布分数和点评，无需重复填写。{suggested.abbreviated && '点评较长，发布时将保留各项节选；完整建议仍在上方。'}</p>
      <button type="button" className="primary" disabled={busy || uncertain || dirty || adopted} onClick={()=>void write('adopt')}>
        {adopted ? '已采用 AI 建议并发布' : busy ? '正在保存并发布…' : '采用 AI 建议并发布'}
      </button>
      {dirty && <p className="muted">有未保存的人工修改，请先保存，或放弃修改后采用 AI 建议。</p>}
    </div>}
    {grade.published && <p className="learning-published">已发布 {points(grade.published.review.total_score)} / {points(grade.published.review.max_total)} 分</p>}
    {grade.draft&&grade.draft.version!==grade.published?.review.version&&<p className="learning-published" role="status">本次修改尚未发布，学生暂时看不到这一版。确认后点击“发布给学生”。</p>}
    {grade.criteria.length === 0 ? <p>请先在所属作业设置评分标准。</p> : canReview === false ?
      grade.draft && <p>任课教师已保存 {points(grade.draft.total_score)} / {points(grade.draft.max_total)} 分。</p> :
      <details className="manual-review" open={manualOpen||dirty||!suggested} onToggle={e=>setManualOpen(e.currentTarget.open)}><summary>调整分数与反馈（可选）</summary><form data-review-dirty={dirty} onSubmit={e => { e.preventDefault(); void write('publish') }}>
        <fieldset disabled={busy || uncertain}>
          <legend>手动调整分数与反馈（可选）</legend>
          {grade.criteria.map(row => <div className="learning-rubric-row learning-review-row" key={row.criterion_id}>
            <label>{row.description}<input inputMode="decimal" value={scores[row.criterion_id] ?? ''} required
              aria-label={row.description + '的人工分数'}
              onChange={e => { setDirty(true); setScores({ ...scores, [row.criterion_id]: e.target.value }) }} /></label>
            <span className="muted">满分 {points(row.max_score)}</span>
          </div>)}
          <label>复核理由<textarea required value={reason} maxLength={2000} onChange={e => { setReason(e.target.value); setDirty(true) }} /></label>
          <p className="muted">保存草稿仅供教师继续编辑；发布给学生会先保存当前修改，再公开成绩与反馈。</p>
          <div className="auth-actions">
            {suggested && <button type="button" disabled={dirty} onClick={() => {
              setScores(Object.fromEntries(suggested.items.map(row => [row.criterion_id, String(row.score / 100)]))); setReason(suggested.reason); setDirty(true)
            }}>填入 AI 分数和点评再调整</button>}
            {dirty && <button type="button" onClick={()=>{
              setScores(Object.fromEntries((grade.draft?.items??[]).map(row=>[row.criterion_id,String(row.score/100)])));setReason(grade.draft?.reason??'');setDirty(false);setError('')
            }}>放弃未保存的修改</button>}
            <button type="button" disabled={!dirty && !!grade.draft} onClick={()=>void write('review')}>保存草稿</button>
            <button type="submit" className="primary" disabled={alreadyPublished}>{alreadyPublished ? '已发布给学生' : '发布给学生'}</button>
          </div>
        </fieldset>
      </form></details>}
    {notice && <p role="status">{notice}</p>}
    {error && <p className="learning-error" role="alert">{error}</p>}
  </>
}

function StudentFeedback({ client, submission, publication }: { client: LearningClient; submission: string; publication: Publication }) {
  const review = publication.review
  return <>
    <p className="learning-published">已发布 <strong>{points(review.total_score)}</strong> / {points(review.max_total)} 分</p>
    <p className="learning-original">{review.reason}</p>
    <ul className="learning-items">{review.items.map(row => <li key={row.criterion_id}>
      <div className="assignment-heading"><strong>{row.description}</strong><span>{points(row.score)} / {points(row.max_score)} 分</span></div>
      {row.score < row.max_score && <details><summary>查看并订正</summary>
        <CorrectionForm key={review.version + ':' + row.criterion_id} client={client} submission={submission}
          publication={review.version} criterion={row.criterion_id} />
      </details>}
    </li>)}</ul>
  </>
}

export function CorrectionForm({ client, submission, publication, criterion }: { client: LearningClient; submission: string; publication: number; criterion: string }) {
  const [detail, setDetail] = useState<CorrectionDetail>(), [text, setText] = useState('')
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<{ key: string; expected: number; body: string }>()
  const [confirmedUnwritten, setConfirmedUnwritten] = useState(false)
  const [explanation, setExplanation] = useState(''), [explainError, setExplainError] = useState(''), [explaining, setExplaining] = useState(false)
  const lifetime = useScope(), locked = useRef(false), explanationLock = useRef(false), inputId = useId()
  useEffect(() => {
    const controller = new AbortController()
    void client.correction(submission, publication, criterion, controller.signal).then(result => {
      if (!controller.signal.aborted) { setDetail(result); setText(result.correction?.body ?? '') }
    }, e => { if (!controller.signal.aborted) setError(message(e)) })
    return () => controller.abort()
  }, [client, submission, publication, criterion])
  async function readBack() {
    if (locked.current) return
    const signal = lifetime.current.signal
    locked.current = true; setBusy(true); setError('')
    try {
      const result = await client.correction(submission, publication, criterion, signal)
      if (signal.aborted) return
      setDetail(result)
      if (pending) {
        const current = result.correction
        if (current?.version === pending.expected + 1 && current.body === pending.body) {
          setPending(undefined); setNotice('已确认本次订正保存成功。')
        } else if ((current?.version ?? 0) === pending.expected) {
          setConfirmedUnwritten(true); setNotice('本次订正尚未保存，可以点击“重试保存订正”。')
        } else {
          setPending(undefined); setNotice('已保存版本有变化。你的输入仍在编辑框中，可核对后重新保存。')
        }
      } else setNotice(result.correction ? '已重新读取保存的订正，编辑框中的文字保持不变。' : '还没有已保存的订正，编辑框中的文字保持不变。')
    } catch (e) { if (!signal.aborted) setError(message(e)) }
    finally { locked.current = false; if (!signal.aborted) setBusy(false) }
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!detail || locked.current || pending && !confirmedUnwritten) return
    if (!text.trim() || [...text].length > 4000) { setError('请输入 1–4000 个字符的订正文。'); return }
    const operation = pending ?? { key: key(), expected: detail.correction?.version ?? 0, body: text }
    const signal = lifetime.current.signal
    locked.current = true; setBusy(true); setNotice(''); setError(''); setConfirmedUnwritten(false)
    try {
      const result = await client.saveCorrection(submission, publication, criterion, operation.expected, operation.body, operation.key, signal)
      if (!signal.aborted) {
        setDetail({ ...detail, correction: result }); setPending(undefined); setNotice('订正已保存。')
      }
    } catch (e) {
      if (!signal.aborted) {
        if (e instanceof AuthError && [0, 401, 409, 503, 504].includes(e.status)) setPending(operation)
        setError(message(e))
      }
    } finally { locked.current = false; if (!signal.aborted) setBusy(false) }
  }
  async function explain() {
    if (!detail || explanationLock.current || locked.current) return
    const signal = lifetime.current.signal
    explanationLock.current = true; setExplaining(true); setExplainError('')
    try {
      const reply = await client.explain(submission, publication, criterion, key(), signal)
      if (!signal.aborted) setExplanation(reply.text)
    } catch (e) { if (!signal.aborted) setExplainError(message(e)) }
    finally { explanationLock.current = false; if (!signal.aborted) setExplaining(false) }
  }
  return <div className="learning-correction" aria-busy={busy}>
    {detail ? <>
      <p><strong>原作答</strong></p><p className="learning-original">{detail.original_answer}</p>
      <button type="button" disabled={busy || explaining} onClick={() => void explain()}>{explaining ? '正在准备讲解…' : '讲解这道错题'}</button>
      {explanation && <p className="learning-original" role="status">{explanation}</p>}
      {explainError && <p className="learning-error" role="alert">{explainError}</p>}
      {detail.correction && <p className="learning-original"><strong>已保存的订正</strong><br />{detail.correction.body}</p>}
      <form onSubmit={save}><label htmlFor={inputId}>订正文</label>
        <textarea id={inputId} value={text} maxLength={4000} required readOnly={!!pending} onChange={e => setText(e.target.value)} />
        <div className="auth-actions"><button className="primary" disabled={busy || explaining || !!pending && !confirmedUnwritten}>{pending ? '重试保存订正' : '保存订正'}</button>
          <button type="button" disabled={busy} onClick={() => void readBack()}>重新读取已保存内容</button></div>
        <p className="muted">不确定是否保存成功时，可重新读取确认；不会覆盖编辑框中的文字。</p>
      </form>
    </> : !error ? <p role="status">正在读取订正…</p> : <button disabled={busy} onClick={() => void readBack()}>重试读取订正</button>}
    {notice && <p role="status">{notice}</p>}
    {error && <p className="learning-error" role="alert">{error}</p>}
  </div>
}
