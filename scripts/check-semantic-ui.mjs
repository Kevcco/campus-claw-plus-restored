import assert from 'node:assert/strict'
import {spawn,spawnSync} from 'node:child_process'
import {createServer} from 'node:http'
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {randomBytes,createHash} from 'node:crypto'

assert.equal(process.argv.length,2)
const root=resolve('.'),id='campus-semantic-ui-'+randomBytes(6).toString('hex'),dir=resolve('output/semantic-ui/'+id)
mkdirSync(dir,{recursive:true})
const require=createRequire(resolve('frontend/package.json')),{build}=require('esbuild')
const list=spawnSync('git',['ls-files','-z','-co','--exclude-standard','--','frontend'],{encoding:'utf8'});assert.equal(list.status,0)
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),sources=[...new Set(list.stdout.split('\0').filter(p=>p&&existsSync(p)))].map(path=>({path,sha256:hash(path)}))
const report={exit_code:1,scope:'explicit real React CatalogPage/IndexPanel in loopback Firefox using synthetic clients; not default UI activation, real login/API/provider or C3',sources,checks:[]}
let server
try{
 const entry=`import React,{useState}from'react';import{createRoot}from'react-dom/client';
import{CatalogPage}from ${JSON.stringify(resolve('frontend/src/materials/CatalogPage.tsx'))};
import{AuthError}from ${JSON.stringify(resolve('frontend/src/auth/client.ts'))};
import{profileId}from ${JSON.stringify(resolve('frontend/src/semantic/contracts.ts'))};
import ${JSON.stringify(resolve('frontend/src/sample-theme.css'))};import ${JSON.stringify(resolve('frontend/src/materials/materials.css'))};
const parsed={document_id:'2',chunk_id:'1',document_version:1,title:'微积分：从变化率理解导数',location:{kind:'pdf_page',unit:1,char_start:0,char_end:6},quote:'变化率与导数',url:'/api/v1/documents/2'};
const reviewed={document_id:'3',title:'扫描讲义：变化率练习',revision:2,page:1,char_start:0,char_end:6,quote:'核对后的内容',url:'/api/v1/documents/3/ocr-revisions/2'};
const f={failQuery:false,emptyQuery:false,delayQuery:0,keywordCalls:0,semanticCalls:0,rebuildCalls:[],lost:true,status:{state:'empty',index_version:null,profile_id:profileId,job:null}};window.fixture=f;
const client={materials:{list:async()=>({items:[],page:1,page_size:20,total:0}),search:async()=>{f.keywordCalls++;return{mode:'keyword',items:[]}}},documents:{list:async()=>({items:[{id:'2',title:parsed.title,format:'pdf',version:1,status:'ready',size_bytes:20480,attempts:1,page_count:1,failure_reason:null,created_at:'2026-11-20T00:00:00.000Z',updated_at:'2026-11-20T00:00:00.000Z'}],page:1,page_size:20,total:1}),search:async()=>{f.keywordCalls++;return{mode:'keyword',items:[parsed]}},detail:async()=>{}},ocr:{search:async()=>{f.keywordCalls++;return{mode:'keyword',items:[reviewed]}}},semantic:{
 search:async(q,mode)=>{f.semanticCalls++;if(f.delayQuery)await new Promise(r=>setTimeout(r,f.delayQuery));if(f.failQuery)throw new AuthError(503,'智能检索暂不可用，可稍后重试或主动选择关键词搜索。');return{mode,index_version:'b'.repeat(64),items:f.emptyQuery?[]:[{source:'ocr',citation:reviewed},{source:'document',citation:parsed}]}},
 status:async()=>structuredClone(f.status),
 rebuild:async(input,key)=>{f.rebuildCalls.push({input:structuredClone(input),key});const jobId=input.retry_job_id?'8':'7';f.status={state:'ready',index_version:'b'.repeat(64),profile_id:profileId,job:{job_id:jobId,state:'succeeded',processed:1,total:1,failure_reason:null,can_retry:false}};if(f.lost){f.lost=false;throw new AuthError(0,'提交结果尚未确认，请确认原请求。')}return{job_id:jobId,status:'accepted',status_url:'/api/v1/document-index?job_id='+jobId}}
}};
function Fixture(){const[role,setRole]=useState('teacher');const[context,setContext]=useState(0);return <><header className="topbar"><a className="brand" href="#">CampusClawPlus</a><label>验收身份<select id="fixture-role" value={role} onChange={e=>setRole(e.target.value)}><option value="teacher">教师</option><option value="student">学生</option></select></label><button id="fixture-context" onClick={()=>setContext(n=>n+1)}>切换验收上下文</button></header><div className="workspace"><nav><a href="#">工作台</a><a href="#" aria-current="page">资料</a><a href="#">作业</a></nav><main className="account-content"><CatalogPage key={role+context} client={client} principal={{role,user_id:'1',class_id:'1',session_id:'a'.repeat(32),session_version:1,expires_at:'2030-01-01T00:00:00.000Z'}} onOpen={()=>{}}/></main></div></>};createRoot(document.getElementById('root')).render(<Fixture/>);
`
 writeFileSync(dir+'/entry.tsx',entry)
 const bundled=await build({entryPoints:[dir+'/entry.tsx'],bundle:true,jsx:'automatic',format:'esm',target:'es2022',outdir:dir+'/bundle',nodePaths:[resolve('frontend/node_modules')],write:false})
 const assets=new Map(bundled.outputFiles.map(f=>['/'+f.path.split(/[\\/]/).at(-1),f.contents]))
 const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/entry.css"><title>智能检索组件验收</title><div id="root"></div><script type="module" src="/entry.js"></script></html>'
 server=createServer((req,res)=>{const body=req.url==='/'?html:assets.get(req.url);res.writeHead(body?200:404,{'Content-Type':req.url?.endsWith('.js')?'application/javascript':req.url?.endsWith('.css')?'text/css':'text/html','Cache-Control':'no-store'});res.end(body??'Not found')})
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port
 writeFileSync(dir+'/browser-config.json',JSON.stringify({origin,directory:dir}))
 const child=spawn('python',[resolve('scripts/check-semantic-ui.py'),dir+'/browser-config.json'],{env:{...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8'},stdio:['ignore','pipe','pipe']})
 const output=[];child.stdout.on('data',x=>output.push(x));child.stderr.on('data',x=>output.push(x))
 const result=await new Promise(r=>child.once('exit',r));writeFileSync(dir+'/browser.txt',Buffer.concat(output));assert.equal(result,0,'browser component test: '+dir)
 report.browser=JSON.parse(readFileSync(dir+'/browser-proof.json'));assert.equal(report.browser.exit_code,0)
 const snapshot=dir+'/snapshot'
 for(const s of sources){const target=snapshot+'/'+s.path;mkdirSync(dirname(target),{recursive:true});copyFileSync(s.path,target)}
 const path=snapshot+'/frontend/src/auth/client.ts',raw=readFileSync(path,'utf8'),guard="writing || semanticOperation === 'search'"
 assert.equal(raw.split(guard).length,2);writeFileSync(path,raw.replace(guard,'writing'))
 const testArgs=['--experimental-strip-types','--test',snapshot+'/frontend/tests/semantic.test.mjs']
 const red=spawnSync(process.execPath,testArgs,{encoding:'utf8',timeout:30000});writeFileSync(dir+'/query-replay-red.txt',(red.stdout??'')+(red.stderr??''));assert.equal(red.status,1);assert.match(red.stdout+red.stderr,/query401/)
 writeFileSync(path,raw)
 const restored=spawnSync(process.execPath,testArgs,{encoding:'utf8',timeout:30000});writeFileSync(dir+'/query-replay-restored.txt',(restored.stdout??'')+(restored.stderr??''));assert.equal(restored.status,0)
 report.checks.push({name:'potentially billed query must not replay after401',red_exit:1,restored_exit:0});report.exit_code=0
}catch(e){report.error=e.message;console.error(e.stack??e.message)}finally{
 if(server)await new Promise(r=>server.close(r))
 report.source_unchanged=sources.every(s=>hash(s.path)===s.sha256);assert.ok(report.source_unchanged)
 writeFileSync(dir+'/results.json',JSON.stringify(report,null,2)+'\n')
}
console.log('Semantic UI component exit '+report.exit_code+': '+dir);process.exitCode=report.exit_code
