"""Private own-classroom HTTPS client. Never prints credentials or responses."""
import http.client,json,re,socket,ssl,subprocess,urllib.error,urllib.request
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
WORK=ROOT/'output/vision-model/acceptance-v1'

class LoopbackHTTPS(http.client.HTTPSConnection):
 def connect(self):
  # Keep TLS hostname verification and HTTP Host=localhost, but avoid the
  # Windows IPv6 fallback delay for this explicitly IPv4-published fixture.
  if self.host!='localhost' or self._tunnel_host:raise ValueError('Only owned loopback HTTPS is supported')
  sock=socket.create_connection(('127.0.0.1',self.port),self.timeout)
  try:self.sock=self._context.wrap_socket(sock,server_hostname='localhost')
  except Exception:sock.close();raise

class LoopbackHandler(urllib.request.HTTPSHandler):
 def https_open(self,request):return self.do_open(LoopbackHTTPS,request,context=self._context)

class Client:
 def __init__(self):
  self.site=json.loads((WORK/'site.json').read_bytes())
  assert self.site['project'].startswith('campus-visual-')
  assert re.fullmatch(r'https://localhost:[0-9]{4,5}',self.site['origin'])
  self.cache=WORK/'acceptance-tokens.json'
  self.tokens=json.loads(self.cache.read_bytes()) if self.cache.exists() else {}
  self.opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),LoopbackHandler(context=ssl.create_default_context(cafile=str(ROOT/'output/classroom-local/localhost.pem'))))
  self.users=json.loads((WORK/'accounts.json').read_bytes())
  for role,user in self.users.items():
   if role not in self.tokens:
    self.tokens[role]=self.api('/api/v1/auth/login',role,{k:user[k] for k in ('username','password')})['access_token']
    self.cache.write_text(json.dumps(self.tokens),encoding='utf8')
 def api(self,path,role='student',body=None,method=None,want=200,key=None,raw=False,_renewed=False):
  headers={'Origin':self.site['origin'],'Content-Type':'application/json'}
  if role in self.tokens:headers['Authorization']='Bearer '+self.tokens[role]
  if key:headers['Idempotency-Key']=key
  req=urllib.request.Request(self.site['origin']+path,headers=headers,data=None if body is None else json.dumps(body).encode(),method=method)
  try:
   with self.opener.open(req,timeout=75) as r:status=r.status;data=r.read()
  except urllib.error.HTTPError as e:status=e.code;data=e.read()
  if status==401 and want!=401 and path!='/api/v1/auth/login' and not _renewed:
   user=self.users[role];self.tokens[role]=self.api('/api/v1/auth/login',role,{k:user[k] for k in ('username','password')})['access_token']
   self.cache.write_text(json.dumps(self.tokens),encoding='utf8')
   return self.api(path,role,body,method,want,key,raw,_renewed=True)
  assert status==want,f'{role} {path}: HTTP {status}, expected {want}'
  return data if raw else json.loads(data)
 def budget(self):
  code="import sqlite3,json; c=sqlite3.connect('file:/ledger/shared.sqlite?mode=ro',uri=True);print(json.dumps(list(c.execute('select limit_units,charged,held,breached from budget').fetchone())))"
  result=subprocess.run(['docker','exec',self.site['project']+'-model-gateway-1','python','-c',code],capture_output=True,check=True,timeout=20)
  return json.loads(result.stdout)
