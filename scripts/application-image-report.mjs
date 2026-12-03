import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const {goVersion,nginxVersion}=JSON.parse(readFileSync(new URL('./toolchain.json',import.meta.url)))

// IDF-SC-17: a zero exit with no recognized application is not scan coverage.
export function validateApplicationScan(report, service) {
  assert.ok(Array.isArray(report.Results) && report.Results.length > 0, 'Scanner must recognize image contents')
  const findings = report.Results.flatMap(result => result.Vulnerabilities ?? [])
  assert.equal(findings.length, 0, 'HIGH/CRITICAL findings must block the gate')
  if (service === 'document-ocr') {
    assert.equal(report.Metadata?.OS?.Family,'alpine','OCR OS must be recognized')
    const packages=report.Results.filter(r=>r.Class==='os-pkgs').flatMap(r=>r.Packages??[])
    assert.ok(packages.length>=40,'OCR OS inventory must be analyzed')
    for(const [name,version]of [['zlib','1.4-r0'],['leptonica','1.87.0-r0'],['freetype','2.15.0-r0']])assert.ok(packages.some(p=>p.Name===name&&p.Version===version),'OCR pinned native dependency must be recognized: '+name)
    assert.ok(report.Results.some(r=>r.Packages?.some(p=>p.Name==='pypdfium2'&&p.Version==='5.15.2')),'OCR installed PDFium wrapper must be recognized')
  } else if (service === 'model-gateway') {
    assert.equal(report.Metadata?.OS?.Family,'alpine','Gateway OS must be recognized')
    assert.ok(report.Results.filter(r=>r.Class==='os-pkgs').flatMap(r=>r.Packages??[]).length>10,'Gateway actual OS package inventory is required; CPython is separately verified inside the exact image')
  } else if (service === 'document-parser') {
    assert.equal(report.Metadata?.OS?.Family, 'alpine', 'Parser OS must be recognized')
    assert.ok(report.Results.some(result => result.Class === 'os-pkgs'), 'Parser OS packages must be analyzed')
    assert.ok(report.Results.some(result => result.Packages?.some(pkg => pkg.Name === 'pypdf' && pkg.Version === '7.0.1')), 'Pinned parser library must be recognized')
  } else if (service === 'frontend') {
    assert.ok(report.Results.some(result => result.Packages?.some(pkg => pkg.Name === 'nginx' && (pkg.Version===nginxVersion||pkg.Version.startsWith(nginxVersion+'-')))), 'Scanner must identify the pinned Nginx runtime')
  } else {
    assert.ok(['backend', 'admin'].includes(service), 'Unknown application image')
    const binary = service === 'backend' ? 'server' : 'identity-admin'
    assert.ok(report.Results.some(result => result.Target === binary && result.Packages?.some(pkg => pkg.Name === 'stdlib' && pkg.Version === 'v'+goVersion)), 'Scanner must analyze the real Go application and compiler')
  }
  return { HIGH: 0, CRITICAL: 0 }
}
