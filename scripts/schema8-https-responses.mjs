import assert from 'node:assert/strict'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parse} from 'yaml'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import {auxiliarySchemaFiles} from './contracts/ocr-runtime.mjs'
const canonical=p=>p.replaceAll('\\','/').replace(/^[A-Z]:/,v=>v.toLowerCase())
const strip=v=>Array.isArray(v)?v.map(strip):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([k])=>!['$id','$schema'].includes(k)).map(([k,x])=>[k,strip(x)])):v
const ajv=()=>{const a=new Ajv2020({strict:true,strictRequired:false,allowUnionTypes:true,allErrors:true});addFormats(a);return a}
export async function validateSchema8Responses(report){
 const root=resolve('docs/contracts'),apiPath=resolve(root,'openapi.yaml'),raw=parse(readFileSync(apiPath,'utf8'))
 const files=[...new Set([...readdirSync(root+'/schemas').filter(n=>n.endsWith('.schema.json')).map(n=>'schemas/'+n),...auxiliarySchemaFiles])]
 const sources=files.map(p=>({path:resolve(root,p),value:JSON.parse(readFileSync(root+'/'+p))}))
 const byPath=new Map(sources.map(s=>[canonical(s.path),s.value])),allowed=new Map(sources.flatMap(s=>[[canonical(s.path),s.value],[s.value.$id,s.value]]));allowed.set(canonical(apiPath),raw)
 const direct=ajv();for(const s of sources)direct.addSchema(s.value)
 const api=await SwaggerParser.validate(apiPath,{resolve:{file:false,http:false,exactLocal:{order:1,canRead:f=>allowed.has(canonical(f.url)),read:f=>JSON.stringify(allowed.get(canonical(f.url)))}},dereference:{circular:false}})
 function canonicalRefs(v){
  if(Array.isArray(v))return v.map(canonicalRefs)
  if(!v||typeof v!=='object')return v
  return Object.fromEntries(Object.entries(v).map(([k,x])=>{
   if(k!=='$ref')return[k,canonicalRefs(x)]
   if(x.startsWith('#/components/schemas/'))return[k,canonicalRefs(raw.components.schemas[x.split('/').at(-1)]).$ref]
   if(x.startsWith('https://campusclaw.invalid/'))return[k,x]
   const [p,fragment]=x.split('#'),s=byPath.get(canonical(resolve(dirname(apiPath),p)));assert.ok(s,'Unknown response schema reference')
   return[k,s.$id+(fragment===undefined?'':'#'+fragment)]
  }))
 }
 assert.ok(report.responses.length>=30,'All actual original8 JSON responses must be present')
 const checks=new Map();let count=0
 for(const row of report.responses){
  const matches=Object.keys(raw.paths).filter(p=>new RegExp('^'+p.replace(/\{[^}]+\}/g,'[^/]+')+'$').test(row.path));assert.equal(matches.length,1,'Ambiguous/missing real response operation')
  const p=matches[0],key=p+' '+row.method+' '+row.status
  if(!checks.has(key)){
   const a=raw.paths[p][row.method].responses[row.status].content['application/json'].schema,b=api.paths[p][row.method].responses[row.status].content['application/json'].schema
   checks.set(key,[direct.compile(canonicalRefs(a)),ajv().compile(strip(b))])
  }
  for(const validate of checks.get(key))assert.ok(validate(row.body),'Actual retained8 response rejected: '+key+' '+JSON.stringify(validate.errors))
  count++
 }
 return {exit_code:0,dual_path_responses:count,operations:checks.size,network_schema_resolution:false}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 assert.equal(process.argv.length,4);const r=await validateSchema8Responses(JSON.parse(readFileSync(process.argv[2])));writeFileSync(process.argv[3],JSON.stringify(r,null,2)+'\n');console.log('Retained8 actual JSON responses: '+r.dual_path_responses+' direct/OpenAPI0')
}
