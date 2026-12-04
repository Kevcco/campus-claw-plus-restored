export type ModelPurpose = 'chat' | 'vision' | 'embedding'
export type PersonalModel = { purpose: ModelPurpose; version: number; endpoint: string; model: string; has_key: boolean; enabled: boolean; test_state: string; dimensions: number; compatible: boolean }
export type ModelSave = { purpose: ModelPurpose; version: number; endpoint: string; model: string; api_key?: string }
export function parsePersonalModel(value: unknown): PersonalModel {
  if (!value || typeof value !== 'object') throw new Error('模型设置返回格式有误。')
  const v = value as Record<string, unknown>
  const fields = ['purpose', 'version', 'endpoint', 'model', 'has_key', 'enabled', 'test_state', 'dimensions', 'compatible']
  if (Object.keys(v).length !== fields.length || !fields.every(k => k in v) || !['chat', 'vision', 'embedding'].includes(String(v.purpose)) || !Number.isSafeInteger(v.version) || Number(v.version) < 0 || !Number.isSafeInteger(v.dimensions) || Number(v.dimensions) < 0 || !['endpoint', 'model', 'test_state'].every(k => typeof v[k] === 'string') || !['has_key', 'enabled', 'compatible'].every(k => typeof v[k] === 'boolean')) throw new Error('模型设置返回格式有误。')
  return v as PersonalModel
}
