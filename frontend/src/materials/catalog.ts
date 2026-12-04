import type { createAuthClient } from '../auth/client.ts'
import { validateUpload, UploadValidationError } from './contracts.ts'
import type { Citation, Material, UploadPayload } from './contracts.ts'
import { validateUpload as validateDocumentUpload } from '../documents/contracts.ts'
import type { Citation as DocumentCitation, Document } from '../documents/contracts.ts'
import type { OCRClient } from '../ocr/client.ts'
import type { Citation as OCRCitation } from '../ocr/contracts.ts'
import type { SemanticClient } from '../semantic/client.ts'

export type CatalogClient = Pick<ReturnType<typeof createAuthClient>, 'materials' | 'documents'> & { ocr?: Pick<OCRClient, 'search'> & Partial<Pick<OCRClient, 'status'>>; semantic?: SemanticClient }
type Source = 'text' | 'document'
export type Row = { source: 'text'; item: Material } | { source: 'document'; item: Document }
export type Match = { source: 'text'; citation: Citation } | { source: 'document'; citation: DocumentCitation } | { source: 'ocr'; citation: OCRCitation }
type Stream = { next: number | null; buffer: Row[]; failure?: { error: unknown } }
type Lookup = { items: Match[]; failure?: { error: unknown } }
const sources = ['text', 'document'] as const
const pageSize = 20

export function resourcePath(row: Row) {
  return (row.source === 'text' ? '/app/materials/' : '/app/materials/documents/') + row.item.id
}

export function unifiedPath(path: string) {
  if (path === '/app/materials/documents') return '/app/materials'
  if (path === '/app/materials/documents/upload') return '/app/materials/upload'
  return path
}

export function initialCatalog() {
  return { rows: [] as Row[], sources: { text: { next: 1, buffer: [] }, document: { next: 1, buffer: [] } } as Record<Source, Stream>,
    turn: 'text' as Source }
}

export function initialSearch(): Record<Source | 'ocr', Lookup> {
  return { text: { items: [] }, document: { items: [] }, ocr: { items: [] } }
}

function rowKey(row: Row) { return row.source + ':' + row.item.id }
const other = (source: Source): Source => source === 'text' ? 'document' : 'text'

export function canLoadMore(catalog: ReturnType<typeof initialCatalog>) {
  return sources.some(source => {
    const stream = catalog.sources[source]
    return stream.buffer.length > 0 || (stream.next !== null && !stream.failure)
  })
}

export async function loadCatalog(client: CatalogClient, catalog: ReturnType<typeof initialCatalog>, signal: AbortSignal, retry = false) {
  signal.throwIfAborted()
  const streams = { text: { ...catalog.sources.text }, document: { ...catalog.sources.document } }
  await Promise.all(sources.map(async source => {
    const current = streams[source]
    const page = current.next
    if (page === null || (retry ? !current.failure : !!current.failure || current.buffer.length > 0)) return
    try {
      if (source === 'text') {
        const result = await client.materials.list(page, signal)
        streams.text = { buffer: result.items.map(item => ({ source, item })), next: page * pageSize < result.total && page < 2147483647 ? page + 1 : null }
      } else {
        const result = await client.documents.list(page, signal)
        streams.document = { buffer: result.items.map(item => ({ source, item })), next: page * pageSize < result.total && page < 2147483647 ? page + 1 : null }
      }
    } catch (error) { streams[source] = { ...current, failure: { error } } }
  }))
  signal.throwIfAborted()

  const rows = catalog.rows.slice()
  const seen = new Set(rows.map(rowKey))
  const consumed: Record<Source, number> = { text: 0, document: 0 }
  let turn = catalog.turn
  while (rows.length - catalog.rows.length < pageSize) {
    const alternate = other(turn)
    const source = streams[turn].buffer[consumed[turn]] ? turn : alternate
    const row = streams[source].buffer[consumed[source]]
    if (!row) break
    consumed[source]++
    turn = other(source)
    if (seen.has(rowKey(row))) continue
    seen.add(rowKey(row))
    rows.push(row)
  }
  for (const source of sources) streams[source].buffer = streams[source].buffer.slice(consumed[source])
  return { rows, sources: streams, turn }
}

export async function searchCatalog(client: CatalogClient, results: ReturnType<typeof initialSearch>, query: string, signal: AbortSignal, retry = false) {
  signal.throwIfAborted()
  const next = { ...results }
  await Promise.all([...sources, ...client.ocr ? ['ocr' as const] : []].map(async source => {
    if (retry && !results[source].failure) return
    try {
      if (source === 'text') {
        const { items } = await client.materials.search(query, signal)
        next.text = { items: items.map(citation => ({ source, citation })) }
      } else if (source === 'document') {
        const { items } = await client.documents.search(query, signal)
        next.document = { items: items.map(citation => ({ source, citation })) }
      } else {
        const { items } = await client.ocr!.search(query, signal)
        next.ocr = { items: items.map(citation => ({ source, citation })) }
      }
    } catch (error) { next[source] = { items: [], failure: { error } } }
  }))
  signal.throwIfAborted()
  return next
}

export function searchRows(results: ReturnType<typeof initialSearch>) {
  const { text, document, ocr } = results
  const items: Match[] = []
  for (let i = 0; i < Math.max(text.items.length, document.items.length, ocr.items.length); i++) {
    if (text.items[i]) items.push(text.items[i])
    if (document.items[i]) items.push(document.items[i])
    if (ocr.items[i]) items.push(ocr.items[i])
  }
  return items
}

export async function prepareCatalogUpload(payload: UploadPayload) {
  if (/\.txt$/i.test(payload.file.name)) return { source: 'text' as const, payload: await validateUpload(payload) }
  if (/\.(pdf|docx|png|jpe?g)$/i.test(payload.file.name)) return { source: 'document' as const, payload: await validateDocumentUpload(payload) }
  throw new UploadValidationError('file', '请选择 TXT、PDF、Word（.docx）、PNG 或 JPEG 文件。')
}

export async function uploadCatalogFile(client: CatalogClient, file: Awaited<ReturnType<typeof prepareCatalogUpload>>, key: string, signal: AbortSignal): Promise<Row> {
  signal.throwIfAborted()
  return file.source === 'text'
    ? { source: 'text', item: await client.materials.upload(file.payload, key, signal) }
    : { source: 'document', item: await client.documents.upload(file.payload, key, signal) }
}
