import { Link } from '../components/ui'
import type { Profile } from './workspace'
import { skillDescription, toolDescription } from './SkillDetails'

export function AssistantEquipment({ profile, update }: { profile: Profile; update: (value: Profile) => void }) {
  return <section className="assistant-equipment"><div className="settings-intro"><h2>给助手配备能力</h2>
    <p>勾选需要的技能与工具，保存后用于接下来的对话。</p></div><div className="equipment-columns">
    {(['skills', 'tools'] as const).map(group => <fieldset key={group}>
      <legend>{group === 'skills' ? '配备技能' : '配备 MCP 工具'}</legend>
      {profile[group].length === 0 && <p>还没有可选的{group === 'skills' ? '技能' : '工具'}。</p>}
      {profile[group].map((item, index) => <div className="equipment-entry" key={item.name}><label className="equipment-choice">
        <input type="checkbox" checked={item.enabled} onChange={event => update({
          ...profile, [group]: profile[group].map((row, n) => n === index ? { ...row, enabled: event.target.checked } : row),
        })} />
        <span><strong>{item.name}</strong><small>{group === 'skills' ? skillDescription(item)
          : toolDescription(item)}</small></span>
      </label>{group==='skills'&&item.package&&<div className="equipment-version"><small>使用第 {item.package.equipped_version} 版{item.package.version!==item.package.equipped_version?` · 可升级至第 ${item.package.version} 版`:''}</small>
        {item.package.version!==item.package.equipped_version&&<button type="button" onClick={()=>update({...profile,skills:profile.skills.map((row,n)=>n===index?{...row,package:{...item.package!,equipped_version:item.package!.version}}:row)})}>升级装备版本</button>}</div>}</div>)}
      <Link to={group === 'skills' ? '/app/skills' : '/app/tools'}>{group === 'skills' ? '打开技能库' : '打开工具库'}</Link>
    </fieldset>)}
  </div></section>
}
