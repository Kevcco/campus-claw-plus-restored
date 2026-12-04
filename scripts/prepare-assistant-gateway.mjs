import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { prepareDefaultGatewayContext } from './model-gateway-context.mjs'

const base = prepareDefaultGatewayContext({ checkOnly: true })
const additions = ['generation.py', 'generation_main.py', 'vision.py', 'personal_models.py']
const fingerprint = createHash('sha256').update(base.digest)
for (const file of additions) fingerprint.update(readFileSync('model-service/' + file))
const visionProfile = 'docs/contracts/assistant-v1/qwen3-vl-plus.profile.json'
fingerprint.update(readFileSync(visionProfile))
const target = resolve('output/model-gateway-assistant/context-' + fingerprint.digest('hex').slice(0, 12))
mkdirSync(target, { recursive: true })
for (const { name, path } of base.sources) {
  if (name !== 'Dockerfile') copyFileSync(path, resolve(target, name))
}
for (const name of additions) copyFileSync('model-service/' + name, resolve(target, name))
copyFileSync(visionProfile,resolve(target,'vision-profile.json'))
const original = readFileSync('model-service/Dockerfile', 'utf8')
const dockerfile = original.replace('gateway_main.py profile-v1.json /app/', 'gateway_main.py generation.py generation_main.py vision.py personal_models.py vision-profile.json profile-v1.json /app/')
  .replace('"/app/gateway_main.py"]', '"/app/generation_main.py"]')
assert.notEqual(original, dockerfile)
writeFileSync(resolve(target, 'Dockerfile'), dockerfile)
assert.deepEqual(readdirSync(target).sort(), [...base.sources.map(({ name }) => name), ...additions,'vision-profile.json'].sort())
console.log(target)
