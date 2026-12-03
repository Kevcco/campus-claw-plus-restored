"""Unexecuted draft: owned current9 Compose and a private prepared-corpus restore."""
from pathlib import Path
import hashlib,json,re,shutil,subprocess,time,ipaddress,secrets

class FormalRuntime:
 def __init__(self,root,config,proof,private):
  self.root,self.config,self.proof,self.private=root,config,proof,private
  self.id=config['project_id'];assert re.fullmatch('campus-wiring-[a-f0-9]{12}',self.id);self.directory=root/'output/identity-wiring'/self.id
  assert self.directory.parent==root/'output/identity-wiring';assert self.directory.is_dir() and sorted(p.name for p in self.directory.iterdir())==['model-backend.env','model-gateway.env']
  self.configured=self.network=False;self.created=time.monotonic()
 def save(self,name,value):
  p=self.directory/name;p.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');return p
 def run(self,label,args,*,input=None,want=0,timeout=60,sensitive=False):
  t=time.monotonic();v=subprocess.run(['docker',*args],cwd=self.root,input=input,capture_output=True,timeout=timeout)
  row={'label':label,'exit_code':v.returncode,'duration_ms':round((time.monotonic()-t)*1000,3),'expected':want}
  # No Docker inspection output, env, DSN, secret or SQL dump goes into a log.
  self.proof.setdefault('steps',[]).append(row)
  if v.returncode!=want:
   text=(v.stderr+v.stdout).decode('utf-8',errors='replace')
   for secret in self.private:
    if secret:text=text.replace(secret,'<private>')
   row['failure_diagnostic']=text[:3000] if not sensitive else 'Sensitive operation output omitted'
   raise AssertionError(label+' failed; sanitized step evidence retained')
  print(label+': exit '+str(v.returncode),flush=True);return v.stdout
 def compose(self,label,args,**kw):return self.run(label,[*self.compose_args,*args],**kw)
 def subnets(self,count):
  ids=self.run('inventory network IDs',['network','ls','-q']).decode().split()
  raw=self.run('inventory occupied prefixes',['network','inspect','--format','{{range .IPAM.Config}}{{.Subnet}} {{end}}',*ids]).decode()
  existing=[ipaddress.ip_network(x,strict=False) for x in re.findall(r'\d+\.\d+\.\d+\.\d+/\d+',raw)]
  values=[f'10.240.{i}.0/24' for i in range(256) if not any(ipaddress.ip_network(f'10.240.{i}.0/24').overlaps(n) for n in existing)]
  assert len(values)>=count;return values[:count]
 def setup(self):
  prepared=Path(self.config['prepared_directory']).resolve();meta=json.loads((prepared/'prepared.json').read_text(encoding='utf-8'))
  assert prepared.parent==self.root/'output/semantic-formal-preparation' and meta['exit_code']==0 and meta['chunks']==1000
  self.meta=meta
  for name in ['root-password','backup-client.cnf','initialize.sql','test.env','ca.pem','server.pem','server.key','https.pem','https.key','document-seed.json','admin.env','backend.env']:shutil.copyfile(prepared/'private'/name,self.directory/name)
  env={line.split('=',1)[0]:(json.loads(line.split('=',1)[1]) if line.split('=',1)[1].startswith(chr(34)) else line.split('=',1)[1]) for line in (self.directory/'test.env').read_text().splitlines()}
  self.private.extend([env['MYSQL_DSN'],env['MYSQL_MIGRATION_DSN'],env['DOCUMENT_PARSER_TOKEN'],env['DOCUMENT_OCR_TOKEN'],(self.directory/'root-password').read_text()])
  seed=json.loads((self.directory/'document-seed.json').read_text(encoding='utf-8'));self.private.extend(u['password'] for u in seed['users']);self.seed=seed
  for name in ['model-backend.env','model-gateway.env']:
   source=Path(self.config['model_private_directory'])/name
   if source.resolve()!=(self.directory/name).resolve():shutil.copyfile(source,self.directory/name)
   for line in source.read_text(encoding='utf-8').splitlines():
    if '=' in line:
     key,v=line.split('=',1)
     if key in ['MODEL_GATEWAY_TOKEN','MODEL_SERVICE_EMBEDDING_API_KEY','MODEL_BUDGET_EXPECTED_IDENTITY']:self.private.append(v.strip('"'))
  proxy,*nets=self.subnets(7);ip=proxy.split('/')[0].rsplit('.',1)[0]+'.254'
  self.run('create owned internal HTTPS proxy',['network','create','--internal','--label','campus.formal.runtime='+self.id,'--subnet',proxy,self.id]);self.network=True
  app={'HTTP_PORT':'18080','IDENTITY_STATE_DIR':str(self.directory),'IDENTITY_PROXY_NETWORK':self.id,'IDENTITY_PROXY_IP':ip,'IDENTITY_HTTPS_HOST':'campus.test','IDENTITY_HTTPS_PORT':'0','HTTPS_CERT_FILE':str(self.directory/'https.pem'),'HTTPS_KEY_FILE':str(self.directory/'https.key'),**{k:v for k,v in env.items() if k.startswith('DOCUMENT_')}}
  (self.directory/'compose.env').write_text('\n'.join(k+'='+json.dumps(v) for k,v in app.items())+'\n',encoding='utf-8')
  services=json.loads(json.dumps(self.config['services']))
  for service,caps in self.config['plan']['resource_envelope']['services'].items():services[service].update({'cpuset':caps['cpuset'],'cpus':caps['cpus'],'mem_limit':caps['memory_bytes'],'memswap_limit':caps['memory_swap_bytes']})
  self.volumes={'model-budget':{'external':True,'name':'campusclaw-model-budget-v1' if self.config['real_provider'] else self.id+'-model-budget'},'model-binding':{'external':True,'name':'campusclaw-model-runtime-binding-v1' if self.config['real_provider'] else self.id+'-model-binding'}};volumes=self.volumes
  networks={name:{'ipam':{'config':[{'subnet':prefix}]}} for name,prefix in zip(['data','ingress','document_parse','document_ocr','semantic_model','semantic_egress'],nets)};networks['semantic_egress']['internal']=not self.config['real_provider']
  override=self.save('override.json',{'services':services,'volumes':volumes,'networks':networks})
  self.compose_args=['compose','--project-name',self.id,'--project-directory',str(self.root),'--env-file',str(self.directory/'compose.env'),'--file',str(self.root/'compose.yaml'),'--file',str(override)];self.configured=True
  self.compose('validate exact current9/7-role formal Compose',['--profile','tools','config','--quiet'])
  self.compose('start independent formal MySQL',['up','--no-build','--pull','never','-d','--wait','--wait-timeout','65','mysql'],timeout=75)
  checkpoint=prepared/meta['checkpoint']['private_file'];raw=checkpoint.read_bytes();assert len(raw)==meta['checkpoint']['bytes'] and hashlib.sha256(raw).hexdigest()==meta['checkpoint']['sha256']
  self.mysql(raw);self.compose('exact current9 admin validates restored checkpoint',['run','--rm','--no-deps','-T','admin','check'])
  self.compose('start audited current9 HTTPS/real gateway in bounded resources',['up','--no-build','--pull','never','-d','--wait','--wait-timeout','60','backend','frontend','document-parser','document-ocr','model-gateway'],timeout=75)
  front=self.compose('resolve formal frontend',['ps','-q','frontend']).decode().strip();ports=json.loads(self.run('resolve loopback HTTPS',['inspect','--format','{{json .NetworkSettings.Ports}}',front]))['443/tcp'];assert len(ports)==1 and ports[0]['HostIp']=='127.0.0.1';self.port=int(ports[0]['HostPort'])
  origin='https://campus.test:'+str(self.port);p=self.directory/'backend.env';old=p.read_text(encoding='utf-8');assert len(re.findall(r'^AUTH_TRUSTED_ORIGIN=',old,re.M))==1;p.write_text(re.sub(r'^AUTH_TRUSTED_ORIGIN=.*$', 'AUTH_TRUSTED_ORIGIN='+json.dumps(origin),old,flags=re.M),encoding='utf-8')
  self.compose('apply own exact HTTPS origin',['up','--no-build','--pull','never','--no-deps','--force-recreate','-d','--wait','--wait-timeout','30','backend'],timeout=40)
  self.inspect_resources();return meta
 def mysql(self,sql):
  safe='install -m 600 /input/backup-client.cnf /run/mysql-tls/formal-client.cnf && test "$(stat -c \'%a:%h\' /run/mysql-tls/formal-client.cnf)" = "600:1" && exec "$@"'
  return self.compose('bounded formal owned SQL',['exec','-T','mysql','sh','-c',safe,'formal-mysql','mysql','--defaults-extra-file=/run/mysql-tls/formal-client.cnf','--default-character-set=utf8mb4','--batch','--raw','--skip-column-names','idf_test_0'],input=sql,timeout=45,sensitive=True)
 def inspect_resources(self):
  ids=self.compose('resolve actual formal service instances',['ps','-q']).decode().split();items=json.loads(self.run('inspect only own formal resources',['inspect',*ids],sensitive=True));assert len(items)==6
  rows=[]
  for v in items:
   role=v['Config']['Labels']['com.docker.compose.service'];caps=self.config['plan']['resource_envelope']['services'][role];host=v['HostConfig']
   assert v['Config']['Labels']['com.docker.compose.project']==self.id and v['Config']['Image']==self.config['services'][role]['image']
   assert v['State']['Running'] and not v['State']['OOMKilled'];assert host['CpusetCpus']=='0-3' and host['Memory']==caps['memory_bytes'] and host['MemorySwap']==caps['memory_bytes'] and host['NanoCpus']==int(caps['cpus']*1e9)
   networks=set(v['NetworkSettings']['Networks'])
   if role=='backend':assert self.id+'_semantic_egress' not in networks and self.id+'_semantic_model' in networks
   if role=='model-gateway':
    assert networks=={self.id+'_semantic_model',self.id+'_semantic_egress'} and not host['PortBindings']
    assert sorted((x['Name'],x['Destination'],x['RW']) for x in v['Mounts'] if x['Type']=='volume')==sorted([(self.volumes['model-budget']['name'],'/ledger',True),(self.volumes['model-binding']['name'],'/run/model-budget',False)])
   assert v['Image']==self.config['services'][role]['image'];rows.append({'service':role,'image_id':v['Image'],'cpuset':'0-3','memory_bytes':host['Memory'],'extra_swap':False,'cpus':caps['cpus'],'running':True,'oom':False})
  self.proof['actual_resources']=rows
 def logs(self,service):
  b=self.compose('collect closed '+service+' observations',['logs','--no-color','--no-log-prefix',service],sensitive=True).decode('utf-8')
  assert all(not x or x not in b for x in self.private),'Private value in product logs'
  return b
 def checkpoint(self,artifacts):
  if not self.configured:return
  self.compose('stop only own formal writers before private final checkpoint',['stop','--timeout','15','frontend','backend','document-parser','document-ocr','model-gateway'],timeout=60)
  safe='install -m 600 /input/backup-client.cnf /run/mysql-tls/formal-client.cnf && exec "$@"'
  self.compose('retain consistent formal final9 checkpoint in private tmpfs',['exec','-T','mysql','sh','-c',safe,'formal-final-dump','mysqldump','--defaults-extra-file=/run/mysql-tls/formal-client.cnf','--single-transaction','--skip-comments','--hex-blob','--routines','--triggers','--set-gtid-purged=OFF','--result-file=/run/mysql-tls/formal-final9.sql','idf_test_0'],timeout=60,sensitive=True)
  cid=self.compose('resolve owned final checkpoint MySQL',['ps','-q','mysql']).decode().strip();assert re.fullmatch('[a-f0-9]{64}',cid)
  target=artifacts/'private';target.mkdir(exist_ok=True,mode=0o700);file=target/'final9.sql'
  with file.open('xb') as fd:
   v=subprocess.run(['docker','exec',cid,'cat','/run/mysql-tls/formal-final9.sql'],cwd=self.root,stdout=fd,stderr=subprocess.PIPE,timeout=60)
  assert v.returncode==0;data=file.read_bytes();assert 1000000<len(data)<128*1024*1024
  self.proof['private_checkpoint']={'private_file':'private/final9.sql','bytes':len(data),'sha256':hashlib.sha256(data).hexdigest(),'not_public':True}
 def close(self):
  clean=[]
  if self.configured:
   try:self.compose('remove only own formal test project and test volume',['--profile','tools','down','--volumes','--timeout','15'],timeout=40);clean.append({'project':self.id,'resource':'test-project-and-volume','ok':True})
   except Exception:clean.append({'project':self.id,'resource':'test-project-and-volume','ok':False})
  if self.network:
   try:
    v=json.loads(self.run('verify exact owned formal proxy',['network','inspect',self.id]))[0];assert v['Labels']['campus.formal.runtime']==self.id;self.run('remove exact owned formal proxy',['network','rm',self.id]);clean.append({'project':self.id,'resource':'proxy','ok':True})
   except Exception:clean.append({'project':self.id,'resource':'proxy','ok':False})
  self.proof['cleanup']=clean
