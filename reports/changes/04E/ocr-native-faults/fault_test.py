import base64,http.client,json,secrets,sys,threading,time
from pathlib import Path
from ocr_v2_server import SelectedOCRServer
mode=sys.argv[1];assert mode in ('oom','timeout')
def kills():return int(dict(x.split()for x in Path('/sys/fs/cgroup/memory.events').read_text().splitlines()).get('oom_kill',0))
before=kills();token=base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip('=')
with SelectedOCRServer(('127.0.0.1',0),token)as server:
 thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
 try:
  client=http.client.HTTPConnection(*server.server_address,timeout=50);client.request('POST','/internal/ocr',Path('/inputs/dev-03.png').read_bytes(),{'Authorization':'Bearer '+token,'Content-Type':'image/png'});r=client.getresponse();raw=r.read();result=json.loads(raw);client.close()
  print(json.dumps(dict(diagnostic='native fault response',mode=mode,status=r.status,result=result,oom_kills=kills()-before)),flush=True)
  expected=(422,'resource_limit')if mode=='oom'else(504,'ocr_timeout')
  assert (r.status,result.get('reason'))==expected,(r.status,result)
  assert result=={'status':'failed','reason':expected[1]}
  client=http.client.HTTPConnection(*server.server_address,timeout=15);client.request('GET','/health',headers={'Authorization':'Bearer '+token});health=client.getresponse();assert health.status==200;assert json.loads(health.read())=={'status':'ok'};client.close()
  if mode=='oom':assert kills()>before
  Path('/capture/'+mode+'.json').write_bytes(raw)
  print(json.dumps(dict(scope='actual native failure injection; not normal-resource quality measurement',mode=mode,http_status=r.status,reason=result['reason'],oom_kills=kills()-before,health_after=200)),flush=True)
 finally:server.shutdown();thread.join()
