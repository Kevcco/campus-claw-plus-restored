import assert from 'node:assert/strict'
import test from 'node:test'
import { requireClassroomScenarios } from './classroom-security-receipt.mjs'

test('FS-SC-07 requires every successful scenario from the same candidate',()=>{
  const candidate='123456abcdef'
  const rows=Array.from({length:8},(_,index)=>({id:'FS-SC-0'+(index+1),exit_code:0,candidate}))
  requireClassroomScenarios(rows,candidate)
  assert.throws(()=>requireClassroomScenarios(rows.slice(1),candidate),/Incomplete/)
  assert.throws(()=>requireClassroomScenarios([rows[1],...rows.slice(1)],candidate),/duplicate/)
  assert.throws(()=>requireClassroomScenarios([{...rows[0],exit_code:1},...rows.slice(1)],candidate),/failed/)
  assert.throws(()=>requireClassroomScenarios([{...rows[0],candidate:'000000000000'},...rows.slice(1)],candidate),/mismatch/)
})
