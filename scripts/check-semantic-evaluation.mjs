import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash,randomBytes} from 'node:crypto'
import {resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'

// DI-SC-20..23: validate real frozen inputs; metric rankings are synthetic unit
// fixtures only. This process has neither model credentials nor network access.
const files=['scripts/semantic_evaluation.py','scripts/test_semantic_evaluation.py',
 'scripts/semantic_formal_protocol.py','scripts/test_semantic_formal_protocol.py',
 'scripts/rag_quality.py','scripts/test_rag_quality.py',
 'scripts/build_rag_quality_corpus.py','scripts/test_rag_corpus.py',
 ...['authoring','dataset','development','formal','documents','freeze']
   .map(name=>'document-parser/testdata/rag-quality-v1/'+name+'.json'),
 'scripts/local_delivery_generation.py','scripts/test_classroom_generation_wiring.py',
 ...['budget','embeddings','google_embeddings','transport_pool','runtime_wallet','gateway_core',
     'gateway_http','gateway_main','generation','generation_main','test_gateway_core','test_runtime_wallet']
    .map(name=>'model-service/'+name+'.py'),
 'document-parser/testdata/semantic-v2/candidate-inputs.zip',
 'document-parser/testdata/semantic-v2/development-questions.json',
 'document-parser/testdata/semantic-v2/formal-questions.json',
 'document-parser/testdata/semantic-v3/formal-questions.json']
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
const sources=files.map(path=>({path,sha256:hash(path)}))
const tc=JSON.parse(readFileSync('scripts/toolchain.json'))
const id='campus-semantic-evaluation-'+randomBytes(6).toString('hex')
const out=resolve('output/semantic-evaluation-check',id);mkdirSync(out,{recursive:true})
const child=spawnSync('docker',['run','--rm','--name',id,'--label','campus.verifier='+id,
 '--network','none','--user','65532:65532','--read-only','--cap-drop','ALL',
 '--security-opt','no-new-privileges','--memory','128m','--memory-swap','128m',
 '--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=16m',
 '--env','SEMANTIC_TEST_ROOT=/input',
 ...files.flatMap(path=>['--mount','type=bind,source='+resolve(path)+',target=/input/'+path+',readonly']),
 '--entrypoint','python',tc.documentPythonImage,'-B','-I','-c',
 "import sys,unittest;sys.path.insert(0,'/input/scripts');suite=unittest.defaultTestLoader.loadTestsFromNames(['test_semantic_evaluation','test_rag_quality','test_classroom_generation_wiring','test_rag_corpus','test_semantic_formal_protocol']);result=unittest.TextTestRunner(verbosity=2).run(suite);sys.exit(not result.wasSuccessful())"],
 {encoding:'utf8',timeout:30000,maxBuffer:1<<20})
const log=(child.stdout??'')+(child.stderr??'');writeFileSync(out+'/tests.txt',log)
const inspect=spawnSync('docker',['inspect',id],{encoding:'utf8',timeout:10000})
let cleanup=inspect.status===1&&(inspect.stderr??'').toLowerCase().includes('no such object: '+id)
if(inspect.status===0){
 const instance=JSON.parse(inspect.stdout)[0]
 assert.equal(instance.Config.Labels['campus.verifier'],id)
 cleanup=spawnSync('docker',['rm','-f',id],{encoding:'utf8',timeout:10000}).status===0
}
const unchanged=sources.every(s=>hash(s.path)===s.sha256)
const success=child.status===0&&/Ran 53 tests/.test(log)&&/\nOK\s*$/.test(log)&&!log.includes('skipped')&&cleanup&&unchanged
writeFileSync(out+'/results.json',JSON.stringify({exit_code:success?0:1,child_exit_code:child.status,
 scope:'DI-SC-20..23: offline actual100 formal/20 development gold/quote checks and synthetic metric unit tests; no real retrieval/quality result',
 image:tc.documentPythonImage,tests:53,original_tests:13,new_rag_tests:23,classroom_wiring_tests:3,corpus_tests:5,http_transport_tests:9,sources,source_unchanged:unchanged,cleanup,
 cleanup_probe:{id,exit_code:inspect.status,stderr:inspect.stderr}},null,2)+'\n')
assert.ok(success,'Semantic evaluation checks failed; inspect '+out)
console.log('DI-SC-20..23 / RQ-01..02: original13 plus23 quality,3 classroom routing,5 corpus and9 HTTP boundary checks passed; no project inference or real retrieval quality claim. '+out)
