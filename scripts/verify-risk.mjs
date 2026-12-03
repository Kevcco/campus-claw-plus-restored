import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// A single public entry point; Python owns bounded resources and cleanup.
const python = process.platform === 'win32' ? 'python' : 'python3'
const script = fileURLToPath(new URL('./verify_risk.py', import.meta.url))
const child = spawn(python, ['-X', 'utf8', script, ...process.argv.slice(2)], { stdio: 'inherit' })
child.on('error', () => { console.error('Risk verifier could not start Python'); process.exitCode = 1 })
child.on('exit', (code, signal) => { process.exitCode = signal ? 1 : (code ?? 1) })
