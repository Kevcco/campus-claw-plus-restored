import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {spawnSync} from 'node:child_process'

// Optional native Windows browser acceptance alongside the unchanged portable
// default HTTPS suites. All credentials/profiles remain in the owned fixture.
export function verifyOCRDefaultBrowser({id,directory,port,compose,evidence,secrets}){
 const root=resolve('.'),artifacts=resolve('output/playwright',id+'-ocr-default'),work=resolve(directory,'b')
 assert.equal(dirname(artifacts),resolve('output/playwright'))
 mkdirSync(artifacts,{recursive:true});mkdirSync(resolve(work,'output/local-system'),{recursive:true,mode:0o700})
 const origin='https://campus.test'+(port===443?'':':'+port),backend=resolve(directory,'backend.env')
 const previous=readFileSync(backend,'utf8')
 assert.equal((previous.match(/^AUTH_TRUSTED_ORIGIN=/gm)??[]).length,1)
 writeFileSync(backend,previous.replace(/^AUTH_TRUSTED_ORIGIN=.*$/m,'AUTH_TRUSTED_ORIGIN='+JSON.stringify(origin)),{mode:0o600})
 compose('DI browser fixture uses its actual published HTTPS origin',['up','-d','--no-deps','--force-recreate','--wait','--wait-timeout','45','backend'])
 const config=resolve(directory,'default-browser.json')
 writeFileSync(config,JSON.stringify({root,directory,artifacts,work,origin}),{mode:0o600})
 const result=spawnSync('python',[resolve('scripts/verify-ocr-default-browser.py'),config],{
  cwd:work,encoding:'utf8',timeout:240000,maxBuffer:2<<20,env:{...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8'},windowsHide:true})
 const redact=text=>secrets.reduce((s,value)=>value?s.replaceAll(value,'<redacted>'):s,String(text))
 writeFileSync(resolve(artifacts,'browser.txt'),redact((result.stdout??'')+(result.stderr??'')))
 assert.equal(result.status,0,'Actual default OCR browser failed; inspect '+artifacts)
 const proof=JSON.parse(readFileSync(resolve(artifacts,'results.json')))
 assert.equal(proof.exit_code,0);assert.equal(proof.tls_errors_ignored,false)
 assert.ok(proof.cases.length>=12);assert.equal(new Set(proof.cases).size,proof.cases.length);assert.deepEqual(proof.page_errors,[])
 assert.deepEqual(proof.native_zoom,{setting:'browser.content.full-zoom',value:2,before_css_width:1440,after_css_width:720,css_zoom:1,profile_isolated:true,restored_css_width:1440})
 assert.equal(proof.screenshots.length,9)
 assert.deepEqual(proof.original_formats,[{format:'png',sources:['ocr']},{format:'jpg',sources:['ocr']},{format:'pdf',sources:['text_layer','ocr','text_layer']}])
 assert.equal(proof.replay.same_key,true);assert.equal(proof.replay.same_body,true);assert.equal(proof.replay.latest_revision,2)
 evidence.push({label:'DI-SC-13/18 actual default OCR browser',exit_code:0,artifacts,cases:proof.cases,screenshots:proof.screenshots,origin,tls_errors_ignored:false})
}
