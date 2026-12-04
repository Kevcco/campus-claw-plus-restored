import { useRef, useState } from 'react'
import { importSkillPreview, validateSkillImport } from './skill-import'
import type { Preference } from './workspace'

export function SkillImport({ existing, busy, save }: {
  existing: Preference[]; busy: boolean; save: (items: Preference[]) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<Preference[]>([])
  const [chosen,setChosen]=useState<number[]>([])
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const [skipped,setSkipped]=useState<string[]>([])
  async function read(file?: File) {
    if (!file) return
    setReading(true); setError(''); setPending([]);setSkipped([])
    try { const preview=await importSkillPreview(file);setPending(preview.skills);setChosen(preview.skills.map((_,i)=>i));setSkipped(preview.skipped) }
    catch (error) { setError(error instanceof Error ? error.message : '文件读取失败，请检查格式。') }
    finally { setReading(false) }
  }
  function confirm() {
    try { const selected=pending.filter((_,i)=>chosen.includes(i));validateSkillImport(existing, selected); setError(''); save([...existing, ...selected]) }
    catch (error) { setError(error instanceof Error ? error.message : '请检查技能内容。') }
  }
  return <section className="skill-import">
    <p>支持 SKILL.md、Markdown、TXT、JSON 和包含 SKILL.md 的 ZIP，每个文件最多 2 MB。</p>
    <p>可导入技能说明及文本参考资料，确认后再为助手配备。脚本不会执行。</p>
    <input ref={input} type="file" accept=".md,.txt,.json,.zip" disabled={busy || reading}
      aria-label="选择技能文件" onChange={event => { void read(event.target.files?.[0]); event.target.value = '' }} />
    {reading && <p role="status">正在读取技能…</p>}
    {error && <p role="alert">{error}</p>}
    {skipped.length>0&&<div role="status"><strong>以下文件不支持，将不会导入或执行：</strong><ul>{skipped.map(path=><li key={path}>{path}</li>)}</ul></div>}
    {pending.map((item, index) => <article key={index}>
      <label className="import-choice"><input type="checkbox" checked={chosen.includes(index)} onChange={e=>setChosen(v=>e.target.checked?[...v,index]:v.filter(i=>i!==index))}/>导入此技能</label>
      <label>技能名称<input value={item.name} maxLength={60} disabled={busy}
        onChange={event => setPending(items => items.map((row, i) => i === index ? { ...row, name: event.target.value } : row))} /></label>
      <details><summary>预览技能说明（{[...item.value].length} 字）</summary><pre>{item.value}</pre></details>
      {!!item.package?.resources.length&&<details><summary>参考资料（{item.package.resources.length} 份）</summary>{item.package.resources.map(r=><section key={r.path}><strong>{r.path}</strong><pre>{r.text}</pre></section>)}</details>}
    </article>)}
    {pending.length > 0 && <button className="primary" type="button" disabled={busy || reading || !chosen.length} onClick={confirm}>
      {busy ? '正在导入…' : '确认导入 ' + chosen.length + ' 个技能'}
    </button>}
    <details><summary>JSON 格式示例</summary><pre>{JSON.stringify({ name: '苏格拉底式讲解', instructions: '先问我思路，再给提示。' }, null, 2)}</pre></details>
  </section>
}

