import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { checkedProcess } from './independent-checks.mjs'

export const shutdownCases = ['idle', 'active', 'closed-stdout', 'slow-header', 'slow-body']

// DI-SC-14/19: real Linux PID1 and worker; no daemon-thread shortcut or relaxed stop budget.
export async function verifyParserShutdown(imageId, { cases = shutdownCases, runProcess = checkedProcess } = {}) {
  assert.match(imageId, /^sha256:[a-f0-9]{64}$/)
  assert.ok(cases.length && new Set(cases).size === cases.length && cases.every(name => shutdownCases.includes(name)))
  const token = randomBytes(32).toString('base64url')
  const results = []
  const command = async (args, timeout = 10000) => {
    const result = await runProcess('docker', args, timeout)
    // A child-process error can contain its argv; never retain the test token.
    for (const key of ['stdout', 'stderr']) result[key] = result[key].replaceAll(token, '<redacted>')
    if (result.error) result.error.message = result.error.message.replaceAll(token, '<redacted>')
    return result
  }
  for (const mode of cases) {
    const name = 'campus-parser-stop-' + randomBytes(6).toString('hex')
    const row = { mode, container: name, exit_code: 1 }
    const clientName = name + '-client'
    let clientStarted, clientCreated = false
    try {
      const start = await command(['run', '-d', '--name', name, '--network', 'none', '--read-only',
        '--user', '65532:65532', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
        '--memory', '512m', '--memory-swap', '512m', '--cpus', '1', '--pids-limit', '32',
        '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m', '-e', 'DOCUMENT_PARSER_TOKEN=' + token,
        '--mount', `type=bind,source=${resolve('document-parser/test_shutdown_worker.py')},target=/app/worker.py,readonly`,
        '--entrypoint', 'python', imageId, '-B', '-I', '/app/server.py'])
      assert.equal(start.status, 0, 'Shutdown fixture failed to start')
      let health
      for (let i = 0; i < 20; i++) {
        health = await command(['exec', name, 'python', '-B', '-I', '/app/health.py'])
        if (health.status === 0) break
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      assert.equal(health.status, 0, 'Shutdown fixture never became healthy')
      if (mode !== 'idle') {
        // An exec client dies with the server's PID namespace before it can
        // consume the shutdown response. Share only the isolated network namespace.
        clientStarted = performance.now()
        const client = await command(['run', '-d', '--name', clientName,
          '--network', 'container:' + name, '--read-only', '--user', '65532:65532',
          '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
          '--memory', '64m', '--memory-swap', '64m', '--cpus', '0.25', '--pids-limit', '16',
          '--tmpfs', '/tmp:rw,noexec,nosuid,size=1m', '-e', 'DOCUMENT_PARSER_TOKEN=' + token,
          '--mount', `type=bind,source=${resolve('document-parser/test_shutdown_client.py')},target=/tests/client.py,readonly`,
          '--entrypoint', 'python', imageId, '-B', '-I', '/tests/client.py', mode])
        clientCreated = true
        assert.equal(client.status, 0, 'Independent shutdown client failed to start')
        let ready
        for (let i = 0; i < 20; i++) {
          ready = await command(['exec', mode.startsWith('slow-') ? clientName : name, 'test', '-s', '/tmp/shutdown-ready'])
          if (ready.status === 0) break
          await new Promise(resolve => setTimeout(resolve, 100))
        }
        assert.equal(ready.status, 0, 'No real in-flight request was observed')
      }
      const started = performance.now()
      assert.equal((await command(['kill', '--signal', 'TERM', name])).status, 0)
      const wait = await command(['wait', name], mode.startsWith('slow-') ? 9000 : 4000)
      row.stop_duration_ms = Math.round(performance.now() - started)
      assert.equal(wait.status, 0, 'PID1 did not stop inside the existing grace period')
      assert.equal(wait.stdout.trim(), '0', 'Docker command success cannot replace clean process exit')
      const state = await command(['inspect', '--format', '{{json .State}}', name])
      assert.equal(state.status, 0)
      const actual = JSON.parse(state.stdout)
      row.process_exit = actual.ExitCode
      row.oom = actual.OOMKilled
      assert.equal(actual.ExitCode, 0)
      assert.equal(actual.OOMKilled, false)
      if (clientCreated) {
        const remaining = Math.floor(18000 - (performance.now() - clientStarted))
        assert.ok(remaining > 0, 'Original client deadline expired')
        const waitClient = await command(['wait', clientName], remaining)
        assert.equal(waitClient.status, 0, 'In-flight client exceeded its original deadline')
        assert.equal(waitClient.stdout.trim(), '0', 'In-flight request did not terminate with its required response')
        const response = await command(['logs', clientName])
        assert.equal(response.status, 0)
        row.response = JSON.parse(response.stdout)
        assert.equal(row.response.safe_response, true)
        if (mode === 'active' || mode === 'closed-stdout') {
          assert.equal(row.response.status, 503)
          assert.deepEqual(row.response.payload, {status:'failed', failure_reason:'worker_interrupted'})
        } else assert.equal(row.response.status, 400)
      }
      row.exit_code = 0
    } catch (error) {
      row.error = error.message.replaceAll(token, '<redacted>')
    } finally {
      if (clientCreated) {
        const cleanupClient = await command(['rm', '-f', clientName])
        row.client_cleanup_exit = cleanupClient.status
        if (cleanupClient.status !== 0) row.exit_code = 1
      }
      const cleanup = await command(['rm', '-f', name])
      row.cleanup_exit = cleanup.status
      if (cleanup.status !== 0) row.exit_code = 1
    }
    results.push(row)
  }
  return { exit_code: results.every(row => row.exit_code === 0) ? 0 : 1,
    image_id: imageId, groups: results.length, results,
    scope: 'actual PID1 shutdown, controlled real worker cancellation and slow sockets; not OCR quality or full gate' }
}
