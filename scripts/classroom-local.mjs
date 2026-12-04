import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'

const root = fileURLToPath(new URL('../', import.meta.url))
const folder = join(root, 'output', 'classroom-local')
const action = process.argv[2] ?? 'open'
if (!['open', 'start', 'status'].includes(action)) throw new Error('Use open, start or status')
if (!existsSync(join(folder, 'site.json'))) {
  console.error('当前本机课堂尚未配置。请先完成 Docker 课堂部署。')
  process.exit(1)
}
const site = JSON.parse(readFileSync(join(folder, 'site.json'), 'utf8'))
if (!/^https:\/\/localhost:[1-9][0-9]{3,4}$/.test(site.origin)) throw new Error('Invalid local classroom address')
if (action !== 'open') {
  const operation = action === 'start' ? ['up', '-d', '--no-build', '--pull', 'never', '--wait'] : ['ps']
  const result = spawnSync('docker', ['compose', '-f', join(folder, 'compose.yaml'), ...operation], { cwd: root, stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
console.log('浏览器访问 ' + site.origin + '/app')
console.log('登录账号保存在 ' + join(folder, '登录信息.txt'))
if (action === 'open') {
  const opened = spawnSync('powershell.exe', ['-NoProfile', '-Command', "Start-Process -FilePath '" + site.origin + "/app'"], { windowsHide: true, stdio: 'inherit' })
  if (opened.status !== 0) process.exit(opened.status ?? 1)
  const accounts = spawn('notepad.exe', [join(folder, '登录信息.txt')], { detached: true, stdio: 'ignore' })
  accounts.unref()
}
