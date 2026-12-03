import assert from'node:assert/strict'
import{copyFileSync,mkdirSync,readFileSync,readdirSync,writeFileSync,existsSync}from'node:fs'
import{resolve}from'node:path'
import{fileURLToPath}from'node:url'
import{createHash,randomBytes}from'node:crypto'

export const gatewayFiles=Object.freeze(['Dockerfile','budget.py','embeddings.py','google_embeddings.py','transport_pool.py','runtime_wallet.py','gateway_core.py','gateway_http.py','gateway_main.py','profile-v1.json'])
export function prepareDefaultGatewayContext({checkOnly=false}={}){
 const sources=gatewayFiles.map(name=>({name,path:name==='profile-v1.json'?'docs/contracts/semantic-v1/profile-v1.json':'model-service/'+name}))
 for(const s of sources)s.sha256=createHash('sha256').update(readFileSync(s.path)).digest('hex')
 const digest=createHash('sha256').update(JSON.stringify(sources)).digest('hex'),relative='output/model-gateway-default-runtime/context-'+digest.slice(0,12),directory=resolve(relative)
 if(!checkOnly){mkdirSync(directory,{recursive:true});for(const s of sources)copyFileSync(s.path,directory+'/'+s.name)}
 assert.ok(existsSync(directory),'Run setup:model-runtime before building the default gateway')
 assert.deepEqual(readdirSync(directory).sort(),[...gatewayFiles].sort(),'Gateway context must contain only exact public inputs')
 for(const s of sources)assert.equal(createHash('sha256').update(readFileSync(directory+'/'+s.name)).digest('hex'),s.sha256)
 return {directory,relative,sources,digest}
}
export function prepareGatewayContext(){
 const directory=resolve('output/model-gateway-build/campus-gateway-context-'+randomBytes(6).toString('hex'))
 mkdirSync(directory,{recursive:true})
 const sources=[]
 for(const name of gatewayFiles){
  const source=name==='profile-v1.json'?'docs/contracts/semantic-v1/profile-v1.json':'model-service/'+name
  const sha256=createHash('sha256').update(readFileSync(source)).digest('hex')
  copyFileSync(source,directory+'/'+name);sources.push({path:source,name,sha256})
 }
 assert.deepEqual(readdirSync(directory).sort(),[...gatewayFiles].sort())
 assert.ok(!gatewayFiles.some(n=>n.includes('.env')||n.startsWith('test_')))
 return {directory,sources}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 assert.equal(process.argv.length,2)
 const context=prepareGatewayContext()
 writeFileSync('output/model-gateway-build/latest-context.json',JSON.stringify(context,null,2)+'\n')
 console.log(context.directory)
}
