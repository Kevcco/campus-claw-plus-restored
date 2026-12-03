import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { cp, lstat, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build, context } from 'esbuild'

const root = fileURLToPath(new URL('.', import.meta.url))
const dist = resolve(root, 'dist')
const publicDir = resolve(root, 'public')
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
}

function sourceOptions(mode) {
  const production = mode === 'build'
  return {
    absWorkingDir: root,
    entryPoints: { [mode === 'samples' ? 'samples' : 'app']: mode === 'samples' ? 'src/samples/main.tsx' : 'src/main.tsx' },
    bundle: true,
    format: 'esm',
    target: 'es2022',
    charset: 'utf8',
    outdir: dist,
    entryNames: 'assets/[name]-[hash]',
    assetNames: 'assets/[name]-[hash]',
    loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file' },
    minify: production,
    write: false,
    define: {
      'process.env.NODE_ENV': JSON.stringify(production ? 'production' : 'development'),
      __SAMPLES_BUILD__: String(mode === 'samples'),
      __LEARNING_BUILD__: String(mode !== 'samples' && process.env.CAMPUS_LEARNING_UI === '1'),
    },
  }
}

async function filesFromBuild(result, mode) {
  const files = new Map()
  for (const file of result.outputFiles) {
    const name = relative(dist, file.path).split(sep).join('/')
    assert.match(name, /^assets\/[\w.-]+$/)
    files.set('/' + name, file.contents)
  }
  const js = [...files.keys()].find(name => name.endsWith('.js'))
  const css = [...files.keys()].find(name => name.endsWith('.css'))
  assert.ok(js && css)
  const name = mode === 'samples' ? 'samples.html' : 'index.html'
  const html = await readFile(join(root, name), 'utf8')
  const script = mode === 'samples' ? '/src/samples/main.tsx' : '/src/main.tsx'
  const anchor = `<script type="module" src="${script}"></script>`
  assert.ok(html.includes(anchor), 'HTML entry module is missing')
  files.set('/' + name, html.replace(anchor,
    `<link rel="stylesheet" href="${css}" /><script type="module" src="${js}"></script>`))
  return files
}

export async function buildApp() {
  const files = await filesFromBuild(await build(sourceOptions('build')), 'build')
  try {
    const info = await lstat(dist)
    assert.ok(info.isDirectory() && !info.isSymbolicLink())
    assert.equal(await realpath(dist), join(await realpath(root), 'dist'))
    await rm(dist, { recursive: true })
  } catch (error) { if (error.code !== 'ENOENT') throw error }
  await mkdir(join(dist, 'assets'), { recursive: true })
  await cp(publicDir, dist, { recursive: true })
  await Promise.all([...files].map(([name, data]) => writeFile(join(dist, name.slice(1)), data)))
}

export async function startPreview({ mode = 'development', port = 5173 } = {}) {
  assert.ok(['development', 'samples', 'preview'].includes(mode))
  let files
  let watcher
  if (mode !== 'preview') {
    files = await filesFromBuild(await build(sourceOptions(mode)), mode)
    watcher = await context({ ...sourceOptions(mode), plugins: [{
      name: 'serve-build-outputs',
      setup(instance) {
        instance.onEnd(async result => {
          if (!result.errors.length) files = await filesFromBuild(result, mode)
        })
      },
    }] })
    await watcher.watch()
  } else {
    await readFile(join(dist, 'index.html'))
  }
  const favicon = await readFile(join(mode === 'preview' ? dist : publicDir, 'favicon.svg'))
  const server = createServer(async (request, response) => {
    const pathname = (request.url ?? '/').split('?', 1)[0]
    const content = async () => {
      if (pathname === '/favicon.svg') return { path: pathname, bytes: favicon }
      if (mode === 'samples' && (pathname === '/' || pathname === '/samples.html')) {
        return { path: '/samples.html', bytes: files.get('/samples.html') }
      }
      // Never expose source files, test fixtures or arbitrary disk paths.
      const asset = /^\/assets\/[\w.-]+\.(js|css)$/.test(pathname)
      if (asset && mode === 'preview') {
        return { path: pathname, bytes: await readFile(join(dist, pathname.slice(1))) }
      }
      if (asset) return { path: pathname, bytes: files.get(pathname) }
      if (mode === 'samples' || pathname.startsWith('/api/') ||
        !/^\/(?:[\w-]+\/)*[\w-]*$/.test(pathname) || pathname.startsWith('/src/')) return
      return { path: '/index.html', bytes: mode === 'preview'
        ? await readFile(join(dist, 'index.html')) : files.get('/index.html') }
    }
    try {
      if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405).end(); return }
      const file = await content()
      if (!file?.bytes) { response.writeHead(404).end(); return }
      response.writeHead(200, { 'Content-Type': mime[extname(file.path)], 'Cache-Control': 'no-store' })
      response.end(request.method === 'HEAD' ? undefined : file.bytes)
    } catch { response.writeHead(404).end() }
  })
  try {
    await new Promise((accept, reject) => {
      server.once('error', reject)
      server.listen(port, '127.0.0.1', accept)
    })
  } catch (error) { await watcher?.dispose(); throw error }
  return {
    port: server.address().port,
    async close() {
      await Promise.all([
        new Promise((accept, reject) => server.close(error => error ? reject(error) : accept())),
        watcher?.dispose(),
      ])
    },
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [mode = 'development', flag, value] = process.argv.slice(2)
  if (mode === 'build') await buildApp()
  else {
    assert.ok(flag === undefined || (flag === '--port' && /^\d+$/.test(value)))
    const preview = await startPreview({ mode, port: flag === '--port' ? Number(value) : mode === 'samples' ? 5174 : 5173 })
    console.log(`http://127.0.0.1:${preview.port}`)
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void preview.close())
  }
}
