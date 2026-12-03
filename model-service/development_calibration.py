"""Explicit fixed development embedding run. No formal inputs or tuning here."""
from array import array
from decimal import Decimal
import hashlib
import json
import math
import os
from pathlib import Path
import sys
import time
sys.path.insert(0,str(Path(__file__).resolve().parent))
import embeddings as e
from google_embeddings import GoogleClient
from development_probe import public_metadata
from budget import Ledger,MAXIMUM,attempt

PLAN=Path('/input/development-plan.json')
FILE=Path('/ledger/shared.sqlite')
OUTPUT=Path('/output')
SEED_PROGRESS=Path('/input/previous-progress.json')
SEED_VECTORS=Path('/input/previous-vectors.f32')


def validate(plan,request,raw):
    e.require(set(request)==({'identity','credential','plan_sha256','attempt_ids','recovery'} if 'recovery' in request else {'identity','credential','plan_sha256','attempt_ids'}),'calibration request invalid')
    e.require(hashlib.sha256(raw).hexdigest()==request['plan_sha256'],'calibration plan differs')
    e.require(set(plan)=={'version','cohort','contract_sha256','corpus_sha256','question_set_sha256','model','dimension','batch_size','batches'},'calibration plan invalid')
    e.require(plan['version']==1 and plan['cohort']=='development' and plan['model']==e.MODEL and plan['dimension']==4096 and plan['batch_size']==4,'calibration profile invalid')
    e.require(isinstance(plan['batches'],list) and len(plan['batches'])==90,'calibration batches invalid')
    identifiers=request['attempt_ids']
    e.require(isinstance(identifiers,list) and len(identifiers)==90 and len(set(identifiers))==90,'calibration attempts invalid')
    for identifier in identifiers:attempt(identifier)
    seen=set();counts={'document':0,'query':0}
    for number,batch in enumerate(plan['batches']):
        e.require(set(batch)=={'role','items'} and batch['role']==('document' if number<85 else 'query'),'calibration role invalid')
        items=batch['items'];e.require(isinstance(items,list) and len(items)==(2 if number==84 else 4),'calibration batch size invalid')
        for item in items:
            e.require(set(item)=={'key','input','input_sha256'} and type(item['key']) is str and item['key'] not in seen,'calibration item invalid')
            e.require(hashlib.sha256(item['input'].encode()).hexdigest()==item['input_sha256'],'calibration input differs')
            seen.add(item['key']);counts[batch['role']]+=1
        e.input_bound([i['input'] for i in items])
    e.require(counts=={'document':338,'query':20},'calibration counts invalid')


def seed_prefix(plan,request,ledger):
    if 'recovery' not in request:return 0,[],[],b''
    recovery=request['recovery']
    e.require(isinstance(recovery,dict) and set(recovery)=={'start_batch','progress_sha256','vectors_sha256'},'recovery request invalid')
    start=recovery['start_batch'];e.require(type(start) is int and 0<=start<90,'recovery prefix invalid')
    e.require(SEED_PROGRESS.is_file() and not SEED_PROGRESS.is_symlink() and SEED_PROGRESS.stat().st_size<=1<<20,'recovery progress invalid')
    e.require(SEED_VECTORS.is_file() and not SEED_VECTORS.is_symlink() and SEED_VECTORS.stat().st_size<=358*16384,'recovery binary invalid')
    raw=SEED_PROGRESS.read_bytes();data=SEED_VECTORS.read_bytes()
    e.require(len(raw)<=1<<20 and hashlib.sha256(raw).hexdigest()==recovery['progress_sha256'] and hashlib.sha256(data).hexdigest()==recovery['vectors_sha256'],'recovery seed digest differs')
    previous=json.loads(raw)
    e.require(previous['cohort']=='development' and previous['success'] is False and previous['plan_sha256']==request['plan_sha256'],'recovery scope differs')
    prefix=previous['batches'][:start]
    e.require(len(prefix)==start and all(b['success'] is True for b in prefix),'recovery batches differ')
    references=previous['vectors'];items=[item for batch in plan['batches'][:start] for item in batch['items']]
    e.require(len(references)==len(items) and len(data)==len(items)*16384,'recovery vectors incomplete')
    with ledger.transaction(deadline=time.monotonic()+5) as (db,_):
        for number,batch in enumerate(prefix):
            e.require(batch['number']==number and batch['attempt_id']==request['attempt_ids'][number],'recovery attempt differs')
            e.require(batch['role']==plan['batches'][number]['role'] and batch['receipt_shape']['native_model'] in (e.MODEL,'Qwen/Qwen3-Embedding-8B'),'recovery model profile differs')
            row=db.execute('SELECT state,ceiling,actual FROM attempts WHERE id=?',(batch['attempt_id'],)).fetchone()
            e.require(row==('settled',len(plan['batches'][number]['items'])*4096,batch['usage']['budget_units']),'recovery fee differs')
            e.require(e.units(Decimal(batch['usage']['provider_cost_usd']))==row[2],'recovery native fee differs')
    for number,(reference,item) in enumerate(zip(references,items,strict=True)):
        offset=number*16384;part=data[offset:offset+16384]
        role='document' if number<338 else 'query'
        e.require(reference['key']==item['key'] and reference['role']==role,'recovery source differs')
        e.require(reference['offset']==offset and reference['bytes']==16384 and reference['input_sha256']==item['input_sha256'] and reference['vector_sha256']==hashlib.sha256(part).hexdigest(),'recovery vector binding differs')
        vector=array('f');vector.frombytes(part)
        if sys.byteorder!='little':vector.byteswap()
        norm=math.sqrt(math.fsum(v*v for v in vector))
        e.require(all(math.isfinite(v) for v in vector) and abs(norm-1)<0.0001,'recovery vector invalid')
    return start,prefix,references,data


