import test from 'node:test'
import assert from 'node:assert/strict'
import {classroomTime,fullClassroomTime} from '../src/components/time.ts'
test('classroom display uses Shanghai midnight and preserves year boundaries',()=>{
  const now=new Date('2026-11-30T18:00:00Z')
  assert.equal(classroomTime('2026-12-07T12:00:00Z',now),'12月7日 20:00')
  assert.equal(classroomTime('2026-12-31T16:00:00Z',now),'2027年1月1日 00:00')
  assert.equal(classroomTime('2025-12-31T16:00:00Z',now),'1月1日 00:00')
  assert.equal(classroomTime('invalid',now),'时间未知')
  assert.match(fullClassroomTime('2026-12-07T12:00:09Z'),/20:00:09.*北京时间/)
})
