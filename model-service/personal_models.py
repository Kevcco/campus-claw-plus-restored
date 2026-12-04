"""Bounded account-credential adapter. No platform provider or ledger fallback."""
import base64
import hashlib
import http.client
import ipaddress
import json
import re
import socket
import ssl
import threading
import time
from types import SimpleNamespace
from urllib.parse import urlsplit

from generation import Provider, closed_json, request, HOST as GENERATION_HOST, resolve_provider
from vision import VisionProvider
from google_embeddings import DNSConnection

SLOTS = threading.BoundedSemaphore(2)
BLOCKED = tuple(map(ipaddress.ip_network, ('0.0.0.0/8','100.64.0.0/10','192.0.0.0/24',
    '192.0.2.0/24','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','240.0.0.0/4',
    '2001::/23','2001:db8::/32','2002::/16')))

class Rejected(ValueError):
    def __init__(self, code):
        self.code = code
        super().__init__(code)

def target(raw):
    if type(raw) is not str or len(raw)>2048 or any(c in raw for c in '\\?#\r\n\t%'):
        raise Rejected('unsupported')
    u=urlsplit(raw)
    if (u.scheme!='https' or u.username is not None or u.password is not None or u.port not in (None,443)
        or not u.hostname or not re.fullmatch(r'[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?',u.hostname)
        or '.' not in u.hostname or '..' in raw or raw.endswith('/')
        or u.hostname.endswith(('.local','.localhost','.internal'))):
        raise Rejected('unsupported')
    try: ipaddress.ip_address(u.hostname)
    except ValueError: return u.hostname,u.path
    raise Rejected('unsupported')

def public(address):
    a=ipaddress.ip_address(address)
    if isinstance(a,ipaddress.IPv6Address) and a.ipv4_mapped: a=a.ipv4_mapped
    return (a.is_global and not a.is_multicast and not a.is_reserved
        and (a.version==4 or a in ipaddress.ip_network('2000::/3'))
        and not any(a.version==n.version and a in n for n in BLOCKED))

def dns_answer(value,host):
    if (type(value)is not dict or value.get('Status')!=0
        or value.get('Question')!=[{'name':host+'.','type':1}]
        or type(value.get('Answer'))is not list or not 1<=len(value['Answer'])<=32):raise Rejected('unavailable')
    names={host};rows=value['Answer']
    for _ in range(16):
        before=len(names)
        for row in rows:
            if type(row)is not dict:raise Rejected('unsupported')
            name=str(row.get('name','')).rstrip('.').lower()
            if row.get('type')==5 and name in names:
                alias=str(row.get('data','')).rstrip('.').lower()
                target('https://'+alias);names.add(alias)
        if len(names)==before:break
    addresses=[]
    for row in rows:
        name=str(row.get('name','')).rstrip('.').lower()
        if name not in names or row.get('type') not in (1,5) or type(row.get('TTL'))is not int or not 0<=row['TTL']<=86400:raise Rejected('unsupported')
        if row['type']==1:
            if not public(row['data']) or ipaddress.ip_address(row['data']).version!=4:raise Rejected('unsupported')
            addresses.append(row['data'])
    if not addresses:raise Rejected('unavailable')
    return (socket.AF_INET,socket.SOCK_STREAM,socket.IPPROTO_TCP,'',(addresses[0],443))

def resolve(host,deadline):
    # The exact existing DeepSeek host uses its already-audited, bounded DoH
    # policy. This selects only a public address; credentials and paid requests
    # stay entirely on the personal path. Other hosts keep the original policy.
    if host == GENERATION_HOST:
        address=resolve_provider(deadline)
        if not public(address) or ipaddress.ip_address(address).version!=4:
            raise Rejected('unsupported')
        return (socket.AF_INET,socket.SOCK_STREAM,socket.IPPROTO_TCP,'',(address,443))
    # Same fixed authenticated DoH trust root as the platform gateway. Query
    # each destination afresh; no proxy, OS DNS, stale cache or retry fallback.
    deadline=min(deadline,time.monotonic()+2)
    connection=DNSConnection(deadline)
    timer=threading.Timer(max(.001,deadline-time.monotonic()),connection.abort);timer.daemon=True;timer.start()
    try:
        connection.connect()
        connection.request('GET','/resolve?name='+host+'&type=A&edns_client_subnet=0.0.0.0/0',headers={'Accept':'application/json'})
        with connection.getresponse() as response:
            if response.status!=200 or response.headers.get_content_type()!='application/json':raise Rejected('unavailable')
            raw=response.read(65537)
            if len(raw)>65536 or time.monotonic()>=deadline:raise Rejected('unavailable')
        return dns_answer(closed_json(raw),host)
    except (OSError,http.client.HTTPException):raise Rejected('unavailable') from None
    finally:timer.cancel();connection.abort();connection.close()

