import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { build } from 'esbuild'

const compiled = await build({
  entryPoints: [new URL('../src/components/ui.tsx', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')],
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react'],
})

function browser(url) {
  const calls = [], events = [], location = new URL(url)
  const context = { exports: {}, module: { exports: {} }, require: () => ({}), location,
    history: Object.fromEntries(['pushState', 'replaceState'].map(method => [method, (_, __, path) => {
      calls.push({method, path}); location.href = new URL(path, location).href
    }])),
    PopStateEvent: class { constructor(type) { this.type = type } },
    dispatchEvent: event => events.push(event.type),
  }
  vm.runInNewContext(compiled.outputFiles[0].text, context)
  return { navigate: context.module.exports.navigate, calls, events, location }
}

test('clearing filters on the same page removes query and hash', () => {
  const b = browser('https://localhost/app/review?state=pending#results')
  b.navigate('/app/review')
  assert.equal(b.location.search, '')
  assert.equal(b.location.hash, '')
  assert.deepEqual(b.calls, [{method:'pushState', path:'/app/review'}])
  assert.deepEqual(b.events, ['popstate'])
})

test('identical URL refreshes subscribers without duplicating history', () => {
  const b = browser('https://localhost/app/review?view=grades')
  b.navigate('/app/review?view=grades')
  assert.equal(b.calls.length, 0)
  assert.deepEqual(b.events, ['popstate'])
})

test('replacement navigation preserves replace semantics and destination', () => {
  const b = browser('https://localhost/app/review?view=grades')
  b.navigate('/app/assignments', true)
  assert.deepEqual(b.calls, [{method:'replaceState', path:'/app/assignments'}])
  assert.equal(b.location.pathname, '/app/assignments')
})
