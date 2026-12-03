import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import SwaggerParser from '@apidevtools/swagger-parser'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import {auxiliarySchemaFiles} from './contracts/ocr-runtime.mjs'

const base='https://campusclaw.invalid/contracts/'
export const profile=JSON.parse(readFileSync('docs/contracts/semantic-v1/profile-v1.json'))
export const sha=value=>createHash('sha256').update(value).digest('hex')
export const canonicalJSON=value=>JSON.stringify(Array.isArray(value)?value.map(v=>JSON.parse(canonicalJSON(v))):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,JSON.parse(canonicalJSON(value[k]))])):value)
const trimWhiteSpace=value=>value.replace(/^\p{White_Space}+|\p{White_Space}+$/gu,'')
const canonicalPath=p=>process.platform==='win32'?p.replaceAll('\\','/').replace(/^[A-Z]:/,v=>v.toLowerCase()):p
const strip=value=>Array.isArray(value)?value.map(strip):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([k])=>!['$id','$schema'].includes(k)).map(([k,v])=>[k,strip(v)])):value
const validator=()=>{const ajv=new Ajv2020({strict:true,strictRequired:false,allErrors:true});addFormats(ajv);return ajv}

export function inspectReferences(value,allowed,baseID){
 if(!value||typeof value!=='object')return
 if(value.$ref){const target=value.$ref.split('#')[0];assert.ok(!target||allowed.has(baseID?new URL(target,baseID).href:target),'Only explicit local canonical schema references are allowed')}
 for(const child of Object.values(value))inspectReferences(child,allowed,baseID)
}

export async function loadSemanticContracts(){
 const names=[...new Set([...readdirSync('docs/contracts/schemas').filter(n=>n.endsWith('.schema.json')).map(n=>'schemas/'+n),...auxiliarySchemaFiles,'semantic-v1/SemanticPublic.schema.json','semantic-v1/SemanticPrivate.schema.json','semantic-v1/PolicyManifest.schema.json'])]
 const sources=names.map(name=>({path:resolve('docs/contracts',name),value:JSON.parse(readFileSync('docs/contracts/'+name))}))
 const byID=new Map(sources.map(s=>[s.value.$id,s.value]))
 for(const s of sources)inspectReferences(s.value,new Set(byID.keys()),s.value.$id)
 const direct=validator();for(const s of sources)direct.addSchema(s.value)
 const result={}
 for(const scope of ['public','private','policy']){
  const path=resolve('docs/contracts/semantic-v1/openapi.'+scope+'.json'),source=JSON.parse(readFileSync(path))
  inspectReferences(source,new Set(byID.keys()))
  const allowed=new Map([...sources.flatMap(s=>[[canonicalPath(s.path),s.value],[s.value.$id,s.value]]),[canonicalPath(path),source]])
  const api=await SwaggerParser.validate(path,{resolve:{file:false,http:false,localSemantic:{order:1,canRead:f=>allowed.has(canonicalPath(f.url)),read:f=>JSON.stringify(allowed.get(canonicalPath(f.url)))}},dereference:{circular:false}})
  const id=base+'semantic/'+scope+'-v1.schema.json'
  result[scope]={api,direct:Object.fromEntries(Object.keys(source.components.schemas).map(n=>[n,direct.getSchema(id+'#/$defs/'+n)])),via:Object.fromEntries(Object.entries(api.components.schemas).map(([n,s])=>[n,validator().compile(strip(s))])),response:(path,method,status)=>validator().compile(strip(api.paths[path][method].responses[status].content['application/json'].schema))}
 }
 return result
}

export function privateRequestSemantics(request){
 assert.equal(request.profile_id,profile.profile_sha256)
 assert.ok(['query','document'].includes(request.purpose))
 assert.ok(request.inputs.length>=1&&request.inputs.length<=16)
 if(request.purpose==='query'){
  assert.equal(request.inputs.length,1)
  const prefix=profile.identity.query_instruction
  assert.ok(request.inputs[0].startsWith(prefix))
  const query=request.inputs[0].slice(prefix.length)
  assert.equal(trimWhiteSpace(query),query);assert.ok([...query].length>=1&&[...query].length<=2000)
  assert.ok(!/\p{Cc}/u.test(query))
 }
 let total=0
 for(const input of request.inputs){
  assert.ok(typeof input==='string'&&trimWhiteSpace(input).length>0&&input.isWellFormed())
  assert.ok(!/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u.test(input))
  const bytes=Buffer.byteLength(input);assert.ok(bytes<=(request.purpose==='document'?17185:12288));total+=bytes
 }
 assert.ok(total<=131072)
}

