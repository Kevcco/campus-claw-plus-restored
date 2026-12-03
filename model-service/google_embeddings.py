"""Explicit authenticated fixed DoH profile. No proxies/system DNS fallback."""
import http.client
import ipaddress
import json
import socket
import ssl
import threading
import time
import embeddings as e

HOST='dns.google'
ADDRESS='8.8.8.8'
PATH='/resolve?name=openrouter.ai&type=A&edns_client_subnet=0.0.0.0/0'
_lock=threading.Lock()
_cache=(0,())
_refresh_at=0


class DNSConnection(http.client.HTTPSConnection):
    def __init__(self,deadline):
        context=ssl.create_default_context();context.minimum_version=ssl.TLSVersion.TLSv1_2
        super().__init__(HOST,443,timeout=e.remaining(deadline),context=context)
        self.deadline=deadline;self.peer=None
    def connect(self):
        raw=socket.create_connection((ADDRESS,443),timeout=e.remaining(self.deadline))
        self.sock=self.peer=raw
        try:
            raw.settimeout(e.remaining(self.deadline))
            self.sock=self.peer=self._context.wrap_socket(raw,server_hostname=HOST)
            e.remaining(self.deadline)
        except BaseException:
            self.abort();raise
    def abort(self):
        if self.peer is not None:
            try:self.peer.shutdown(socket.SHUT_RDWR)
            except OSError:pass
            self.peer.close()


def answer(data):
    e.require(isinstance(data,dict) and type(data.get('Status')) is int and data['Status']==0,'Trusted DNS status invalid')
    questions=data.get('Question');rows=data.get('Answer')
    e.require(isinstance(questions,list) and len(questions)==1,'Trusted DNS question invalid')
    question=questions[0]
    e.require(isinstance(question,dict) and question.get('name','').rstrip('.').lower()==e.HOST and type(question.get('type')) is int and question['type']==1,'Trusted DNS question invalid')
    e.require(isinstance(rows,list) and 1<=len(rows)<=16,'Trusted DNS answers invalid')
    values=[];ttls=[]
    for row in rows:
        e.require(isinstance(row,dict) and row.get('name','').rstrip('.').lower()==e.HOST and type(row.get('type')) is int and row['type']==1,'Trusted DNS answer invalid')
        e.require(type(row.get('TTL')) is int and 0<=row['TTL']<=86400,'Trusted DNS TTL invalid')
        e.require(type(row.get('data')) is str and ipaddress.ip_address(row['data']).version==4,'Trusted DNS address invalid')
        values.append(row['data']);ttls.append(row['TTL'])
    return e.public_addresses(values),min(60,min(ttls))


def fetch(deadline):
    connection=DNSConnection(deadline);response=None
    timer=threading.Timer(e.remaining(deadline),connection.abort);timer.daemon=True;timer.start()
    try:
        connection.connect();connection.peer.settimeout(e.remaining(deadline))
        connection.request('GET',PATH,headers={'Accept':'application/json'})
        response=connection.getresponse()
        e.require(response.status==200 and response.getheader('Content-Type','').split(';')[0].strip().lower()=='application/json','Trusted DNS HTTP unavailable')
        body=[];size=0
        while not response.isclosed():
            connection.peer.settimeout(e.remaining(deadline));part=response.read1(65536)
            if not part:break
            size+=len(part);e.require(size<=65536,'Trusted DNS response too large');body.append(part)
        e.require(response.length in (None,0),'Trusted DNS response incomplete')
        def unique(pairs):
            result={}
            for key,value in pairs:
                e.require(key not in result,'Trusted DNS response ambiguous');result[key]=value
            return result
        return answer(json.loads(b''.join(body),object_pairs_hook=unique))
    finally:
        timer.cancel();timer.join(0.2)
        if response is not None:response.close()
        connection.abort();connection.close()


def _install(values,ttl):
    global _cache,_refresh_at
    e.require(type(ttl) is int and 0<=ttl<=60,'Trusted DNS TTL invalid')
    addresses=tuple(e.public_addresses(list(values)))
    now=time.monotonic()
    _cache=(now+ttl,addresses)
    _refresh_at=now+ttl/2
    return list(addresses)


def resolve(deadline):
    acquired=False
    try:
        deadline=min(deadline,time.monotonic()+2)
        e.remaining(deadline)
        # A validated immutable snapshot remains usable until its exact expiry,
        # even while the unpaid refresher is waiting for a fresh DoH response.
        cached=_cache
        if cached[0]>time.monotonic():return e.public_addresses(list(cached[1]))
        acquired=_lock.acquire(timeout=e.remaining(deadline))
        e.require(acquired,'Trusted DNS busy')
        if _cache[0]>time.monotonic():return e.public_addresses(list(_cache[1]))
        values,ttl=fetch(deadline)
        e.remaining(deadline)
        return _install(values,ttl)
    except e.EmbeddingError:raise
    except Exception:raise e.EmbeddingError('Trusted DNS unavailable') from None
    finally:
        if acquired:_lock.release()


def refresh():
    """Best-effort metadata renewal; never changes a model/billing outcome."""
    global _refresh_at
    now=time.monotonic()
    if not now<_cache[0] or now<_refresh_at:return False
    if not _lock.acquire(blocking=False):return False
    try:
        now=time.monotonic()
        if not now<_cache[0] or now<_refresh_at:return False
        deadline=now+2
        values,ttl=fetch(deadline)
        e.remaining(deadline)
        _install(values,ttl)
        return True
    except Exception:
        # Retry unpaid preparation later; preserve the old expiry exactly.
        _refresh_at=time.monotonic()+0.5
        return False
    finally:_lock.release()


class GoogleDocumentConnection(e.Connection):
    connect_seconds = 2


class GoogleClient(e.Client):
    def resolve(self,deadline):return resolve(deadline)
    def connection(self,address,deadline,purpose):
        if purpose in ('document','calibration_batch'):return GoogleDocumentConnection(address,deadline)
        return super().connection(address,deadline,purpose)
