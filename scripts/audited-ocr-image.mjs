import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {loadRuntimeInputContract,validateContextTree} from './ocr-runtime-context.mjs'
import {validateApplicationScan} from './application-image-report.mjs'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
export function validateAuditedOCRSelection(report,dockerfileSHA,sdkSHA){
  assert.equal(report.exit_code,0,'All application scans must pass')
  const images=report.summaries.filter(s=>s.service==='document-ocr')
  assert.equal(images.length,1,'Exactly one audited OCR artifact required')
  const image=images[0]
  assert.match(image.image_id,/^sha256:[a-f0-9]{64}$/)
  assert.equal(image.HIGH,0);assert.equal(image.CRITICAL,0)
  assert.equal(image.dockerfile_sha256,dockerfileSHA)
  const probes=report.results.filter(r=>r.label==='verify exact OCR SDK code and native payload')
  assert.equal(probes.length,1);assert.equal(probes[0].exit_code,0)
  const probe=JSON.parse(probes[0].output)
  assert.equal(probe.exit_code,0);assert.equal(probe.uid,65532)
  assert.equal(probe.code_files,12);assert.equal(probe.native_payload_files,33)
  assert.equal(probe.sdk_sha256,sdkSHA)
  return image
}
export function loadAuditedDefaultOCR(){
  const {profile,context}=loadRuntimeInputContract()
  validateContextTree(context,profile.members)
  const path='output/application-image-verify/results.json',raw=readFileSync(path)
  const report=JSON.parse(raw),runtime=JSON.parse(readFileSync(profile.runtime_profile))
  const image=validateAuditedOCRSelection(report,hash(readFileSync(context+'/Dockerfile')),runtime.sdk_library_sha256)
  const scan=readFileSync('output/application-image-verify/document-ocr.json')
  assert.equal(hash(scan),image.raw_sha256)
  validateApplicationScan(JSON.parse(scan),'document-ocr')
  return {image_id:image.image_id,selection:{kind:'audited-default',report:path,report_sha256:hash(raw),input_archive_sha256:profile.archive_sha256}}
}
