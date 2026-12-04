import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

// Use the default Compose file with synthetic interpolation values. config --quiet
// resolves the service env files without creating containers or reading a project wallet.
export function verifyBatchEnvFiles() {
  const directory = mkdtempSync(join(tmpdir(), 'campus-batch-config-'))
  const names = ['admin.env', 'backend.env', 'model-backend.env', 'model-gateway.env']
  const environment = {
    ...process.env, IDENTITY_STATE_DIR: directory, HTTP_PORT: '8080',
    IDENTITY_PROXY_IP: '192.0.2.2', IDENTITY_PROXY_NETWORK: 'batch-config-probe',
    IDENTITY_HTTPS_HOST: 'campus.test', IDENTITY_HTTPS_PORT: '8443',
    HTTPS_CERT_FILE: join(directory, 'cert.pem'), HTTPS_KEY_FILE: join(directory, 'key.pem'),
    DOCUMENT_PARSER_URL: 'http://document-parser:8091', DOCUMENT_PARSER_TOKEN: 'fixture',
    DOCUMENT_OCR_URL: 'http://document-ocr:8092', DOCUMENT_OCR_TOKEN: 'fixture',
  }
  const configure = () => {
    const result = spawnSync('docker', ['compose', '--project-name', 'campus-batch-config',
      '--env-file', join(directory, 'compose.env'), '--file', resolve('compose.yaml'),
      '--profile', 'tools', 'config', '--quiet'], { env: environment, encoding: 'utf8', timeout: 15000 })
    if (result.error) throw result.error
    assert.ok(Number.isInteger(result.status), 'Compose configuration process interrupted')
    return result
  }
  try {
    for (const name of ['compose.env', ...names]) writeFileSync(join(directory, name), '')
    assert.equal(configure().status, 0, 'Complete synthetic Compose configuration must resolve')
    const missing = {}
    for (const name of names) {
      const file = join(directory, name)
      unlinkSync(file)
      const result = configure()
      assert.notEqual(result.status, 0, 'Missing env file accepted: ' + name)
      assert.ok(result.stderr.replaceAll('\\', '/').includes(file.replaceAll('\\', '/')),
        'Compose must identify the exact missing file: ' + name)
      missing[name] = result.status
      writeFileSync(file, '')
    }
    assert.equal(configure().status, 0, 'Restored configuration must resolve')
    return { complete: 0, missing, restored: 0 }
  } finally {
    assert.equal(dirname(directory), resolve(tmpdir()))
    rmSync(directory, { recursive: true, force: true })
  }
}
