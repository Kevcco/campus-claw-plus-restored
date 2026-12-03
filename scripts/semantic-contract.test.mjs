import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {loadSemanticContracts,privateRequestSemantics,privateResponseSemantics,publicStatusSemantics,acceptedSemantics,manifestSemantics,inspectReferences,canonicalJSON,sha,profile} from './semantic-contract.mjs'

const contracts=await loadSemanticContracts()
const clone=v=>structuredClone(v)
const both=(scope,name,value,want)=>{for(const check of [contracts[scope].direct[name],contracts[scope].via[name]])assert.equal(check(value),want,JSON.stringify(check.errors))}
const parsed={document_id:'1',chunk_id:'2',document_version:1,title:'课程',location:{kind:'docx_paragraph',unit:1,char_start:2,char_end:4},quote:'文😀',url:'/api/v1/documents/1'}
const ocr={document_id:'3',title:'扫描',revision:2,page:1,char_start:2,char_end:4,quote:'文😀',url:'/api/v1/documents/3/ocr-revisions/2'}
const request={attempt_id:'1'.repeat(32),profile_id:profile.profile_sha256,purpose:'query',inputs:[profile.identity.query_instruction+'如何计算？']}
const bytes=Buffer.alloc(16384);bytes.writeFloatLE(1,0)
const response={attempt_id:request.attempt_id,profile_id:request.profile_id,dimensions:4096,vectors:[{index:0,sha256:sha(bytes),f32le_base64:bytes.toString('base64')}],usage:{prompt_tokens:10,total_tokens:10,provider_cost_usd:'1E-7',budget_units:1}}
const job={job_id:'1',state:'queued',processed:0,total:null,failure_reason:null,can_retry:false}
const status={state:'empty',index_version:null,profile_id:profile.profile_sha256,job}
const makeSource=c=>({source_key:sha(canonicalJSON(c.revision?['ocr',c.document_id,c.revision,c.page,c.char_start,c.char_end]:['parsed',c.document_id,c.document_version,c.chunk_id])),citation:clone(c),quote_sha256:sha(c.quote),input_sha256:sha(c.title+'\n'+c.quote)})
const manifest={class_id:'1',profile_id:profile.profile_sha256,source_epoch:'0',sources:[makeSource(parsed),makeSource(ocr)].sort((a,b)=>a.source_key.localeCompare(b.source_key))}

test('DI-SC-20/22 public closed dual paths retain exact keyword and both authoritative citation kinds',()=>{
 for(const value of [{mode:'keyword',items:[parsed]},{mode:'vector',index_version:'a'.repeat(64),items:[parsed,ocr]},{mode:'hybrid',index_version:'a'.repeat(64),items:[]}]){
  both('public','Search',value,true);both('public','Search',{...value,class_id:'2'},false)
 }
 for(const value of [{mode:'vector',items:[]},{mode:'keyword',index_version:'a'.repeat(64),items:[]},{mode:'hybrid',index_version:'a'.repeat(64),items:[{...ocr,revision:1}]},{mode:'vector',index_version:'a'.repeat(64),items:[{...parsed,role:'teacher'}]}])both('public','Search',value,false)
})

test('DI-SC-23 refreshable teacher rebuild is closed and distinguishes explicit retry',()=>{
 both('public','Rebuild',{force:false,retry_job_id:null},true)
 both('public','Rebuild',{force:false,retry_job_id:'1'},true)
 both('public','Rebuild',{force:true,retry_job_id:'1'},false)
 both('public','Rebuild',{force:true,retry_job_id:null,class_id:'2'},false)
 const accepted={job_id:'1',status:'accepted',status_url:'/api/v1/document-index?job_id=1'}
 both('public','Accepted',accepted,true);acceptedSemantics(accepted)
 const wrong={...accepted,status_url:'/api/v1/document-index?job_id=2'}
 both('public','Accepted',wrong,true);assert.throws(()=>acceptedSemantics(wrong))
 for(const state of [status,{...status,state:'ready',index_version:'a'.repeat(64)}, {...status,job:{...job,state:'failed',failure_reason:'model_timeout',can_retry:true}}]){both('public','Status',state,true);publicStatusSemantics(state)}
 both('public','Status',{...status,state:'ready'},false)
 const partial={...status,job:{...job,state:'succeeded',processed:1,total:2}}
 both('public','Status',partial,true);assert.throws(()=>publicStatusSemantics(partial))
})

