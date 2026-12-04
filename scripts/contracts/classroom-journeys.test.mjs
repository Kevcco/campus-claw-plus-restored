import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
test('CJ/LR closed optional contracts agree with OpenAPI and reject unsafe filters',async()=>{
 const folder='docs/contracts/classroom-journeys-v1/',schema=JSON.parse(readFileSync(folder+'schema.json')),api=await SwaggerParser.dereference(folder+'openapi.json')
 const compile=s=>addFormats(new Ajv2020({strict:false})).compile(s)
 const c={version:1,display_name:null,current_class:{id:'1',name:'班级'},classes:[{id:'1',name:'班级'}]}
 const direct=compile(schema.$defs.Context),linked=compile(api.paths['/api/v1/classroom/context'].get.responses['200'].content['application/json'].schema)
 for(const v of [c,{...c,user_id:'2'},{...c,current_class:{id:'9223372036854775808',name:'班级'}},{}]){assert.equal(direct(v),linked(v));assert.equal(direct(v),v===c)}
 const q=compile(schema.$defs.ReviewQuery)
 assert.ok(q({page:'10000',page_size:'50',assignment_id:'9223372036854775807'}))
 for(const v of [{user_id:'2'},{page:'0'},{page:'10001'},{page_size:'51'},{assignment_id:'9223372036854775808'},{from:'2026-11-30T00:00:00Z'},{from:'invalid',to:'invalid'}])assert.equal(q(v),false,JSON.stringify(v))
})
