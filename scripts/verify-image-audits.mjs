import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, realpathSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { acquireLock, runSequence, runStage } from './gate-runner.mjs'

export const scanner = 'aquasec/trivy@sha256:8f6bb947dbc528902e11f2f5be52f7b519f6a39d5d148f41166f2040499768fb'
export const databaseArgs = ['--db-repository', 'ghcr.io/aquasecurity/trivy-db:2',
  '--db-repository', 'mirror.gcr.io/aquasec/trivy-db:2']
const workspace = realpathSync('.')
const workspaceId = createHash('sha256').update(process.platform === 'win32' ? workspace.toLowerCase() : workspace).digest('hex').slice(0, 16)
const databaseVolume = `campus-trivy-db-${workspaceId}`
export const parserDatabaseVolume = `campus-trivy-parser-db-${workspaceId}`
export const parserDatabaseLock = resolve('output/verification/trivy-parser-db.lock')

export function auditCache(runId, prepared = process.argv[2] === '--prepared-db') {
  const owned = !prepared
  return { volume: owned ? `${runId}-cache` : databaseVolume, owned }
}

// IDF-SC-17 / DO-SC-04: share the database, then scan every actual image.
async function main(args) {
  const prepareOnly = args.length === 1 && args[0] === '--prepare-only'
  const auditSinceArg = args.find(a => a.startsWith('--current-audit-since='))
  const retainedOnly = args.length === 2 && args.includes('--retained8-only') && auditSinceArg !== undefined
  const withSchema8=args.includes('--with-schema8')
  const retainImages = args.includes('--retain-images')&&args.every(a=>['--retain-images','--with-schema8'].includes(a))&&new Set(args).size===args.length
  if(withSchema8&&!retainImages)throw new Error('Schema8 audit requires retained original7 artifacts')
  if (args.length && !prepareOnly && !retainImages && !retainedOnly) throw new Error('Unexpected image audit arguments')
  mkdirSync('output/verification', { recursive: true })
  const release = acquireLock(resolve('output/verification/trivy-db.lock'))
  const controller = new AbortController()
  const cancel = () => controller.abort()
  process.on('SIGINT', cancel)
  process.on('SIGTERM', cancel)
  const container = 'campus-trivy-db-prep-' + randomBytes(6).toString('hex')
  let releaseParser
  try {
    if (prepareOnly) releaseParser = acquireLock(parserDatabaseLock)
    const sources = prepareOnly ? ['--db-repository', 'public.ecr.aws/aquasecurity/trivy-db:2', ...databaseArgs] : databaseArgs
    const auditSince = new Date().toISOString()
    const steps = retainedOnly ? [] : [{ name: 'prepare Trivy vulnerability database', command: 'docker', timeoutMs: prepareOnly ? 910000 : 190000,
      args: ['run', '--rm', '--name', container, '-v', `${databaseVolume}:/root/.cache/trivy`, scanner,
        'image', '--download-db-only', ...sources, '--no-progress', '--timeout', prepareOnly ? '15m' : '3m'] }]
    if (retainedOnly) {
      rmSync(resolve('output/schema8-image-verify/results.json'), { force: true })
      steps.push({name:'verify-schema8-images.mjs',command:process.execPath,
        args:['scripts/verify-schema8-images.mjs','--prepared-db',auditSinceArg,'--retain-images'],timeoutMs:300000})
    } else if (prepareOnly) {
      steps.push({ name: 'prepare independent parser vulnerability database', command: 'docker', timeoutMs: 910000,
        args: ['run', '--rm', '--name', container + '-parser', '-v', `${parserDatabaseVolume}:/root/.cache/trivy`, scanner,
          'image', '--download-db-only', ...sources, '--no-progress', '--timeout', '15m'] })
    } else {
      // If preparation fails, earlier reports cannot stand in for this run.
      for (const path of ['mysql-image-verify/results.json', 'mysql-image-verify/mysql.json',
        'application-image-verify/results.json', 'application-image-verify/backend.json',
        'application-image-verify/admin.json', 'application-image-verify/frontend.json', 'application-image-verify/document-parser.json','application-image-verify/document-ocr.json','schema8-image-verify/results.json']) {
        rmSync(resolve('output', path), { force: true })
      }
      for (const script of ['verify-mysql-image.mjs', 'verify-application-images.mjs']) {
        steps.push({ name: script, command: process.execPath, args: [`scripts/${script}`, '--prepared-db', ...(retainImages ? ['--retain-images'] : [])], timeoutMs: 540000 })
      }
      if(withSchema8)steps.push({name:'verify-schema8-images.mjs',command:process.execPath,args:['scripts/verify-schema8-images.mjs','--prepared-db','--current-audit-since='+auditSince,...(retainImages?['--retain-images']:[])],timeoutMs:300000})
    }
    const options = { signal: controller.signal, onStart: name => console.log(name) }
    const prepared = prepareOnly ? await Promise.all(steps.map(step => runStage(step, options))) : null
    const result = prepareOnly ? { results: prepared, notRun: [], exitCode: prepared.find(stage => stage.exitCode !== 0)?.exitCode ?? 0 }
      : await runSequence(steps, options)
    for (const stage of result.results) console.log(`${stage.name}: ${stage.reason}, exit=${stage.exitCode}`)
    if (result.notRun.length) console.error('Image audits not run: ' + result.notRun.join(', '))
    process.exitCode = result.exitCode
  } finally {
    for (const name of retainedOnly ? [] : [container, ...(prepareOnly ? [container + '-parser'] : [])]) {
      const cleanup = spawnSync('docker', ['rm', '-f', name], { encoding: 'utf8', timeout: 10000 })
      if (cleanup.status !== 0 && !(cleanup.stderr ?? '').includes('No such container')) {
        console.error('Could not remove the database preparation container')
        process.exitCode = 1
      }
    }
    process.off('SIGINT', cancel)
    process.off('SIGTERM', cancel)
    releaseParser?.()
    release()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2))
