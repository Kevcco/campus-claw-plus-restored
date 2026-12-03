import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdirSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {projectPrefixConfig,projectPrefixRuleId} from './public-secret-prefix.mjs'

test('DO-SC-04/13 real scanner supplements a reproducible stopword miss and fails if that protection is removed',()=>{
 const root=resolve('output/public-secret-prefix-'+randomBytes(6).toString('hex'))
 const fixture=resolve(root,'fixture');mkdirSync(fixture,{recursive:true})
 const binary=resolve('output/tools/gitleaks-8.30.1/'+(process.platform==='win32'?'gitleaks.exe':'gitleaks'))
 const config=resolve(root,'extra.toml'),ignore=resolve(root,'ignore'),secret=resolve(fixture,'synthetic.txt')
 writeFileSync(config,projectPrefixConfig);writeFileSync(ignore,'')
 const key='sk-proj-'+randomBytes(24).toString('hex')+'geN-'+randomBytes(24).toString('hex')
 writeFileSync(secret,'OPENAI_API_KEY='+JSON.stringify(key)+'\n')
 const run=(label,chosen,expected)=>{
  const report=resolve(root,label+'.json')
  const result=spawnSync(binary,['dir','.', '--config='+chosen,'--gitleaks-ignore-path='+ignore,'--no-banner','--redact=100','--report-path='+report],{cwd:fixture,encoding:'utf8',timeout:10000,maxBuffer:1<<20})
  writeFileSync(resolve(root,label+'.txt'),(result.stdout??'')+(result.stderr??''))
  assert.equal(result.status,expected,label)
  return JSON.parse(readFileSync(report))
 }
 try{
  assert.equal(run('upstream-known-gap',resolve('.gitleaks.toml'),0).length,0)
  assert.equal(run('additional-rejects',config,1)[0].RuleID,projectPrefixRuleId)
  const guard='{64,}';assert.equal(projectPrefixConfig.split(guard).length,2)
  writeFileSync(config,projectPrefixConfig.replace(guard,'{200,}'))
  assert.throws(()=>run('guard-removed-red',config,1))
  writeFileSync(config,projectPrefixConfig)
  assert.equal(run('guard-restored',config,1)[0].RuleID,projectPrefixRuleId)
 }finally{unlinkSync(secret)}
 assert.equal(run('synthetic-removed',config,0).length,0)
 assert.equal(run('original-restored',resolve('.gitleaks.toml'),0).length,0)
})
