import { bounded, validId } from '../shared/values.ts'
import { trimSpace } from '../materials/contracts.ts'
import { AuthError } from '../auth/client.ts'
import type { SessionJSONRequest } from '../auth/client.ts'
import { parseSearch, parseStatus, parseAccepted, validateRebuild } from './contracts.ts'
import type { SemanticMode, Rebuild } from './contracts.ts'

// This component receives only the existing private session transport.
export function createSemanticClient(request: SessionJSONRequest, role: () => 'teacher' | 'student') {
  const teacher = () => { if (role() !== 'teacher') throw new AuthError(403, '只有本班教师可以更新检索。') }
  return {
    async search(query: string, mode: SemanticMode, signal?: AbortSignal) {
      const q = trimSpace(query)
      if (!['vector', 'hybrid'].includes(mode) || !bounded(q, 1, 2000) || /[\p{Cc}\uD800-\uDFFF]/u.test(q)) throw new AuthError(400, '请输入 1–2000 个有效搜索字符。', '', 0, ['q'])
      return parseSearch(await request('/api/v1/document-search?' + new URLSearchParams({ q, mode, top_k: '4' }), { method: 'GET', success: 200, maximum: 1048576, signal }), mode)
    },
    async status(jobId?: string, signal?: AbortSignal) {
      teacher()
      if (jobId !== undefined && !validId(jobId)) throw new AuthError(400, '检索任务标识无效。')
      return parseStatus(await request('/api/v1/document-index' + (jobId === undefined ? '' : '?job_id=' + jobId), { method: 'GET', success: 200, maximum: 65536, signal }), jobId)
    },
    async rebuild(input: Rebuild, key: string, signal?: AbortSignal) {
      teacher()
      let body: Rebuild
      try { body = validateRebuild(input) } catch { throw new AuthError(400, '更新请求无效，请核对任务后重试。') }
      if (!/^[A-Za-z0-9_-]{16,64}$/.test(key)) throw new AuthError(400, '提交标识无效，请重新发起操作。')
      return parseAccepted(await request('/api/v1/document-index/rebuilds', { method: 'POST', success: 202, maximum: 65536, signal, body, key }))
    },
  }
}
export type SemanticClient = ReturnType<typeof createSemanticClient>
