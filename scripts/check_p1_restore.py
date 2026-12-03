"""Encrypted snapshot of the owned visual classroom; independent disposable DB.
No real ledger volumes are copied, reset, or mounted in the restore target.
"""
import hashlib,json,re,subprocess,time
import yaml
import visual_acceptance_client as protocol
protocol.WORK=protocol.ROOT/'output/vision-model/p1-20261129'
Client,ROOT,WORK=protocol.Client,protocol.ROOT,protocol.WORK
from local_mysql_backup import seal,read_for_restore,InvalidBackup,MAX_AGE_NS

PREFIX='set -eu; f=$(mktemp /run/mysql-tls/visual-restore.XXXXXX); trap \'rm -f "$f"\' EXIT; chmod 600 "$f"; cat /input/backup-client.cnf > "$f"; '
DUMP='mysqldump --defaults-extra-file="$f" --single-transaction --skip-comments --order-by-primary --hex-blob --routines --triggers --set-gtid-purged=OFF idf_test_0'
COLUMNS="SELECT TABLE_NAME,COLUMN_NAME,ORDINAL_POSITION,COLUMN_TYPE,IS_NULLABLE,COALESCE(COLUMN_DEFAULT,'<NULL>'),COALESCE(CHARACTER_SET_NAME,''),COALESCE(COLLATION_NAME,''),EXTRA,GENERATION_EXPRESSION FROM information_schema.columns WHERE table_schema=DATABASE() ORDER BY TABLE_NAME,ORDINAL_POSITION;"

def canonical_dump(data):
 # SHOW CREATE may make an already implied utf8mb4 charset explicit on restore.
 # Only this redundant declaration in column DDL is normalized; no INSERT,
 # collation, type, constraint, value or table definition can be discarded.
 return re.sub(rb'(?m)^(  `[a-z_]+` [^\r\n]*?) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin',rb'\1 COLLATE utf8mb4_0900_bin',data)
