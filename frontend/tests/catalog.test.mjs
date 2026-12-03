import assert from 'node:assert/strict'
import test from 'node:test'
import { initialCatalog, initialSearch, canLoadMore, loadCatalog, searchCatalog, searchRows,
  prepareCatalogUpload, uploadCatalogFile, resourcePath, unifiedPath } from '../src/materials/catalog.ts'

const txt = id => ({ id: String(id), title: 'TXT ' + id })
const doc = id => ({ id: String(id), title: 'Document ' + id })
const page = (n, total, item) => ({ total, items: Array.from({ length: Math.max(0, Math.min(total - (n - 1) * 20, 20)) },
  (_, i) => item((n - 1) * 20 + i + 1)) })
const signal = () => new AbortController().signal

test('FPS-SC-09 mixed pages preserve both identities, order and unequal page counts', async () => {
  const calls = { text: [], document: [] }
  const client = {
    materials: { list: async n => { calls.text.push(n); return page(n, 66, txt) } },
    documents: { list: async n => { calls.document.push(n); return page(n, 23, doc) } },
  }
  let state = initialCatalog()
  for (let i = 0; canLoadMore(state); i++) {
    assert.ok(i < 10, 'pagination must terminate')
    const next = await loadCatalog(client, state, signal())
    assert.ok(next.rows.length > state.rows.length && next.rows.length - state.rows.length <= 20)
    state = next
  }
  assert.equal(state.rows.length, 89)
  assert.equal(new Set(state.rows.map(resourcePath)).size, 89)
  assert.deepEqual(state.rows.slice(0, 4).map(resourcePath), ['/app/materials/1', '/app/materials/documents/1',
    '/app/materials/2', '/app/materials/documents/2'])
  assert.deepEqual(calls, { text: [1, 2, 3, 4], document: [1, 2] })
  assert.equal(unifiedPath('/app/materials/documents'), '/app/materials')
  assert.equal(unifiedPath('/app/materials/documents/upload'), '/app/materials/upload')
  assert.equal(unifiedPath('/app/materials/documents/1'), '/app/materials/documents/1')
})

test('FPS-SC-09/10 one failed source can resume the same page without replaying the successful source', async () => {
  const calls = []
  let down = true
  const client = {
    materials: { list: async n => { calls.push('text:' + n); return page(n, 1, txt) } },
    documents: { list: async n => { calls.push('doc:' + n); if (down) throw new Error('unavailable'); return page(n, 1, doc) } },
  }
  const partial = await loadCatalog(client, initialCatalog(), signal())
  assert.equal(partial.rows.length, 1)
  assert.equal(partial.sources.document.next, 1)
  assert.ok(partial.sources.document.failure)
  down = false
  const complete = await loadCatalog(client, partial, signal(), true)
  assert.deepEqual(calls, ['text:1', 'doc:1', 'doc:1'])
  assert.equal(complete.rows.length, 2)
  assert.equal(complete.sources.document.failure, undefined)
})

test('FPS-SC-07/10 search retains the successful match, retries only failed search and rejects late results', async () => {
  const calls = []
  let down = true
  const client = {
    materials: { search: async q => { calls.push('text:' + q); return { items: [{ chunk_id: '1', quote: q }] } } },
    documents: { search: async q => { calls.push('doc:' + q); if (down) throw new Error('unavailable'); return { items: [{ chunk_id: '1', quote: q }] } } },
  }
  const partial = await searchCatalog(client, initialSearch(), 'needle', signal())
  assert.deepEqual(searchRows(partial).map(row => row.source), ['text'])
  down = false
  const complete = await searchCatalog(client, partial, 'needle', signal(), true)
  assert.deepEqual(searchRows(complete).map(row => row.source), ['text', 'document'])
  assert.deepEqual(calls, ['text:needle', 'doc:needle', 'doc:needle'])
  let finishOld
  const controller = new AbortController()
  const old = searchCatalog({ ...client, documents: { search: () => new Promise(resolve => { finishOld = resolve }) } },
    initialSearch(), 'old', controller.signal)
  controller.abort()
  finishOld({ items: [{ chunk_id: '1', quote: 'old' }] })
  await assert.rejects(old, { name: 'AbortError' })
})

test('FPS-SC-08 shared picker dispatches exactly one write and keeps the retry key and bytes', async () => {
  const calls = []
  let first = true
  const client = {
    materials: { upload: async (p, key) => { calls.push(['text', p.file, key]); return txt(1) } },
    documents: { upload: async (p, key) => {
      calls.push(['document', p.file, key])
      if (first) { first = false; throw new Error('uncertain') }
      return doc(1)
    } },
  }
  const text = new File(['class'], 'class.TXT')
  const pdf = new File(['%PDF-1.7'], 'class.pdf')
  const word = new File([Uint8Array.of(80, 75, 3, 4)], 'class.docx')
  for (const invalid of [new File(['class'], 'class.jpg'), new File(['plain text'], 'class.pdf')]) {
    await assert.rejects(prepareCatalogUpload({ title: 'class', file: invalid }), { field: 'file' })
  }
  assert.equal(calls.length, 0)
  const prepared = await prepareCatalogUpload({ title: 'class', file: pdf })
  await assert.rejects(uploadCatalogFile(client, prepared, 'same-pdf-key', signal()), /uncertain/)
  assert.equal(calls.length, 1)
  await uploadCatalogFile(client, prepared, 'same-pdf-key', signal())
  await uploadCatalogFile(client, await prepareCatalogUpload({ title: 'class', file: text }), 'text-key', signal())
  await uploadCatalogFile(client, await prepareCatalogUpload({ title: 'class', file: word }), 'word-key', signal())
  assert.deepEqual(calls, [['document', pdf, 'same-pdf-key'], ['document', pdf, 'same-pdf-key'],
    ['text', text, 'text-key'], ['document', word, 'word-key']])
})


test('DI-SC-17/18 combined search preserves OCR revisions and exposes OCR failure without empty-success fallback', async () => {
 const calls=[];let down=true
 const client={materials:{search:async()=>{calls.push('text');return {items:[{chunk_id:'1'}]}}},documents:{search:async()=>{calls.push('document');return {items:[]}}},ocr:{search:async()=>{calls.push('ocr');if(down)throw new Error('unavailable');return {items:[{document_id:'4',revision:2,page:3,char_start:10,quote:'same-version'}]}}}}
 const first=await searchCatalog(client,initialSearch(),'needle',signal())
 assert.ok(first.ocr.failure);assert.deepEqual(searchRows(first).map(x=>x.source),['text'])
 down=false
 const next=await searchCatalog(client,first,'needle',signal(),true)
 assert.deepEqual(calls,['text','document','ocr','ocr']);assert.equal(next.ocr.failure,undefined)
 assert.equal(searchRows(next)[1].citation.revision,2)
 let release
 const controller=new AbortController()
 const late=searchCatalog({...client,ocr:{search:()=>new Promise(r=>{release=r})}},initialSearch(),'old',controller.signal)
 controller.abort();release({items:[{document_id:'4'}]});await assert.rejects(late,{name:'AbortError'})
 for(const [name,bytes] of [['scan.png',[137,80,78,71,13,10,26,10]],['scan.jpeg',[255,216,255]]]) assert.equal((await prepareCatalogUpload({title:'scan',file:new File([Uint8Array.from(bytes)],name)})).source,'document')
})
