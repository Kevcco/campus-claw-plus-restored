"""Draft protocol helpers; never sends requests merely by importing this file."""
from fractions import Fraction
from http.cookies import SimpleCookie
from urllib.parse import urlencode
import hashlib,http.client,json,re,socket,ssl,time,math

class FormalHTTP:
 def __init__(self,port,ca,proof,private):
  self.port,self.origin,self.proof,self.private=port,'https://campus.test:'+str(port),proof,private
  self.context=ssl.create_default_context(cafile=str(ca));self.context.minimum_version=ssl.TLSVersion.TLSv1_2
  assert self.context.check_hostname and self.context.verify_mode==ssl.CERT_REQUIRED
 def actor(self):return Actor(self)

class Actor:
 def __init__(self,http):self.http=http;self.access='';self.refresh_cookie='';self.last_refresh=0
 def call(self,method,path,body=None,*,key=None,csrf=None,access=None,want=None,record_body=True):
  # The clock includes TLS and request/response body, with no auth/model replay.
  t=time.monotonic();ceiling=11 if path.startswith('/api/v1/document-search?') and ('mode=hybrid' in path or 'mode=vector' in path) else 3 if path=='/health' else 5
  deadline=t+ceiling;h={'Origin':self.http.origin,'Accept':'application/json'}
  token=self.access if access is None else access
  if token:h['Authorization']='Bearer '+token
  if self.refresh_cookie and '/auth/' in path:h['Cookie']='campus_refresh='+self.refresh_cookie
  if key:h['Idempotency-Key']=key
  if csrf:h['X-CSRF-Token']=csrf
  if body is not None:body=json.dumps(body,ensure_ascii=False,separators=(',',':')).encode();h['Content-Type']='application/json'
  connection=http.client.HTTPSConnection('campus.test',self.http.port,context=self.http.context,timeout=ceiling)
  row={'method':method.lower(),'path':path,'status':0,'duration_ms':None,'body':None}
  try:
   raw=socket.create_connection(('127.0.0.1',self.http.port),timeout=max(.001,deadline-time.monotonic()))
   connection.sock=self.http.context.wrap_socket(raw,server_hostname='campus.test');connection.sock.settimeout(max(.001,deadline-time.monotonic()))
   connection.request(method,path,body,h);peer=connection.sock;tls_version=peer.version();response=connection.getresponse();data=bytearray()
   # read1 closes the file-owned TLS descriptor after the last fixed-length
   # chunk. Do not set a timeout on that descriptor again after a complete body.
   while not response.isclosed():
    remaining=deadline-time.monotonic()
    if remaining<=0:raise TimeoutError('formal public deadline exhausted')
    peer.settimeout(remaining)
    part=response.read1(65536)
    if not part:break
    data.extend(part);assert len(data)<=4*1024*1024,'bounded formal response exceeded'
   if response.length not in (None,0):raise http.client.IncompleteRead(bytes(data),response.length)
   if time.monotonic()>deadline:raise TimeoutError('formal public deadline exhausted')
   row['status']=response.status;row['request_id']=response.getheader('X-Request-ID');row['tls_version']=tls_version
   assert re.fullmatch('[a-f0-9]{32}',row['request_id'] or ''),'missing server request correlation'
   if path.startswith('/api/'):assert response.getheader('Cache-Control')=='no-store'
   cookie=SimpleCookie()
   for name,value in response.getheaders():
    if name.lower()=='set-cookie':cookie.load(value)
   if 'campus_refresh' in cookie:
    v=cookie['campus_refresh'];assert v['httponly'] and v['secure'];self.refresh_cookie=v.value
    if v.value:self.http.private.append(v.value)
   if data:row['body']=json.loads(data)
   row['body_sha256']=hashlib.sha256(data).hexdigest()
  except AssertionError:
   row['contract_error']='AssertionError'
  except (OSError,TimeoutError,http.client.HTTPException,json.JSONDecodeError) as e:
   row['transport_error']=type(e).__name__
  finally:
   row['duration_ms']=round((time.monotonic()-t)*1000,3);connection.close()
   public={k:v for k,v in row.items() if k!='body'}
   if '/auth/' not in path and record_body:public['body']=row['body']
   self.http.proof.setdefault('http',[]).append(public)
  if want is not None:
   assert not row.get('contract_error') and not row.get('transport_error'),'Invalid actual HTTP transport or correlation'
   assert row['status']==want,method+' '+path.split('?')[0]+' unexpected HTTP'+str(row['status'])
  return row
 def login(self,user):
  r=self.call('POST','/api/v1/auth/login',{'username':user['username'],'password':user['password']},want=200)
  self.accept(r);return self
 def accept(self,r):
  assert r['body']['token_type']=='Bearer';self.access=r['body']['access_token'];self.http.private.append(self.access);self.last_refresh=time.monotonic()
  self.principal=r['body']['principal'];assert re.fullmatch('[1-9][0-9]*',self.principal['class_id'])
 def refresh(self):
  c=self.call('GET','/api/v1/auth/csrf',want=200)['body']['csrf_token'];self.http.private.append(c)
  self.accept(self.call('POST','/api/v1/auth/refresh',csrf=c,want=200))
 def fresh(self):
  if time.monotonic()-self.last_refresh>=540:self.refresh()
 def switch(self,class_id):
  c=self.call('GET','/api/v1/auth/csrf',want=200)['body']['csrf_token'];self.http.private.append(c)
  self.accept(self.call('POST','/api/v1/auth/switch-class',{'class_id':class_id},csrf=c,want=200))
 def logout(self):
  old=self.access;c=self.call('GET','/api/v1/auth/csrf',want=200)['body']['csrf_token'];self.http.private.append(c)
  self.call('POST','/api/v1/auth/logout',csrf=c,want=204);self.access='';self.refresh_cookie='';return old

