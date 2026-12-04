import assert from 'node:assert/strict'
import test from 'node:test'
import {resolve} from 'node:path'
import {semanticWiringVolumes,prepareSemanticWiringFixture,cleanupSemanticWiringFixture} from './semantic-wiring-fixture.mjs'

test('DI-SC-24 disposable verifier cannot select a real wallet, other state directory or foreign resource',()=>{
 const id='campus-wiring-0123456789ab',directory=resolve('output/identity-wiring',id),volumes=semanticWiringVolumes(id,directory)
 assert.deepEqual(Object.values(volumes).map(v=>v.name),[id+'-model-budget',id+'-model-binding'])
 for(const [name,path]of [['campusclaw-model-budget-v1',directory],[id,resolve('output/model-gateway/runtime')],[id,resolve('output/identity-wiring',id,'..')]])assert.throws(()=>semanticWiringVolumes(name,path))
 let calls=[]
 assert.throws(()=>prepareSemanticWiringFixture({id,directory,secrets:[],run:(label,args)=>{calls.push(args);return args[0]==='volume'&&args[1]==='inspect'?'foreign-owner\n':''}}))
 assert.equal(calls.length,2);assert.ok(calls.every(args=>args[0]==='volume'),'Foreign ownership must reject before mounting or initializing anything')
 calls=[]
 assert.throws(()=>cleanupSemanticWiringFixture({id,directory,run:(label,args)=>calls.push(args),inspect:()=>({status:0,stdout:'foreign-owner\n'})}))
 assert.equal(calls.length,0,'Foreign ownership cannot trigger container or volume removal')
})

test('DI-SC-24 cleanup targets only owned disposable model resources',()=>{
 const id='campus-wiring-abcdef123456',directory=resolve('output/identity-wiring',id),calls=[]
 cleanupSemanticWiringFixture({id,directory,run:(label,args)=>calls.push(args),inspect:()=>({status:0,stdout:id+'\n'})})
 assert.deepEqual(calls,[['rm','-f',id+'-model-prepare'],['volume','rm',id+'-model-budget'],['volume','rm',id+'-model-binding']])
})
