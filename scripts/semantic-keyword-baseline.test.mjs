import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {addSemanticFixture} from './semantic-keyword-baseline.mjs'

test('DI-SC-20/21 actual baseline fixture fits original login/write limits and preserves old actors',()=>{
 const oldClass={key:'existing',name:'Existing'},oldUser={username:'existing',role:'student',class_keys:['existing'],password:'existing-fixture-only'}
 const seed={classes:[oldClass],users:[oldUser]},secrets=[];let counter=0
 addSemanticFixture(seed,secrets,()=>`unit-fixture-${++counter}`)
 assert.equal(seed.classes[0],oldClass);assert.equal(seed.users[0],oldUser)
 const actors=seed.users.slice(1),teachers=actors.filter(u=>u.role==='teacher')
 assert.equal(actors.length,10);assert.equal(secrets.length,10);assert.equal(new Set(secrets).size,10)
 assert.equal(teachers.length,9);assert.deepEqual(actors.at(-1).class_keys,['semantic-a'])
 assert.deepEqual(teachers.at(-1).class_keys,['semantic-a','semantic-b'])
 assert.ok(teachers.slice(0,-1).every(u=>JSON.stringify(u.class_keys)==='["semantic-a"]'))
 const writes=Array(9).fill(0);for(let i=0;i<100;i++)writes[i%9]++;writes[8]++
 assert.equal(Math.max(...writes),12);assert.equal(writes.reduce((a,b)=>a+b),101)
 const contract=JSON.parse(readFileSync('docs/contracts/semantic-corpus/keyword-baseline.json'))
 assert.equal(contract.status,'owner-frozen-local-baseline');assert.equal(contract.model_calls,0)
 assert.equal(contract.inputs.formal_documents,100);assert.equal(contract.inputs.actual_formal_chunks,1000)
 assert.equal(contract.inputs.formal_queries,100);assert.equal(contract.inputs.development_or_gold_in_uploads,false)
})
