import type { SessionJSONRequest } from '../auth/client.ts'
import { bounded, object, validId } from '../shared/values.ts'

export type PersonalMaterial = { id: string; name: string }
export type MaterialReference = { kind: 'text' | 'document' | 'personal'; id: string }
export type MaterialChoice = MaterialReference & { name: string }
export const maxMaterialChoices = 6
export const sameMaterial = (a: MaterialReference, b: MaterialReference) => a.kind === b.kind && a.id === b.id
const base = '/api/v1/learning-workspace/personal-materials'
const invalid = () => new Error('个人笔记的返回内容不完整，请重新读取。')

function note(value: unknown): PersonalMaterial {
  if (!object(value) || !validId(value.id) || !bounded(value.name, 1, 200)) throw invalid()
  return { id: value.id, name: value.name }
}

export function personalMaterialsClient(request: SessionJSONRequest) {
  return {
    async list(signal?: AbortSignal, before?: string) {
      if (before !== undefined && !validId(before)) throw invalid()
      const result = await request(base + (before ? '?before=' + before : ''), { method: 'GET', signal, success: 200, maximum: 65536 })
      if (!object(result) || !Array.isArray(result.items) || result.items.length > 20 ||
        (result.next_before !== undefined && !validId(result.next_before))) throw invalid()
      return { items: result.items.map(note), next: result.next_before }
    },
    async upload(file: File, signal: AbortSignal) {
      if (!/\.(txt|md)$/i.test(file.name) || file.size < 1 || file.size > 4 * 1024 * 1024) {
        throw new Error('请选择 4 MiB 以内的非空 TXT 或 Markdown 文件。')
      }
      const bytes = new Uint8Array(await file.arrayBuffer())
      signal.throwIfAborted()
      let binary = ''
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
      return note(await request(base, { method: 'POST', body: { name: file.name, data: btoa(binary) }, signal, success: 200, maximum: 4096 }))
    },
    async detail(id: string, signal: AbortSignal) {
      if (!validId(id)) throw invalid()
      const result = await request(base + '/' + id, { method: 'GET', signal, success: 200, maximum: 1024 * 1024 })
      if (!object(result) || note(result).id !== id || !bounded(result.text, 1, 100000)) throw invalid()
      return { ...note(result), text: result.text }
    },
  }
}

export type PersonalMaterialsClient = ReturnType<typeof personalMaterialsClient>
