import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
test('DI-SC-20 real browser consumes flat public citations and rejects every provenance drift',()=>{
  const r=spawnSync('python',['-B','scripts/semantic_browser_citation_test.py'],{encoding:'utf8',timeout:30000,windowsHide:true,env:{...process.env,PYTHONUTF8:'1'}})
  assert.equal(r.status,0,r.stdout+r.stderr)
  assert.match(r.stderr,/Ran 2 tests/)
})
