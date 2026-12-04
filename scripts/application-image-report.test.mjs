import test from 'node:test'
import assert from 'node:assert/strict'
import { validateApplicationScan } from './application-image-report.mjs'

test('IDF-SC-17 complete application coverage accepts a clean actual runtime report', () => {
  for (const [service, target] of [['backend', 'server'], ['admin', 'identity-admin']]) {
    assert.deepEqual(validateApplicationScan({ Results: [{ Target: target, Packages: [{ Name: 'stdlib', Version: 'v1.27.4' }] }] }, service), { HIGH: 0, CRITICAL: 0 })
  }
  validateApplicationScan({ Results: [{ Packages: [{ Name: 'nginx', Version: '1.30.7-r0' }] }] }, 'frontend')
  assert.throws(()=>validateApplicationScan({Results:[{Packages:[{Name:'nginx',Version:'1.30.6-r1'}]}]},'frontend'))
  validateApplicationScan({ Metadata: { OS: { Family: 'alpine' } }, Results: [{ Class: 'os-pkgs', Packages: [] }, { Packages: [{ Name: 'pypdf', Version: '7.0.1' }] }] }, 'document-parser')
})

test('IDF-SC-17 a vulnerability or absent binary coverage cannot become a scan pass', () => {
  const clean = { Results: [{ Target: 'server', Packages: [{ Name: 'stdlib', Version: 'v1.27.4' }] }] }
  for (const Severity of ['HIGH', 'CRITICAL']) {
    const report = structuredClone(clean)
    report.Results[0].Vulnerabilities = [{ VulnerabilityID: 'test-finding', Severity }]
    assert.throws(() => validateApplicationScan(report, 'backend'), /findings must block/)
  }
  for (const report of [{ Results: [] }, { Results: [{ Target: 'unrelated', Packages: [] }] }, { Results: [{ Target: 'server', Packages: [{ Name: 'stdlib', Version: 'v1.24.6' }] }] }]) {
    assert.throws(() => validateApplicationScan(report, 'backend'))
  }
  assert.throws(() => validateApplicationScan({Results:[{Target:'server',Packages:[{Name:'stdlib',Version:'v1.27.3'}]}]},'backend'))
  assert.throws(() => validateApplicationScan(clean, 'frontend'), /Nginx/)
  for (const report of [clean, { Metadata: { OS: { Family: 'alpine' } }, Results: [{ Class: 'os-pkgs', Packages: [{ Name: 'pypdf', Version: '6.0.0' }] }] }]) assert.throws(() => validateApplicationScan(report,'document-parser'))
})

test('DI-SC-19 OCR validator requires OS/native/wrapper inventory and rejects known findings',()=>{
  // Structural validator fixture only; fresh images are scanned by verify.
  const packages=[['freetype','2.15.0-r0'],['zlib','1.4-r0'],['leptonica','1.87.0-r0'],...Array.from({length:37},(_,i)=>['fixture-'+i,'1.0'])].map(([Name,Version])=>({Name,Version}))
  const source={Metadata:{OS:{Family:'alpine'}},Results:[{Class:'os-pkgs',Packages:packages},{Class:'lang-pkgs',Packages:[{Name:'pypdfium2',Version:'5.15.2'}]}]}
  assert.deepEqual(validateApplicationScan(source,'document-ocr'),{HIGH:0,CRITICAL:0})
  for(const mutate of [
    r=>r.Metadata.OS.Family='unknown',
    r=>r.Results=r.Results.filter(x=>x.Class!=='os-pkgs'),
    ...['freetype','zlib','leptonica','pypdfium2'].map(name=>r=>{for(const x of r.Results)x.Packages=x.Packages?.filter(p=>p.Name!==name)}),
    r=>r.Results[0].Vulnerabilities=[{Severity:'HIGH',VulnerabilityID:'test-finding'}],
  ]){const bad=structuredClone(source);mutate(bad);assert.throws(()=>validateApplicationScan(bad,'document-ocr'))}
})

test('DI-SC-24 gateway scan rejects empty, unrecognized and vulnerable OS inventories',()=>{
  // Validator fixture only; this does not claim a real image scan or CPython coverage.
  const source={Metadata:{OS:{Family:'alpine'}},Results:[{Class:'os-pkgs',Packages:Array.from({length:11},(_,i)=>({Name:'fixture-'+i,Version:'1.0'}))}]}
  assert.deepEqual(validateApplicationScan(source,'model-gateway'),{HIGH:0,CRITICAL:0})
  for(const mutate of [
    r=>r.Results=[],
    r=>r.Metadata.OS.Family='unknown',
    r=>r.Results[0].Class='lang-pkgs',
    r=>r.Results[0].Packages.pop(),
    ...['HIGH','CRITICAL'].map(Severity=>r=>{r.Results[0].Vulnerabilities=[{Severity,VulnerabilityID:'test-finding'}]}),
  ]){const bad=structuredClone(source);mutate(bad);assert.throws(()=>validateApplicationScan(bad,'model-gateway'))}
})
