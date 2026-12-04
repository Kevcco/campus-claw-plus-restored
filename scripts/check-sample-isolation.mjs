import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { startPreview } from '../frontend/build.mjs'

const sampleMarkers = ['登录校对工作台', 'OCRLive', '隔离真实验收', '课堂扫描校对样板', 'OCRSample', '作业样板边界标题', 'AssignmentSample', '样板审查', '隔离合成数据', 'LoginSample', 'AccountSample', 'MaterialSample', '资料样板边界标题', '当前显示合成样板结果', 'DocumentSample', '提交后流程预览', '本班资料长标题与非BMP字符']

// FEF-SC-13: visual fixtures must never become a production identity source.
function inspect(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name)
    if (entry.isDirectory()) inspect(path)
    else {
      assert.notEqual(entry.name, 'samples.html', 'Test entry emitted into production')
      const text = readFileSync(path, 'utf8')
      for (const marker of sampleMarkers) assert.ok(!text.includes(marker), 'Sample fixture leaked into production: ' + marker)
    }
  }
}
inspect(resolve('frontend/dist'))
for (const mode of ['development', 'preview', 'samples']) {
  const server = await startPreview({ mode, port: 0 })
  try {
    const origin = `http://127.0.0.1:${server.port}`
    const result = await fetch(origin + '/samples.html')
    assert.equal(result.status, mode === 'samples' ? 200 : 404)
    const html = await (mode === 'samples' ? result : await fetch(origin + '/login')).text()
    const script = html.match(/src="(\/assets\/[\w.-]+\.js)"/)?.[1]
    const style = html.match(/href="(\/assets\/[\w.-]+\.css)"/)?.[1]
    assert.ok(script && style, 'Preview page must load compiled JS and CSS')
    const bundle = await fetch(origin + script)
    assert.equal(bundle.status, 200)
    assert.match(bundle.headers.get('content-type'), /^text\/javascript/)
    const contents = await bundle.text()
    if (mode === 'samples') assert.match(contents, /隔离合成数据/)
    else for (const marker of sampleMarkers) assert.ok(!contents.includes(marker), 'Sample fixture leaked into preview: ' + marker)
    const css = await fetch(origin + style)
    assert.equal(css.status, 200)
    assert.match(css.headers.get('content-type'), /^text\/css/)
    for (const path of ['MaterialSamples.tsx', 'DocumentSamples.tsx', 'document-samples.css']) {
      assert.equal((await fetch(origin + '/src/samples/' + path)).status, 404)
    }
  } finally { await server.close() }
}
console.log('FEF-SC-13: production excludes samples; normal dev rejects test entry; explicit samples mode serves it.')
