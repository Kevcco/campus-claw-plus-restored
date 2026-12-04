// Real loopback HTTPS checks against the persistent local installation.
// Credentials stay in memory and the ignored local account file.
import assert from 'node:assert/strict'
import https from 'node:https'
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { createAuthClient } from '../frontend/src/auth/client.ts'
import { validateInstallation } from './local-system.mjs'

const dir = resolve('output/local-system')
const info = validateInstallation(JSON.parse(readFileSync(dir + '/installation.json', 'utf8')))
const seed = JSON.parse(readFileSync(dir + '/seed.json', 'utf8'))
const ca = readFileSync(dir + '/ca.pem')
const manifestPath = dir + '/sample-materials.json'
const samples = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : { documents: [] }
const proof = { at: new Date().toISOString(), url: info.url, scope: 'real default HTTPS/frontend client/Go/Python/MySQL; not browser automation or OCR acceptance', results: [] }
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const save = () => writeFileSync(manifestPath, JSON.stringify(samples, null, 2))
function connection() {
  const jar = new Map()
  const fetcher = async (path, options = {}) => {
    assert.ok(path.startsWith('/api/v1/'))
    const headers = new Headers(options.headers)
    if (jar.size) headers.set('Cookie', [...jar].map(([k, v]) => k + '=' + v).join('; '))
    if (options.method === 'POST') headers.set('Origin', info.url)
    const request = new Request(info.url + path, { ...options, headers })
    const bytes = request.body ? Buffer.from(await request.arrayBuffer()) : undefined
    if (bytes) headers.set('Content-Type', request.headers.get('Content-Type'))
    return new Promise((accept, reject) => {
      const req = https.request({ host: '127.0.0.1', port: info.port, servername: 'campus.test', path, method: options.method ?? 'GET', ca, rejectUnauthorized: true, headers: Object.fromEntries(headers), signal: options.signal ?? AbortSignal.timeout(15000), agent: false }, response => {
        for (const cookie of response.headers['set-cookie'] ?? []) {
          const first = cookie.split(';')[0], split = first.indexOf('=')
          const key = first.slice(0, split), value = first.slice(split + 1)
          if (value) jar.set(key, value); else jar.delete(key)
        }
        const chunks = []; response.on('data', chunk => chunks.push(chunk)); response.on('error', reject)
        response.on('end', () => {
          const h = new Headers()
          for (const [name, value] of Object.entries(response.headers)) if (value !== undefined) for (const part of Array.isArray(value) ? value : [value]) h.append(name, part)
          accept(new Response(response.statusCode === 204 ? null : Buffer.concat(chunks), { status: response.statusCode, headers: h }))
        })
      }); req.on('error', reject); req.end(bytes)
    })
  }
  return createAuthClient(fetcher)
}
async function login(username) {
  const user = seed.users.find(u => u.username === username)
  assert.ok(user)
  const client = connection(); await client.login(user.username, user.password)
  assert.equal(client.snapshot().phase, 'authenticated', `${username} login failed`)
  return client
}
function passed(name) { proof.results.push({ name, passed: true }); console.log(name + ': PASS') }
const sessions = []
try {
  const teacher = await login('teacher'); sessions.push(teacher); passed('Teacher real login')
  assert.equal(teacher.snapshot().principal.class_id, '1')
  if (!samples.text) {
    const text = '欢迎使用班级资料系统。\n教师可以上传 TXT、文本型 PDF 和普通 Word 文档。\n学生可以通过关键词搜索，查看正文出处并下载原始文件。\n数据库事务保证一次操作的完整性。\n扫描 PDF 当前需要后续文字识别。\n'
    const uploaded = await teacher.materials.upload({ title: '开始使用：班级资料指南', file: new File([text], '班级资料指南.txt', { type: 'text/plain' }) }, randomBytes(16).toString('hex'))
    samples.text = { id: uploaded.id, sha256: hash(Buffer.from(text)) }; save()
    mkdirSync(dir + '/示例资料', { recursive: true }); writeFileSync(dir + '/示例资料/班级资料指南.txt', text)
  }
  const textDetail = await teacher.materials.detail(samples.text.id)
  assert.match(textDetail.body, /数据库事务/)
  assert.equal(hash(Buffer.from(await (await teacher.materials.download(samples.text.id)).arrayBuffer())), samples.text.sha256)
  assert.ok((await teacher.materials.search('数据库事务')).items.some(c => c.material_id === samples.text.id))
  passed('TXT persisted upload/search/citation/original download')
  for (const extension of ['pdf', 'docx']) {
    let sample = samples.documents.find(item => item.format === extension)
    const file = `document-parser/testdata/acceptance-v1/clear-01.${extension}`
    const bytes = readFileSync(file)
    if (!sample) {
      const type = extension === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      const doc = await teacher.documents.upload({ title: `${extension === 'pdf' ? 'PDF' : 'Word'} 示例：课堂阅读材料`, file: new File([bytes], '课堂阅读.' + extension, { type }) }, randomBytes(16).toString('hex'))
      sample = { format: extension, id: doc.id, sha256: hash(bytes) }; samples.documents.push(sample); save()
    }
    let detail
    for (let n = 0; n < 40; n++) {
      detail = await teacher.documents.detail(sample.id)
      if (!['queued', 'processing'].includes(detail.document.status)) break
      await new Promise(accept => setTimeout(accept, 1000))
    }
    assert.equal(detail.document.status, 'ready', `${extension} real parser did not complete`)
    const query = detail.body.match(/[A-Za-z]{4,}|[\p{Script=Han}]{2,}/u)?.[0]
    assert.ok(query)
    const citations = await teacher.documents.search(query)
    assert.ok(citations.items.some(c => c.document_id === sample.id))
    assert.equal(hash(Buffer.from(await (await teacher.documents.download(sample.id)).arrayBuffer())), sample.sha256)
    copyFileSync(file, dir + '/示例资料/课堂阅读.' + extension)
    passed(`${extension.toUpperCase()} real parse/search/citation/original download`)
  }
  const student = await login('student'); sessions.push(student)
  assert.equal((await student.materials.detail(samples.text.id)).material.id, samples.text.id)
  for (const sample of samples.documents) {
    assert.equal((await student.documents.detail(sample.id)).document.status, 'ready')
    assert.equal(hash(Buffer.from(await (await student.documents.download(sample.id)).arrayBuffer())), sample.sha256)
  }
  passed('Same-class student can read and download')
  const other = await login('student-b'); sessions.push(other)
  await assert.rejects(other.materials.detail(samples.text.id), error => error.status === 404)
  for (const sample of samples.documents) await assert.rejects(other.documents.detail(sample.id), error => error.status === 404)
  passed('Other-class student receives 404')
  await teacher.switchClass('2'); assert.equal(teacher.snapshot().principal.class_id, '2')
  await assert.rejects(teacher.materials.detail(samples.text.id), error => error.status === 404)
  await teacher.switchClass('1'); assert.equal(teacher.snapshot().principal.class_id, '1')
  passed('Teacher real class switch keeps resources isolated')
  for (const client of sessions) { await client.logout(); assert.equal(client.snapshot().phase, 'anonymous') }
  sessions.length = 0; passed('Logout clears real sessions')
  proof.exit_code = 0
} catch (error) {
  proof.exit_code = 1
  // Only our fixed assertion labels/error status are retained, never API bodies.
  proof.failure = error.status ? `HTTP ${error.status}` : 'Local system assertion failed; inspect the named stage'
  console.error(proof.failure)
  process.exitCode = 1
} finally {
  for (const client of sessions) await client.logout().catch(() => {})
  writeFileSync(dir + '/acceptance.json', JSON.stringify(proof, null, 2))
}
