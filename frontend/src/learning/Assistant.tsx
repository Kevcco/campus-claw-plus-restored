import { roleCopy } from '../components/role-copy'
import type { ClassroomRole } from '../components/role-copy'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { AuthError } from '../auth/client'
import type { Citation } from '../materials/contracts'
import { bounded, validId } from '../shared/values'
import type { LearningClient } from './client'
import { consumeAssistant, parseSavedTurn } from './stream'
import type { TurnStatus } from './stream'
import { Link } from '../components/ui'
import './learning.css'
import type {SkillSelection} from './workspace'
import { Answer } from './Answer'
import { AnswerEvidence } from './AnswerEvidence'
import { HistoryPanel } from './HistoryPanel'
import { AgentActivity,AgentConsents } from './AgentActivity'
import { notesForTurn } from './memory-receipts'
import { useMemoryReceipts } from './useMemoryReceipts'
import { MaterialPicker } from './MaterialPicker'
import type { CatalogClient } from '../materials/catalog'
import { sameMaterial } from '../materials/personal-materials'
import type { MaterialChoice, MaterialReference } from '../materials/personal-materials'
import { loadHelpDraft, readHelpSource } from './insights'
import type { HelpAssignments, HelpSource } from './insights'

type ReadStream = (id: string, body: { client_message_id: string; content: string; personal?: boolean; sources?: MaterialReference[]; mistake_source?:{submission_id:string;publication_version:number;criterion_id:string} },
  consume: (response: Response, signal: AbortSignal) => Promise<void>, caller?: AbortSignal) => Promise<void>
type Display = { code?:string; skills?:SkillSelection[]|null;local: string; turn?: string; question: string; text: string; citations: Citation[]; status: TurnStatus | 'interrupted' | 'starting' }
const statusText: Record<Display['status'], string> = {
  starting: '正在受理…', generating: '正在生成…', completed: '已完成', interrupted: '连接中断，等待核对保存状态',
  cancelled: '已停止', failed: '本次回答未完成', partial: '已保留部分回答',
}
const message = (e: unknown) => e instanceof AuthError ? e.message : '暂时无法读取，请重试。'
const restored = () => {
  const [conversation, turn] = location.hash.slice(1).split(':')
  return validId(conversation) && (!turn || validId(turn)) ? { conversation, turn } : undefined
}

