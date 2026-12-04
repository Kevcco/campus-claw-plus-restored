import assert from 'node:assert/strict'
import test from 'node:test'
import { personalMaterialsClient, sameMaterial } from '../src/materials/personal-materials.ts'

test('Private notes upload original bytes and page and read through the private API', async () => {
  const row = { id: '1', name: '光学笔记.md' }
  const calls = []
  const client = personalMaterialsClient(async (path, options) => {
    calls.push({ path, options })
    return options.method === 'POST' ? row : path.endsWith('/1') ? { ...row, text: '折射' } : { items: [row] }
  })
  const signal = new AbortController().signal
  const file = new File(['折射'], row.name)
  assert.deepEqual(await client.upload(file, signal), row)
  assert.deepEqual(calls[0].options.body, { name: file.name, data: Buffer.from('折射').toString('base64') })
  assert.deepEqual((await client.list(signal, '2')).items, [row])
  assert.equal((await client.detail('1', signal)).text, '折射')
  assert.deepEqual(calls.map(c => c.path), ['/api/v1/learning-workspace/personal-materials',
    '/api/v1/learning-workspace/personal-materials?before=2', '/api/v1/learning-workspace/personal-materials/1'])
  await assert.rejects(client.upload(new File(['bad'], 'lecture.pdf'), signal))
  await assert.rejects(client.list(signal, '-1'))
  assert.equal(calls.length, 3)
})

test('Class text, documents and private notes with the same numeric id stay distinct', () => {
  const kinds = ['text', 'document', 'personal']
  for (const a of kinds) for (const b of kinds) {
    assert.equal(sameMaterial({ kind: a, id: '1' }, { kind: b, id: '1' }), a === b)
  }
})
