import {readFileSync,readdirSync}from'node:fs'
import {fileURLToPath}from'node:url'
import SwaggerParser from'@apidevtools/swagger-parser'
import Ajv2020 from'ajv/dist/2020.js'
import addFormats from'ajv-formats'
const root=new URL('../docs/contracts/',import.meta.url)
const canonical=p=>process.platform==='win32'?p.replaceAll('\\','/').replace(/^[A-Z]:/,v=>v.toLowerCase()):p
const strip=v=>Array.isArray(v)?v.map(strip):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([k])=>!['$id','$schema'].includes(k)).map(([k,x])=>[k,strip(x)])):v
export async function loadImagePublic(){
 const names=['ocr-image-originals/openapi.json','ocr-image-originals/Public.schema.json',...readdirSync(new URL('schemas/',root)).filter(n=>n.endsWith('.json')).map(n=>'schemas/'+n)]
 const sources=names.map(n=>({path:fileURLToPath(new URL(n,root)),value:JSON.parse(readFileSync(new URL(n,root)))}))
 const allowed=new Map(sources.flatMap(({path,value})=>[[canonical(path),value],...(value.$id?[[value.$id,value]]:[])]))
 const api=await SwaggerParser.validate(sources[0].path,{resolve:{file:false,http:false,localImage:{order:1,canRead:f=>allowed.has(canonical(f.url)),read:f=>JSON.stringify(allowed.get(canonical(f.url)))}},dereference:{circular:false}})
 const ajv=new Ajv2020({strict:true});addFormats(ajv);for(const {value}of sources.slice(1))ajv.addSchema(value)
 const id=sources[1].value.$id,direct=Object.fromEntries(['Document','Detail','Page'].map(n=>[n,ajv.getSchema(id+'#/$defs/'+n)]))
 return{api,direct,error:ajv.getSchema('https://campusclaw.invalid/contracts/v1/Error.schema.json'),response:(path,method,status)=>{const a=new Ajv2020({strict:true});addFormats(a);return a.compile(strip(api.paths[path][method].responses[status].content['application/json'].schema))}}
}
