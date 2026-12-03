import './classroom-journeys.test.mjs'
import './skill-import.test.mjs'
import './p0-workspace.test.mjs'
import './memory-receipts.test.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { createAuthClient, AuthError } from '../src/auth/client.ts'
import {parseTranscription} from '../src/assignments/contracts.ts'
import { suggestedReview, matchesSuggestion } from '../src/learning/adoptSuggestion.ts'

test('GQ-02 adopt only complete matching suggestions, preserve zero and fractional scores', () => {
 const grade={version:1,criteria:[{criterion_id:'1',max_score:10000,description:'过程'},{criterion_id:'2',max_score:5000,description:'结果'}],suggestion:{items:[{criterion_id:'2',score:125,max_score:5000,reason:'部分正确'},{criterion_id:'1',score:0,max_score:10000,reason:'未写过程'}],total_score:125,max_total:15000}}
 const value=suggestedReview(grade);assert.deepEqual(value.items,[{criterion_id:'1',score:0},{criterion_id:'2',score:125}]);assert.match(value.reason,/未写过程/);assert.match(value.reason,/部分正确/)
 assert.ok(matchesSuggestion({items:value.items,reason:value.reason},value))
 for(const edit of [g=>g.suggestion.items.pop(),g=>g.suggestion.items[0].score=-1,g=>g.suggestion.items[0].score=5001,g=>g.suggestion.items[0].score=1.1,g=>g.suggestion.items[0].criterion_id='1',g=>g.suggestion.items[0].max_score=5001,g=>g.suggestion.total_score++,g=>g.suggestion.items[0].reason=' ',g=>delete g.suggestion]){const g=structuredClone(grade);edit(g);assert.equal(suggestedReview(g),undefined)}
 const long=structuredClone(grade);long.suggestion.items.forEach(i=>i.reason='𠮷'.repeat(2000));const compact=suggestedReview(long);assert.ok(compact.abbreviated);assert.ok([...compact.reason].length<=2000);assert.match(compact.reason,/第 1 项/);assert.match(compact.reason,/第 2 项/);assert.match(compact.reason,/节选/);assert.equal(long.suggestion.items[0].reason.length,4000)
})
import { assignmentRoute, parseAssignment, parseSubmission, parseAccepted, parseTask, parsePage, validateCreate, validateSubmit, canCancel, canRetry, taskLabel } from '../src/assignments/contracts.ts'
const f = JSON.parse(readFileSync(new URL('../../docs/contracts/fixtures/assignment-semantic-cases.json', import.meta.url)))
test('VI-04 transcription response is closed and bounded',()=>{
 const row={state:'succeeded',version:2,text:'1+1=3',model_text:'1+1=3',reason:'',editable:true,available:true}
 assert.deepEqual(parseTranscription(row),row)
 for(const bad of [{...row,attempt_id:'private'},{...row,state:'done'},{...row,version:-1},{...row,text:'字'.repeat(20001)},{...row,editable:'yes'}])assert.throws(()=>parseTranscription(bad))
})
test('VI-04 client reads without mutation and saves an exact student version',async()=>{
 const row={state:'succeeded',version:2,text:'1+1=3',model_text:'1+1=3',reason:'',editable:true,available:true}
 const h=fixture([json(row),json({...row,state:'edited',version:3,text:'1+1=2'})]);await h.login()
 await h.client.assignments.transcription('a'.repeat(32))
 await h.client.assignments.transcription('a'.repeat(32),'edit',{version:2,text:'1+1=2'})
 const reads=h.calls.filter(c=>c.path.endsWith('/transcription'));assert.equal(reads.length,2);assert.equal(reads[0].method,'GET');assert.equal(reads[0].body,undefined);assert.equal(reads[1].method,'PUT');assert.deepEqual(JSON.parse(reads[1].body),{version:2,text:'1+1=2'})
})
const principal = (role = 'student') => ({ user_id: '4', class_id: '2', role, session_id: 'b'.repeat(32), session_version: 1, expires_at: '2030-01-01T00:00:00.000Z' })
const session = role => ({ access_token: 'synthetic-assignment-access', token_type: 'Bearer', expires_in: 900, principal: principal(role) })
const csrf = { csrf_token: 'c'.repeat(32) }
test('Attachment answers allow empty text only with valid original file IDs', () => {
  const input={answer:'',assignment_version:1,file_ids:['a'.repeat(32)]}
  assert.deepEqual(validateSubmit(input),input)
  for(const file_ids of [[],['invalid'],['a'.repeat(32),'a'.repeat(32)]]) assert.throws(()=>validateSubmit({...input,file_ids}))
  assert.throws(()=>validateSubmit({...input,answer:'x'.repeat(20001)}))
})
const json = (v, status = 200, headers = {}) => Response.json(v, { status, headers })
const denied = (status, code, headers) => json({ error: { code: code ?? ({400:'VALIDATION_ERROR',401:'UNAUTHENTICATED',403:'FORBIDDEN',404:'NOT_FOUND',409:'CONFLICT',413:'PAYLOAD_TOO_LARGE',429:'RATE_LIMITED',503:'DEPENDENCY_UNAVAILABLE',504:'UPSTREAM_TIMEOUT'})[status], message: '远端原值不应显示', fields: [], details: null }, request_id: 'a'.repeat(32) }, status, headers)
function fixture(queue, role = 'student') {
  const calls = [], responses = [json(session(role)), json(csrf), ...queue]
  const client = createAuthClient(async (path, init) => {
    calls.push({ path, ...init }); const next = responses.shift(); assert.ok(next, 'Unexpected network request')
    return typeof next === 'function' ? next(path, init) : next
  })
  return { client, calls, login: () => client.login('u', 'p') }
}
test('AFF-SC-01/02 contracts preserve original text and 19-digit string IDs', () => {
  assert.deepEqual(parseAssignment(f.Assignment), f.Assignment)
  assert.deepEqual(parseSubmission(f.Submission), f.Submission)
  assert.deepEqual(parseAccepted(f.SubmissionAccepted), f.SubmissionAccepted)
  assert.deepEqual(parseTask(f.Task), f.Task)
  assert.deepEqual(parsePage(f.AssignmentPage, 1, parseAssignment), f.AssignmentPage)
  assert.equal(validateSubmit({ answer: ' \r\n𠮷📚\t', assignment_version: 1 }).answer, ' \r\n𠮷📚\t')
  assert.equal(parseAssignment({ ...f.Assignment, id: '9223372036854775807' }).id, '9223372036854775807')
})
test('AFF-SC-01/03 field and encoded byte boundaries fail before transport', async () => {
  validateCreate({ ...f.AssignmentCreateRequest, title: '𠮷'.repeat(200) })
  validateSubmit({ answer: 'x'.repeat(20000), assignment_version: 1 })
  for (const body of [{...f.AssignmentCreateRequest,title:' '},{...f.AssignmentCreateRequest,title:'𠮷'.repeat(201)},{...f.AssignmentCreateRequest,description:'x'.repeat(20001)},{...f.AssignmentCreateRequest,deadline:'2030-02-30T00:00:00.000Z'}]) assert.throws(() => validateCreate(body))
  for (const answer of ['', '\ud800', 'x'.repeat(20001), '\u0000'.repeat(12000), '𠮷'.repeat(20000)]) assert.throws(() => validateSubmit({ answer, assignment_version: 1 }))
  const x = fixture([]); await x.login()
  await assert.rejects(x.client.assignments.submit(f.Assignment.id, {answer:'',assignment_version:1}, f.SubmissionIdempotencyKey), AuthError)
  await assert.rejects(x.client.assignments.list(0), AuthError)
  await assert.rejects(x.client.assignments.detail('9223372036854775808'), AuthError)
  await assert.rejects(x.client.assignments.action('1','delete',1), AuthError)
  assert.equal(x.calls.length, 2)
})
test('AFF-SC-05 malformed responses, wrong resources and unknown routes are rejected', async () => {
  for (const a of [{...f.Assignment,id:1},{...f.Assignment,extra:true},{...f.Assignment,version:2}]) assert.throws(() => parseAssignment(a))
  assert.throws(() => parseSubmission({...f.Submission,answer:'\ud800'}))
  assert.throws(() => parseAccepted({...f.SubmissionAccepted,status:'succeeded'}))
  assert.throws(() => parsePage({...f.AssignmentPage,items:[f.Assignment,f.Assignment],total:2},1,parseAssignment))
  for (const path of ['/app/assignments/0','/app/assignments/01','/app/assignments/9223372036854775808','/app/submissions/1/extra','/app/assignments/%31']) assert.equal(assignmentRoute(path),undefined)
  assert.deepEqual(assignmentRoute('/app/submissions/9223372036854775807'),{kind:'submission',id:'9223372036854775807'})
  const x = fixture([json({...f.SubmissionPage,items:[{...f.Submission,assignment_id:'1'}]})]); await x.login()
  await assert.rejects(x.client.assignments.submissions(f.Assignment.id))
})
test('AFF-SC-01/02/04 nine operations use fixed paths, methods, versions and private credentials', async () => {
  const x = fixture([json(f.AssignmentPage),json(f.Assignment),json(f.SubmissionPage),json(f.Submission),json(f.Task),json(f.SubmissionAccepted,202),json(f.Task),json(f.Task)])
  await x.login(); const c=x.client.assignments
  await c.list();await c.detail(f.Assignment.id);await c.submissions(f.Assignment.id);await c.submission(f.Submission.id);await c.task(f.Task.task_id)
  await c.submit(f.Assignment.id,f.SubmissionCreateRequest,f.SubmissionIdempotencyKey);await c.action(f.Task.task_id,'cancel',1);await c.action(f.Task.task_id,'retry',2)
  assert.equal(x.calls[2].path,'/api/v1/assignments?page=1&page_size=20')
  assert.equal(x.calls[7].headers['Idempotency-Key'],f.SubmissionIdempotencyKey)
  assert.deepEqual(JSON.parse(x.calls[7].body),f.SubmissionCreateRequest)
  assert.deepEqual(JSON.parse(x.calls.at(-1).body),{version:2})
  for (const call of x.calls.slice(2)) { assert.equal(call.headers.Authorization,'Bearer synthetic-assignment-access');assert.equal(call.cache,'no-store');assert.equal(call.redirect,'error');assert.equal(call.credentials,'same-origin') }
  assert.doesNotMatch(JSON.stringify(x.client.snapshot()),/synthetic-assignment-access/)
  const teacher=fixture([json(f.Assignment,201)],'teacher');await teacher.login();await teacher.client.assignments.create(f.AssignmentCreateRequest)
  assert.equal(teacher.calls[2].method,'POST');assert.equal(teacher.calls[2].headers['Idempotency-Key'],undefined)
})
test('AFF-SC-01/05 role guards prevent any write request', async () => {
  const s=fixture([]);await s.login();await assert.rejects(s.client.assignments.create(f.AssignmentCreateRequest),e=>e.status===403);assert.equal(s.calls.length,2)
  const t=fixture([],'teacher');await t.login();await assert.rejects(t.client.assignments.submit(f.Assignment.id,f.SubmissionCreateRequest,f.SubmissionIdempotencyKey),e=>e.status===403);await assert.rejects(t.client.assignments.action('1','cancel',1),e=>e.status===403);assert.equal(t.calls.length,2)
})
test('AFF-SC-03 duplicate writes are blocked; uncertain submission only replays explicitly with original payload/key', async () => {
  let release; const barrier=new Promise(r=>{release=r})
  const x=fixture([async()=>{await barrier;throw new TypeError('lost response')},json(f.SubmissionAccepted,202)]);await x.login()
  const c=x.client.assignments, one=c.submit(f.Assignment.id,f.SubmissionCreateRequest,f.SubmissionIdempotencyKey)
  await assert.rejects(c.submit(f.Assignment.id,f.SubmissionCreateRequest,'different-key-0001'),e=>e.status===409)
  release();await assert.rejects(one,e=>e.status===0);assert.equal(x.calls.length,3)
  await c.submit(f.Assignment.id,f.SubmissionCreateRequest,f.SubmissionIdempotencyKey)
  assert.equal(x.calls[2].body,x.calls[3].body);assert.equal(x.calls[2].headers['Idempotency-Key'],x.calls[3].headers['Idempotency-Key'])
})
test('AFF-SC-03/04 documented errors are sanitized, conflict codes retained as conflicts, cooldown blocks requests', async () => {
  for (const [status,code] of [[400],[404],[409,'CONFLICT'],[409,'IDEMPOTENCY_CONFLICT'],[413],[503],[504]]) {
    const x=fixture([denied(status,code)]);await x.login()
    await assert.rejects(x.client.assignments.submit(f.Assignment.id,f.SubmissionCreateRequest,f.SubmissionIdempotencyKey),e=>e.status===status&&!e.message.includes('远端原值'))
    assert.equal(x.calls.length,3)
  }
  for (const code of ['TASK_TERMINAL','RETRY_EXHAUSTED']) { const x=fixture([denied(409,code)]);await x.login();await assert.rejects(x.client.assignments.action('1','retry',1),e=>e.status===409) }
  const x=fixture([denied(429,undefined,{'Retry-After':'60'})]);await x.login()
  await assert.rejects(x.client.assignments.submit(f.Assignment.id,f.SubmissionCreateRequest,f.SubmissionIdempotencyKey),e=>e.status===429&&e.retryAt>Date.now())
  await assert.rejects(x.client.assignments.action('1','cancel',1),e=>e.status===429);assert.equal(x.calls.length,3)
})
test('AFF-SC-05 read 401 recovers once; write 401 never resends automatically', async () => {
  const recovery=[json(csrf),json(session()),json(csrf),json(principal())]
  const x=fixture([denied(401),...recovery,json(f.AssignmentPage)]);await x.login();await x.client.assignments.list();assert.equal(x.calls.length,8)
  const y=fixture([denied(401),json(csrf),json(session()),json(csrf),json(principal())]);await y.login()
  await assert.rejects(y.client.assignments.submit(f.Assignment.id,f.SubmissionCreateRequest,f.SubmissionIdempotencyKey),e=>e.status===401)
  assert.equal(y.calls.filter(c=>c.path.endsWith('/submissions')).length,1);assert.equal(y.client.snapshot().phase,'authenticated')
})
test('AFF-SC-05 caller cancellation and cleared context reject delayed responses', async () => {
  let release; const x=fixture([()=>new Promise(r=>{release=r})]);await x.login()
  const controller=new AbortController(), pending=x.client.assignments.list(1,controller.signal);controller.abort()
  await assert.rejects(pending,e=>e.status===0);release(json(f.AssignmentPage))
  let resolve;const y=fixture([()=>new Promise(r=>{resolve=r})]);await y.login();const delayed=y.client.assignments.list();y.client.clear();resolve(json(f.AssignmentPage));await assert.rejects(delayed);assert.equal(y.client.snapshot().phase,'anonymous')
})
test('AFF-SC-04 valid state actions and invalid task semantics', () => {
  assert.equal(taskLabel(f.Task),'待处理');assert.ok(canCancel(f.Task));assert.ok(!canRetry(f.Task))
  const failed={...f.Task,status:'failed',attempt:1,error:{code:'EXECUTION_FAILED',message:'任务执行失败'}}
  assert.ok(canRetry(parseTask(failed)));assert.ok(!canCancel(failed));assert.ok(!canRetry({...failed,attempt:3}))
  assert.equal(taskLabel({...f.Task,status:'running',attempt:1,cancel_requested:true}),'取消处理中')
  for (const t of [{...f.Task,status:'invented'},{...f.Task,attempt:3},{...f.Task,version:0},{...f.Task,cancel_requested:true},{...f.Task,status:'failed'},{...f.Task,status:'cancelled'},{...failed,error:{code:'RETRY_EXHAUSTED',message:'重试次数已用尽'}},{...f.Task,status:'running'}]) assert.throws(()=>parseTask(t))
})
test('AFF-SC-03/06 ten-second bound rejects fetchers which ignore abort without automatic retry', async () => {
  const original = AbortSignal.timeout
  let timeout
  try {
    AbortSignal.timeout = ms => { assert.equal(ms,10000); timeout=new AbortController();return timeout.signal }
    const x=fixture([()=>new Promise(()=>{})]);await x.login()
    const pending=x.client.assignments.submit(f.Assignment.id,f.SubmissionCreateRequest,f.SubmissionIdempotencyKey)
    timeout.abort();await assert.rejects(pending,e=>e.status===0)
    assert.equal(x.calls.length,3)
  } finally { AbortSignal.timeout=original }
})