test('DI-SC-24 private RPC accepts bounded query/document only and requires final query instruction',()=>{
 both('private','Request',request,true);privateRequestSemantics(request)
 for(const change of [{purpose:'calibration_batch'},{class_id:'2'},{profile_id:'a'.repeat(64)},{inputs:[...request.inputs,...request.inputs]}])both('private','Request',{...request,...change},false)
 for(const inputs of [['中文'.repeat(3000)],['a\u0000'],['\ud800'],['x'.repeat(17186)]]){
  assert.throws(()=>privateRequestSemantics({...request,purpose:'document',inputs}))
 }
 assert.throws(()=>privateRequestSemantics({...request,inputs:['如何计算？']}))
 privateRequestSemantics({...request,purpose:'document',inputs:['标题\n正文😀']})
 const longest='😀'.repeat(200)+'\n'+'😀'.repeat(4096)
 assert.equal(Buffer.byteLength(longest),17185)
 both('private','Request',{...request,purpose:'document',inputs:[longest]},true)
 privateRequestSemantics({...request,purpose:'document',inputs:[longest]})
 assert.throws(()=>privateRequestSemantics({...request,purpose:'document',inputs:[longest+'x']}))
 both('private','Request',{...request,purpose:'document',inputs:['x'.repeat(17186)]},false)
 both('private','Request',{...request,inputs:['x'.repeat(12289)]},false)
 assert.throws(()=>privateRequestSemantics({...request,purpose:'query',inputs:['x'.repeat(12289)]}))
 // Unicode White_Space matches the existing Go/Schema contract; FEFF is Cf.
 both('public','SearchParameters',{q:'\uFEFF课程',mode:'vector',top_k:4},true)
 privateRequestSemantics({...request,inputs:[profile.identity.query_instruction+'\uFEFF课程']})
 privateRequestSemantics({...request,purpose:'document',inputs:['\uFEFF']})
 for(const space of ['\u0085','\u2000'])assert.throws(()=>privateRequestSemantics({...request,inputs:[profile.identity.query_instruction+space+'课程']}))
})

test('DI-SC-23/24 response verifies finite little-endian unit vectors, native fees and request identity',()=>{
 both('private','Response',response,true);privateResponseSemantics(response,request)
 both('private','Response',{...response,dimensions:4095},false)
 const changes=[r=>r.attempt_id='2'.repeat(32),r=>r.vectors[0].index=1,r=>r.vectors[0].sha256='0'.repeat(64),r=>r.usage.total_tokens=11,r=>r.usage.budget_units=0,r=>r.usage.provider_cost_usd='0.0000002']
 for(const change of changes){const value=clone(response);change(value);both('private','Response',value,true);assert.throws(()=>privateResponseSemantics(value,request))}
 for(const coordinate of [NaN,Infinity,0,2]){
  const b=Buffer.alloc(16384);b.writeFloatLE(coordinate)
  const value={...response,vectors:[{index:0,sha256:sha(b),f32le_base64:b.toString('base64')}]}
  both('private','Response',value,true);assert.throws(()=>privateResponseSemantics(value,request))
 }
})

test('DI-SC-22 manifest Unicode ranges, source keys and digests cannot manufacture authoritative citations',()=>{
 both('public','Manifest',manifest,true)
 both('public','Manifest',{...manifest,role:'teacher'},false)
 assert.match(manifestSemantics(manifest),/^[0-9a-f]{64}$/)
 const changed=clone(manifest);changed.sources[0].citation.quote='伪造';assert.throws(()=>manifestSemantics(changed))
 const wrong=clone(manifest);wrong.sources.find(s=>s.citation.chunk_id).citation.location.char_end=5
 assert.throws(()=>manifestSemantics(wrong))
 const duplicate=clone(manifest);duplicate.sources.push(clone(duplicate.sources[0]));assert.throws(()=>manifestSemantics(duplicate))
 const unsafe=clone(manifest);unsafe.class_id='9223372036854775808';assert.throws(()=>manifestSemantics(unsafe))
})

test('DI-SC-22/24 all errors preserve envelope codes, no-store and retry advice',()=>{
 const api=contracts.public.api
 for(const item of Object.values(api.paths))for(const operation of Object.values(item)){
  assert.equal(operation['x-runtime-activation'],false)
  for(const response of Object.values(operation.responses)){assert.equal(response.headers['Cache-Control'].schema.const,'no-store');assert.equal(response.headers['X-Request-ID']['x-required'],true)}
  if(operation.responses[429])assert.equal(operation.responses[429].headers['Retry-After']['x-required'],true)
 }
 const body={error:{code:'NOT_FOUND',message:'资源不存在',fields:[],details:null},request_id:'1'.repeat(32)}
 assert.equal(contracts.public.response('/api/v1/document-index','get',404)(body),true)
 assert.equal(contracts.public.response('/api/v1/document-index','get',503)(body),false)
 const embedded={attempt_id:request.attempt_id,reason:'billing_unconfirmed',attempt_state:'unknown'}
 both('private','Error',embedded,true);both('private','Error',{...embedded,upstream_body:'secret'},false)
})

