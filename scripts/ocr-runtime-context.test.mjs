import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,symlinkSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {validateContextTree,loadRuntimeInputContract,preparationUser} from './ocr-runtime-context.mjs'

test('DI-SC-19 Linux extraction retains caller ownership without running as root',()=>{
  assert.equal(preparationUser('linux',1001,1001),'1001:1001')
  assert.equal(preparationUser('linux',1234,4567),'1234:4567')
  assert.equal(preparationUser('linux',0,0),'65532:65532')
  assert.equal(preparationUser('win32',undefined,undefined),'65532:65532')
  assert.throws(()=>preparationUser('linux',-1,1001))
  assert.throws(()=>preparationUser('linux',1001,-1))
})

test('DI-SC-19 frozen public bundle matches the exact current 12 application sources',()=>{
  const {profile,context,baseContext,originalMembers}=loadRuntimeInputContract()
  assert.equal(profile.member_count,109)
  assert.equal(baseContext,'output/ocr-default-runtime/production/context-f322fe18275a')
  assert.equal(context,baseContext+'-system-20261202')
  for(const [name,spec] of Object.entries(originalMembers))if(name!=='Dockerfile')assert.deepEqual(profile.members[name],spec)
  assert.notEqual(profile.members.Dockerfile.sha256,originalMembers.Dockerfile.sha256)
})

test('DI-SC-19 cached public build context rejects corruption, missing/extra files and links',async t=>{
  const root=mkdtempSync(join(tmpdir(),'campus-ocr-context-'))
  const expected={'code/main.py':{bytes:5,sha256:createHash('sha256').update('print').digest('hex')}}
  try {
    for(const attack of ['valid','corrupt','missing','extra','link'])await t.test(attack,()=>{
      const dir=join(root,attack);mkdirSync(join(dir,'code'),{recursive:true})
      writeFileSync(join(dir,'code/main.py'),'print')
      if(attack==='corrupt')writeFileSync(join(dir,'code/main.py'),'PRINT')
      if(attack==='missing')rmSync(join(dir,'code/main.py'))
      if(attack==='extra')writeFileSync(join(dir,'.env'),'forbidden fixture')
      if(attack==='link')symlinkSync(join(root,'valid'),join(dir,'other'),'junction')
      if(attack==='valid')assert.equal(validateContextTree(dir,expected),1)
      else assert.throws(()=>validateContextTree(dir,expected),{name:'AssertionError'})
    })
  }finally{
    // Only this exact mkdtemp path is owned; no discovered/cache/user paths.
    assert.ok(root.startsWith(join(tmpdir(),'campus-ocr-context-')))
    rmSync(root,{recursive:true,force:true})
  }
})
