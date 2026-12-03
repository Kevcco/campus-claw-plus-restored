import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseRecheck,rechecksClient} from '../frontend/src/learning/rechecks.ts'
const record={id:'1',submission_id:'2',publication_version:2,criterion_id:'1',question:'化简并说明条件',answer:'',evidence:'',feedback:'',next_step:'',state:'ready',result:'',version:2,source_current:true}
test('RR answer is hidden until a saved first submission exists',()=>{
 assert.deepEqual(parseRecheck(record),record)
 for(const extra of [{reference:'答案'},{rule:'规则'},{answer:'作答'},{version:0},{publication_version:1},{state:'mastered'},{result:'mastered'}])assert.throws(()=>parseRecheck({...record,...extra}))
 assert.equal(parseRecheck({...record,answer:'作答',reference:'参考',rule:'规则',state:'reviewed',result:'uncertain'}).result,'uncertain')
})
test('RR read operations never start a model; explicit retry retains the exact request and answer',async()=>{
 const calls=[];const client=rechecksClient(async(path,options)=>{calls.push({path,...options});return options.method==='GET'&&path.includes('/from/')?[record]:record})
 await client.list('2',2,'1');await client.get('1')
 const key='a'.repeat(32);await client.create('2',2,'1',key);await client.create('2',2,'1',key)
 await client.submit('1',2,'我的答案',key);await client.submit('1',2,'我的答案',key)
 assert.ok(calls.slice(0,2).every(c=>c.method==='GET'&&c.body===undefined));assert.deepEqual(calls[2],calls[3]);assert.deepEqual(calls[4],calls[5]);assert.deepEqual(calls[4].body,{expected_version:2,request_id:key,answer:'我的答案'})
 await assert.rejects(client.list('2',1,'1'));await assert.rejects(client.get('../1'));assert.equal(calls.length,6)
})
test('RR only the two model operations receive the longer proxy timeout',()=>{
 const source=readFileSync('deploy/identity/learning-nginx.conf.template','utf8')
 const matches=[...source.matchAll(/location ~ (\^[^\s]+) \{\s*proxy_pass [^;]+;\s*proxy_read_timeout (\d+)s;/g)]
 for(const path of ['/api/v1/learning-workspace/rechecks/from/2/2/1','/api/v1/learning-workspace/rechecks/1/submit']){const m=matches.find(m=>new RegExp(m[1]).test(path));assert.ok(m);assert.equal(m[2],'65')}
 for(const path of ['/api/v1/learning-workspace/rechecks/1','/api/v1/learning-workspace/rechecks/0/submit','/api/v1/learning-workspace/rechecks/1/submit/extra'])assert.ok(!matches.some(m=>m[2]==='65'&&new RegExp(m[1]).test(path)))
})
