import test from 'node:test'
import assert from 'node:assert/strict'
import {workspaceClient} from '../frontend/src/learning/workspace.ts'
import {readFileSync,existsSync} from 'node:fs'

test('OWR removed clients are unavailable and review rechecks remain usable',async()=>{
 const calls=[];const client=workspaceClient(async(path)=>{calls.push(path);return []})
 assert.equal(client.courses,undefined);assert.equal(client.teaching,undefined)
 await client.rechecks.list('2',2,'1');assert.deepEqual(calls,['/api/v1/learning-workspace/rechecks/from/2/2/1'])
})
test('OWR current application has no retired navigation or filter controls',()=>{
 const app=readFileSync('frontend/src/pages/App.tsx','utf8'),assistant=readFileSync('frontend/src/learning/Assistant.tsx','utf8')
 for(const text of ['CourseWorkspace','TeachingWorkspace','CourseFilter','/app/courses','/app/teaching'])assert.ok(!app.includes(text),text)
 assert.ok(!assistant.includes('ContextSelector'));assert.ok(!assistant.includes('context:{'))
 for(const name of ['TeachingWorkspace.tsx','CourseContexts.tsx','teaching.ts','courses.ts'])assert.equal(existsSync('frontend/src/learning/'+name),false)
})