class PinnedHTTPS(http.client.HTTPSConnection):
    def __init__(self, host, address, deadline):
        super().__init__(host,443,timeout=max(.001,deadline-time.monotonic()),context=ssl.create_default_context())
        self.address,self.deadline=address,deadline
    def connect(self):
        family,kind,proto,_,address=self.address
        raw=socket.socket(family,kind,proto)
        try:
            raw.settimeout(max(.001,min(3,self.deadline-time.monotonic())))
            raw.connect(address)
            if ipaddress.ip_address(raw.getpeername()[0])!=ipaddress.ip_address(address[0]):
                raise Rejected('unsupported')
            self.sock=self._context.wrap_socket(raw,server_hostname=self.host)
            self.sock.settimeout(max(.001,self.deadline-time.monotonic()))
        except BaseException:
            raw.close();raise

def payload(config,data):
    profile=SimpleNamespace(model=config['model'],max_input=131072,max_output=4096)
    if config['purpose']=='embedding':
        if set(data)!={'inputs','purpose'} or data['purpose'] not in ('query','document','test') or type(data['inputs']) is not list or not 1<=len(data['inputs'])<=16 or not all(type(s)is str and 0<len(s)<=12000 for s in data['inputs']):
            raise Rejected('unsupported')
        value={'model':config['model'],'input':data['inputs'],'encoding_format':'float'}
        if config['endpoint']=='https://openrouter.ai/api/v1' and config['model']=='qwen/qwen3-embedding-8b':
            value['provider']={'only':['nebius/bf16'],'order':['nebius/bf16'],'allow_fallbacks':False,'data_collection':'deny','max_price':{'prompt':'0.01','completion':'0','request':'0'}}
        return value,'/embeddings'
    if config['purpose']=='vision':
        adapter=object.__new__(VisionProvider);adapter.profile=profile
        value=json.loads(adapter.payload(data))
    else:
        value=json.loads(Provider('',profile).payload(request(json.dumps(data).encode())))
    value['stream']=False
    value.pop('stream_options',None);value.pop('thinking',None)
    return value,'/chat/completions'

def call(config,data,deadline):
    if (type(config)is not dict or set(config)!={'purpose','endpoint','model','api_key'}
        or config['purpose'] not in ('chat','vision','embedding')
        or type(config['model'])is not str or not 1<=len(config['model'])<=200
        or type(config['api_key'])is not str or not re.fullmatch(r'[\x21-\x7e]{1,4096}',config['api_key'])):
        raise Rejected('unsupported')
    host,path=target(config['endpoint'])
    body,suffix=payload(config,data)
    raw=json.dumps(body,ensure_ascii=False).encode()
    if len(raw)>32*1024*1024: raise Rejected('unsupported')
    address=resolve(host,deadline)
    connection=PinnedHTTPS(host,address,deadline)
    sent=False
    def abort():
        try:
            if connection.sock: connection.sock.shutdown(socket.SHUT_RDWR)
        except OSError: pass
    timer=threading.Timer(max(.001,deadline-time.monotonic()),abort);timer.daemon=True;timer.start()
    try:
        connection.connect()
        sent=True
        connection.request('POST',path+suffix,raw,{'Authorization':'Bearer '+config['api_key'],
            'Content-Type':'application/json','Accept':'application/json','Connection':'close'})
        with connection.getresponse() as response:
            if response.status!=200:
                return {'state':'auth_failed' if response.status in (401,403) else 'unsupported' if response.status in (400,404,405,415,422) or 300<=response.status<400 else 'unknown','usage':None}
            if response.headers.get_content_type()!='application/json': raise Rejected('unsupported')
            raw=response.read(4*1024*1024+1)
            if len(raw)>4*1024*1024 or time.monotonic()>=deadline: raise Rejected('unknown')
        value=closed_json(raw)
        if type(value)is not dict or 'error'in value: raise Rejected('unsupported')
        usage=value.get('usage');receipt=None
        if type(usage)is dict and type(usage.get('prompt_tokens'))is int and usage['prompt_tokens']>=0:
            output=usage.get('completion_tokens',0 if config['purpose']=='embedding' else None)
            if type(output)is int and output>=0: receipt={'input_tokens':usage['prompt_tokens'],'output_tokens':output}
        result={'state':'ready','usage':receipt,'model':value.get('model',config['model'])}
        if type(usage)is dict:
            billing={}
            for name in ('prompt_cache_hit_tokens','prompt_cache_miss_tokens'):
                if type(usage.get(name))is int and usage[name]>=0:billing[name]=usage[name]
            details=usage.get('prompt_tokens_details')
            if type(details)is dict and type(details.get('cached_tokens'))is int and details['cached_tokens']>=0:billing['cached_tokens']=details['cached_tokens']
            if usage.get('cost') is not None:
                from decimal import Decimal
                amount=Decimal(str(usage['cost']))
                if amount.is_finite() and 0<=amount<=1000:billing['cost_usd']=format(amount,'f')
            if billing:result['provider_usage']=billing
        if type(result['model'])is not str or len(result['model'])>200: raise Rejected('unsupported')
        if config['purpose']=='embedding':
            rows=value.get('data')
            if type(rows)is not list or len(rows)!=len(data['inputs']): raise Rejected('unsupported')
            vectors=[]
            for i,row in enumerate(rows):
                if type(row)is not dict or row.get('index')!=i or type(row.get('embedding'))is not list or not 1<=len(row['embedding'])<=16384: raise Rejected('unsupported')
                import math
                vector=[float(x) for x in row['embedding'] if type(x)in (int,float) or type(x).__name__=='Decimal']
                if len(vector)!=len(row['embedding']) or not all(math.isfinite(x) for x in vector) or not any(vector): raise Rejected('unsupported')
                vectors.append(vector)
            result['vectors']=vectors
        else:
            choices=value.get('choices')
            if type(choices)is not list or len(choices)!=1 or choices[0].get('finish_reason')!='stop': raise Rejected('unsupported')
            message=choices[0].get('message')
            if type(message)is not dict or message.get('tool_calls') not in (None,[]) or type(message.get('content'))is not str or not 0<len(message['content'])<=100000: raise Rejected('unsupported')
            result['text']=message['content']
        return result
    except (OSError,http.client.HTTPException,ValueError,TypeError,KeyError):
        return {'state':'unknown' if sent else 'unavailable','usage':None}
    finally:
        timer.cancel();connection.close()

