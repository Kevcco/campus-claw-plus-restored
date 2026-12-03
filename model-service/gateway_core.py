"""Private semantic gateway application; HTTP/config assembly lives separately."""
from array import array
import base64
from decimal import Decimal
import hashlib
import json
import math
import re
import sys
import threading
import time
import unicodedata

from budget import BudgetError
import embeddings as e
from google_embeddings import GoogleClient
from runtime_wallet import RuntimeLedger

PROFILE = 'c9f0e7a6e1f13670d7e123b49401ab39d167c12eda75b91c986b7e16e494066c'
INSTRUCTION = 'Instruct: Given a course question, retrieve passages from the course materials that directly support its answer.\nQuery:'
WHITE = ''.join(chr(c) for c in [9,10,11,12,13,32,133,160,5760,*range(8192,8203),8232,8233,8239,8287,12288])


class Failure(Exception):
    def __init__(self, status, reason, identifier=None, state='absent'):
        super().__init__(reason)
        self.status = status
        self.body = {'attempt_id': identifier, 'reason': reason, 'attempt_state': state}


def safe_timings(client, elapsed):
    source = getattr(client, 'timings', None)
    result = {'elapsed_ms': round(max(0, elapsed)*1000, 3)}
    if type(source) is not dict: return result
    if source.get('stage') in ('input','dns','connect_tls','send','headers','body','decode_and_settle','complete'):
        result['stage'] = source['stage']
    for key in ('operation_budget_seconds','dns_ms','connect_tls_ms','send_ms','headers_ms','body_ms','response_bytes'):
        value = source.get(key)
        if type(value) in (int, float) and 0 <= value <= 1000000000 and math.isfinite(value):
            result[key] = value
    return result


def request(raw):
    try:
        if type(raw) is not bytes or len(raw) > 1048576: raise ValueError()
        def unique(pairs):
            d = {}
            for k,v in pairs:
                if k in d: raise ValueError()
                d[k] = v
            return d
        d = json.loads(raw.decode('utf8'), object_pairs_hook=unique)
        if (type(d) is not dict or set(d) != {'attempt_id','profile_id','purpose','inputs'}
                or type(d['attempt_id']) is not str or not re.fullmatch('[0-9a-f]{32}',d['attempt_id'])
                or d['profile_id'] != PROFILE or d['purpose'] not in ('query','document')
                or type(d['inputs']) is not list or not 1 <= len(d['inputs']) <= 16): raise ValueError()
        total = 0
        for v in d['inputs']:
            if (type(v) is not str or not v.strip(WHITE)
                    or any(unicodedata.category(c) == 'Cc' and c not in '\n\t' for c in v)): raise ValueError()
            n = len(v.encode('utf8')); total += n
            if n > (17185 if d['purpose']=='document' else 12288): raise ValueError()
        if total > 131072: raise ValueError()
        if d['purpose'] == 'query':
            if len(d['inputs']) != 1 or not d['inputs'][0].startswith(INSTRUCTION): raise ValueError()
            q = d['inputs'][0][len(INSTRUCTION):]
            if not 1 <= len(q) <= 2000 or q != q.strip(WHITE) or any(unicodedata.category(c)=='Cc' for c in q): raise ValueError()
        return d
    except (ValueError, TypeError, UnicodeError, RecursionError):
        raise Failure(400,'invalid_request') from None