export function AssistantPage({ client, assignments, catalog, stream, openCitation, role = 'student' }: {
  role?: ClassroomRole; client: LearningClient; assignments:HelpAssignments; catalog: CatalogClient; stream: ReadStream; openCitation: (citation: Citation) => void
}) {
  const [turns, setTurns] = useState<Display[]>([])
  const root = useRef<HTMLDivElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const followBottom = useRef(true)
  const prependScroll = useRef<{ top: number; height: number }>()
  const [question, setQuestion] = useState('')
  const [helpSource,setHelpSource]=useState<HelpSource>()
  const [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [sessions,setSessions] = useState<Array<{id:string;title:string}>>([])
  const [files,setFiles] = useState<string[]>([])
  const [sources, setSources] = useState<MaterialChoice[]>([]), [picking, setPicking] = useState(false)
  const [moreSessions,setMoreSessions] = useState(false), [moreTurns,setMoreTurns] = useState(false)
  const [running, setRunning] = useState(false), [checking, setChecking] = useState(false)
  const [stopping, setStopping] = useState(false)

  const lifetime = useRef(new AbortController()), conversation = useRef<string>()
  const currentTurn = useRef<string>(), operation = useRef(false)
  const memory = useMemoryReceipts(client, conversation.current,
    turns.filter(row => row.turn && !['starting', 'generating'].includes(row.status))
      .map(row => `${row.turn}:${row.status}`).join(','))
  const update = (local: string, mutate: (turn: Display) => Display) =>
    setTurns(rows => rows.map(row => row.local === local ? mutate(row) : row))

  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    void list(controller.signal)
    const previous = restored()
    const source=role==='student'?readHelpSource(new URLSearchParams(location.search)):undefined
    if (source) {
      setChecking(true)
      void loadHelpDraft(client,assignments,source,controller.signal).then(draft=>{
        if(controller.signal.aborted)return
        setHelpSource(source);setQuestion(draft)
        setNotice('已根据原作答和反馈准备草稿，可以修改后发送。')
      }).catch(()=>{if(!controller.signal.aborted)setError('这份反馈暂不可用，请返回错题本重新选择。')})
        .finally(()=>{if(!controller.signal.aborted)setChecking(false)})
    } else if (previous) void open(previous.conversation,controller.signal)
    return () => {controller.abort();operation.current=false}
  }, [client,assignments,role])

  useEffect(() => {
    const panel = transcript.current
    if (!panel) return
    if (prependScroll.current) {
      panel.scrollTop = prependScroll.current.top + panel.scrollHeight - prependScroll.current.height
      prependScroll.current = undefined
    } else if (followBottom.current) panel.scrollTop = panel.scrollHeight
  }, [turns])
  useEffect(() => {
    const shell = root.current?.closest<HTMLElement>('.chat-shell')
    const viewport = window.visualViewport
    const resize = () => { if (shell && viewport) shell.style.height = viewport.height + 'px' }
    resize()
    viewport?.addEventListener('resize', resize)
    return () => { viewport?.removeEventListener('resize', resize); shell?.style.removeProperty('height') }
  }, [])

  async function list(signal: AbortSignal, before?:string) {
    try {
      const rows = await client.workspace.conversations(signal,before)
      if (!signal.aborted) {setSessions(old=>before?[...old,...rows]:rows);setMoreSessions(rows.length===20)}
    } catch(e) { if (!signal.aborted) setError(message(e)) }
  }
  async function open(id:string, signal:AbortSignal, before?:string) {
    if (operation.current) return
    operation.current=true; setChecking(true);setError('')
    try {
      const saved=await client.workspace.history(id,signal,before)
      if (signal.aborted) return
      if (conversation.current !== id) setSources([])
      conversation.current=id
      const rows=saved.turns.reverse().map(r=>({code:r.error_code,local:r.id,turn:r.id,question:r.question || '旧版未保存问题原文',text:r.answer,status:r.status,citations:[],skills:r.skills}))
      if (before && transcript.current) prependScroll.current = { top: transcript.current.scrollTop, height: transcript.current.scrollHeight }
      else followBottom.current = true
      setTurns(old=>before?[...rows,...old]:rows);setMoreTurns(rows.length===20);setFiles(saved.files)
      if(!before){setHelpSource(undefined);setQuestion('');setNotice('');currentTurn.current=rows.at(-1)?.turn; history.replaceState(history.state,'',location.pathname+'#'+id+(currentTurn.current?':'+currentTurn.current:''))}
    } catch(e){if(!signal.aborted)setError(message(e))}
    finally{if(!signal.aborted){operation.current=false;setChecking(false)}}
  }
  function fresh() {
    if(operation.current)return
    conversation.current=undefined;currentTurn.current=undefined
    setHelpSource(undefined)
    setTurns([]);setFiles([]);setSources([]);setQuestion('');setMoreTurns(false);setNotice('');setError('')
    history.replaceState(history.state,'',location.pathname)
  }
  async function attach(file?:File) {
    if(!file || operation.current)return
    const signal=lifetime.current.signal
    operation.current=true;setChecking(true);setError('')
    try {
      const id=await ensureConversation(signal)
      await client.workspace.upload(id,file,signal)
      if(!signal.aborted){setFiles(old=>[...old,file.name]);setNotice('已提取文件文字，可直接提问。');history.replaceState(history.state,'',location.pathname+'#'+id);await list(signal)}
    } catch(e){if(!signal.aborted)setError(e instanceof AuthError && e.status===400?'未能提取可读文字。请检查文件格式，或上传文字清楚、内容较完整的图片。':e instanceof Error?e.message:'文件处理失败。')}
    finally{if(!signal.aborted){operation.current=false;setChecking(false)}}
  }

  async function ensureConversation(signal: AbortSignal) {
    if (!conversation.current) conversation.current = await client.createConversation(signal)
    signal.throwIfAborted()
    return conversation.current
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (operation.current || checking) return
    const content = question.trim()
    if (!bounded(content, 1, 2000) || /[\p{Cc}\uD800-\uDFFF]/u.test(content.replace(/[\n\t]/g,""))) {
      setError('请输入 1–2000 个有效字符。')
      return
    }
    const signal = lifetime.current.signal
    const local = crypto.randomUUID()
    operation.current = true; setRunning(true); setError(''); setNotice('')
    currentTurn.current = undefined
    history.replaceState(history.state, '', location.pathname)
    const row: Display = { local, question: content, text: '', citations: [], status: 'starting' }
    followBottom.current = true
    setTurns(rows => [...rows, row]); setQuestion('')
    try {
      const id = await ensureConversation(signal)
      const references = sources.map(({ kind, id }) => ({ kind, id }))
      const mistake=helpSource?{submission_id:helpSource.submission,publication_version:helpSource.publication,criterion_id:helpSource.criterion}:undefined
      await stream(id, { client_message_id: local, content, personal:true, ...(mistake?{mistake_source:mistake}:{}), ...(references.length ? { sources: references } : {}) }, (response, bounded) => consumeAssistant(response, bounded, id, frame => {
        signal.throwIfAborted()
        if (frame.kind === 'meta') {
          setHelpSource(undefined)
          currentTurn.current = frame.turn
          history.replaceState(history.state, '', location.pathname + '#' + id + ':' + frame.turn)
          update(local, previous => ({ ...previous, turn: frame.turn, citations: frame.citations, status: 'generating' }))
        } else if (frame.kind === 'token') {
          update(local, previous => ({ ...previous, text: previous.text + frame.text }))
        } else {
          update(local, previous => ({ ...previous, code:frame.kind === 'error'?frame.code:undefined, status: frame.kind === 'done' ? 'completed' :
            frame.code === 'CANCELLED' ? 'cancelled' : previous.text ? 'partial' : 'failed' }))
        }
      }), signal)
      await client.workspace.history(id,signal).then(saved=>{if(!signal.aborted){const selected=saved.turns.find(t=>t.id===currentTurn.current);if(selected)update(local,previous=>({...previous,skills:selected.skills}))}}).catch(()=>{})
    } catch (e) {
      if (!signal.aborted) {
        const rejected = !currentTurn.current && e instanceof AuthError && [400, 403, 404].includes(e.status)
        update(local, previous => ({ ...previous, status: rejected ? 'failed' : 'interrupted' }))
        if (!currentTurn.current) setQuestion(content)
        setError(rejected && helpSource ? '问题未发送，请返回错题本核对原反馈，或清空这份草稿。' : rejected && sources.length ? '问题未发送。请重新核对所选资料是否可用，或移除后再发送。' :
          currentTurn.current || rejected ? message(e) : '生成状态尚未确认。请核对问题后决定是否发送新消息。')
      }
    } finally { operation.current = false; if (!signal.aborted) {setRunning(false);void list(signal)} }
  }

  async function readBack(row: Display) {
    const id = conversation.current
    if (running || checking || !id || !row.turn) return
    const signal = lifetime.current.signal
    setChecking(true); setError('')
    try {
      const saved = parseSavedTurn(await client.turn(id, row.turn, signal), id, row.turn)
      if (!signal.aborted) update(row.local, previous => ({ ...previous, text: saved.text, status: saved.status,code:saved.code }))
    } catch (e) { if (!signal.aborted) setError(message(e)) }
    finally { if (!signal.aborted) setChecking(false) }
  }

  async function stop() {
    const id = conversation.current, turn = currentTurn.current
    if (!id || !turn || stopping) return
    const signal = lifetime.current.signal
    setStopping(true); setError('')
    try {
      await client.cancelTurn(id, turn, signal)
      if (!signal.aborted) setNotice('已请求停止，正在确认状态。')
    } catch (e) {
      if (!signal.aborted) setError(e instanceof AuthError && e.status === 409 ? '本次生成已结束，请读取最新状态。' : message(e))
    } finally { if (!signal.aborted) setStopping(false) }
  }

  return <div ref={root} className="learning-section personal-chat">
    <header className="page-heading"><h1>{roleCopy(role).assistant}</h1><Link className="settings-link" to={"/app/assistant/settings"+location.hash}>{roleCopy(role).settings}</Link></header>
    <div className="personal-layout">
      <HistoryPanel><h2>会话历史</h2><button disabled={running || checking} onClick={fresh}>新对话</button>
        {sessions.map(v=><button type="button" aria-current={v.id===conversation.current?'page':undefined} disabled={running || checking} key={v.id} onClick={()=>void open(v.id,lifetime.current.signal)}>{v.title}</button>)}
        {moreSessions && <button disabled={checking || running} onClick={()=>void list(lifetime.current.signal,sessions.at(-1)?.id)}>更早的会话</button>}
      </HistoryPanel>
      <section className="section learning-conversation" aria-label="与助手对话">
        <h2>{sessions.find(v=>v.id===conversation.current)?.title || '新对话'}</h2>
        <div className="chat-scroll" ref={transcript} onScroll={event => {
          const panel = event.currentTarget
          followBottom.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 64
        }}>
        {turns.length===0 && <p className="muted">{role === 'teacher' ? '需要讲解哪部分内容？可以讨论解题方法、出题要求，也可以上传讲义或题目。' : '你想弄懂什么？可以直接提问，也可以先上传讲义或拍下的题目。'}</p>}
        {moreTurns && <button disabled={checking || running} onClick={()=>void open(conversation.current!,lifetime.current.signal,turns[0].turn)}>读取更早的消息</button>}
        {memory.failed && <p role="status">暂时无法核实{roleCopy(role).memory}的保存状态。<button type="button" onClick={memory.retry}>重新核实</button></p>}
        <ol className="learning-turns">{turns.map(row => <li key={row.local}>
          {row.question && <p className="learning-question">{row.question}</p>}
          {row.turn && conversation.current && notesForTurn(memory.notes, conversation.current, row.turn).map(note =>
            <aside className="agent-consent memory-receipt" key={note.source + note.topic} aria-label={roleCopy(role).memory + "保存回执"}>
              <strong>{roleCopy(role).memory}已保存</strong><p>{note.topic}</p>
              <small>这是系统核实的保存状态。你可以在<Link to="/app/assistant/settings">{roleCopy(role).settings}</Link>中纠正或遗忘。</small>
            </aside>)}
          {row.text && <Answer text={row.text}/>}
          <p className="muted" role="status">{row.code==='PERSONAL_MODEL_FAILED'?'个人模型调用失败，请检查模型设置；未切换平台模型。':statusText[row.status]}</p>
          {row.skills!==undefined&&<details className="loaded-skills"><summary>本轮技能</summary>{row.skills===null?<p>此历史消息未保存技能版本。</p>:row.skills.length?<ul>{row.skills.map(s=><li key={s.id}>{s.name} · 第 {s.version} 版</li>)}</ul>:<p>本轮未加载专项技能，按通用方式回答。</p>}</details>}
          {!row.turn && row.citations.length > 0 && <details><summary>资料出处</summary><ul>
            {row.citations.map(citation => <li key={citation.material_id + ':' + citation.chunk_id}>
              <button type="button" onClick={() => openCitation(citation)}>{citation.title}</button>
              <p className="learning-original">{citation.quote}</p>
            </li>)}</ul></details>}
          {row.turn&&conversation.current&&<AnswerEvidence key={conversation.current+':'+row.turn} client={client} conversation={conversation.current} turn={row.turn} status={row.status} teacher={role==='teacher'} openCitation={openCitation} legacyCitations={row.citations} answer={row.text}/>}
          {row.turn&&conversation.current&&<AgentActivity client={client} conversation={conversation.current} turn={row.turn} running={running&&row.turn===currentTurn.current}/>}
          {row.turn && !running && ['interrupted','generating','partial','failed'].includes(row.status) && <button type="button" disabled={checking} onClick={() => void readBack(row)}>读取已保存回答</button>}
        </li>)}</ol>
        {conversation.current&&<AgentConsents client={client} conversation={conversation.current} running={running} prepare={()=>setQuestion(turns.at(-1)?.question??'')}/>}
        </div>
        {notice && <p role="status">{notice}</p>}
        {error && <p className="learning-error" role="alert">{error}</p>}
        <form onSubmit={submit}>
          {helpSource&&<p className="insight-draft">来自我的错题本 · 反馈第 {helpSource.publication} 版
            <button type="button" disabled={running||checking} onClick={()=>{setHelpSource(undefined);setQuestion('');setNotice('');setError('');history.replaceState(history.state,'',location.pathname)}}>清空错题草稿</button></p>}
          {files.length>0 && <p>本会话文件 · {files.join('、')}</p>}
          {sources.length > 0 && <ul className="chosen-materials" aria-label="提问使用的资料">{sources.map(item =>
            <li key={item.kind + item.id}><span>{item.kind === 'personal' ? '我的笔记' : '本班资料'} · {item.name}</span>
              <button type="button" disabled={running || checking} aria-label={'移除 ' + item.name}
                onClick={() => setSources(old => old.filter(other => !sameMaterial(other, item)))}>×</button></li>)}</ul>}
          {sources.length > 0 && <p id="assistant-source-scope" className="muted">选用资料时会单独处理本轮问题。追问请写清前提，或移除所选资料后沿用前文。</p>}
          <label htmlFor="assistant-question" className="visually-hidden">发消息</label>
          <textarea rows={2} id="assistant-question" value={question} disabled={checking}
            aria-describedby={sources.length > 0 ? 'assistant-source-scope' : undefined}
            placeholder={sources.length > 0 ? '输入一个完整问题…' : role === 'teacher' ? '描述教学需求，或接着上一条讨论…' : '输入问题，或接着上一条追问…'}
            maxLength={2000} required onChange={e => setQuestion(e.target.value)} />
          <div className="composer-actions">
            <button type="button" disabled={running || checking} aria-haspopup="dialog" onClick={() => setPicking(true)}>添加已有资料</button>
            <label className="attach-file">附上文件<input type="file" accept=".txt,.pdf,.docx,.png,.jpg,.jpeg" disabled={running||checking||files.length>=6} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void attach(file)}}/></label>
            <small>TXT、PDF、DOCX、PNG、JPG · 每份 4 MB，最多 6 份</small>
            <button className="primary" disabled={running || checking}>{running ? '正在回答…' : '发送问题'}</button>
            {running && <button type="button" disabled={!turns.at(-1)?.turn || stopping} onClick={() => void stop()}>停止生成</button>}
          </div>
        </form>
        {picking && <MaterialPicker catalog={catalog} personal={client.workspace.personalMaterials}
          selected={sources} teacher={role === 'teacher'} cancel={() => setPicking(false)} finish={items => { setSources(items); setPicking(false) }}/>}
      </section>
    </div>

  </div>
}
