import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import './learning-insights.mjs'
import './knowledge-point-practice.mjs'
test('TA optional readonly contract is closed and rejects scope/denominator tricks',async()=>{
 const folder='docs/contracts/teaching-activity-v1/',schema=JSON.parse(readFileSync(folder+'schema.json')),api=await SwaggerParser.dereference(folder+'openapi.json')
 assert.deepEqual(Object.keys(api.paths),['/api/v1/classroom/activity']);assert.deepEqual(Object.keys(api.paths['/api/v1/classroom/activity']),['get'])
 const compile=s=>addFormats(new Ajv2020({strict:false})).compile(s),q=compile(schema.$defs.Query)
 assert.ok(q({days:'30',page_size:'50'}));for(const x of [{class_id:'2'},{user_id:'1'},{days:'31'},{page:'0'},{page_size:'51'},{kind:'chat'},{state:'approved'}])assert.equal(q(x),false)
 assert.deepEqual(api.paths['/api/v1/classroom/activity'].get.responses['200'].content['application/json'].schema,schema.$defs.Activity)
 assert.equal(schema.$defs.Activity.additionalProperties,false)
})