def save(proof):
    temporary=OUTPUT/'progress.tmp'
    with temporary.open('w',encoding='utf-8') as stream:
        json.dump(proof,stream,indent=2,allow_nan=False);stream.write('\n');stream.flush();os.fsync(stream.fileno())
    temporary.replace(OUTPUT/'progress.json')


def run(request,*,offline_batch=False):
    raw=PLAN.read_bytes();e.require(len(raw)<=2*1024*1024,'calibration plan too large')
    plan=json.loads(raw);validate(plan,request,raw)
    ledger=Ledger(FILE,MAXIMUM,request['identity']);client=GoogleClient(request['credential'],ledger)
    start,prefix,references,seed=seed_prefix(plan,request,ledger)
    proof=dict(success=False,scope='Real development embeddings only; no formal quality/runtime performance claim',
               plan_sha256=request['plan_sha256'],cohort='development',before=ledger.state(),batches=prefix,vectors=references,inherited_batches=start,
               operation_profile='offline-batch32' if offline_batch else 'document8')
    started=time.monotonic()
    try:
        with (OUTPUT/'vectors.f32').open('xb') as stream:
            stream.write(seed);stream.flush();os.fsync(stream.fileno())
            proof['provider']=public_metadata();save(proof)
            for number in range(start,len(plan['batches'])):
                batch=plan['batches'][number]
                e.require(time.monotonic()-started<850,'calibration overall deadline exceeded')
                record=dict(number=number,role=batch['role'],attempt_id=request['attempt_ids'][number],success=False)
                proof['batches'].append(record)
                try:
                    result=client.embed([i['input'] for i in batch['items']],record['attempt_id'],purpose='calibration_batch' if offline_batch else 'document')
                    for item,vector in zip(batch['items'],result['vectors'],strict=True):
                        norm=math.sqrt(math.fsum(v*v for v in vector));e.require(abs(norm-1)<0.0001,'normalized vector invalid')
                        little=array('f',vector)
                        if sys.byteorder!='little':little.byteswap()
                        raw_vector=little.tobytes();e.require(len(raw_vector)==16384,'vector bytes invalid')
                        offset=stream.tell();stream.write(raw_vector)
                        proof['vectors'].append(dict(key=item['key'],role=batch['role'],offset=offset,bytes=16384,
                                                     input_sha256=item['input_sha256'],vector_sha256=hashlib.sha256(raw_vector).hexdigest()))
                    stream.flush();os.fsync(stream.fileno())
                    record.update(success=True,usage=result['usage'],duration_ms=result['duration_ms'])
                finally:
                    record['receipt_shape']=client.receipt_shape;record['trusted_usage']=client.trusted_usage
                    record['timings_ms']=getattr(client,'timings',None)
                    proof['after']=ledger.state();save(proof)
        e.require(len(proof['vectors'])==358 and len(proof['batches'])==90,'calibration incomplete')
        proof['vectors_sha256']=hashlib.sha256((OUTPUT/'vectors.f32').read_bytes()).hexdigest()
        proof['success']=True
    except e.EmbeddingError as error:proof['error']=str(error)
    except Exception:proof['error']='development calibration dependency unavailable'
    finally:
        proof['duration_ms']=round((time.monotonic()-started)*1000,3);proof['after']=ledger.state();save(proof)
    return proof


if __name__=='__main__':
    try:
        raw=sys.stdin.buffer.read(16385)
        if len(raw)>16384:raise ValueError()
        proof=run(json.loads(raw))
        print(json.dumps({'success':proof['success'],'completed_batches':sum(b['success'] for b in proof['batches']),'after':proof['after']}))
        sys.exit(0 if proof['success'] else 1)
    except Exception:
        print(json.dumps({'success':False,'error':'calibration refused; inspect durable budget and owned progress'}));sys.exit(1)
