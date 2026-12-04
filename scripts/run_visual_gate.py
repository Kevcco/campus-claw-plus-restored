"""Run the unchanged full local gate once and retain its complete receipt."""
import hashlib,json,re,subprocess,time,sys
from pathlib import Path
from visual_acceptance_client import ROOT,WORK,Client

def sources():
 raw=subprocess.check_output(['git','ls-files','-z','--cached','--others','--exclude-standard'],cwd=ROOT)
 selected={}
 for encoded in raw.split(b'\0'):
  if not encoded:continue
  name=encoded.decode('utf8');path=ROOT/name
  if path.is_file() and (name.startswith(('backend/','frontend/','document-parser/','model-service/','scripts/','deploy/','docs/contracts/')) or name.startswith('compose.') or name in ('package.json','package-lock.json')):
   selected[name]=hashlib.sha256(path.read_bytes()).hexdigest()
 return selected

def main():
 marker=sys.argv[1] if len(sys.argv)>1 else 'gate-v1';assert re.fullmatch(r'gate-v[1-9][0-9]*',marker)
 folder=WORK/marker;folder.mkdir(exist_ok=False);before=sources();c=Client();budget=c.budget();start=time.time()
 (folder/'source-before.json').write_text(json.dumps(before,indent=2),encoding='utf8')
 (folder/'budget-before.json').write_text(json.dumps(budget),encoding='utf8')
 with (folder/'gate.log').open('wb') as log:
  limits=json.loads((ROOT/'docs/contracts/gate-wait-v2.json').read_bytes())['limits_ms']
  child=subprocess.run(['npm.cmd','run','gate'],cwd=ROOT,stdout=log,stderr=subprocess.STDOUT,timeout=sum(limits.values())/1000+120)
 target=ROOT/'output/verification/gate-results.json';assert target.stat().st_mtime>=start
 gate=json.loads(target.read_bytes());(folder/'original-gate-results.json').write_bytes(target.read_bytes())
 after=sources();after_budget=None;budget_error=None
 try:after_budget=c.budget()
 except (subprocess.SubprocessError,OSError) as error:budget_error=type(error).__name__
 report={'exit_code':child.returncode,'duration_seconds':round(time.time()-start,3),'all_stages_passed':child.returncode==0 and len(gate['results'])==4 and not gate['notRun'] and all(r['exitCode']==0 for r in gate['results']),
  'source_unchanged':before==after,'source_files':len(before),'budget_before':budget,'budget_after':after_budget,'budget_after_verified':budget_error is None,'budget_read_error':budget_error,'original_gate':gate,'log_sha256':hashlib.sha256((folder/'gate.log').read_bytes()).hexdigest()}
 (folder/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
 print(json.dumps({k:report[k] for k in ('exit_code','duration_seconds','all_stages_passed','source_unchanged','source_files')}))
 assert before==after and budget_error is None and budget==after_budget,'Receipt retained; source or budget postcheck did not pass'
 if report['all_stages_passed']:(WORK/'gate-current.json').write_text(json.dumps({'marker':marker,'receipt_sha256':hashlib.sha256((folder/'result.json').read_bytes()).hexdigest()}),encoding='utf8')
 return child.returncode
if __name__=='__main__':raise SystemExit(main())
