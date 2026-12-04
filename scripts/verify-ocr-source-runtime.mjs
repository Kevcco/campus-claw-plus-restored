// Real image-owned HTTP/renderer/OCR tests. Only public development inputs enter.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'

assert.equal(process.argv.length,2,'Use the exact verified source-runtime producer result')
const latest=JSON.parse(readFileSync('output/ocr-source-runtime/latest.json'))
assert.equal(latest.exit_code,0);assert.match(latest.image_id,/^sha256:[a-f0-9]{64}$/)
const producer=JSON.parse(readFileSync(latest.directory+'/results.json'))
assert.equal(producer.exit_code,0);assert.equal(producer.image_id,latest.image_id)
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const profile='docs/contracts/ocr-v2/source-runtime.json'
assert.equal(hash(profile),producer.sources.find(s=>s.path===profile).sha256)
const id='campus-source-http-'+randomBytes(6).toString('hex'),directory=resolve('output/ocr-source-http',id)
const inputs=resolve(directory,'inputs');mkdirSync(inputs,{recursive:true})
const fixtureSources=[...['dev-01.png','dev-02.jpg','dev-03.png','dev-04.png'].map(n=>'document-parser/testdata/ocr-v1/development-positive/'+n),
  'document-parser/testdata/ocr-v1/pdf/development-positive.pdf',...['partial-blank.pdf','encrypted.pdf','oversized.pdf','too-many.pdf','corrupt.pdf','text-only.pdf','mixed.pdf'].map(n=>'document-parser/testdata/ocr-mixed-v2/'+n)]
const fixtures=fixtureSources.map(source=>{const name=source.split('/').at(-1);copyFileSync(source,inputs+'/'+name);return {name,source,sha256:hash(source)}})
assert.equal(fixtures.length,12)
const test=resolve('document-parser/test_ocr_v2_http.py')
const report={run_id:id,exit_code:1,scope:'Image-owned real HTTP/OCR development regression; not formal quality or default activation',
  image_id:latest.image_id,baseline_image_id:'sha256:64fa04a29ab922c9a442aa941089ab9cebacd49baa3c220903da98da6f860cae',
  test_sha256:hash(test),driver_sha256:hash('scripts/verify-ocr-source-runtime.mjs'),fixtures,results:[]}
const live=[]
try{
  for(const [label,image] of [['source',report.image_id],['baseline',report.baseline_image_id]]){
    const capture=resolve(directory,label),name=id+'-'+label;mkdirSync(capture);live.push(name)
    const started=Date.now(),r=spawnSync('docker',['run','--rm','--name',name,'--network','none','--read-only','--user','65532:65532',
      '--cap-drop','ALL','--security-opt','no-new-privileges','--memory','512m','--memory-swap','512m','--cpus','1','--pids-limit','32',
      '--tmpfs','/tmp:rw,noexec,nosuid,size=64m','--mount',`type=bind,source=${inputs},target=/inputs,readonly`,
      '--mount',`type=bind,source=${capture},target=/capture`,'--mount',`type=bind,source=${test},target=/tests/test_http.py,readonly`,
      '--env','PYTHONPATH=/app:/opt/pdfium','--entrypoint','python',image,'-B','/tests/test_http.py'],
      {encoding:'utf8',timeout:180000,maxBuffer:2<<20})
    const output=(r.stdout??'')+(r.stderr??'');writeFileSync(directory+'/'+label+'.txt',output)
    report.results.push({label,image_id:image,exit_code:r.status,duration_ms:Date.now()-started})
    assert.equal(r.status,0,label+' actual HTTP tests failed');assert.match(output,/Ran 4 tests/);assert.match(output,/\nOK\s*$/)
    assert.equal(readdirSync(capture).length,7)
    for(const fixture of fixtures)assert.equal(hash(fixture.source),fixture.sha256)
  }
  report.responses=readdirSync(directory+'/source').sort().map(name=>({name,
    source_sha256:hash(directory+'/source/'+name),baseline_sha256:hash(directory+'/baseline/'+name),
    byte_equal:readFileSync(directory+'/source/'+name).equals(readFileSync(directory+'/baseline/'+name))}))
  assert.equal(report.responses.length,7)
  assert.ok(report.responses.filter(row=>/^dev-0[1-4]/.test(row.name)).every(row=>row.byte_equal),'Frozen image OCR changed')
  assert.equal(hash(test),report.test_sha256);assert.equal(hash('scripts/verify-ocr-source-runtime.mjs'),report.driver_sha256)
  report.exit_code=0
}catch(error){report.error=error.message;process.exitCode=1}
finally{
  report.cleanup=[]
  for(const name of live){const result=spawnSync('docker',['rm','-f',name],{encoding:'utf8',timeout:10000});
    report.cleanup.push({name,ok:result.status===0||/No such (container|object)/.test(result.stderr??'')})}
  if(report.cleanup.some(row=>!row.ok)){report.exit_code=1;process.exitCode=1}
  writeFileSync(directory+'/results.json',JSON.stringify(report,null,2)+'\n')
  writeFileSync('output/ocr-source-http/latest.json',JSON.stringify({directory,exit_code:report.exit_code})+'\n')
  console.log(JSON.stringify({run_id:id,exit_code:report.exit_code,responses:report.responses?.map(r=>({name:r.name,byte_equal:r.byte_equal}))}))
}
