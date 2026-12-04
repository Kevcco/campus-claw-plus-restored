"""Deploy audited optional images to the existing local classroom, retaining data.
Requires this change's completed gate/audit/restore receipts. No remote operation.
"""
import hashlib,json,re,subprocess,time
from pathlib import Path
import yaml
from visual_acceptance_client import ROOT,WORK,Client
from local_mysql_backup import seal,read_for_restore
from check_visual_restore import PREFIX,DUMP

def main():
 quality=json.loads((ROOT/'reports/changes/visual-grading-20261127/quality-decision-v1.json').read_bytes())
 assert quality['evaluation_complete'] and not quality['default_visual_approved']
 pointer=json.loads((WORK/'gate-current.json').read_bytes());assert re.fullmatch(r'gate-v[1-9][0-9]*',pointer['marker'])
 gate_bytes=(WORK/pointer['marker']/'result.json').read_bytes();assert hashlib.sha256(gate_bytes).hexdigest()==pointer['receipt_sha256']
 gate=json.loads(gate_bytes);assert gate['exit_code']==0 and gate['all_stages_passed']
 audits=json.loads((WORK/'image-audit-v2/result.json').read_bytes());assert audits['success'] and len(audits['images'])==9
 recovery=json.loads((WORK/'restore-v4/result.json').read_bytes());assert recovery['success'] and not recovery['cleanup_pending']
 local=ROOT/'output/classroom-local';site=json.loads((local/'site.json').read_bytes());project=site['project']
 assert project=='campus-wiring-2be121a1d299' and site['origin']=='https://localhost:32821'
 folder=WORK/'deployment-v1';folder.mkdir(exist_ok=False)
 oldpath=local/'compose.yaml';oldbytes=oldpath.read_bytes();config=yaml.safe_load(oldbytes)
 assert config['name']==project
 own=yaml.safe_load((WORK/'compose.yaml').read_text(encoding='utf8'));c=Client()
 report={'success':False,'origin':site['origin'],'budget_before':c.budget(),'old_database_retained':True,'rollback_needed':False}
 def save():(folder/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
 def run(args,data=None,timeout=120):
  child=subprocess.run(args,input=data,capture_output=True,timeout=timeout)
  if child.returncode:
   (folder/'failure-private.log').write_bytes(child.stdout+child.stderr);raise RuntimeError('Local classroom update failed; diagnostics retained privately')
  return child.stdout
 for service in ('backend','frontend','admin','document-ocr','model-gateway'):
  digest=run(['docker','image','inspect','--format','{{.Id}}',own['services'][service]['image']]).decode().strip()
  assert digest==next(x['image'] for x in audits['images'] if x['service']==service)
  tag='campus-classroom-visual-20261127:'+service;run(['docker','tag',digest,tag]);config['services'][service]['image']=tag
  config['services'][service].pop('build',None)
 config['services']['backend']['environment'].update(VISUAL_GRADING_ENABLED='true',VISUAL_GRADING_AUTO_APPROVED='false')
 upstream=own['services']['model-gateway']['environment']
 for key in ('VISION_ENABLED','VISION_API_KEY','VISION_BASE_URL','VISION_APPROVED_PROFILE_SHA256'):config['services']['model-gateway']['environment'][key]=upstream[key]
 # All pre-existing network, credential, volume and port bindings remain intact.
 candidate=folder/'compose.yaml';candidate.write_text(yaml.safe_dump(config,allow_unicode=True),encoding='utf8')
 compose=['docker','compose','-p',project,'-f',str(candidate)]
 oldcompose=['docker','compose','-p',project,'-f',str(oldpath)]
 archive=folder/'compose-before.dpapi';archive.write_bytes(seal(oldbytes,time.time_ns()));assert read_for_restore(archive)==oldbytes
 changed=False;save()
 try:
  run(compose+['config','--quiet'])
  run(oldcompose+['stop','backend'],timeout=25);changed=True
  assert run(['docker','inspect','--format','{{.State.ExitCode}}',project+'-backend-1']).strip()==b'0'
  mysql=project+'-mysql-1'
  count=run(['docker','exec',mysql,'sh','-c',PREFIX+'mysql --defaults-extra-file="$f" --batch --skip-column-names idf_test_0 -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN (\'assignment_visual_settings\',\'assignment_visual_jobs\',\'assignment_visual_reports\',\'assistant_visual_originals\');"'])
  assert count.strip()==b'0','Existing visual tables require separate reconciliation'
  before=run(['docker','exec',mysql,'sh','-c',PREFIX+DUMP])
  snapshot=folder/'database-before.dpapi';snapshot.write_bytes(seal(before,time.time_ns()));assert read_for_restore(snapshot)==before
  run(compose+['run','--rm','--no-deps','-T','admin','visual-grading-install'])
  ignore=' '.join('--ignore-table=idf_test_0.'+t for t in ('assignment_visual_settings','assignment_visual_jobs','assignment_visual_reports','assistant_visual_originals'))
  after=run(['docker','exec',mysql,'sh','-c',PREFIX+DUMP+' '+ignore]);assert before==after,'Pre-existing database content changed during additive install'
  report.update(preexisting_logical_snapshot_unchanged=True,snapshot_sha256=hashlib.sha256(before).hexdigest(),encrypted_backup_bytes=snapshot.stat().st_size);save()
  run(compose+['up','-d','--no-build','--pull','never','--no-deps','--wait','--wait-timeout','90','document-ocr','model-gateway','backend','frontend'],timeout=110)
  states=json.loads(run(['docker','inspect',*[project+'-'+s+'-1' for s in config['services'] if s!='admin']]))
  assert len(states)==8 and all(x['State']['Running'] and x['State']['Health']['Status']=='healthy' for x in states)
  oldpath.write_bytes(candidate.read_bytes())
  report.update(success=True,healthy_services=8,automatic_visual_enabled=False,old_compose_encrypted=True,old_credentials_and_port_preserved=True,budget_after=c.budget())
  assert report['budget_before']==report['budget_after'],'Unexpected model use during deployment'
 except Exception:
  if changed:
   report['rollback_needed']=True
   oldpath.write_bytes(oldbytes)
   run(oldcompose+['up','-d','--no-build','--pull','never','--no-deps','--wait','--wait-timeout','90','document-ocr','model-gateway','backend','frontend'],timeout=110)
   report['previous_images_restored']=True
  raise
 finally:save()
 print(json.dumps(report))
if __name__=='__main__':main()