class Gateway:
    def __init__(self, credential, ledger, factory=GoogleClient):
        if not isinstance(ledger, RuntimeLedger): raise BudgetError('bound runtime ledger required')
        self.ledger, self._credential, self._factory = ledger, credential, factory
        self._lock = threading.Lock()
        self._active = {}
        self._stopped = False

    def _attempt(self, identifier, deadline):
        with self.ledger.transaction(deadline) as (db, meta):
            row = db.execute('SELECT state,actual FROM attempts WHERE id=?',(identifier,)).fetchone()
            return row, meta

    def health(self):
        try:
            state = self.ledger.state(deadline=time.monotonic()+0.45)
        except BudgetError: raise Failure(503,'budget_unavailable') from None
        if state['breached']: raise Failure(503,'billing_limit_breached')
        if not state['available']: raise Failure(503,'budget_exhausted')
        return {'status':'ready','profile_id':PROFILE}

    def stop(self):
        with self._lock:
            self._stopped = True
            clients = list(self._active.values())
        for _,client in clients:
            if client is not None: client.cancel()

    def embed(self, raw, *, started=None, timing_observer=None):
        d = request(raw)
        identifier, purpose = d['attempt_id'], d['purpose']
        seconds = 10 if purpose=='query' else 20
        now = time.monotonic(); deadline = min(now+seconds,(now if started is None else started)+seconds)
        if deadline <= now: raise Failure(504,'model_timeout',identifier)
        with self._lock:
            if self._stopped: raise Failure(503,'model_unavailable',identifier)
            duplicate = identifier in self._active
            if not duplicate:
                limit = 2 if purpose=='query' else 1
                if sum(p==purpose for p,_ in self._active.values()) >= limit: raise Failure(429,'busy',identifier)
                self._active[identifier] = (purpose,None)
        if duplicate:
            try:row,_ = self._attempt(identifier,deadline)
            except BudgetError:raise Failure(503,'budget_unavailable',identifier) from None
            raise Failure(409,'attempt_exists',identifier,row[0] if row else 'absent')
        client = None
        try:
            row,meta = self._attempt(identifier,deadline)
            if row: raise Failure(409,'attempt_exists',identifier,row[0])
            if meta[5]: raise Failure(503,'billing_limit_breached',identifier)
            if meta[3]+meta[4]+len(d['inputs'])*4096 > meta[2]: raise Failure(503,'budget_exhausted',identifier)
            client = self._factory(self._credential,self.ledger)
            with self._lock:
                if self._stopped: raise Failure(503,'model_unavailable',identifier)
                self._active[identifier] = (purpose,client)
            result = client.embed(d['inputs'],identifier,purpose=purpose,deadline=deadline)
            vectors = []
            if len(result['vectors']) != len(d['inputs']): raise ValueError()
            for i,vector in enumerate(result['vectors']):
                little = array('f',vector)
                if len(little)!=4096 or not all(math.isfinite(v) for v in little) or abs(math.fsum(v*v for v in little)-1)>1e-5: raise ValueError()
                if sys.byteorder != 'little': little.byteswap()
                b = little.tobytes()
                vectors.append({'index':i,'sha256':hashlib.sha256(b).hexdigest(),'f32le_base64':base64.b64encode(b).decode('ascii')})
            u = result['usage']
            if set(u) != {'prompt_tokens','total_tokens','provider_cost_usd','budget_units'}: raise ValueError()
            tokens = u['prompt_tokens']; cost = Decimal(u['provider_cost_usd'])
            if (type(tokens) is not int or type(u['total_tokens']) is not int or type(u['provider_cost_usd']) is not str
                    or len(u['provider_cost_usd'])>64 or not re.fullmatch(r'(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?',u['provider_cost_usd'])
                    or not 0<tokens<=40960*len(d['inputs']) or u['total_tokens']!=tokens
                    or not cost.is_finite() or cost<0 or cost>e.PRICE_USD_PER_TOKEN*tokens
                    or type(u['budget_units']) is not int or e.units(cost)!=u['budget_units']): raise ValueError()
            row,_ = self._attempt(identifier,deadline)
            if row != ('settled',u['budget_units']): raise ValueError()
            e.remaining(deadline)
            return {'attempt_id':identifier,'profile_id':PROFILE,'dimensions':4096,'vectors':vectors,'usage':u}
        except Failure: raise
        except BudgetError: raise Failure(503,'budget_unavailable',identifier) from None
        except Exception:
            state = 'absent'
            try:
                row,meta = self._attempt(identifier,time.monotonic()+0.1)
                state = row[0] if row else 'absent'
            except BudgetError: raise Failure(503,'budget_unavailable',identifier) from None
            if time.monotonic() >= deadline: raise Failure(504,'model_timeout',identifier,state) from None
            reason = 'billing_limit_breached' if state=='overrun' or meta[5] else 'billing_unconfirmed' if state in ('sent','unknown') else 'model_unavailable'
            raise Failure(503,reason,identifier,state) from None
        finally:
            if timing_observer is not None:
                try: timing_observer(safe_timings(client, time.monotonic()-now))
                except Exception: pass  # Observation cannot change billing or RPC outcomes.
            with self._lock: self._active.pop(identifier,None)
