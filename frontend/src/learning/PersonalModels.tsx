import { useEffect, useRef, useState } from 'react'
import { AuthError } from '../auth/client'
import type { LearningClient } from './client'
import './personal-models.css'

import type { ModelPurpose, PersonalModel } from './personal-model-contracts'

const labels: Record<ModelPurpose, string> = { chat: '对话模型', vision: '视觉模型', embedding: '向量模型' }
const descriptions: Record<ModelPurpose, string> = { chat: '助手对话、技能与讲解；教师配置也用于文字批改。', vision: '图片识别与看图讲解；作业批改使用布置作业教师的配置。', embedding: '用于资料语义检索，须与当前课堂索引匹配。' }
const states: Record<string, string> = { untested: '尚未测试', ready: '测试通过', auth_failed: '密钥认证失败', unsupported: '地址、模型或能力不兼容', unavailable: '无法连接服务', unknown: '调用结果或费用未确认，请先查看供应商记录', deleted: '未配置' }
const presets: Record<ModelPurpose, { endpoint: string; model: string }> = {
  chat: { endpoint: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  vision: { endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen3-vl-plus' },
  embedding: { endpoint: 'https://openrouter.ai/api/v1', model: 'qwen/qwen3-embedding-8b' },
}

function ModelEditor({ initial, client, signal, changed }: { initial: PersonalModel; client: LearningClient; signal: AbortSignal; changed: (m: PersonalModel) => void }) {
  const [editing, setEditing] = useState(false)
  const [endpoint, setEndpoint] = useState(initial.endpoint)
  const [model, setModel] = useState(initial.model)
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const inFlight = useRef(false)
  const changedTarget = endpoint.trim().replace(/\/+$/, '') !== initial.endpoint || model.trim() !== initial.model
  useEffect(() => () => { inFlight.current = false }, [])
  async function act(action: 'save' | 'test' | 'enable' | 'disable' | 'delete') {
    if (inFlight.current || signal.aborted) return
    if (action === 'save' && (!endpoint.trim() || !model.trim() || ((!initial.has_key || changedTarget) && !secret))) { setMessage('请填写服务地址、模型名称和 API Key。更换地址或模型需要重新输入 Key。'); return }
    inFlight.current = true; setBusy(action); setMessage('')
    // The input key exists only in this component and this one request.
    const key = secret
    setSecret('')
    try {
      const next = action === 'save'
        ? await client.workspace.saveModel({ purpose: initial.purpose, version: initial.version, endpoint: endpoint.trim().replace(/\/+$/, ''), model: model.trim(), ...(key ? { api_key: key } : {}) }, signal)
        : await client.workspace.modelAction(initial, action, signal)
      if (signal.aborted) return
      changed(next); setEndpoint(next.endpoint); setModel(next.model); setEditing(false)
      setMessage(action === 'test' ? (states[next.test_state] || '测试未完成') : action === 'save' ? '已保存。测试通过后可启用。' : action === 'enable' ? '已启用，后续新操作使用此配置。' : action === 'disable' ? '个人配置已停用。若平台未提供该模型服务，请配置并启用个人模型后再使用。' : '个人配置已删除。')
    } catch (error) {
      if (!signal.aborted) setMessage(error instanceof AuthError && error.status === 409 ? '配置已变更、测试未通过或与当前索引不兼容。请重新读取设置。' : '操作未确认。请重新读取设置核对结果；个人调用不会自动切换平台密钥。')
    } finally { inFlight.current = false; if (!signal.aborted) setBusy('') }
  }
  return <section className="personal-model-row" aria-labelledby={'model-' + initial.purpose}>
    <header><div><h3 id={'model-' + initial.purpose}>{labels[initial.purpose]}</h3><p>{descriptions[initial.purpose]}</p></div><span className={'model-source' + (initial.enabled ? ' active' : '')}>{initial.enabled ? '使用个人配置' : initial.has_key ? '个人配置未启用' : '尚未配置个人模型'}</span></header>
    <div className="model-summary"><span>{initial.has_key ? initial.model : '填写服务地址、模型名称和密钥后，测试并启用。'}</span><span>{initial.has_key ? 'API Key：••••••••' : 'API Key：未设置'}</span>{initial.version > 0 && <small>{states[initial.test_state] || '状态未知'}</small>}</div>
    {initial.endpoint && <p className="model-endpoint">{initial.endpoint}</p>}
    {initial.purpose === 'embedding' && initial.has_key && !initial.compatible && <p className="model-note">当前配置尚不匹配课堂索引，不能启用。可使用“当前索引预设”，或继续使用关键词检索。</p>}
    {editing && <form onSubmit={e => { e.preventDefault(); void act('save') }} autoComplete="off"><fieldset disabled={!!busy}>
      <div className="model-fields"><label>服务地址<input type="url" required maxLength={2048} value={endpoint} placeholder="https://api.example.com/v1" onChange={e => { setEndpoint(e.target.value); setSecret('') }} /></label>
        <label>模型名称<input required maxLength={200} value={model} placeholder="供应商提供的模型名称" onChange={e => { setModel(e.target.value); setSecret('') }} /></label>
        <label>API Key<input type="password" autoComplete="new-password" spellCheck={false} maxLength={4096} value={secret} required={!initial.has_key || changedTarget} placeholder={initial.has_key && !changedTarget ? '留空保留已保存密钥' : '输入个人 API Key'} onChange={e => setSecret(e.target.value)} /></label></div>
      <div className="model-actions"><button type="submit" className="primary">{busy === 'save' ? '保存中…' : '保存配置'}</button><button type="button" onClick={() => { setEndpoint(presets[initial.purpose].endpoint); setModel(presets[initial.purpose].model); setSecret('') }}>{initial.purpose === 'embedding' ? '使用当前索引预设' : '使用常用预设'}</button><button type="button" onClick={() => { setSecret(''); setEndpoint(initial.endpoint); setModel(initial.model); setEditing(false) }}>取消</button></div>
    </fieldset></form>}
    {!editing && <div className="model-actions"><button type="button" disabled={!!busy} onClick={() => setEditing(true)}>{initial.has_key ? '修改配置' : '添加配置'}</button>
      {initial.has_key && <><button type="button" disabled={!!busy} onClick={() => void act('test')}>{busy === 'test' ? '测试中…' : '测试连接'}</button><button type="button" disabled={!!busy || (!initial.enabled && (initial.test_state !== 'ready' || !initial.compatible))} onClick={() => void act(initial.enabled ? 'disable' : 'enable')}>{initial.enabled ? '停用' : '启用个人配置'}</button><button type="button" disabled={!!busy} onClick={() => void act('delete')}>删除</button></>}
    </div>}
    {message && <p role="status" className="model-note">{message}</p>}
  </section>
}

export function PersonalModels({ client }: { client: LearningClient }) {
  const [models, setModels] = useState<PersonalModel[]>()
  const [message, setMessage] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [controller, setController] = useState<AbortController>()
  useEffect(() => {
    const life = new AbortController(); setController(life); setModels(undefined); setMessage('')
    void client.workspace.models(life.signal).then(value => { if (!life.signal.aborted) setModels(value) }).catch(() => { if (!life.signal.aborted) setMessage('模型设置读取失败，请重新加载。') })
    return () => life.abort()
  }, [client, refresh])
  return <div className="personal-models"><div className="models-intro"><div><h2>个人模型</h2><p>密钥仅供本人使用，加密保存。测试与实际调用由你的供应商账户计费。</p></div><button type="button" onClick={() => setRefresh(x => x + 1)}>重新读取</button></div>
    <p className="model-note">未启用个人配置时，只有平台已提供的模型服务可用。若平台未提供对应服务，请在下方配置并启用个人模型。</p>
    <details className="model-help"><summary>支持的服务与使用规则</summary><p>支持兼容 OpenAI 接口的公网 HTTPS 服务。填写服务基础地址，例如以 /v1 结尾的地址。保存不会调用模型；测试连接可能产生费用，且不会自动重试。</p><p>启用个人配置后，调用失败会明确报错，不会改用平台密钥。更换地址或模型必须重新输入密钥。修改或停用配置仅影响后续新操作；已创建的批改任务仍使用创建时的配置。</p><p>资料检索须使用与现有索引匹配的模型。当前为 OpenRouter 的 qwen/qwen3-embedding-8b、4096 维及原供应商参数，可选择“使用当前索引预设”。其他模型可以测试，但不能用于这个索引。</p></details>
    {message && <p role="alert">{message}</p>}{!models && !message && <p role="status">正在读取模型设置…</p>}
    {models && controller && models.map(m => <ModelEditor key={m.purpose + ':' + refresh} initial={m} client={client} signal={controller.signal} changed={next => setModels(old => old?.map(v => v.purpose === next.purpose ? next : v))} />)}
  </div>
}
