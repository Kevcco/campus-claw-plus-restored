import assert from'node:assert/strict'
import{spawnSync}from'node:child_process'
import{readFileSync,writeFileSync,mkdirSync}from'node:fs'
import{resolve}from'node:path'
import{randomBytes,createHash}from'node:crypto'
import{auditCache,databaseArgs,scanner}from'./verify-image-audits.mjs'
const image=process.argv[2];assert.match(image??'',/^sha256:[a-f0-9]{64}$/);assert.equal(process.argv.length,3)
const id='campus-native-audit-'+randomBytes(6).toString('hex'),dir=resolve('output/ocr-native-audit',id),{volume}=auditCache(id,true)
mkdirSync(dir,{recursive:true});const report={run_id:id,image_id:image,exit_code:1,scope:'actual candidate native-payload OS and recognized Python packages; manual compiled/embedded native audit remains separate',results:[]}
function run(label,args,timeout=180000){const p=spawnSync('docker',args,{encoding:'utf8',timeout,maxBuffer:4<<20});report.results.push({label,exit_code:p.status});writeFileSync(dir+'/'+report.results.length+'.txt',(p.stdout??'')+(p.stderr??''));assert.equal(p.status,0,label);return p.stdout.trim()}
try{
 assert.equal(run('resolve exact candidate',['image','inspect','--format','{{.Id}}',image]),image)
 run('export candidate without scanner socket',['image','save','--output',dir+'/image.tar',image])
 run('scan exact candidate',['run','--rm','--name',id,'--mount',`type=bind,source=${dir},target=/reports`,'-v',volume+':/root/.cache/trivy',scanner,'image','--input','/reports/image.tar',...databaseArgs,'--cache-backend','memory','--scanners','vuln','--severity','HIGH,CRITICAL','--exit-code','1','--list-all-pkgs','--no-progress','--timeout','3m','--format','json','--output','/reports/native.json'],210000)
 const raw=readFileSync(dir+'/native.json'),data=JSON.parse(raw);assert.equal(data.Metadata.OS.Family,'alpine')
 const os=data.Results.filter(r=>r.Class==='os-pkgs').flatMap(r=>r.Packages??[]);assert.ok(os.length>=40);assert.ok(os.some(p=>p.Name==='zlib'&&p.Version==='1.4-r0'));assert.ok(os.some(p=>p.Name==='leptonica'&&p.Version==='1.87.0-r0'))
 assert.ok(data.Results.some(r=>r.Packages?.some(p=>p.Name==='pypdfium2'&&p.Version==='5.15.2')),'Scanner must recognize real installed PDFium wrapper')
 assert.equal(data.Results.flatMap(r=>r.Vulnerabilities??[]).length,0)
 report.database=JSON.parse(run('record actual database metadata',['run','--rm','--network','none','-v',volume+':/root/.cache/trivy','--entrypoint','cat',scanner,'/root/.cache/trivy/db/metadata.json']))
 report.raw_sha256=createHash('sha256').update(raw).digest('hex');report.os_packages=os.length;report.HIGH=0;report.CRITICAL=0;report.exit_code=0
}catch(e){report.error=e.message;console.error(e.message)}finally{
 const p=spawnSync('docker',['rm','-f',id],{encoding:'utf8',timeout:10000});report.cleanup=p.status===0||(p.stderr??'').includes('No such container');if(!report.cleanup)report.exit_code=1
 writeFileSync(dir+'/results.json',JSON.stringify(report,null,2)+'\n');writeFileSync('output/ocr-native-audit/latest.json',JSON.stringify({directory:dir,exit_code:report.exit_code})+'\n')
}
process.exitCode=report.exit_code
