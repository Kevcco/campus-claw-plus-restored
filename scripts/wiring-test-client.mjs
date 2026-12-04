import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const profiles = {
  identity: ['integration', '', '60s'],
  documents: ['integration,documenthttp', 'TestDocumentHTTPProduction', '100s'],
  worker: ['integration,documentruntime', 'TestDocumentProductionWorker', '120s'],
  ocr: ['integration,ocrruntime', 'TestOCRRuntimeProduction', '90s'],
  semantic: ['integration,semanticdefault', 'TestSemanticDefaultProduction', '30s'],
}

// Compile each original Go build-tag set once in this disposable project.
// Each fault or recovery phase still starts a fresh process on its own network.
export function wiringTestClient({ directory, goArgs, goImage, run }) {
  const bin = resolve(directory, 'wiring-clients')
  mkdirSync(bin, {mode:0o700})
  const built = new Map()
  const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex')
  return (label, profile, args, timeout=300000) => {
    const [tags, name, duration] = profiles[profile]
    const start = performance.now()
    const path = resolve(bin, profile)
    if (!built.has(profile)) {
      run('build Go verification client '+profile, [...goArgs,'--network','none','--mount',
        'type=bind,source='+bin+',target=/wiring-bin',goImage,'go','test','-c','-tags='+tags,
        '-o','/wiring-bin/'+profile,'./internal/integration/wiring'], {timeout})
      built.set(profile,sha(path))
    }
    assert.equal(sha(path),built.get(profile),'Current-run test executable changed')
    const remaining = timeout-Math.ceil(performance.now()-start)
    assert.ok(remaining>0,'Wiring phase deadline exhausted')
    return run(label,['run','--rm',...args,'--mount','type=bind,source='+bin+',target=/wiring-bin,readonly',
      '--mount','type=bind,source='+resolve('backend')+',target=/src,readonly','-w','/src/internal/integration/wiring',
      goImage,'/wiring-bin/'+profile,'-test.count=1','-test.v','-test.timeout='+duration,
      ...(name?['-test.run=^'+name+'$']:[])],{timeout:remaining})
  }
}