def public_citation(item,row):
 assert isinstance(item,dict) and set(item)=={'document_id','chunk_id','document_version','title','location','quote','url'}
 assert item['document_id']==row['document_id'] and item['chunk_id']==row['chunk_id'] and item['document_version']==row['version']==1
 assert item['title']==row['title'] and item['quote']==row['quote'] and item['url']=='/api/v1/documents/'+row['document_id']
 assert item['location']=={'kind':'docx_paragraph','unit':row['unit'],'char_start':row['char_start'],'char_end':row['char_end']}
 assert len(item['quote'])==row['char_end']-row['char_start']

def actual_rank_row(q,response,mode,index_version,rows_by_key,doc_keys):
 assert response['mode']==mode and response['index_version']==index_version and isinstance(response['items'],list) and len(response['items'])<=10
 hits=[];seen=set()
 for item in response['items']:
  row=rows_by_key[(item['document_id'],item['location']['unit'])];public_citation(item,row)
  key=doc_keys[item['document_id']]+':p'+str(row['unit']);assert key not in seen;seen.add(key)
  hits.append({'chunk_key':key,'quote':item['quote']})
 return {'question_id':q['id'],'status':'ok' if hits else 'no_sources','hits':hits}

def exact_metrics(bundle,result):
 by={r['question_id']:r for r in result['rows']};assert len(by)==len(bundle['questions'])==100
 recall=[];mrr=[];para=[];exact=[];empty=0
 for q in bundle['questions']:
  hits=[h['chunk_key'] for h in by[q['id']]['hits']]
  if q['kind']=='no_answer':empty+=int(not hits);continue
  relevant={r['chunk_key'] for r in q['relevant']};r=Fraction(len(relevant.intersection(hits[:5])),len(relevant));rr=next((Fraction(1,i) for i,key in enumerate(hits[:10],1) if key in relevant),Fraction(0))
  recall.append(r);mrr.append(rr);(para if q['kind']=='paraphrase' else exact).append(r)
 assert (len(recall),len(para),len(exact))==(80,50,30)
 return {'recall_at_5':sum(recall,Fraction())/80,'mrr_at_10':sum(mrr,Fraction())/80,'paraphrase_recall_at_5':sum(para,Fraction())/50,'exact_recall_at_5':sum(exact,Fraction())/30,'correct_empty':empty}

def exact_quality_gate(bundle,hybrid,keyword):
 h=exact_metrics(bundle,hybrid);k=exact_metrics(bundle,keyword)
 checks={'recall_at_5':h['recall_at_5']>=Fraction(85,100),'mrr_at_10':h['mrr_at_10']>=Fraction(75,100),'paraphrase_gain':h['paraphrase_recall_at_5']-k['paraphrase_recall_at_5']>=Fraction(10,100),'exact_recall':h['exact_recall_at_5']>=Fraction(90,100),'correct_empty':h['correct_empty']>=18}
 return {'passed':all(checks.values()),'checks':checks,'exact_primary':{a:str(b) for a,b in h.items()},'exact_keyword':{a:str(b) for a,b in k.items()}}

def performance(rows, target_ms=6000):
 assert len(rows)==100
 assert target_ms in (6000,8000)
 timings=[r['duration_ms'] for r in rows];assert all(type(x) in (float,int) and math.isfinite(x) and 0<=x for x in timings)
 ordered=sorted(timings);p95=ordered[94]
 return {'samples':100,'p95_ms':p95,'p50_ms':(ordered[49]+ordered[50])/2,'maximum_ms':max(timings),'successful_http':sum(r['status']==200 for r in rows),'passed':all(r['status']==200 and r.get('valid_semantic') is True for r in rows) and p95<=target_ms,'warmups_not_scored':3,'query_cache':False,'all_samples_retained':True}


def closed_error(response,status=None):
 if status is not None:assert response['status']==status
 body=response['body'];assert isinstance(body,dict) and set(body)=={'error','request_id'} and body['request_id']==response['request_id']
 error=body['error'];assert isinstance(error,dict) and set(error)=={'code','message','fields','details'} and error['fields']==[] and error['details'] is None
 expected={400:'VALIDATION_ERROR',401:'UNAUTHENTICATED',403:'FORBIDDEN',404:'NOT_FOUND',429:'RATE_LIMITED',503:'DEPENDENCY_UNAVAILABLE',504:'UPSTREAM_TIMEOUT'}
 assert error['code']==expected[response['status']] and isinstance(error['message'],str) and 1<=len(error['message'])<=256
