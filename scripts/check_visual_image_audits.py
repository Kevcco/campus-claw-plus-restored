"""Scan exact optional classroom artifacts; no scanner access to Docker socket."""
import hashlib,json,re,subprocess,time,shutil
from datetime import datetime,timezone
import yaml
from visual_acceptance_client import ROOT,WORK

def main():
 config=yaml.safe_load((WORK/'compose.yaml').read_text(encoding='utf8'));project=config['name'];assert re.fullmatch(r'campus-visual-[a-f0-9]{10}',project)
 scanner=re.search("export const scanner = '([^']+)'",(ROOT/'scripts/verify-image-audits.mjs').read_text()).group(1)
 workspace=hashlib.sha256(str(ROOT.resolve()).lower().encode()).hexdigest()[:16];cache='campus-trivy-db-'+workspace
 folder=WORK/'image-audit-v2';folder.mkdir(exist_ok=False);report={'success':False,'images':[],'scope':'Four unchanged exact artifacts reuse earlier same-session successful scans; changed frontend and remaining artifacts scanned now.'}
 prior=json.loads((WORK/'image-audit-v1/result.json').read_bytes())
 def run(args,timeout=180):
  child=subprocess.run(['docker',*args],capture_output=True,timeout=timeout)
  if child.returncode:
   (folder/'failure-private.log').write_bytes(child.stdout+child.stderr);raise RuntimeError('Optional artifact audit failed')
  return child.stdout
 try:
  for service,definition in config['services'].items():
   image=run(['image','inspect','--format','{{.Id}}',definition['image']]).decode().strip();assert re.fullmatch(r'sha256:[a-f0-9]{64}',image)
   reusable=next((r for r in prior['images'] if r['service']==service and r['image']==image),None)
   if reusable:
    source=WORK/'image-audit-v1'/(service+'.json');raw=source.read_bytes();data=json.loads(raw)
    assert hashlib.sha256(raw).hexdigest()==reusable['scan_sha256']
    created=datetime.fromisoformat(data['CreatedAt'].replace('Z','+00:00'));assert 0<=(datetime.now(timezone.utc)-created).total_seconds()<3600
    assert not any(v['Severity'] in ('HIGH','CRITICAL') for r in data['Results'] for v in r.get('Vulnerabilities',[]))
    shutil.copyfile(source,folder/source.name);report['images'].append({**reusable,'reused_from':'image-audit-v1'});print(service+' unchanged exact scan reused',flush=True);continue
   archive=folder/'image.tar';run(['image','save','-o',str(archive),image])
   name=project+'-optional-scanner'
   try:
    run(['run','--rm','--name',name,'--mount','type=bind,source='+str(folder)+',target=/reports','-v',cache+':/root/.cache/trivy',scanner,'image','--input','/reports/image.tar','--db-repository','ghcr.io/aquasecurity/trivy-db:2','--db-repository','mirror.gcr.io/aquasec/trivy-db:2','--cache-backend','memory','--scanners','vuln','--severity','HIGH,CRITICAL','--exit-code','1','--list-all-pkgs','--no-progress','--timeout','3m','--format','json','--output','/reports/'+service+'.json'],210)
   finally:
    result=subprocess.run(['docker','rm','-f',name],capture_output=True,timeout=15)
    assert result.returncode==0 or b'No such container' in result.stderr
    archive.unlink(missing_ok=True)
   raw=(folder/(service+'.json')).read_bytes();data=json.loads(raw);assert data.get('Results')
   vulnerabilities=[v for r in data['Results'] for v in r.get('Vulnerabilities',[]) if v['Severity'] in ('HIGH','CRITICAL')];assert not vulnerabilities
   assert any(r.get('Packages') for r in data['Results'])
   report['images'].append({'service':service,'image':image,'scan_sha256':hashlib.sha256(raw).hexdigest(),'high':0,'critical':0})
   print(service+' exact artifact passed',flush=True)
  report.update(success=True,database=json.loads(run(['run','--rm','--network','none','-v',cache+':/root/.cache/trivy','--entrypoint','cat',scanner,'/root/.cache/trivy/db/metadata.json'])))
 finally:(folder/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
 print(json.dumps({'success':report['success'],'images':len(report['images'])}))
if __name__=='__main__':main()