def main():
 c=Client();source=c.site['project'];assert re.fullmatch(r'campus-visual-[a-f0-9]{10}',source)
 target=source+'-restore';folder=WORK/'restore-p1-v1';folder.mkdir(exist_ok=False)
 report={'success':False,'budget_before':c.budget(),'cleanup_pending':True}
 def save():(folder/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
 def run(args,data=None,timeout=120,expected=0):
  result=subprocess.run(args,input=data,capture_output=True,timeout=timeout)
  if result.returncode!=expected:
   (folder/'last-command-private.log').write_bytes(result.stdout+result.stderr)
   raise RuntimeError('Owned restore command failed; private diagnostics retained')
  return result.stdout
 def mysql(sql):return run(['docker','exec','-i',target+'-mysql-1','sh','-c',PREFIX+'mysql --defaults-extra-file="$f" --batch --skip-column-names idf_test_0'],sql.encode() if isinstance(sql,str) else sql)
 original=yaml.safe_load((WORK/'compose.yaml').read_text(encoding='utf8'))
 config=json.loads(json.dumps(original).replace('10.246.','10.247.'))
 config['name']=target;config['services']={k:v for k,v in config['services'].items() if k in ('mysql','admin')}
 for service in config['services'].values():service.pop('depends_on',None)
 config['volumes']={'mysql-data':{'name':target+'_mysql-data'}}
 for key,network in config['networks'].items():network['name']=target+'_'+key
 path=folder/'compose.yaml';path.write_text(yaml.safe_dump(config),encoding='utf8')
 compose=['docker','compose','-p',target,'-f',str(path)]
 save()
 try:
  ids=run(['docker','ps','-q','--filter','label=com.docker.compose.project='+source,'--filter','label=com.docker.compose.service=mysql']).decode().split();assert len(ids)==1
  mounts=json.loads(run(['docker','inspect','--format','{{json .Mounts}}',ids[0]]))
  assert any(m['Destination']=='/var/lib/mysql' and m.get('Name')==source+'_mysql-data' for m in mounts)
  data=run(['docker','exec',ids[0],'sh','-c',PREFIX+DUMP]);assert data
  columns=run(['docker','exec','-i',ids[0],'sh','-c',PREFIX+'mysql --defaults-extra-file="$f" --batch --skip-column-names idf_test_0'],COLUMNS.encode())
  captured=time.time_ns();archive=folder/'database.dpapi';archive.write_bytes(seal(data,captured));assert read_for_restore(archive)==data
  # Invalid artifacts must be rejected before any restore DB is started.
  for label,file,now in [('missing',folder/'absent.dpapi',captured),('expired',archive,captured+MAX_AGE_NS+1),('damaged',folder/'damaged.dpapi',captured)]:
   if label=='damaged':file.write_bytes(archive.read_bytes()[:-7]+b'broken!')
   try:read_for_restore(file,now_ns=now)
   except InvalidBackup:continue
   raise AssertionError('Invalid backup accepted')
  started=time.monotonic()
  run(compose+['up','-d','--no-build','--pull','never','--wait','--wait-timeout','60','mysql'],timeout=75)
  assert mysql('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE();').strip()==b'0'
  mysql(data)
  run(compose+['run','--rm','--no-deps','-T','admin','check'])
  assert mysql('SELECT version,dirty FROM schema_migrations;').strip()==b'9\t0'
  # Re-running the additive installer must preserve every row and constraint.
  run(compose+['run','--rm','--no-deps','-T','admin','assistant-install'])
  run(compose+['run','--rm','--no-deps','-T','admin','assignment-grading-install'])
  restored=run(['docker','exec',target+'-mysql-1','sh','-c',PREFIX+DUMP])
  (folder/'restored.dpapi').write_bytes(seal(restored,time.time_ns()))
  if restored!=data:
   first=data.splitlines();second=restored.splitlines()
   differences=[{'line':i+1,'before_sha256':hashlib.sha256(a).hexdigest(),'after_sha256':hashlib.sha256(b).hexdigest(),'before_bytes':len(a),'after_bytes':len(b),'kind':'insert' if a.startswith(b'INSERT') else 'ddl_or_session'} for i,(a,b) in enumerate(zip(first,second)) if a!=b]
   (folder/'difference-summary.json').write_text(json.dumps({'source_lines':len(first),'restored_lines':len(second),'differences':differences},indent=2))
  assert mysql(COLUMNS)==columns,'Restored column semantics differ'
  assert canonical_dump(restored)==canonical_dump(data),'Restored logical snapshot differs'
  rto=round(time.monotonic()-started,3);assert rto<=180
  tables=['assistant_external_connections','assistant_memory_corrections','assistant_agent_steps','assistant_external_consents']
  counts={t:int(mysql('SELECT COUNT(*) FROM '+t+';')) for t in tables};assert all(counts.values())
  assertions=[
   "START TRANSACTION; UPDATE assistant_external_connections SET version=0 LIMIT 1; ROLLBACK;",
   "START TRANSACTION; UPDATE assistant_agent_steps SET state='invented' LIMIT 1; ROLLBACK;",
   "START TRANSACTION; UPDATE assistant_memory_corrections SET version=0 LIMIT 1; ROLLBACK;",
   "START TRANSACTION; UPDATE assistant_external_consents SET arguments=JSON_ARRAY() LIMIT 1; ROLLBACK;"
  ]
  for sql in assertions:run(['docker','exec','-i',target+'-mysql-1','sh','-c',PREFIX+'mysql --defaults-extra-file="$f" idf_test_0'],sql.encode(),expected=1)
  assert canonical_dump(run(['docker','exec',target+'-mysql-1','sh','-c',PREFIX+DUMP]))==canonical_dump(data)
  key=(WORK/'mcp-credential.key').read_bytes();assert len(key)==32
  keyarchive=folder/'credential-key.dpapi';keyarchive.write_bytes(seal(key,time.time_ns()));assert read_for_restore(keyarchive)==key
  from cryptography.hazmat.primitives.ciphers.aead import AESGCM
  records=mysql("SELECT user_id,class_id,connection_id,HEX(credential) FROM assistant_external_connections WHERE state<>'deleted';").decode().splitlines();assert records
  for line in records:
   user,cl,cid,cipher=line.split('\t');raw=bytes.fromhex(cipher);scope=f'user:{user}/class:{cl}/connection:{cid}'.encode();credential=json.loads(AESGCM(read_for_restore(keyarchive)).decrypt(raw[:12],raw[12:],scope));assert credential['mode'] in ('none','bearer','api_key')
  assert mysql('SELECT COUNT(*) FROM assignment_grading_routes;').strip().isdigit()
  report.update(credential_key_encrypted_restored=True,restored_credentials_decrypted=len(records),route_table_restored=True)
  report.update(success=True,rto_seconds=rto,encrypted_bytes=archive.stat().st_size,plaintext_bytes=len(data),snapshot_sha256=hashlib.sha256(data).hexdigest(),all_tables_and_rows_exact=True,raw_dump_identical=restored==data,column_semantics_identical=True,comparison_note='Only redundant explicit utf8mb4 on utf8mb4_0900_bin column DDL normalized; all data and other DDL exact.',p1_table_rows=counts,negative_constraints_rejected=len(assertions),invalid_backups_rejected=3,additive_install_idempotent=True)
 finally:
  run(compose+['down','--volumes','--remove-orphans'],timeout=90)
  remaining=run(['docker','ps','-aq','--filter','label=com.docker.compose.project='+target]).strip();assert not remaining
  volumes=run(['docker','volume','ls','-q','--filter','label=com.docker.compose.project='+target]).strip();assert not volumes
  report.update(cleanup_pending=False,budget_after=c.budget());assert report['budget_after']==report['budget_before'];save()
 print(json.dumps(report))
if __name__=='__main__':main()
