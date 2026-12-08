import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync,existsSync,copyFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {randomBytes} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {scanner,auditCache,databaseArgs} from './verify-image-audits.mjs'
import {validateApplicationScan} from './application-image-report.mjs'
import {validateFrontendInventory,loadCurrentFrontendSecurity} from './frontend-maintenance-current.mjs'
import {loadBatchInputs,validateBatch,auditedImageServices} from './service-batches.mjs'
import {loadRollback8Contract,retained8Ids,checksum,validateRollback8Audit} from './schema8-https-contract.mjs'

export function frontend8Dockerfile(){
  loadRollback8Contract()
  const p=loadCurrentFrontendSecurity()
  return `ARG RETAINED_FRONTEND_IMAGE\nFROM nginx@sha256:bef154735288bc38d99fac41ae63730684bcc661503673a04a0f9bc526ba8598 AS security-apks\nADD --checksum=sha256:${p.sha256} ${p.url} /security-apks/libxml2.apk\nFROM \${RETAINED_FRONTEND_IMAGE}\nRUN --network=none --mount=type=bind,from=security-apks,source=/security-apks,target=/security-apks apk add --no-network --no-cache /security-apks/libxml2.apk && apk --no-network info --exists libxml2=2.13.9-r5\nRUN apk add --no-cache libcrypto3=3.5.10-r0 libssl3=3.5.10-r0 busybox=1.37.0-r32 busybox-binsh=1.37.0-r32 ssl_client=1.37.0-r32\n`
}

export function cleanupSchema8Images(report,execute=(args)=>spawnSync('docker',args,{encoding:'utf8',timeout:30000})){
  assert.match(report.run_id,/^campus-schema8-audit-[a-f0-9]{12}$/)
  const result=[]
  const remove=(ref,expected,kind)=>{
    const before=execute(['image','inspect','--format','{{.Id}}',ref])
    if(before.status!==0){assert.match(before.stderr??'',/No such|not found/i);result.push({resource:ref,absent:true,ok:true});return}
    assert.equal(before.stdout.trim(),expected,'Foreign image/tag cannot be removed')
    if(kind==='tag')assert.ok(ref.startsWith(report.run_id+'-'))
    else {assert.ok(Object.values(retained8Ids).includes(ref));assert.equal(report.imported_images.filter(i=>i.image_id===ref&&i.was_absent).length,1)}
    const done=execute(['image','rm',ref]);result.push({resource:ref,exit_code:done.status,ok:done.status===0})
  }
  for(const item of [...(report.owned_tags??[])].reverse())remove(item.tag,item.image_id,'tag')
  for(const item of [...(report.imported_images??[])].reverse())if(item.was_absent)remove(item.image_id,item.image_id,'id')
  return result
}

