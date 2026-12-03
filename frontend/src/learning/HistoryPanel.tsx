import { useEffect, useRef, useState } from 'react'
import type { ReactNode, PointerEvent } from 'react'

export function HistoryPanel({ children }: { children: ReactNode }) {
  const [width, setWidth] = useState(220)
  const [collapsed, setCollapsed] = useState(() => matchMedia('(max-width:650px)').matches)
  useEffect(() => {
    const narrow = matchMedia('(max-width:650px)')
    const collapse = () => { if (narrow.matches) setCollapsed(true) }
    narrow.addEventListener('change', collapse)
    return () => narrow.removeEventListener('change', collapse)
  }, [])
  const dragging = useRef<{ x: number; width: number }>()
  function drag(event: PointerEvent<HTMLDivElement>) {
    const start = dragging.current
    if (!start) return
    const delta = event.clientX - start.x
    const next = Math.max(0, Math.min(320, start.width + delta))
    setCollapsed(next < 90)
    setWidth(Math.max(160, next))
  }
  return <div className={'history-panel' + (collapsed ? ' is-collapsed' : '')}
    style={{ width: collapsed ? 24 : width }}>
    <aside className="section history-list" hidden={collapsed} >{children}</aside>
    <div className="history-resizer" role="separator" aria-label="拖动调整会话历史"
      title={collapsed ? '向右拖动展开历史；左右键也可调整' : '向左拖动收起历史；左右键也可调整'}
      aria-orientation="vertical" aria-valuemin={0} aria-valuemax={320} aria-valuenow={collapsed ? 0 : width}
      tabIndex={0} onKeyDown={event => {
        if (event.key === 'ArrowLeft') { event.preventDefault(); setCollapsed(true) }
        if (event.key === 'ArrowRight') { event.preventDefault(); setCollapsed(false) }
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setCollapsed(value => !value) }
      }}
      onPointerDown={event => {
        dragging.current = { x: event.clientX, width: collapsed ? 0 : width }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={drag} onPointerUp={event => {
        drag(event)
        dragging.current = undefined
        event.currentTarget.releasePointerCapture(event.pointerId)
      }} onPointerCancel={() => { dragging.current = undefined }}>
      <span aria-hidden="true" />
    </div>
  </div>
}