def respond(handler,status,body):
    # The existing embedding reply logger expects priced platform usage. Keep
    # personal usage in this response and SQL ledger, never label it platform.
    body={k:v for k,v in body.items() if v is not None}
    raw=json.dumps(body,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode()
    handler.server.audit({'event':'request_complete','service':'model-gateway',
        'request_id':handler.request_id,'operation':'personal-model','status':status,
        'duration_ms':round((time.monotonic()-handler.started)*1000,3)})
    try:
        handler.connection.settimeout(3)
        handler.send_response_only(status)
        for k,v in [('Content-Type','application/json'),('Content-Length',str(len(raw))),('Cache-Control','no-store'),('Connection','close')]:handler.send_header(k,v)
        handler.end_headers();handler.wfile.write(raw)
    except OSError:pass

def handle(handler):
    from hmac import compare_digest
    handler.close_connection=True
    auth=handler.headers.get_all('Authorization') or []
    if len(auth)!=1 or not auth[0].isascii() or not compare_digest(auth[0],'Bearer '+handler.server.token):
        respond(handler,401,{'state':'unauthenticated'});return
    sizes=handler.headers.get_all('Content-Length') or []
    if (len(sizes)!=1 or not re.fullmatch(r'[1-9][0-9]{0,7}',sizes[0]) or int(sizes[0])>32*1024*1024
        or handler.headers.get_all('Content-Type')!=['application/json']
        or handler.headers.get_all('Transfer-Encoding') or handler.headers.get_all('Expect')):
        respond(handler,400,{'state':'unsupported'});return
    if not SLOTS.acquire(blocking=False): respond(handler,429,{'state':'unavailable'});return
    try:
        raw=handler.rfile.read(int(sizes[0]));handler.read_timer.cancel()
        value=closed_json(raw)
        if type(value)is not dict or set(value)!={'config','input'}: raise Rejected('unsupported')
        seconds=60
        if value['config'].get('purpose')=='embedding':seconds=20 if value['input'].get('purpose')=='document' else 10
        deadline=handler.started+seconds
        result=call(value['config'],value['input'],deadline)
        respond(handler,200,result)
    except Rejected as err: respond(handler,200,{'state':err.code,'usage':None})
    except (OSError,ValueError,TypeError,KeyError,http.client.HTTPException): respond(handler,200,{'state':'unknown','usage':None})
    finally: SLOTS.release()