function decimalRatio(value){
 assert.match(value,/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/)
 const [mantissa,exponent='0']=value.toLowerCase().split('e'),[whole,fraction='']=mantissa.split('.')
 const digits=(whole+fraction).replace(/^0+/,'')||'0'
 assert.ok(digits.length<=32)
 const scale=fraction.length-Number(exponent)
 assert.ok(Number.isSafeInteger(scale)&&scale>=-64&&scale<=1024)
 return scale>=0?[BigInt(digits),10n**BigInt(scale)]:[BigInt(digits)*10n**BigInt(-scale),1n]
}

export function privateResponseSemantics(response,request){
 privateRequestSemantics(request)
 assert.equal(response.attempt_id,request.attempt_id);assert.equal(response.profile_id,request.profile_id)
 assert.equal(response.dimensions,4096);assert.equal(response.vectors.length,request.inputs.length)
 const seen=new Set()
 for(const v of response.vectors){
  assert.ok(Number.isInteger(v.index)&&v.index>=0&&v.index<request.inputs.length&&!seen.has(v.index));seen.add(v.index)
  const bytes=Buffer.from(v.f32le_base64,'base64')
  assert.equal(bytes.length,16384);assert.equal(bytes.toString('base64'),v.f32le_base64);assert.equal(sha(bytes),v.sha256)
  let norm=0
  for(let i=0;i<4096;i++){const coordinate=bytes.readFloatLE(i*4);assert.ok(Number.isFinite(coordinate));norm+=coordinate*coordinate}
  assert.ok(Math.abs(norm-1)<=1e-5)
 }
 const u=response.usage
 assert.ok(Number.isInteger(u.prompt_tokens)&&u.prompt_tokens>0&&u.prompt_tokens<=request.inputs.length*40960)
 assert.equal(u.total_tokens,u.prompt_tokens)
 const [numerator,denominator]=decimalRatio(u.provider_cost_usd)
 assert.ok(numerator*100000000n<=BigInt(u.prompt_tokens)*denominator,'Native receipt exceeds requested published price cap')
 const rounded=(numerator*10000000n+denominator-1n)/denominator
 assert.equal(BigInt(u.budget_units),rounded)
}

export function publicStatusSemantics(status){
 assert.equal(status.profile_id,profile.profile_sha256)
 if(status.state==='empty')assert.equal(status.index_version,null)
 if(status.state==='ready')assert.match(status.index_version,/^[0-9a-f]{64}$/)
 const j=status.job
 if(!j)return
 if(j.total!==null)assert.ok(j.processed<=j.total)
 if(j.state==='succeeded'){assert.notEqual(j.total,null);assert.equal(j.processed,j.total)}
 if(j.state==='failed')assert.notEqual(j.failure_reason,null)
 else {assert.equal(j.failure_reason,null);assert.equal(j.can_retry,false)}
}

export function acceptedSemantics(value){assert.equal(value.status_url,'/api/v1/document-index?job_id='+value.job_id)}

export function manifestSemantics(manifest){
 assert.equal(manifest.profile_id,profile.profile_sha256)
 assert.ok(BigInt(manifest.class_id)>0n&&BigInt(manifest.class_id)<=9223372036854775807n)
 assert.ok(BigInt(manifest.source_epoch)<=18446744073709551615n)
 let previous=''
 for(const source of manifest.sources){
  const c=source.citation
  assert.ok(source.source_key>previous,'Manifest must contain unique lexically sorted source keys');previous=source.source_key
  const ocr=Object.hasOwn(c,'revision')
  const key=ocr?['ocr',c.document_id,c.revision,c.page,c.char_start,c.char_end]:['parsed',c.document_id,c.document_version,c.chunk_id]
  assert.equal(source.source_key,sha(canonicalJSON(key)))
  assert.equal(source.quote_sha256,sha(c.quote));assert.equal(source.input_sha256,sha(c.title+'\n'+c.quote))
  const start=ocr?c.char_start:c.location.char_start,end=ocr?c.char_end:c.location.char_end
  assert.equal(end-start,[...c.quote].length)
  assert.equal(c.url,`/api/v1/documents/${c.document_id}`+(ocr?`/ocr-revisions/${c.revision}`:''))
 }
 return sha(canonicalJSON(manifest))
}

export function policyManifestSemantics(manifest){
 const policy=JSON.parse(readFileSync('docs/contracts/semantic-v1/refusal-policy-v1.json'))
 assert.equal(manifest.retrieval_policy_id,policy.policy_id)
 const legacy={...manifest};delete legacy.retrieval_policy_id
 manifestSemantics(legacy)
 return sha(canonicalJSON(manifest))
}