async function main(args){
  assert.ok(args.includes('--prepared-db'))
  assert.ok(args.every(a=>['--prepared-db','--retain-images'].includes(a)||a.startsWith('--current-audit-since='))&&new Set(args).size===args.length)
  const sinceArgs=args.filter(a=>a.startsWith('--current-audit-since='));assert.equal(sinceArgs.length,1)
  const since=Date.parse(sinceArgs[0].split('=').slice(1).join('='));assert.ok(Number.isFinite(since)&&since<=Date.now()&&Date.now()-since<590000)
  const retain=args.includes('--retain-images'),c=loadRollback8Contract(),id='campus-schema8-audit-'+randomBytes(6).toString('hex')
  const parent=resolve('output/schema8-image-verify'),dir=resolve(parent,id);assert.equal(dirname(dir),parent);mkdirSync(dir,{recursive:true})
  const current={mysql:JSON.parse(readFileSync('output/mysql-image-verify/results.json')),app:JSON.parse(readFileSync('output/application-image-verify/results.json'))}
  for(const report of Object.values(current)){assert.ok(Date.parse(report.time)>=since&&Date.parse(report.time)<=Date.now(),'Current7 audit must come from this invocation');assert.equal(report.exit_code,0);assert.ok(report.retained_tags?.length)}
  const services=auditedImageServices(current.mysql,current.app,validateBatch(loadBatchInputs()))
  const cache=auditCache(id,true);assert.equal(cache.owned,false)
  const r={run_id:id,time:new Date().toISOString(),exit_code:1,scope:'exact retained8 applications with security-only safe frontend; no runtime/data/model calls',owned_tags:[],imported_images:[],results:[],preparation_cleanup:[],scans:[],retained_images:false}
  const inspectors=new Set()
  const docker=(label,args,{timeout=180000,allowFailure=false}={})=>{
    const result=spawnSync('docker',args,{encoding:'utf8',timeout,maxBuffer:8<<20})
    r.results.push({label,exit_code:result.status,output:(result.stdout??'')+(result.stderr??'')});console.log(label+': exit '+result.status)
    if(!allowFailure)assert.equal(result.status,0,label+' failed; original output retained')
    return result
  }
  const py=(op,input)=>{
    const v=spawnSync('python',['-B','scripts/schema8_retained.py',op,input],{encoding:'utf8',timeout:60000,maxBuffer:2<<20,env:{...process.env,PYTHONUTF8:'1'}})
    writeFileSync(dir+'/python-'+op+'-'+(op==='prepare'?'retained':input.includes('before')?'before':'after')+'.txt',(v.stdout??'')+(v.stderr??''))
    assert.equal(v.status,0,'Exact retained8 archive/source check failed');return JSON.parse(v.stdout)
  }
  const inspectId=ref=>docker('inspect exact image '+ref,['image','inspect','--format','{{.Id}}',ref],{allowFailure:true,timeout:10000})
  const metadata=()=>JSON.parse(docker('record actual frozen vulnerability database',['run','--rm','--network','none','-v',cache.volume+':/root/.cache/trivy','--entrypoint','cat',scanner,'/root/.cache/trivy/db/metadata.json']).stdout)
  const assets=(image,which)=>{
    const name=id+'-assets-'+which
    docker('create nonrunning offline '+which+' asset inspector',['create','--name',name,'--label','campus.schema8.audit='+id,'--network','none','--read-only','--entrypoint','/bin/true',image]);inspectors.add(name)
    const state=JSON.parse(docker('prove old input is not served',['inspect','--format','{{json .State}}',name]).stdout)
    assert.equal(state.Status,'created');assert.equal(state.Running,false)
    const path=dir+'/frontend-'+which+'.tar';docker('export merged '+which+' static filesystem',['export','--output',path,name])
    const value=py('assets',path)
    const done=docker('remove own nonrunning '+which+' inspector',['rm',name]);inspectors.delete(name);r.preparation_cleanup.push({resource:name,exit_code:done.status,ok:true})
    return value
  }
  try{
    r.retained8=py('prepare',dir)
    for(const service of ['mysql','document-parser','document-ocr'])assert.equal(inspectId(services[service].image).stdout.trim(),services[service].image)
    for(const image of r.retained8.images){
      const before=inspectId(image.image_id)
      if(before.status===0){assert.equal(before.stdout.trim(),image.image_id);r.imported_images.push({image_id:image.image_id,was_absent:false});continue}
      assert.match(before.stderr??'',/No such|not found/i)
      for(const tag of image.repo_tags){const tagBefore=inspectId(tag);assert.notEqual(tagBefore.status,0,'Do not overwrite a preexisting archive tag')}
      r.imported_images.push({image_id:image.image_id,was_absent:true})
      docker('load exact retained8 '+image.service,['image','load','--input',image.archive])
      assert.equal(inspectId(image.image_id).stdout.trim(),image.image_id)
    }
    const base=id+'-frontend:retained-base';assert.notEqual(inspectId(base).status,0)
    r.owned_tags.push({tag:base,image_id:retained8Ids.frontend});docker('name exact retained8 frontend for isolated build',['image','tag',retained8Ids.frontend,base])
    r.frontend_base=retained8Ids.frontend
    const before=assets(retained8Ids.frontend,'before')
    const context=dir+'/context';mkdirSync(context);writeFileSync(context+'/Dockerfile',frontend8Dockerfile())
    const tag=id+'-frontend:verification'
    r.pending_frontend_tag=tag
    docker('derive safe8 frontend with only frozen signed APK',['build','--pull=false','--label','campus.schema8.audit='+id,'--build-arg','RETAINED_FRONTEND_IMAGE='+base,'--file',context+'/Dockerfile','--tag',tag,context])
    const front=inspectId(tag).stdout.trim();assert.match(front,/^sha256:[a-f0-9]{64}$/);r.owned_tags.push({tag,image_id:front})
    const after=assets(front,'after');assert.deepEqual(after,before,'Security patch must preserve all actual8 HTML/assets/nginx.conf bytes and modes')
    r.frontend_assets={before,after}
    r.services={mysql:services.mysql,backend:{image:retained8Ids.backend,pull_policy:'never'},admin:{image:retained8Ids.admin,pull_policy:'never'},frontend:{image:front,pull_policy:'never'},'document-parser':services['document-parser'],'document-ocr':services['document-ocr']}
    r.current_reports={mysql_sha256:checksum(readFileSync('output/mysql-image-verify/results.json')),app_sha256:checksum(readFileSync('output/application-image-verify/results.json'))}
    r.reused=['mysql','document-parser','document-ocr'].map(service=>({service,image_id:r.services[service].image,HIGH:0,CRITICAL:0,reason:'exact immutable ID from original same-round successful current7 audit'}))
    r.database_before=metadata()
    assert.deepEqual(r.database_before,current.mysql.summary.vulnerability_database)
    assert.deepEqual(r.database_before,current.app.summaries.find(x=>x.vulnerability_database).vulnerability_database)
    for(const service of ['backend','admin','frontend']){
      const image=r.services[service].image,path=dir+'/'+service+'.json'
      docker('export exact8 '+service+' without scanner socket',['image','save','--output',dir+'/scan-image.tar',image])
      docker('strict HIGH/CRITICAL exact8 '+service,['run','--rm','--name',id+'-scanner','--label','campus.schema8.audit='+id,'--network','none','--mount',`type=bind,source=${dir},target=/reports`,'-v',cache.volume+':/root/.cache/trivy',scanner,'image','--input','/reports/scan-image.tar',...databaseArgs,'--skip-db-update','--cache-backend','memory','--scanners','vuln','--severity','HIGH,CRITICAL','--exit-code','1','--list-all-pkgs','--no-progress','--timeout','3m','--format','json','--output','/reports/'+service+'.json'],{timeout:210000})
      const raw=readFileSync(path),scan=JSON.parse(raw);validateApplicationScan(scan,service);if(service==='frontend')validateFrontendInventory(scan,{historical:true})
      r.scans.push({service,image_id:image,raw_file:path,raw_sha256:checksum(raw),HIGH:0,CRITICAL:0})
    }
    copyFileSync(dir+'/scan-image.tar',dir+'/safe8-frontend-image.tar')
    r.safe8_frontend_archive={file:'safe8-frontend-image.tar',sha256:checksum(readFileSync(dir+'/safe8-frontend-image.tar'))}
    r.database_after=metadata();r.database_unchanged=JSON.stringify(r.database_before)===JSON.stringify(r.database_after);assert.equal(r.database_unchanged,true)
    r.exit_code=0;r.retained_images=retain
    if(retain)validateRollback8Audit(r)
  }catch(error){r.error=error.message;console.error(error.message)}finally{
    for(const name of [...inspectors,id+'-scanner']){
      const item=docker('resolve owned inspector cleanup',['inspect','--format','{{index .Config.Labels "campus.schema8.audit"}}',name],{allowFailure:true,timeout:10000})
      if(item.status===0){assert.equal(item.stdout.trim(),id);const removed=docker('remove owned inspector',['rm','-f',name],{allowFailure:true,timeout:10000});r.preparation_cleanup.push({resource:name,exit_code:removed.status,ok:removed.status===0});if(removed.status!==0)r.exit_code=1}
      else assert.match(item.stderr??'',/No such|not found/i)
    }
    if(r.pending_frontend_tag&&!r.owned_tags.some(x=>x.tag===r.pending_frontend_tag)){
      const pending=docker('resolve partial owned build',['image','inspect','--format','{{json .}}',r.pending_frontend_tag],{allowFailure:true,timeout:10000})
      if(pending.status===0){const info=JSON.parse(pending.stdout);assert.equal(info.Config.Labels['campus.schema8.audit'],id);r.owned_tags.push({tag:r.pending_frontend_tag,image_id:info.Id})}
      else assert.match(pending.stderr??'',/No such|not found/i)
    }
    if(!retain||r.exit_code!==0){r.image_cleanup=cleanupSchema8Images(r);if(!r.image_cleanup.every(x=>x.ok))r.exit_code=1;r.retained_images=false}
    r.finished_at=new Date().toISOString();writeFileSync(dir+'/results.json',JSON.stringify(r,null,2)+'\n');writeFileSync(parent+'/results.json',JSON.stringify(r,null,2)+'\n')
  }
  console.log('Exact safe8 audit exit '+r.exit_code);process.exitCode=r.exit_code
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main(process.argv.slice(2))
