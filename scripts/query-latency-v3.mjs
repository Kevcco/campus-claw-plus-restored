import {readBeforePersonalModels} from './public-audit-history.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

export function validateQueryWaitV3(value,read=path=>readFileSync(path)){
 assert.equal(value.status,'user-authorized-query-wait-v3')
 assert.deepEqual(value.budgets_ms,{query_model:10000,public_semantic_search:11000,go_rpc_transport_ceiling:11000,nginx_read:11000,document_model:8000,query_connect:500,document_connect:2000,public_other:5000,public_mysql_health:3000,private_probe:500,public_request_read:2000})
 assert.deepEqual(value.performance,{fixed_cpu:4,fixed_memory_gib:8,documents:100,chunks:1000,warmed_continuous_queries:100,p95_upper_ms:6000,formal_executions:0})
 assert.equal(value.unknown_attempts_retained,7)
 assert.deepEqual(value.baseline_budget,{currency:'CNY',limit_units:20000000,charged:2820,held:77824,available:19919356,breached:false})
 assert.deepEqual(value.protected_inputs.map(x=>x.path),['docs/contracts/semantic-v1/query-latency-v2.json','docs/contracts/semantic-v1/profile-v1.json','docs/contracts/semantic-v1/migration.json','docs/contracts/endpoint-register.json','docs/contracts/config-register.json','backend/internal/migrations/target.go'])
 for(const item of value.protected_inputs)assert.equal(createHash('sha256').update(read(item.path)).digest('hex'),item.sha256,'Protected model/profile/SQL/default register changed')
 const currentDocument=JSON.parse(read('docs/contracts/semantic-v1/document-wait-v1.json'))
 assert.equal(currentDocument.status,'user-authorized-document-wait-v1');assert.equal(currentDocument.budgets_ms.document_model,20000)
 const originalRead=read
 const oldRPC=new Map(currentDocument.before.filter(x=>['docs/contracts/semantic-v1/runtime.json','docs/contracts/semantic-v1/openapi.private.json'].includes(x.path)).map(x=>{const bytes=originalRead(x.snapshot);assert.equal(createHash('sha256').update(bytes).digest('hex'),x.sha256);const expected=JSON.parse(bytes);if(x.path.endsWith('runtime.json'))expected.private_rpc.budgets_ms.document=20000;else expected.paths['/internal/embeddings'].post['x-document-budget-ms']=20000;assert.deepEqual(JSON.parse(originalRead(x.path)),expected,'Only authorized document budget may change');return[x.path,bytes]}))
 read=path=>oldRPC.get(path)??originalRead(path)
 const json=path=>JSON.parse(read(path))
 const runtime=json('docs/contracts/semantic-v1/runtime.json')
 assert.deepEqual(runtime.private_rpc.budgets_ms,{query:10000,document:8000,ledger_failure_cleanup:100,public_semantic_total:11000,other_public:5000,public_mysql_health:3000})
 assert.equal(json('docs/contracts/semantic-v1/openapi.private.json').paths['/internal/embeddings'].post['x-query-budget-ms'],10000)
 const search=json('docs/contracts/semantic-v1/openapi.public.json').paths['/api/v1/document-search'].get
 assert.equal(search['x-total-budget-ms'],11000);assert.equal(search['x-keyword-budget-ms'],5000)
 assert.match(read('deploy/identity/production-proxy.conf.template').toString(),/^proxy_read_timeout 11s;$/m)
 const context=json('docs/contracts/semantic-v1/query-latency-runtime-v3.json')
 assert.equal(context.status,'owner-frozen-query-v3-default-context')
 assert.equal(context.public_files,10)
 assert.deepEqual(context.after.map(x=>x.path),['compose.yaml','deploy/service-batches.json','docs/contracts/document-integration.json'])
 let historicalRead=path=>readBeforePersonalModels(path,read)
 let renewal,tls
 try{renewal=json('docs/contracts/semantic-v1/dns-preparation-runtime-v1.json')}catch(error){if(error.code!=='ENOENT')throw error}
 try{tls=json('docs/contracts/semantic-v1/tls-preparation-runtime-v1.json')}catch(error){if(error.code!=='ENOENT')throw error}
 const project=(revision,currentRead,folder)=>{
  assert.equal(revision.public_files,10);assert.deepEqual(revision.after.map(x=>x.path),context.after.map(x=>x.path));assert.deepEqual(revision.previous_inputs.map(x=>x.path),context.after.map(x=>x.path))
  for(const item of revision.after)assert.equal(createHash('sha256').update(currentRead(item.path)).digest('hex'),item.sha256,'Exact current runtime revision binding drift')
  const previous=new Map(revision.previous_inputs.map(item=>{assert.equal(item.snapshot,'reports/changes/04E/'+folder+'/before-'+item.path.split('/').at(-1));assert.equal(item.sha256,revision.before.find(x=>x.path===item.path).sha256);const bytes=read(item.snapshot);assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256);return[item.path,bytes]}))
  return path=>previous.has(path)?previous.get(path):currentRead(path)
 }
 const addressRuntime=json('docs/contracts/semantic-v1/tls-address-runtime-v1.json');assert.equal(addressRuntime.status,'owner-frozen-tls-address-default-context-v1');historicalRead=project(addressRuntime,historicalRead,'tls-address-preparation')
 const documentRuntime=json('docs/contracts/semantic-v1/document-wait-runtime-v1.json');assert.equal(documentRuntime.status,'user-authorized-document-wait-default-context-v1');assert.deepEqual(addressRuntime.before,documentRuntime.after);assert.deepEqual(documentRuntime.before,tls.after);historicalRead=project(documentRuntime,historicalRead,'document-wait')
 if(tls){assert.ok(renewal);assert.equal(tls.status,'owner-frozen-tls-preparation-default-context-v1');assert.deepEqual(tls.before,renewal.after);historicalRead=project(tls,historicalRead,'semantic-tls-preparation')}
 if(renewal){assert.equal(renewal.status,'owner-frozen-dns-preparation-default-context-v1');assert.deepEqual(renewal.before,context.after);historicalRead=project(renewal,historicalRead,'semantic-dns-preparation')}
 for(const item of context.after)assert.equal(createHash('sha256').update(historicalRead(item.path)).digest('hex'),item.sha256,'Default runtime context/current input binding drift')
 return {query_ms:10000,public_ms:11000,p95_ms:6000}
}
