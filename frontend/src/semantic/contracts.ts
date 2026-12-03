import { shape, validId } from '../shared/values.ts'
import { parseSearch as parsedSearch } from '../documents/contracts.ts'
import { parseSearch as reviewedSearch } from '../ocr/contracts.ts'
import type { Citation as ParsedCitation } from '../documents/contracts.ts'
import type { Citation as ReviewedCitation } from '../ocr/contracts.ts'

export const profileId = 'c9f0e7a6e1f13670d7e123b49401ab39d167c12eda75b91c986b7e16e494066c'
export type SearchMode = 'keyword' | 'vector' | 'hybrid'
export type SemanticMode = Exclude<SearchMode, 'keyword'>
export type Match = { source: 'document'; citation: ParsedCitation } | { source: 'ocr'; citation: ReviewedCitation }
export type Search = { mode: SemanticMode; index_version: string; items: Match[] }
export type Rebuild = { force: boolean; retry_job_id: string | null }
export type Accepted = { job_id: string; status: 'accepted'; status_url: string }
export type Job = { job_id: string; state: 'queued' | 'running' | 'succeeded' | 'failed'; processed: number; total: number | null; failure_reason: string | null; can_retry: boolean }
export type IndexStatus = { state: 'empty' | 'lagging' | 'ready'; index_version: string | null; profile_id: string; job: Job | null }
const fail = (): never => { throw new Error('智能检索响应格式无效。') }
const digest = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
const count = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 2147483647
const reasons = ['model_unavailable', 'model_timeout', 'budget_exhausted', 'billing_unconfirmed', 'index_changed', 'source_invalid', 'worker_interrupted', 'internal_failure']

export function parseSearch(value: unknown, mode: SemanticMode): Search {
  if (!shape(value, ['mode', 'index_version', 'items']) || value.mode !== mode || !digest(value.index_version) || !Array.isArray(value.items) || value.items.length > 4) return fail()
  const seen = new Set<string>()
  const items = value.items.map((v): Match => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return fail()
    const match: Match = 'document_version' in v
      ? { source: 'document', citation: parsedSearch({ mode: 'keyword', items: [v] }).items[0] }
      : { source: 'ocr', citation: reviewedSearch({ mode: 'keyword', items: [v] }).items[0] }
    const key = match.source === 'document' ? 'document:' + match.citation.chunk_id
      : `ocr:${match.citation.document_id}/${match.citation.revision}/${match.citation.page}/${match.citation.char_start}/${match.citation.char_end}`
    if (seen.has(key)) return fail()
    seen.add(key)
    return match
  })
  return { mode, index_version: value.index_version, items }
}
export function validateRebuild(value: unknown): Rebuild {
  if (!shape(value, ['force', 'retry_job_id']) || typeof value.force !== 'boolean' || (value.retry_job_id !== null && (!validId(value.retry_job_id) || value.force))) return fail()
  return { force: value.force, retry_job_id: value.retry_job_id }
}
export function parseAccepted(value: unknown): Accepted {
  if (!shape(value, ['job_id', 'status', 'status_url']) || !validId(value.job_id) || value.status !== 'accepted' || value.status_url !== '/api/v1/document-index?job_id=' + value.job_id) return fail()
  return value as Accepted
}
export function parseStatus(value: unknown, jobId?: string): IndexStatus {
  if (!shape(value, ['state', 'index_version', 'profile_id', 'job']) || !['empty', 'lagging', 'ready'].includes(value.state as string) || value.profile_id !== profileId ||
      (value.index_version !== null && !digest(value.index_version)) || (value.state === 'empty' && value.index_version !== null) || (value.state === 'ready' && value.index_version === null)) return fail()
  if (value.job !== null) {
    const job = value.job
    if (!shape(job, ['job_id', 'state', 'processed', 'total', 'failure_reason', 'can_retry']) || !validId(job.job_id) || (jobId !== undefined && job.job_id !== jobId) ||
        !['queued', 'running', 'succeeded', 'failed'].includes(job.state as string) || !count(job.processed) || (job.total !== null && (!count(job.total) || job.processed > job.total)) || typeof job.can_retry !== 'boolean' ||
        (job.state === 'failed' ? !reasons.includes(job.failure_reason as string) : job.failure_reason !== null || job.can_retry) ||
        (job.state === 'succeeded' && (job.total === null || job.total !== job.processed))) return fail()
  } else if (jobId !== undefined) return fail()
  return value as IndexStatus
}
