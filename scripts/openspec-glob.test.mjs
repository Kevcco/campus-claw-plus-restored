import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { resolveArtifactOutputs } from '../node_modules/@fission-ai/openspec/dist/core/artifact-graph/outputs.js'

test('FPS OpenSpec artifact discovery retains sorting, file filtering and path containment', async t => {
  const parent = await mkdtemp(join(tmpdir(), 'campus-openspec-'))
  t.after(() => rm(parent, { recursive: true, force: true }))
  const change = join(parent, 'change')
  const outside = join(parent, 'outside')
  const paths = ['specs/a/spec.md', 'specs/nested/b/spec.md', 'specs/.hidden/spec.md', 'specs/z/readme.txt']
  for (const name of paths) {
    const path = join(change, name)
    await mkdir(join(path, '..'), { recursive: true })
    await writeFile(path, name)
  }
  const wanted = await Promise.all(paths.slice(0, 2).map(name => realpath(join(change, name))))
  assert.deepEqual(resolveArtifactOutputs(change, 'specs/**/spec.md'), wanted)
  await symlink(join(change, 'specs/nested'), join(change, 'specs/in-tree'), 'junction')
  assert.deepEqual(resolveArtifactOutputs(change, 'specs/**/spec.md'), wanted)
  await mkdir(outside)
  await writeFile(join(outside, 'spec.md'), 'outside')
  await symlink(outside, join(change, 'specs/out-of-tree'), 'junction')
  assert.throws(() => resolveArtifactOutputs(change, 'specs/**/spec.md'))
})
