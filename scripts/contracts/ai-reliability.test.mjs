import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv2020 from 'ajv/dist/2020.js'
const folder='docs/contracts/ai-reliability-v1/'
test('AR/GR readonly contracts reject invented semantic approval, ownership and invalid scores',async()=>{
 const schema=JSON.parse(readFileSync(folder+'schema.json'))
 const api=await SwaggerParser.dereference(folder+'openapi.json',{resolve:{http:false}})
 const evidence={answer_sha256:'a'.repeat(64),source_sha256:null,cited_labels:[],unknown_labels:[],unavailable_labels:[],uncited:false,semantic_verified:false}
 const grade={submission_id:'1',submission_version:1,publication_version:0,ai_available:true,warnings:[],items:[{criterion_id:'1',ai_score:0,published_score:null,max_score:100}]}
 for(const [name,path,good,bad] of [
  ['EvidenceReview','/api/v1/learning-workspace/{conversation}/{turn}/evidence-review',evidence,[{...evidence,semantic_verified:true},{...evidence,user_id:'2'},{...evidence,cited_labels:['资料1','资料1']},{...evidence,answer_sha256:''}]],
  ['GradingReview','/api/v1/submissions/{submission}/grading-reliability',grade,[{...grade,role:'teacher'},{...grade,publication_version:-1},{...grade,items:[{...grade.items[0],ai_score:-1}]}]]
 ]){
  const entry=api.paths[path];assert.deepEqual(Object.keys(entry),['get'])
  const direct=new Ajv2020().compile(schema.$defs[name]),linked=new Ajv2020().compile(entry.get.responses['200'].content['application/json'].schema)
  for(const value of [good,...bad]){assert.equal(linked(value),direct(value));assert.equal(linked(value),value===good)}
 }
})
