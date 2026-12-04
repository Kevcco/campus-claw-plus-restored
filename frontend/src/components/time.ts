const parts = (value: Date) => Object.fromEntries(new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).formatToParts(value).map(part => [part.type, part.value]))

/** Presentation only: UTC storage, request values and deadline comparisons stay unchanged. */
export function classroomTime(value: string, now = new Date()): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '时间未知'
  const p = parts(date)
  return `${p.year === parts(now).year ? '' : p.year + '年'}${p.month}月${p.day}日 ${p.hour}:${p.minute}`
}
export function fullClassroomTime(value: string): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '时间未知'
  return new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai',dateStyle:'full',timeStyle:'medium',hourCycle:'h23'}).format(date) + '（北京时间）'
}
