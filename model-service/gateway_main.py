"""Fixed private service entry point. Never initializes a budget or retries a model."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import signal
import socket
import sys
import threading
import time

sys.path.insert(0,str(Path(__file__).resolve().parent))

from gateway_core import Gateway, PROFILE, INSTRUCTION
from gateway_http import Server
from runtime_wallet import RuntimeLedger
from transport_pool import TransportPool, PooledGoogleClient

KEYS = frozenset(('MODEL_GATEWAY_TOKEN','MODEL_SERVICE_EMBEDDING_BASE_URL',
                 'MODEL_SERVICE_EMBEDDING_API_KEY','MODEL_SERVICE_EMBEDDING_MODEL',
                 'MODEL_SERVICE_BUDGET_CURRENCY','MODEL_SERVICE_BUDGET_TOTAL_LIMIT',
                 'MODEL_BUDGET_EXPECTED_IDENTITY'))


def config(environment):
    # Reject foreign model inputs, including chat keys, without reading values.
    if any(k.startswith(('MODEL_SERVICE_','MODEL_GATEWAY_','MODEL_BUDGET_')) and k not in KEYS for k in environment):
        raise ValueError('gateway configuration unavailable')
    values = {k:environment.get(k) for k in KEYS}
    if any(type(v) is not str for v in values.values()):raise ValueError('gateway configuration unavailable')
    if (values['MODEL_SERVICE_EMBEDDING_BASE_URL']!='https://openrouter.ai/api/v1'
            or values['MODEL_SERVICE_EMBEDDING_MODEL']!='qwen/qwen3-embedding-8b'
            or values['MODEL_SERVICE_BUDGET_CURRENCY']!='CNY'
            or not re.fullmatch(r'20(?:\.0+)?',values['MODEL_SERVICE_BUDGET_TOTAL_LIMIT'])
            or not re.fullmatch('[0-9a-f]{64}',values['MODEL_GATEWAY_TOKEN'])
            or not re.fullmatch('[0-9a-f]{32}',values['MODEL_BUDGET_EXPECTED_IDENTITY'])
            or not re.fullmatch(r'[\x21-\x7e]{16,4096}',values['MODEL_SERVICE_EMBEDDING_API_KEY'])):
        raise ValueError('gateway configuration unavailable')
    return values


def profile(path):
    raw=Path(path).read_bytes()
    if hashlib.sha256(raw).hexdigest()!='fd58c5b52d5fea2c5a6ad6440ad9d36f587fe298bd1d0d84fbf88ca13fb236a2':
        raise ValueError('gateway profile unavailable')
    value=json.loads(raw)
    if value['profile_sha256']!=PROFILE or value['identity']['query_instruction']!=INSTRUCTION:
        raise ValueError('gateway profile unavailable')


def probe(environment):
    token=environment.get('MODEL_GATEWAY_TOKEN','')
    if not re.fullmatch('[0-9a-f]{64}',token):return 1
    started=time.monotonic();sock=None;timer=None;response=None
    try:
        sock=socket.create_connection(('127.0.0.1',8093),timeout=0.45)
        def abort():
            try:sock.shutdown(socket.SHUT_RDWR)
            except OSError:pass
        remaining=0.45-(time.monotonic()-started)
        if remaining<=0:return 1
        timer=threading.Timer(remaining,abort);timer.daemon=True;timer.start()
        sock.sendall(('GET /internal/health HTTP/1.1\r\nHost: model-gateway:8093\r\nAuthorization: Bearer '+token+'\r\nConnection: close\r\n\r\n').encode('ascii'))
        response=http.client.HTTPResponse(sock);response.begin();raw=response.read(513)
        def unique(pairs):
            result={}
            for k,v in pairs:
                if k in result:raise ValueError()
                result[k]=v
            return result
        return 0 if time.monotonic()-started<0.5 and len(raw)<=512 and response.status==200 and json.loads(raw,object_pairs_hook=unique)=={'status':'ready','profile_id':PROFILE} else 1
    except Exception:return 1
    finally:
        if timer is not None:timer.cancel();timer.join(0.05)
        if response is not None:response.close()
        if sock is not None:sock.close()


def main():
    if sys.argv[1:]==['--probe']:return probe(os.environ)
    if sys.argv[1:]:return 1
    try:
        v=config(os.environ);profile('/app/profile-v1.json')
        ledger=RuntimeLedger('/run/model-budget/binding.json','/ledger/shared.sqlite',v['MODEL_BUDGET_EXPECTED_IDENTITY'])
        pool=TransportPool()
        gateway=Gateway(v['MODEL_SERVICE_EMBEDDING_API_KEY'],ledger,
                        factory=lambda credential, wallet: PooledGoogleClient(credential,wallet,pool))
        server=Server(('0.0.0.0',8093),gateway,v['MODEL_GATEWAY_TOKEN'])
    except Exception:
        print('{"event":"startup_refused","service":"model-gateway"}',file=sys.stderr)
        if 'pool' in locals():pool.stop()
        return 1
    stopping=threading.Event();threads=[]
    def stop(*_):
        if stopping.is_set():return
        stopping.set();gateway.stop();pool.stop()
        t=threading.Thread(target=server.shutdown,daemon=False);threads.append(t);t.start()
    signal.signal(signal.SIGTERM,stop);signal.signal(signal.SIGINT,stop)
    print('{"event":"listening","service":"model-gateway"}',flush=True)
    try:server.serve_forever(poll_interval=0.1)
    finally:
        gateway.stop();pool.stop();server.server_close()
        for t in threads:t.join()
    return 0


if __name__=='__main__':sys.exit(main())
