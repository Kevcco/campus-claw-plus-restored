"""Exactly one authorized development embedding. No environment reads/server."""
from array import array
from contextlib import closing
from decimal import Decimal
import hashlib
import json
import math
from pathlib import Path
import sqlite3
import sys
import threading
import time
sys.path.insert(0,str(Path(__file__).resolve().parent))
import embeddings as e
from google_embeddings import GoogleClient,GoogleDocumentConnection,resolve as trusted_resolve
from budget import Ledger, MAXIMUM, attempt

FILE=Path('/ledger/shared.sqlite')
OUTPUT=Path('/output')


def public_metadata():
    deadline=time.monotonic()+8
    address=trusted_resolve(deadline)[0]
    connection=GoogleDocumentConnection(address,deadline)
    timer=threading.Timer(e.remaining(deadline),connection.abort);timer.daemon=True;timer.start()
    response=None
    try:
        connection.connect()
        connection.peer.settimeout(e.remaining(deadline))
        connection.request('GET','/api/v1/models/qwen/qwen3-embedding-8b/endpoints',headers={'Accept':'application/json'})
        response=connection.getresponse()
        e.require(response.status==200,'price metadata unavailable')
        e.require(response.getheader('Content-Type','').split(';')[0].strip().lower()=='application/json','price metadata invalid')
        parts=[];size=0
        while not response.isclosed():
            connection.peer.settimeout(e.remaining(deadline))
            part=response.read1(65536)
            if not part:break
            size+=len(part);e.require(size<=262144,'price metadata too large');parts.append(part)
        e.require(response.length in (None,0),'price metadata incomplete')
        raw=b''.join(parts);data=json.loads(raw,parse_float=Decimal)
        e.require(data['data']['id']==e.MODEL,'price model differs')
        routes=[p for p in data['data']['endpoints'] if p['tag']=='nebius/bf16']
        e.require(len(routes)==1,'fixed provider unavailable')
        route=routes[0];price=Decimal(route['pricing']['prompt'])
        e.require(route['quantization']=='bf16' and route['status']==0 and 0<=price<=e.PRICE_USD_PER_TOKEN
                  and Decimal(route['pricing']['completion'])==0 and 8192<=route['context_length']<=e.CONTEXT,'provider price/profile changed')
        return dict(endpoint='nebius/bf16',metadata_sha256=hashlib.sha256(raw).hexdigest(),prompt_usd_per_token=str(price))
    finally:
        timer.cancel();timer.join(0.2)
        if response is not None:response.close()
        connection.abort();connection.close()


def run(request):
    e.require(set(request)=={'identity','attempt_id','credential','input','input_sha256'},'probe input invalid')
    identifier=attempt(request['attempt_id'])
    e.require(hashlib.sha256(request['input'].encode()).hexdigest()=='e11466318c341409f2ffca7873167570f522ff64f5d8f444a2378ef651e6e568'
              and request['input_sha256']=='e11466318c341409f2ffca7873167570f522ff64f5d8f444a2378ef651e6e568','fixed development input differs')
    ledger=Ledger(FILE,MAXIMUM,request['identity'])
    client=GoogleClient(request['credential'],ledger)
    proof=dict(success=False,scope='One real development probe; not retrieval quality',input_sha256=request['input_sha256'],model=e.MODEL,
               before=ledger.state(),reserved_upper_units=4096,attempt_id=identifier)
    started=time.monotonic()
    try:
        proof['provider']=public_metadata()
        result=client.embed([request['input']],identifier,purpose='document')
        vector=result['vectors'][0]
        little=array('f',vector)
        if sys.byteorder!='little':little.byteswap()
        raw=little.tobytes()
        with (OUTPUT/'vector.f32').open('xb') as stream:stream.write(raw)
        proof.update(success=True,usage=result['usage'],dimension=len(vector),norm=math.sqrt(math.fsum(v*v for v in vector)),
                     vector_sha256=hashlib.sha256(raw).hexdigest(),embedding_duration_ms=result['duration_ms'])
    except e.EmbeddingError as error:
        proof['error']=str(error)
    except Exception:
        proof['error']='development probe dependency unavailable'
    finally:
        proof['total_duration_ms']=round((time.monotonic()-started)*1000,3)
        proof['receipt_shape']=getattr(client,'receipt_shape',None)
        proof['trusted_usage']=getattr(client,'trusted_usage',None)
        proof['after']=ledger.state()
        with closing(sqlite3.connect(FILE.as_uri()+'?mode=rw',uri=True)) as db:
            row=db.execute('SELECT state,ceiling,actual FROM attempts WHERE id=?',(identifier,)).fetchone()
        proof['attempt']=None if row is None else dict(state=row[0],reserved=row[1],actual=row[2])
    return proof


if __name__=='__main__':
    try:
        raw=sys.stdin.buffer.read(32769)
        if len(raw)>32768:raise ValueError()
        proof=run(json.loads(raw))
        (OUTPUT/'proof.json').write_text(json.dumps(proof,indent=2,allow_nan=False)+'\n',encoding='utf8')
        print(json.dumps(proof,allow_nan=False))
        sys.exit(0 if proof['success'] else 1)
    except Exception:
        print(json.dumps({'success':False,'error':'development probe refused; inspect durable project budget'}));sys.exit(1)
