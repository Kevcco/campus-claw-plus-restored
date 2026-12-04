import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, rmdirSync } from 'node:fs'
import { resolve } from 'node:path'

// All backup phases use the same package and tags. Each phase still runs the
// test binary in its own container against that suite's disposable database.
export function migrationTestClient({ directory, id, fixtures, evidence, goImage, modules, docker, run }) {
  const bin = resolve(directory, id + '-client')
  const path = resolve(bin, 'migration.test')
  const source = 'type=bind,source=' + resolve('backend') + ',target=/src,readonly'
  const limits = ['--memory', '512m', '--cpus', '1']
  const digest = () => createHash('sha256').update(readFileSync(path)).digest('hex')
  let owned = false
  let builtDigest
  return {
    execute(pattern, stage, variable = 'OCR_BACKUP_STAGE') {
      const started = performance.now()
      if (!builtDigest) {
        mkdirSync(bin)
        owned = true
        run('compile current OCR migration test client', ['run', '--rm', '--network', 'none', ...limits,
          '-e', 'GOTOOLCHAIN=local', '--mount', source, '--mount', 'type=bind,source=' + bin + ',target=/out',
          ...(modules ? ['-v', 'campus-claw-plus-go-modules:/go/pkg/mod'] : []),
          '-v', 'campus-claw-plus-go-cache:/root/.cache/go-build', '-w', '/src', goImage,
          'go', 'test', '-c', '-tags=ocrmigration', '-o', '/out/migration.test', './internal/integration/ocrmigration'],
          undefined, 180000)
        builtDigest = digest()
      }
      assert.equal(digest(), builtDigest, 'Migration test binary changed during this suite')
      const remaining = 180000 - Math.ceil(performance.now() - started)
      assert.ok(remaining > 0, 'OCR migration phase deadline exhausted')
      return docker(['run', '--rm', '--network', 'container:' + id, ...limits, '-e', 'MYSQL_PWD',
        '-e', 'GOTOOLCHAIN=local', ...(stage ? ['-e', variable + '=' + stage] : []),
        '--mount', source, '--mount', 'type=bind,source=' + fixtures + ',target=/fixtures,readonly',
        '--mount', 'type=bind,source=' + evidence + ',target=/evidence',
        '--mount', 'type=bind,source=' + bin + ',target=/out,readonly', '-w', '/src/internal/integration/ocrmigration',
        goImage, '/out/migration.test', '-test.count=1', '-test.timeout=120s', '-test.v', '-test.run=' + pattern],
        undefined, remaining)
    },
    cleanup() {
      if (owned) {
        rmSync(path, { force: true })
        rmdirSync(bin)
      }
    }
  }
}
