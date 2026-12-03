export const experienceAccounts = [
  { alias: 'teacher', label: '教师' },
  { alias: 'student', label: '一班学生' },
  { alias: 'student-b', label: '二班学生' },
] as const

export type ExperienceAlias = typeof experienceAccounts[number]['alias']
export const demoAccounts = [
  {alias: 'student', label: '一班学生'}, {alias: 'student-b', label: '二班学生'},
  {alias: 'teacher', label: '一班教师'}, {alias: 'teacher-b', label: '二班教师'},
] as const

export function DemoAccounts({disabled,onSelect}:{disabled:boolean;onSelect:(alias:string)=>void}) {
  return <section aria-labelledby="demo-title" className="experience-accounts">
    <h2 id="demo-title">体验账号</h2><p>选择班级与身份，开始使用。</p>
    <div>{demoAccounts.map(({alias,label})=><button key={alias} type="button" disabled={disabled} onClick={()=>onSelect(alias)}>{label}</button>)}</div>
  </section>
}

export function ExperienceAccounts({ disabled, onSelect }: {
  disabled: boolean
  onSelect: (alias: ExperienceAlias) => void
}) {
  return <section aria-labelledby="experience-title" className="experience-accounts">
    <h2 id="experience-title">本机体验账号</h2>
    <p>选择账号后直接登录本班工作台。</p>
    <div>{experienceAccounts.map(({ alias, label }) =>
      <button key={alias} type="button" disabled={disabled} onClick={() => onSelect(alias)}>以{label}身份登录</button>
    )}</div>
  </section>
}
