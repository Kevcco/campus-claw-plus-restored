import { PersonalModels } from './PersonalModels'
import { roleCopy } from '../components/role-copy'
import type { ClassroomRole } from '../components/role-copy'
import { Icon } from '../components/Icon'
import { useEffect, useRef, useState } from 'react'
import { SkillImport } from './SkillImport'
import { AssistantEquipment } from './AssistantEquipment'
import { Link } from '../components/ui'
import { ConnectService, LearnedTopics } from './ClassroomServices'
import { ExternalConnections } from './ExternalConnections'
import { AuthError } from '../auth/client'
import type { LearningClient } from './client'
import type { Preference, Profile } from './workspace'
import { SkillDetailsEditor, SkillTrialPanel, skillDescription, skillExample, toolDescription, toolExample } from './SkillDetails'
import './p0-workspace.css'

type Editor = { index: number; item: Preference }

export function PersonalSettings({ client, section, role = 'student' }: { role?: ClassroomRole; client: LearningClient; section: 'skills' | 'tools' | 'profile' }) {
  const [value, setValue] = useState<Profile>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [editor, setEditor] = useState<Editor>()
  const [connect, setConnect] = useState(false)
  const [importing, setImporting] = useState(false)
  const [trial,setTrial]=useState<Preference>(),[query,setQuery]=useState('')
  const [selectedTool,setSelectedTool]=useState(0)
  const [toolStates,setToolStates]=useState<Record<string,string>>({})
  const [panel, setPanel] = useState<'preferences' | 'equipment' | 'memory' | 'models'>('preferences')
  const life = useRef(new AbortController())
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const copy = roleCopy(role)
  const teacher = role === 'teacher'
  const title = { skills: copy.skills, tools: copy.tools, profile: copy.settings }[section]

  async function load(signal: AbortSignal) {
    try {
      const next = await client.workspace.profile(signal)
      if (!signal.aborted) setValue(next)
    } catch {
      if (!signal.aborted) setMessage('读取设置失败，请重新加载。')
    }
  }
  useEffect(() => {
    const controller = new AbortController()
    life.current = controller
    void load(controller.signal)
    return () => controller.abort()
  }, [client])
  useEffect(() => {
    if (editor || connect || importing || trial) {
      trigger.current = document.activeElement as HTMLElement
      dialog.current?.showModal()
      dialog.current?.querySelector<HTMLElement>('input:not([type="checkbox"]),textarea')?.focus()
    } else {
      dialog.current?.close()
      trigger.current?.focus()
    }
  }, [!!editor, connect, importing,!!trial])

  async function save(next: Profile) {
    if (busy) return
    if (next.skills.filter(item => item.enabled).reduce((sum, item) => sum + [...item.value].length, 0) > 12000) {
      setMessage('当前助手配备的技能说明合计超过 12000 字，请减少勾选或精简说明。')
      return
    }
    setBusy(true)
    setMessage('')
    const signal = life.current.signal
    try {
      const saved = await client.workspace.save(next, signal)
      if (!signal.aborted) {
        setValue(saved)
        setEditor(undefined)
        setConnect(false)
        setImporting(false)
        setMessage(section === 'skills' ? '技能已保存。修改后的新版可在助手设置中确认升级；当前已配备的版本保持。' : '已保存，下次发送消息时生效。')
      }
    } catch (error) {
      if (!signal.aborted) setMessage(error instanceof AuthError && error.status === 409
        ? '另一处已修改设置，请重新加载再编辑。'
        : '保存失败，请核对内容及名称是否重复。')
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }
  function saveItems(items: Preference[]) {
    if (value && section !== 'profile') void save({ ...value, [section]: items })
  }
  function closeEditor() {
    if (!busy) { setEditor(undefined); setConnect(false); setImporting(false);setTrial(undefined) }
  }
  const entries = value && section !== 'profile' ? value[section] : []
  const full = entries.length >= 16
  async function testTool(item:Preference){
    if(item.value==='check-arithmetic-step'){setToolStates(s=>({...s,[item.name]:'课堂内置算式核对；例：2 + 3 = 5。可在助手对话中使用。'}));return}
    setToolStates(s=>({...s,[item.name]:'正在检查连接…'}))
    try{const tools=await client.workspace.discover(item.value.split('#')[0]);if(!life.current.signal.aborted)setToolStates(s=>({...s,[item.name]:tools.some(t=>t.name===item.value.split('#')[1])?'连接正常，已找到该工具。':'服务可连接，但此工具已不在目录中。'}))}
    catch{if(!life.current.signal.aborted)setToolStates(s=>({...s,[item.name]:'服务暂不可用，请检查课堂服务地址或稍后重试。'}))}
  }

  return <section className={'personal-settings settings-' + section}>
    <header className="page-heading"><div><h1>{title}</h1><details className="page-help"><summary aria-label="页面说明" title="页面说明"><Icon name="info"/></summary><p className="page-description">
      {section === 'skills' ? (teacher ? '配置出题和讲解方法，供教学助手使用。' : '设定讲解方法，让学习助手按你的习惯帮助你学习。')
        : section === 'tools' ? '管理工具与 MCP 服务连接，助手会根据问题选择调用。'
        : (teacher ? '调整教学助手的回答方式，管理你的教学背景与个人助手记忆。' : '调整学习助手的讲解方式，管理你的学习进度与记忆。')}
    </p></details></div><div className="page-actions"><button className="icon-button" title="重新加载设置" aria-label="重新加载设置" disabled={busy} onClick={() => void load(life.current.signal)}><Icon name="refresh"/></button>
      {section === 'profile' ? <><Link className="settings-link" to={'/app/assistant' + location.hash}>返回对话</Link>
        <button hidden={panel === 'models' || panel === 'memory'} className="primary" type="submit" form="assistant-settings-form" disabled={busy || !value}>{busy ? '保存中…' : '保存设置'}</button></>
        : <><button disabled={busy || !value || full} onClick={() => {
          if (section === 'tools') setConnect(true)
          else setEditor({ index: -1, item: { name: '', value: '', enabled: false } })
        }}>{section === 'tools' ? '接入服务' : '添加技能'}</button>
        {section === 'skills' && <button disabled={busy || !value || full} onClick={() => setImporting(true)}>导入技能</button>}
        {section === 'tools' && <button disabled={busy || !value || full} onClick={() =>
          setEditor({ index: -1, item: { name: '算式核对', value: 'check-arithmetic-step', enabled: false } })}>添加课堂工具</button>}</>}
    </div></header>
    {message && <p role="status" className="settings-feedback">{message}</p>}
    {!value && !message && <p role="status">正在读取设置…</p>}
    {value && section === 'profile' && <div className="assistant-settings-workspace">
      <nav className="settings-sections" aria-label="助手设置分区">
        {(['preferences', 'equipment', 'memory', 'models'] as const).map((key, index) =>
          <button type="button" key={key} aria-pressed={panel === key} onClick={() => setPanel(key)}>
            {[teacher ? '教学偏好' : '学习偏好', '技能与工具', copy.memory, '个人模型'][index]}
            {key === 'equipment' && <span>{value.skills.filter(item => item.enabled).length + value.tools.filter(item => item.enabled).length}</span>}
          </button>)}
      </nav>
      <form id="assistant-settings-form" className="profile-form" onSubmit={event => { event.preventDefault(); void save(value) }}>
        <fieldset disabled={busy} className="settings-fields">
          <section hidden={panel !== 'preferences'} className="preference-panel">
            <div className="settings-intro"><h2>{teacher ? '让助手配合你的教学方式' : '让助手按你的习惯讲解'}</h2><p>{teacher ? '填写教学背景和回答偏好，之后的对话会沿用这些设置。' : '告诉它你希望怎样学习，之后的对话会沿用这些偏好。'}</p></div>
            <label>图片与 PDF 的讲解方式<select value={value.visual_mode || 'ocr'} onChange={event=>setValue({...value,visual_mode:event.target.value as 'ocr'|'vision'})}>
              <option value="ocr">根据识别文字讲解</option><option value="vision">查看原图讲解 · 视觉模型</option>
            </select><small>看原图适合公式、图表和手写题。使用新上传的附件；旧附件仅有文字时请重新上传。单轮最多 12 页，看不清时会提示核对。</small></label>
            <label className="prompt-field">系统提示词<textarea rows={5} maxLength={1000} value={value.prompt}
              onChange={event => setValue({ ...value, prompt: event.target.value })} />
              <small>{teacher ? '例如：先列教学目标，再给课堂活动和分层练习建议。' : '例如：先给提示，再讲步骤；多用生活中的例子。'}</small></label>
            <div className="preference-details">
              <label>{teacher ? '任教年级' : '我的年级'}<input maxLength={320} value={value.grade} placeholder="例如：高一"
                onChange={event => setValue({ ...value, grade: event.target.value })} /></label>
              <label>{teacher ? '教学进度' : '学习进度'}<input maxLength={320} value={value.progress} placeholder={teacher ? '例如：刚讲完函数的定义域' : '例如：正在学函数的定义域'}
                onChange={event => setValue({ ...value, progress: event.target.value })} /></label>
              <label className="topics-field">{teacher ? '教学重点知识点' : '想多练习的知识点'}<textarea rows={2} maxLength={320} value={value.topics}
                placeholder="例如：速度与时间图像、议论文中的论据" onChange={event => setValue({ ...value, topics: event.target.value })} /></label>
            </div>
          </section>
          <div hidden={panel !== 'equipment'}><AssistantEquipment profile={value} update={setValue} /></div>
        </fieldset>
      </form>
      {panel === 'models' && <PersonalModels client={client} />}
      {panel === 'memory' && <LearnedTopics client={client} role={role} />}
      {panel === 'equipment' && <ExternalConnections client={client} />}
    </div>}
    {value&&section!=='profile'&&<div className="capability-toolbar"><label>查找{section==='skills'?'技能':'工具'}<input type="search" value={query} placeholder="按名称或用途查找" onChange={e=>setQuery(e.target.value)}/></label><p>{entries.length} 项能力 · {entries.filter(i=>i.enabled).length} 项已配备 <Link to="/app/assistant/settings">管理当前助手装备</Link></p></div>}
    {value && section !== 'profile' && <div className="capability-workspace"><div className="capability-grid">
      {entries.map((item, index) => ({item,index})).filter(({item})=>(item.name+skillDescription(item)).includes(query)).map(({item,index}) => <article className="capability-card" key={item.package?.id??index}>
        <header><span className="capability-icon" aria-hidden="true"><Icon name={section === 'skills' ? 'skill' : 'plug'}/></span>
          <h2>{item.name}</h2><span className={'capability-state' + (item.enabled ? ' enabled' : '')}>{item.enabled ? '已配备' : '未配备'}</span></header>
        <p className="capability-description">{section === 'skills' ? skillDescription(item)
          : toolDescription(item)}</p>
        {section==='skills'&&<><p className="capability-example"><span>试试这样问</span>{skillExample(item)}</p><small>工具需求：{item.package?.required_tools?.join('、')||'无需额外工具'}</small><small className="capability-version">第 {item.package?.version??1} 版{item.enabled?` · 助手使用第 ${item.package?.equipped_version??1} 版`:''}{item.package?.resources.length?` · ${item.package.resources.length} 份参考资料`:''}</small></>}
        {section==='tools'&&<button className="tool-detail-button" type="button" onClick={()=>setSelectedTool(index)} aria-pressed={selectedTool===index}><Icon name="info"/>查看用途</button>}
        {section === 'tools' && item.value.includes('#') && <details><summary>连接信息</summary><small className="service-address">{item.value.split('#')[0]}</small></details>}
        {toolStates[item.name]&&<p role="status">{toolStates[item.name]}</p>}
        <footer><button disabled={busy} onClick={() => setEditor({ index, item: { ...item } })}>编辑</button>
          {section==='skills'?<button disabled={busy||!item.package?.id} onClick={()=>setTrial(item)}>试用技能</button>:<button disabled={busy} onClick={()=>void testTool(item)}>检查工具</button>}
          <button disabled={busy} className="remove-capability" onClick={() => saveItems(entries.filter((_, n) => n !== index))}>移除</button></footer>
      </article>)}
      {entries.length === 0 && <p className="empty-capabilities">{section === 'skills' ? '还没有技能，添加一个你喜欢的讲解方法。' : '还没有工具，可以接入服务或添加课堂工具。'}</p>}
    </div>{section==='tools'&&entries.length>0&&<aside className="tool-inspector" aria-label="工具用途"><div className="capability-icon"><Icon name="plug"/></div><h2>{(entries[selectedTool]??entries[0]).name}</h2><p>{toolDescription(entries[selectedTool]??entries[0])}</p><div className="tool-example"><small>试试这样问</small><p>{toolExample(entries[selectedTool]??entries[0])}</p></div><p className="muted">{(entries[selectedTool]??entries[0]).enabled?'已配备给当前助手':'尚未配备；可在助手设置中选择。'}</p><Link to="/app/assistant/settings">管理当前助手装备</Link></aside>}</div>}
    {section==='tools'&&<ExternalConnections client={client}/>}

    <dialog ref={dialog} className="capability-dialog" aria-labelledby="capability-editor-title"
      onCancel={event => { event.preventDefault(); closeEditor() }}>
      <header><h2 id="capability-editor-title">{trial?'试用技能':importing ? '导入技能' : connect ? '接入 MCP 服务' : editor?.index === -1 ? '添加技能或工具' : '编辑' + (section === 'skills' ? '技能' : '工具')}</h2>
        <button type="button" disabled={busy} onClick={closeEditor}>关闭</button></header>
      {message && <p role="status">{message}</p>}
      {trial&&<SkillTrialPanel key={trial.package?.id} client={client} item={trial}/>}
      {importing && <SkillImport existing={entries} busy={busy} save={saveItems}/> }
      {connect && <fieldset disabled={busy}><ConnectService client={client} entries={entries} add={tool => saveItems([...entries, tool])} /></fieldset>}
      {editor && <form onSubmit={event => {
        event.preventDefault()
        saveItems(editor.index < 0 ? [...entries, editor.item] : entries.map((item, n) => n === editor.index ? editor.item : item))
      }}><fieldset disabled={busy}>
        <label>名称<input autoFocus required maxLength={60} value={editor.item.name}
          onChange={event => setEditor({ ...editor, item: { ...editor.item, name: event.target.value } })} /></label>
        {section === 'skills' ? <SkillDetailsEditor item={editor.item} change={item=>setEditor({...editor,item})}/>
          : <p className="connected-ref">已连接 {editor.item.value}</p>}
        <label className="enable-capability"><input type="checkbox" checked={editor.item.enabled}
          onChange={event => setEditor({ ...editor, item: { ...editor.item, enabled: event.target.checked } })} /> 在我的助手中启用</label>
        <button className="primary" type="submit">{busy ? '保存中…' : '保存更改'}</button>
      </fieldset></form>}
    </dialog>
  </section>
}
