"""VI-04 independent encrypted recovery of all classroom data and new table."""
import hashlib,json,re,subprocess,sys,time
from pathlib import Path
import yaml
import visual_acceptance_client as clients
from check_visual_restore import PREFIX,DUMP,COLUMNS,canonical_dump
from local_mysql_backup import seal,read_for_restore,InvalidBackup,MAX_AGE_NS

def main():
 work=Path(sys.argv[1]).resolve();clients.WORK=work;c=clients.Client();source=c.site['project'];assert re.fullmatch(r'campus-visual-[a-f0-9]{10}',source)
 target=source+'-transcription-restore';folder=work/'transcription-restore-v1';folder.mkdir(exist_ok=False)
 report={'success':False,'cleanup_pending':True,'budget_before':c.budget()}
 def save():(folder/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
 def run(args,data=None,timeout=120,expected=0):
  r=subprocess.run(args,input=data,capture_output=True,timeout=timeout)
  if r.returncode!=expected:(folder/'failure-private.log').write_bytes(r.stdout+r.stderr);raise RuntimeError('Recovery step failed; private diagnostic retained')
  return r.stdout
 def sql(query,expected=0):return run(['docker','exec','-i',target+'-mysql-1','sh','-c',PREFIX+'mysql --defaults-extra-file="$f" --batch --skip-column-names idf_test_0'],query.encode() if isinstance(query,str) else query,expected=expected)
 original=yaml.safe_load((work/'compose.yaml').read_bytes());cfg=json.loads(json.dumps(original).replace('10.246.','10.247.'));cfg['name']=target;cfg['services']={k:v for k,v in cfg['services'].items() if k in ('mysql','admin')}
 for service in cfg['services'].values():service.pop('depends_on',None)
 cfg['volumes']={'mysql-data':{'name':target+'_mysql-data'}}
 for k,n in cfg['networks'].items():n['name']=target+'_'+k
 path=folder/'compose.yaml';path.write_text(yaml.safe_dump(cfg),encoding='utf8');compose=['docker','compose','-p',target,'-f',str(path)];save()
 try:
  data=run(['docker','exec',source+'-mysql-1','sh','-c',PREFIX+DUMP]);columns=run(['docker','exec','-i',source+'-mysql-1','sh','-c',PREFIX+'mysql --defaults-extra-file="$f" --batch --skip-column-names idf_test_0'],COLUMNS.encode())
  captured=time.time_ns();archive=folder/'database.dpapi';archive.write_bytes(seal(data,captured));assert read_for_restore(archive)==data
  bad=folder/'damaged.dpapi';bad.write_bytes(archive.read_bytes()[:-9]+b'broken')
  for file,now in [(folder/'missing',captured),(archive,captured+MAX_AGE_NS+1),(bad,captured)]:
   try:read_for_restore(file,now_ns=now)
   except InvalidBackup:continue
   raise AssertionError('Invalid backup accepted')
  start=time.monotonic();run(compose+['up','-d','--no-build','--pull','never','--wait','--wait-timeout','60','mysql'],timeout=75)
  assert sql('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE();').strip()==b'0';sql(data)
  run(compose+['run','--rm','--no-deps','-T','admin','check']);run(compose+['run','--rm','--no-deps','-T','admin','assignment-transcriptions-install'])
  restored=run(['docker','exec',target+'-mysql-1','sh','-c',PREFIX+DUMP]);assert canonical_dump(restored)==canonical_dump(data);assert sql(COLUMNS)==columns
  count=int(sql('SELECT COUNT(*) FROM assignment_file_transcriptions;'));assert count>=5
  assert int(sql("SELECT COUNT(*) FROM assignment_file_transcriptions WHERE state='edited' AND model_text<>current_text;"))>=1
  assert int(sql("SELECT COUNT(*) FROM assignment_file_transcriptions WHERE state='unreadable' AND model_text='' AND current_text='';"))>=1
  rto=round(time.monotonic()-start,3);assert rto<=120
  for query in ["UPDATE assignment_file_transcriptions SET state='invented' LIMIT 1;","UPDATE assignment_file_transcriptions SET revision=0 LIMIT 1;","INSERT INTO assignment_file_transcriptions VALUES(REPEAT('f',32),REPEAT('e',32),'running','','',1,UTC_TIMESTAMP(3),'');"]:sql(query,expected=1)
  report.update(success=True,rto_seconds=rto,transcription_rows=count,all_original_tables_and_rows_exact=True,columns_exact=True,invalid_backups_rejected=3,invalid_constraints_rejected=3,additive_install_idempotent=True,snapshot_sha256=hashlib.sha256(data).hexdigest())
 finally:
  run(compose+['down','--volumes','--remove-orphans'],timeout=90)
  assert not run(['docker','ps','-aq','--filter','label=com.docker.compose.project='+target]).strip()
  assert not run(['docker','volume','ls','-q','--filter','label=com.docker.compose.project='+target]).strip()
  report.update(cleanup_pending=False,budget_after=c.budget());assert report['budget_before']==report['budget_after'];save()
 print(json.dumps({'success':report['success'],'rto_seconds':report.get('rto_seconds'),'cleanup_pending':report['cleanup_pending']}))

if __name__=='__main__':main()
