import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {posix} from 'node:path'
import {semanticLegacyInvariantView} from './semantic-runtime.mjs'

export const ocrOperations=[['GET','/api/v1/documents/{id}/ocr'],['GET','/api/v1/documents/{id}/ocr-source'],
 ['GET','/api/v1/documents/{id}/ocr-revisions/{revision}'],['POST','/api/v1/documents/{id}/ocr-reviews'],
 ['POST','/api/v1/documents/{id}/ocr-jobs'],['POST','/api/v1/documents/{id}/ocr-retry'],['GET','/api/v1/ocr-search']]
export const auxiliarySchemaFiles=['ocr-image-originals/Public.schema.json','ocr-public/OCRPublic.schema.json',
 'ocr-draft/OCRResult.schema.json','ocr-draft/OCRReview.schema.json','ocr-draft/OCRReviewReceipt.schema.json','ocr-v2/OCRSource.schema.json','semantic-v1/SemanticPublic.schema.json']
const json=p=>JSON.parse(readFileSync(p)),sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
export function runtimeReference(value,folder){
 if(Array.isArray(value))return value.map(v=>runtimeReference(v,folder))
 if(!value||typeof value!=='object')return value
 return Object.fromEntries(Object.entries(value).map(([k,v])=>{
  if(k!=='$ref'||typeof v!=='string')return[k,runtimeReference(v,folder)]
  const canonical='https://campusclaw.invalid/contracts/v1/'
  if(v.startsWith(canonical))return[k,'./schemas/'+v.slice(canonical.length)]
  if(v.startsWith('#')||/^[a-z]+:/i.test(v))return[k,v]
  return[k,'./'+posix.normalize(folder+'/'+v)]
 }))
}
export function frozenRuntimeOperations(folder){
 const path='docs/contracts/'+folder+'/openapi.json',binding=json('docs/contracts/ocr-runtime-activation.json')
 assert.equal(binding.machine_contracts[path],sha(path),'Frozen runtime operation source drift')
 const source=json(path),result={}
 for(const[path,item]of Object.entries(source.paths)){
  result[path]={}
  if(item.parameters)result[path].parameters=runtimeReference(item.parameters,folder)
  for(const[method,op]of Object.entries(item).filter(([m])=>['get','post'].includes(m))){
   const next=runtimeReference(op,folder)
   next['x-contract-status']='current';next['x-owner-change']='04E'
   next['x-spec-change']='openspec/changes/2026-11-13-materials-document-intelligence';next['x-budget-ms']=5000
   result[path][method]=next
  }
 }
 return result
}
export function validateOCRRuntimeOperations(api){
 const expected=frozenRuntimeOperations('ocr-public')
 assert.equal(ocrOperations.length,7)
 for(const[method,path]of ocrOperations){
  assert.deepEqual(api.paths[path],expected[path],'OCR operation/auth/parameters/response contract drift: '+method+' '+path)
 }
}

// The exact B contract is checked first. The projection below then retains
// every original A invariant for the PDF/DOCX branch, while the B image branch
// has its own exact schemas/fixtures and real SQL/HTTP tests.
export function documentLegacyInvariantView(api){
 const expected=frozenRuntimeOperations('ocr-image-originals'),copy=semanticLegacyInvariantView(api)
 const imageSchemaID=json('docs/contracts/ocr-image-originals/Public.schema.json').$id
 for(const[path,item]of Object.entries(expected))for(const[method,operation]of Object.entries(item).filter(([m])=>['get','post'].includes(m))){
  assert.deepEqual(copy.paths[path]?.[method],operation,'Image/PDF compatible operation drift: '+method+' '+path)
  const op=copy.paths[path][method]
  op['x-authorization'].student_visibility='ready'
  for(const response of Object.values(op.responses)){
   const schema=response.content?.['application/json']?.schema
   if(schema?.$ref?.startsWith(imageSchemaID+'#/$defs/')||schema?.$ref?.includes('/ocr-image-originals/Public.schema.json#/$defs/')){
    const name=schema.$ref.split('/').at(-1)
    schema.$ref='./schemas/'+({Document:'Document',Detail:'DocumentDetail',Page:'DocumentPage'}[name])+'.schema.json'
   }
  }
  if(path.endsWith('/download'))for(const name of ['image/png','image/jpeg'])delete op.responses[200].content[name]
  if(op['x-upload-limits']){
   op['x-upload-limits'].formats=['pdf','docx']
   op['x-idempotency'].atomic=['document','original_bytes','parse_job','original_202']
  }
 }
 return copy
}

// Exercise the combined root graph as well as the separately frozen component
// graphs. Unknown fields and impossible image/review states must fail both.
export function ocrBoundaryFixtures(){
 const image={id:'91',title:'扫描😀',format:'png',version:1,status:'needs_ocr',size_bytes:100,attempts:0,page_count:1,failure_reason:null,created_at:'2026-11-19T00:00:00.000Z',updated_at:'2026-11-19T00:00:00.000Z'}
 const revision={document_id:'91',original_version:1,revision:2,kind:'review',body:'课程😀',pages:[{page:1,text:'课程😀'}]}
 const citation={document_id:'91',title:'扫描😀',revision:2,page:1,char_start:2,char_end:3,quote:'😀',url:'/api/v1/documents/91/ocr-revisions/2'}
 const status={document_id:'91',title:'扫描😀',format:'png',original_version:1,original_status:'needs_ocr',page_count:1,status:'ready',latest_revision:2,published_revision:2,attempts:1,failure_reason:null,can_start:false,can_retry:false}
 const cases=Object.entries({ImageDocument:image,ImageDocumentDetail:{document:image,body:null,locations:[]},ImageDocumentPage:{items:[image],page:1,page_size:20,total:1},OCRStatus:status,OCRRevision:revision,OCRCitation:citation,OCRAccepted:{document_id:'91',status:'accepted'},OCRSearch:{mode:'keyword',items:[citation]}})
 const fixtures=cases.flatMap(([schema,data])=>[{name:'OCR root '+schema,schema,data,valid:true},{name:'OCR root closed '+schema,schema,data:{...data,private:true},valid:false}])
 for(const patch of [{status:'ready'},{attempts:1},{page_count:2},{failure_reason:'corrupt'}])fixtures.push({name:'OCR root immutable image '+JSON.stringify(patch),schema:'ImageDocument',data:{...image,...patch},valid:false})
 fixtures.push({name:'OCR root JPEG',schema:'ImageDocument',data:{...image,format:'jpeg'},valid:true},
  {name:'OCR root raw image body',schema:'ImageDocumentDetail',data:{document:image,body:'unreviewed',locations:[]},valid:false},
  {name:'OCR root raw revision cannot masquerade as review',schema:'OCRRevision',data:{...revision,kind:'ocr'},valid:false},
  {name:'OCR root student citation excludes raw revision',schema:'OCRCitation',data:{...citation,revision:1},valid:false},
  {name:'OCR root nested page closure',schema:'OCRRevision',data:{...revision,pages:[{page:1,text:revision.body,private:true}]},valid:false})
 return fixtures
}
