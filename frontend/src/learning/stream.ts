import { parseCitation } from '../materials/contracts.ts'
import type { Citation } from '../materials/contracts.ts'
import { bounded, shape, timestamp, validId } from '../shared/values.ts'

const integer = (value: unknown, min = 0): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min
const requestId = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)
const statusList = ['generating', 'completed', 'partial', 'failed', 'cancelled'] as const
export type TurnStatus = typeof statusList[number]
export type AssistantFrame =
  | { kind: 'meta'; turn: string; citations: Citation[] }
  | { kind: 'token'; text: string }
  | { kind: 'done' }
  | { kind: 'error'; code: string }

const malformed = () => new Error('Invalid assistant message')
function failure(value: unknown) {
  if (!shape(value, ['code', 'message', 'retryable']) || !bounded(value.code, 1, 64) ||
    !bounded(value.message, 1, 256) || typeof value.retryable !== 'boolean') throw malformed()
  return value.code
}

export function parseSavedTurn(value: unknown, conversation: string, turn: string): { text: string; status: TurnStatus; code?: string } {
  if (!shape(value, ['turn_id', 'conversation_id', 'status', 'text', 'last_seq', 'version', 'error', 'updated_at']) ||
    value.turn_id !== turn || value.conversation_id !== conversation || !statusList.includes(value.status as TurnStatus) ||
    !bounded(value.text, 0, 100000) || !integer(value.last_seq) || !integer(value.version, 1) || !timestamp(value.updated_at)) throw malformed()
  const status = value.status as TurnStatus
  if (['completed', 'generating'].includes(status) ? value.error !== null : value.error === null) throw malformed()
  return { text: value.text, status, code: value.error === null ? undefined : failure(value.error) }
}

export async function consumeAssistant(response: Response, signal: AbortSignal, conversation: string, event: (frame: AssistantFrame) => void) {
  const request = response.headers.get('X-Request-ID')
  if (!requestId(request) || !response.body) throw malformed()
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let buffer = '', turn: string | undefined, seq = 0, size = 0, output = 0, complete = false
  function frame(text: string) {
    if (!text || text.split(/\r?\n/).every(line => line.startsWith(':'))) return
    const fields = text.split(/\r?\n/)
    if (fields.length !== 2 || !fields[0].startsWith('event: ') || !fields[1].startsWith('data: ') || complete) throw malformed()
    const kind = fields[0].slice(7)
    const value: unknown = JSON.parse(fields[1].slice(6))
    if (kind === 'meta') {
      if (turn || !shape(value, ['turn_id', 'conversation_id', 'request_id', 'assistant_version', 'citations', 'skill']) ||
        value.request_id !== request || value.conversation_id !== conversation || !validId(value.turn_id) ||
        value.assistant_version !== 1 || value.skill !== null || !Array.isArray(value.citations) || value.citations.length > 10) throw malformed()
      const citations = value.citations.map(parseCitation)
      turn = value.turn_id
      event({ kind, turn, citations })
      return
    }
    if (!turn) throw malformed()
    if (kind === 'token') {
      if (!shape(value, ['turn_id', 'seq', 'text']) || value.turn_id !== turn || value.seq !== seq + 1 || !bounded(value.text, 1, 100000)) throw malformed()
      seq++
      output += [...value.text].length
      if (output > 100000) throw malformed()
      event({ kind, text: value.text })
      return
    }
    if (kind === 'done') {
      if (!shape(value, ['turn_id', 'status', 'usage', 'usage_unavailable_reason', 'duration_ms']) ||
        value.turn_id !== turn || value.status !== 'completed' || seq === 0 || !integer(value.duration_ms)) throw malformed()
      if (value.usage === null ? value.usage_unavailable_reason !== 'provider_unavailable' :
        !shape(value.usage, ['input_tokens', 'output_tokens']) || !integer(value.usage.input_tokens) ||
          !integer(value.usage.output_tokens) || value.usage_unavailable_reason !== null) throw malformed()
      complete = true
      event({ kind })
      return
    }
    if (kind !== 'error' || !shape(value, ['turn_id', 'code', 'message', 'retryable']) || value.turn_id !== turn) throw malformed()
    const code = failure({ code: value.code, message: value.message, retryable: value.retryable })
    complete = true
    event({ kind, code })
  }
  try {
    while (true) {
      const part = await reader.read()
      signal.throwIfAborted()
      if (!part.done) size += part.value.byteLength
      if (size > 2 * 1024 * 1024) throw malformed()
      buffer += part.done ? decoder.decode() : decoder.decode(part.value, { stream: true })
      let split: RegExpExecArray | null
      while ((split = /\r?\n\r?\n/.exec(buffer))) {
        const text = buffer.slice(0, split.index)
        buffer = buffer.slice(split.index + split[0].length)
        frame(text)
      }
      if (part.done) break
    }
    if (buffer.trim() || !complete) throw malformed()
  } finally { await reader.cancel().catch(() => {}) }
}
