import { createAuthClient, AuthError } from '../auth/client.ts'
import { createOCRClient } from './client.ts'
import type { SessionJSONRequest, SessionOriginalDownload } from '../auth/client.ts'

export function sessionOCRClient(request: SessionJSONRequest, role: () => 'teacher' | 'student', downloadOriginal: SessionOriginalDownload) {
  return { ...createOCRClient(async (path, options) => {
    try { return await request(path, options) }
    catch (error) {
      if (!(error instanceof AuthError)) throw error
      const messages: Record<number, string> = { 400: '输入有误，请核对正文和版本。', 403: '当前身份不能执行此操作。', 404: '资料或版本不存在，或当前不可查看。', 409: '版本已变化，请核对最新正文。', 413: '正文或请求过大，请缩短后重试。' }
      throw new AuthError(error.status, messages[error.status] ?? error.message, error.requestId, error.retryAt, error.fields)
    }
  }, role), downloadOriginal }
}

// OCR shares the authenticated session's refresh and context cancellation.
export function createOCRSession(fetcher?: typeof fetch, changed?: () => void) {
  const auth = createAuthClient(fetcher, changed, sessionOCRClient)
  if (!auth.extension) throw new Error('OCR session assembly failed')
  return { ...auth, extension: auth.extension }
}
