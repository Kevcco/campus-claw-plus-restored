"""Deploy the approved P1 locally after exact candidate gates; keep existing data."""
import hashlib,json,re,secrets,subprocess,time
import yaml
from visual_acceptance_client import ROOT
from local_mysql_backup import seal,read_for_restore
from check_p1_restore import PREFIX,DUMP
from run_visual_gate import sources
from run_p1_gate import BudgetOnly

WORK=ROOT/'output/vision-model/p1-20261129'
TABLES=('assistant_external_connections','assistant_memory_corrections','assistant_agent_steps','assistant_external_consents','assignment_grading_routes')

def main():
 pointer=json.loads((WORK/'gate-current.json').read_bytes());assert re.fullmatch(r'gate-v[1-9][0-9]*',pointer['marker'])
 gatebytes=(WORK/pointer['marker']/'result.json').read_bytes();assert hashlib.sha256(gatebytes).hexdigest()==pointer['receipt_sha256']
 gate=json.loads(gatebytes);assert gate['all_stages_passed'] and gate['source_unchanged']
 assert sources()==json.loads((WORK/pointer['marker']/'source-before.json').read_bytes()),'Source changed after gate'
 audits=json.loads((WORK/'final-artifact-audit-v4/image-audit-v2/result.json').read_bytes());assert audits['success'] and len(audits['images'])==4
 trust=json.loads((WORK/'backend-trust-v1/result.json').read_bytes());assert trust['success'] and trust['empty_trust_rejected']
 assert trust['image']==next(x['image'] for x in audits['images'] if x['service']=='backend')
 recovery=json.loads((WORK/'restore-p1-v1/result.json').read_bytes());assert recovery['success'] and not recovery['cleanup_pending']
 assert json.loads((WORK/'browser-p1-v3/result.json').read_bytes())['success']
 assert json.loads((WORK/'grading-browser-v1/result.json').read_bytes())['success']
 assert json.loads((WORK/'process-recovery-v1/result.json').read_bytes())['success']
 assert json.loads((WORK/'assistant-content-review.json').read_bytes())['success']
 local=ROOT/'output/classroom-local';site=json.loads((local/'site.json').read_bytes());project=site['project']
 assert project=='campus-wiring-2be121a1d299' and site['origin']=='https://localhost:32821'
 folder=WORK/'deployment-v1';folder.mkdir(exist_ok=False)
 oldpath=local/'compose.yaml';oldbytes=oldpath.read_bytes();config=yaml.safe_load(oldbytes);assert config['name']==project
 original=json.loads(json.dumps(config));own=yaml.safe_load((WORK/'compose.yaml').read_bytes());budget=BudgetOnly()
 report={'success':False,'origin':site['origin'],'budget_before':budget.budget(),'rollback_needed':False}
 def save():(folder/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
 def run(args,data=None,timeout=120):
  r=subprocess.run(args,input=data,capture_output=True,timeout=timeout)
  if r.returncode:
   (folder/'failure-private.log').write_bytes(r.stdout+r.stderr);raise RuntimeError('P1 local deployment failed; private diagnostic retained')
  return r.stdout
 for service in ('backend','frontend','admin','model-gateway'):
  digest=run(['docker','image','inspect','--format','{{.Id}}',own['services'][service]['image']]).decode().strip()
  assert digest==next(x['image'] for x in audits['images'] if x['service']==service)
  tag='campus-classroom-p1-20261129:'+service;run(['docker','tag',digest,tag]);config['services'][service]['image']=tag;config['services'][service].pop('build',None)
 key=WORK/'classroom-mcp-credential.key';assert not key.exists();key.write_bytes(secrets.token_bytes(32))
 key_backup=folder/'credential-key.dpapi';key_backup.write_bytes(seal(key.read_bytes(),time.time_ns()));assert read_for_restore(key_backup)==key.read_bytes()
 config['services']['backend']['environment']['MCP_CREDENTIAL_KEY_FILE']='/run/private/mcp-credential.key'
 config['services']['backend'].setdefault('volumes',[]).append({'type':'bind','source':str(key.resolve()),'target':'/run/private/mcp-credential.key','read_only':True})
 config['services']['backend']['networks']['external-tools']={'gw_priority':1}
 config['networks']['external-tools']={'name':project+'_external-tools'}
 compare=json.loads(json.dumps(config));compare['networks'].pop('external-tools')
 for service in ('backend','frontend','admin','model-gateway'):compare['services'][service]=original['services'][service]
 assert compare==original,'Unrelated runtime configuration changed'
 candidate=folder/'compose.yaml';candidate.write_text(yaml.safe_dump(config,allow_unicode=True),encoding='utf8')
 compose=['docker','compose','-p',project,'-f',str(candidate)];oldcompose=['docker','compose','-p',project,'-f',str(oldpath)]
 archive=folder/'compose-before.dpapi';archive.write_bytes(seal(oldbytes,time.time_ns()));assert read_for_restore(archive)==oldbytes
 changed=False;save()
 try:
  run(compose+['config','--quiet']);run(oldcompose+['stop','backend'],timeout=25);changed=True
  assert run(['docker','inspect','--format','{{.State.ExitCode}}',project+'-backend-1']).strip()==b'0'
  mysql=project+'-mysql-1';sql="SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ("+','.join("'"+t+"'" for t in TABLES)+");"
  count=run(['docker','exec','-i',mysql,'sh','-c',PREFIX+'mysql --defaults-extra-file="$f" --batch --skip-column-names idf_test_0'],sql.encode());assert count.strip()==b'0','P1 tables already present; do not overwrite'
  before=run(['docker','exec',mysql,'sh','-c',PREFIX+DUMP]);snapshot=folder/'database-before.dpapi';snapshot.write_bytes(seal(before,time.time_ns()));assert read_for_restore(snapshot)==before
  run(compose+['run','--rm','--no-deps','-T','admin','assistant-install'])
  run(compose+['run','--rm','--no-deps','-T','admin','assignment-grading-install'])
  run(compose+['run','--rm','--no-deps','-T','admin','visual-grading-install'])
  ignore=' '.join('--ignore-table=idf_test_0.'+t for t in TABLES)
  after=run(['docker','exec',mysql,'sh','-c',PREFIX+DUMP+' '+ignore]);assert before==after,'Pre-existing logical data changed'
  report.update(preexisting_logical_snapshot_unchanged=True,snapshot_sha256=hashlib.sha256(before).hexdigest(),encrypted_backup_bytes=snapshot.stat().st_size,new_tables=list(TABLES));save()
  run(compose+['up','-d','--no-build','--pull','never','--no-deps','--wait','--wait-timeout','90','model-gateway','backend','frontend'],timeout=110)
  states=json.loads(run(['docker','inspect',*[project+'-'+s+'-1' for s in config['services'] if s!='admin']]))
  assert len(states)==8 and all(x['State']['Running'] and x['State']['Health']['Status']=='healthy' for x in states)
  oldpath.write_bytes(candidate.read_bytes())
  report.update(success=True,healthy_services=8,old_compose_encrypted=True,old_credentials_and_port_preserved=True,budget_after=budget.budget(),unrelated_configuration_unchanged=True,private_key_and_external_network_added=True)
  assert report['budget_before']==report['budget_after']
 except Exception:
  if changed:
   report['rollback_needed']=True;oldpath.write_bytes(oldbytes)
   run(oldcompose+['up','-d','--no-build','--pull','never','--no-deps','--wait','--wait-timeout','90','model-gateway','backend','frontend'],timeout=110);report['previous_images_restored']=True
  raise
 finally:save()
 print(json.dumps(report))

if __name__=='__main__':main()
