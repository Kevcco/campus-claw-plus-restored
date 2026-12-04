import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { normalizeMath } from './math'
import 'katex/dist/katex.min.css'

function CodeBlock({ children }: { children: ReactNode }) {
  const code = useRef<HTMLPreElement>(null)
  const [message, setMessage] = useState('复制代码')
  async function copy() {
    try {
      await navigator.clipboard.writeText(code.current?.textContent ?? '')
      setMessage('已复制')
    } catch { setMessage('复制失败，请选中文字复制') }
  }
  return <div className="answer-code"><button type="button" onClick={() => void copy()}>{message}</button>
    <pre ref={code}>{children}</pre></div>
}
function safeURL(value: string) {
  return /^(https?:\/\/|mailto:|#)/i.test(value) ? value : ''
}
export function Answer({ text }: { text: string }) {
  return <div className="assistant-answer"><Markdown remarkPlugins={[remarkGfm, remarkMath]}
    rehypePlugins={[[rehypeKatex, { trust: false, strict: 'error', throwOnError: false, maxExpand: 200, maxSize: 20 }]]} urlTransform={safeURL}
    components={{
      pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
      a: ({ href, children }) => href ? <a href={href} target={href.startsWith('#') ? undefined : '_blank'} rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
      img: ({ src, alt }) => src ? <a href={src} target="_blank" rel="noopener noreferrer">{alt || '查看图片'}</a> : <span>{alt}</span>,
      table: ({ children }) => <div className="answer-table"><table>{children}</table></div>,
    }}>{normalizeMath(text)}</Markdown></div>
}