test('DI-SC-25 active C2 routes require exact registration and cannot expose ledger resets or remote references',()=>{
 const register=JSON.parse(readFileSync('docs/contracts/endpoint-register.json'))
 assert.equal(register.operations.filter(o=>o.status==='current').length,37)
 assert.equal(register.operations.filter(o=>o.status==='current'&&o.path.startsWith('/api/v1/document-index')).length,2)
 assert.equal(contracts.private.api.servers[0].url,'http://model-gateway:8093')
 assert.equal(Object.keys(contracts.private.api.paths).length,2)
 for(const ref of ['https://evil.invalid/a','file:///secret','../../secret'])assert.throws(()=>inspectReferences({$ref:ref},new Set()))
 assert.equal(JSON.parse(readFileSync('docs/contracts/semantic-v1/receipt-price-v1.json')).request_price_usd_per_million_input_tokens,'0.01')
})

test('DI-SC-23/24 runtime candidate keeps the exact service/config/budget boundaries',()=>{
 const r=JSON.parse(readFileSync('docs/contracts/semantic-v1/runtime.json'))
 assert.equal(r.runtime_activation,false)
 assert.deepEqual(r.baseline,{target:8,current_operations:35,active_blank_keys:17,production_artifacts:6})
 assert.deepEqual(Object.keys(r.planned_config).sort(),['MODEL_GATEWAY_URL','MODEL_GATEWAY_TOKEN','MODEL_SERVICE_EMBEDDING_BASE_URL','MODEL_SERVICE_EMBEDDING_API_KEY','MODEL_SERVICE_EMBEDDING_MODEL','MODEL_SERVICE_BUDGET_CURRENCY','MODEL_SERVICE_BUDGET_TOTAL_LIMIT','MODEL_BUDGET_EXPECTED_IDENTITY'].sort())
 for(const [name,entry]of Object.entries(r.planned_config))assert.deepEqual(entry.consumers,name==='MODEL_GATEWAY_URL'?['backend']:name==='MODEL_GATEWAY_TOKEN'?['backend','model-gateway']:['model-gateway'])
 assert.deepEqual(r.private_rpc.budgets_ms,{query:10000,document:20000,ledger_failure_cleanup:100,public_semantic_total:11000,other_public:5000,public_mysql_health:3000})
 assert.equal(contracts.private.api.paths['/internal/embeddings'].post['x-query-budget-ms'],10000)
 assert.equal(contracts.public.api.paths['/api/v1/document-search'].get['x-total-budget-ms'],11000)
 assert.equal(r.service.user,'65532:65532');assert.equal(r.service.read_only,true);assert.deepEqual(r.service.host_ports,[])
 assert.equal(r.service.memory_bytes,134217728);assert.equal(r.service.cap_drop,'ALL')
 for(const [code,reasons]of Object.entries(r.private_rpc.error_mapping))for(const reason of reasons){
  const value={attempt_id:null,reason,attempt_state:'absent'}
  assert.equal(contracts.private.response('/internal/embeddings','post',code)(value),true)
  assert.equal(contracts.private.response('/internal/embeddings','post',code)({...value,reason:code==='400'?'unauthenticated':'invalid_request'}),false)
 }
})

test('DI-SC-15/23 exact SQL9, baseline SQL and model profile hashes cannot drift silently',()=>{
 const m=JSON.parse(readFileSync('docs/contracts/semantic-v1/migration.json'))
 assert.equal(m.runtime_activation,false);assert.equal(m.current_target,8);assert.equal(m.candidate_target,9)
 assert.equal(m.tables.length,10);assert.equal(m.steps.length,11);assert.equal(Object.keys(m.baseline_sql).length,16)
 for(const [path,digest]of Object.entries(m.baseline_sql))assert.equal(sha(readFileSync(path)),digest)
 for(const [name,digest]of Object.entries(m.files))assert.equal(sha(readFileSync('docs/contracts/semantic-v1/'+name)),digest)
 assert.equal(sha(readFileSync(m.structure_snapshot.path)),m.structure_snapshot.sha256)
 const steps=readFileSync('docs/contracts/semantic-v1/000009_semantic_index.up.sql','utf8').split(';').map(s=>s.trim()).filter(Boolean)
 for(let i=0;i<steps.length;i++){assert.equal(m.steps[i].step,i+1);assert.equal(m.steps[i].sha256,sha(steps[i]+';'))}
 assert.equal(sha(canonicalJSON(profile.identity)),profile.profile_sha256)
 both('public','SearchParameters',{q:'😀',mode:'vector',top_k:10},true)
 both('public','SearchParameters',{q:' ',mode:'hybrid',top_k:10},false)
})
