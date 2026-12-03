"""Explicit DI embedding client component, not a server or default activation.

No environment/config-file reads, retry, alternate provider or synthetic vector.
Only a caller with a pinned, pre-provisioned shared ledger can dispatch. Unit
tests replace private transport helpers; no runtime mock/config switch exists.
"""
from array import array
from decimal import Decimal
import http.client
import ipaddress
import json
import math
import os
import socket
import ssl
import subprocess
import sys
import threading
import time

from budget import Ledger, MAXIMUM, BudgetError, Overrun

HOST = 'openrouter.ai'
PATH = '/api/v1/embeddings'
MODEL = 'qwen/qwen3-embedding-8b'
DIMENSIONS = 4096
CONTEXT = 40960
MAX_RESPONSE = 2 << 20
PRICE_USD_PER_TOKEN = Decimal('0.00000001')
MICRO_CNY_PER_USD = 10_000_000  # Frozen conservative budget valuation, not FX.
INPUT_CNY_PER_MILLION = Decimal('10')


class EmbeddingError(Exception):
    """Stable labels only: no payload, credential or upstream exception text."""


def require(condition, label):
    if not condition:
        raise EmbeddingError(label)


def units(usd):
    require(type(usd) in (int, Decimal), 'billing invalid')
    require(not isinstance(usd, Decimal) or usd.is_finite(), 'billing invalid')
    require(usd >= 0, 'billing invalid')
    require(usd <= Decimal(2**53-1)/MICRO_CNY_PER_USD, 'billing invalid')
    usd = Decimal(usd)
    require(len(usd.as_tuple().digits) <= 32, 'billing precision invalid')
    if not usd:
        return 0
    if usd < Decimal('0.0000001'):
        return 1
    numerator, denominator = usd.as_integer_ratio()
    return (numerator * MICRO_CNY_PER_USD + denominator - 1) // denominator


def input_bound(inputs, *, purpose=None):
    require(purpose in (None, 'query', 'document', 'calibration_batch'), 'purpose invalid')
    maximum = 17185 if purpose == 'document' else 12288
    require(isinstance(inputs, list) and 1 <= len(inputs) <= 16, 'input invalid')
    size = 0
    for value in inputs:
        require(isinstance(value, str) and value.strip() and not any(ord(c) < 32 and c not in '\n\t' for c in value), 'input invalid')
        try:
            length = len(value.encode('utf8'))
        except UnicodeError:
            raise EmbeddingError('input invalid') from None
        require(length <= maximum, 'input too large')
        size += length
    require(size <= 131072, 'batch too large')
    return units(Decimal(len(inputs) * CONTEXT) * PRICE_USD_PER_TOKEN)


def remaining(deadline):
    value = deadline - time.monotonic()
    if value <= 0:
        raise TimeoutError()
    return value


def public_addresses(values):
    require(isinstance(values, list) and 1 <= len(values) <= 16, 'DNS invalid')
    require(all(type(value) is str and '%' not in value for value in values), 'DNS invalid')
    try:
        addresses = [ipaddress.ip_address(value) for value in values]
    except ValueError:
        raise EmbeddingError('DNS invalid') from None
    require(all(a.is_global and not a.is_multicast and not a.is_reserved
                and (a.version == 4 or (not a.is_site_local and a.ipv4_mapped is None
                                        and a.sixtofour is None and a.teredo is None))
                for a in addresses), 'DNS refused')
    return sorted({str(a) for a in addresses}, key=lambda a: (':' in a, a))


def resolve(deadline):
    # A timed/reaped child avoids an unbounded getaddrinfo thread. Only the
    # fixed public hostname is passed, never an input, key or process env.
    code = "import socket,json;print(json.dumps(sorted({r[4][0] for r in socket.getaddrinfo('openrouter.ai',443,type=socket.SOCK_STREAM)})))"
    child = None
    try:
        remaining(deadline)
        child = subprocess.Popen([sys.executable, '-I', '-c', code], stdout=subprocess.PIPE,
                                 stderr=subprocess.DEVNULL, env={'PATH': os.defpath})
        stdout, _ = child.communicate(timeout=min(0.5, remaining(deadline)))
        require(child.returncode == 0 and len(stdout) <= 4096, 'DNS unavailable')
        return public_addresses(json.loads(stdout))
    except subprocess.TimeoutExpired:
        child.kill(); child.communicate(timeout=1)
        raise EmbeddingError('DNS timeout') from None
    except EmbeddingError:
        raise
    except (OSError, ValueError, TimeoutError):
        raise EmbeddingError('DNS unavailable') from None
    finally:
        if child is not None and child.poll() is None:
            child.kill(); child.communicate(timeout=1)


class Connection(http.client.HTTPSConnection):
    connect_seconds = 0.5
    def __init__(self, address, deadline):
        context = ssl.create_default_context()
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        super().__init__(HOST, 443, timeout=min(self.connect_seconds, remaining(deadline)), context=context)
        self.address, self.deadline, self.peer = address, deadline, None

    def connect(self):
        connect_deadline = min(self.deadline, time.monotonic()+self.connect_seconds)
        raw = socket.create_connection((self.address, 443), timeout=remaining(connect_deadline))
        self.sock = self.peer = raw
        try:
            raw.settimeout(remaining(connect_deadline))
            self.sock = self.peer = self._context.wrap_socket(raw, server_hostname=HOST)
            remaining(connect_deadline)
        except BaseException:
            self.abort()
            raise

    def abort(self):
        peer = self.peer
        if peer is not None:
            try:
                peer.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            peer.close()


def receipt(data, count):
    require(isinstance(data, dict), 'response invalid')
    usage = data.get('usage')
    require(isinstance(usage, dict), 'receipt unavailable')
    prompt, total, cost = usage.get('prompt_tokens'), usage.get('total_tokens'), usage.get('cost')
    require(type(prompt) is int and type(total) is int and 0 < prompt == total <= count * CONTEXT, 'usage invalid')
    require(usage.get('is_byok') is False, 'receipt unconfirmed')
    actual = units(cost)
    forced = Decimal(cost) > min(PRICE_USD_PER_TOKEN * prompt,
                                 INPUT_CNY_PER_MILLION * prompt / MICRO_CNY_PER_USD)
    return dict(prompt_tokens=prompt, total_tokens=total, budget_units=actual,
                provider_cost_usd=str(cost), force_block=forced)


def vectors(data, count):
    require(isinstance(data, dict) and data.get('model') in (MODEL, 'Qwen/Qwen3-Embedding-8B') and data.get('object') == 'list', 'model response invalid')
    items = data.get('data')
    require(isinstance(items, list) and len(items) == count, 'embedding count invalid')
    result = [None] * count
    for item in items:
        require(isinstance(item, dict) and item.get('object') == 'embedding', 'embedding invalid')
        index = item.get('index')
        require(type(index) is int and 0 <= index < count and result[index] is None, 'embedding index invalid')
        values = item.get('embedding')
        require(isinstance(values, list) and len(values) == DIMENSIONS, 'embedding dimension invalid')
        require(all(type(v) in (int, Decimal) and (not isinstance(v, Decimal) or v.is_finite()) for v in values), 'embedding coordinate invalid')
        try:
            values = array('f', (float(v) for v in values))
            norm = math.sqrt(math.fsum(v * v for v in values))
            require(math.isfinite(norm) and norm > 1e-12, 'embedding norm invalid')
            normalized = array('f', (v / norm for v in values))
        except (OverflowError, ValueError):
            raise EmbeddingError('embedding coordinate invalid') from None
        require(all(math.isfinite(v) for v in normalized), 'embedding coordinate invalid')
        result[index] = normalized
    return result


class Client:
    def __init__(self, api_key, ledger):
        require(isinstance(api_key, str) and 16 <= len(api_key) <= 4096
                and all(33 <= ord(c) <= 126 for c in api_key), 'credential invalid')
        require(isinstance(ledger, Ledger) and ledger.expected_identity is not None and ledger.limit == MAXIMUM, 'bound shared ledger required')
        self._credential, self.ledger = api_key, ledger
        self._cancelled = threading.Event()
        self._connection_lock = threading.Lock()
        self._active_connection = None
        self.receipt_shape = None
        self.trusted_usage = None

    def resolve(self, deadline):
        return resolve(deadline)

    def connection(self, address, deadline, purpose):
        return Connection(address, deadline)

    def release_connection(self, connection, response, reusable):
        if response is not None:
            response.close()
        connection.abort()
        connection.close()

    def cancel(self):
        self._cancelled.set()
        with self._connection_lock:
            connection = self._active_connection
        if connection is not None:
            connection.abort()

    def embed(self, inputs, identifier, *, purpose, deadline=None):
        self.receipt_shape = self.trusted_usage = None
        self.timings = {'stage': 'input'}
        require(purpose in ('query', 'document', 'calibration_batch'), 'purpose invalid')
        upper = input_bound(inputs, purpose=purpose)
        require(purpose != 'calibration_batch' or len(inputs) <= 4, 'calibration batch too large')
        seconds = {'query': 10, 'document': 20, 'calibration_batch': 8 * len(inputs)}[purpose]
        self.timings['operation_budget_seconds'] = seconds
        started = time.monotonic()
        if deadline is not None:
            require(type(deadline) in (int, float) and math.isfinite(deadline), 'deadline invalid')
        deadline = min(started+seconds, deadline) if deadline is not None else started+seconds
        remaining(deadline)
        require(not self._cancelled.is_set(), 'embedding interrupted')
        self.timings['stage'] = 'dns'
        addresses = self.resolve(deadline)
        require(not self._cancelled.is_set(), 'embedding interrupted')
        self.timings['dns_ms'] = round((time.monotonic()-started)*1000,3)
        payload = dict(model=MODEL, encoding_format='float', input=inputs,
                       provider=dict(only=['nebius/bf16'], order=['nebius/bf16'], allow_fallbacks=False,
                                     data_collection='deny', max_price=dict(prompt='0.01', completion='0', request='0')))
        raw = json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode('utf8')
        connection, timer, response = None, None, None
        reserved = sent = settled = reusable = False
        try:
            self.ledger.reserve(identifier, 'embedding', upper, deadline=deadline); reserved = True
            connect_started=time.monotonic();self.timings['stage']='connect_tls'
            connection = self.connection(addresses[0], deadline, purpose)
            with self._connection_lock:
                self._active_connection = connection
                require(not self._cancelled.is_set(), 'embedding interrupted')
            timer = threading.Timer(remaining(deadline), connection.abort); timer.daemon = True; timer.start()
            connection.connect()  # No HTTP body or model key before verified TLS.
            self.timings['connect_tls_ms']=round((time.monotonic()-connect_started)*1000,3)
            send_started=time.monotonic();self.timings['stage']='send'
            require(not self._cancelled.is_set(), 'embedding interrupted')
            self.ledger.begin_send(identifier, deadline=deadline); sent = True
            require(not self._cancelled.is_set(), 'embedding interrupted')
            connection.peer.settimeout(remaining(deadline))
            connection.request('POST', PATH, body=raw, headers={'Authorization':'Bearer '+self._credential, 'Content-Type':'application/json'})
            self.timings['send_ms']=round((time.monotonic()-send_started)*1000,3)
            headers_started=time.monotonic();self.timings['stage']='headers'
            response = connection.getresponse()
            self.timings['headers_ms']=round((time.monotonic()-headers_started)*1000,3)
            require(response.status == 200, 'provider unavailable')  # Includes redirects; no retry.
            require(response.getheader('Content-Type', '').split(';')[0].strip().lower() == 'application/json', 'response type invalid')
            body, size = [], 0
            body_started=time.monotonic();self.timings['stage']='body'
            while True:
                if response.isclosed():
                    break
                connection.peer.settimeout(remaining(deadline))
                part = response.read1(min(65536, MAX_RESPONSE + 1 - size))
                if not part:
                    break
                size += len(part); require(size <= MAX_RESPONSE, 'response too large'); body.append(part)
                self.timings['response_bytes']=size
            require(response.length in (None, 0), 'response incomplete')
            self.timings['body_ms']=round((time.monotonic()-body_started)*1000,3)
            self.timings['stage']='decode_and_settle'
            def reject_constant(_):
                raise EmbeddingError('response invalid')
            def unique_object(pairs):
                result = {}
                for key, value in pairs:
                    require(key not in result, 'response ambiguous')
                    result[key] = value
                return result
            data = json.loads(b''.join(body), parse_float=Decimal, parse_constant=reject_constant,
                              object_pairs_hook=unique_object)
            usage = data.get('usage') if isinstance(data, dict) else None
            self.receipt_shape = {'model_matches': isinstance(data, dict) and data.get('model') == MODEL,
                                  'native_model': data.get('model') if isinstance(data, dict) and data.get('model') in (MODEL, 'Qwen/Qwen3-Embedding-8B', 'Qwen3-Embedding-8B', 'qwen3-embedding-8b') else 'unrecognized',
                                  'usage_fields': {key: type(usage[key]).__name__ if isinstance(usage, dict) and key in usage else 'missing'
                                                   for key in ('prompt_tokens', 'total_tokens', 'cost', 'is_byok', 'cost_details')}}
            billed = receipt(data, len(inputs))
            self.trusted_usage = {k:v for k,v in billed.items() if k!='force_block'}
            try:
                self.ledger.settle(identifier, billed['budget_units'], force_block=billed['force_block'], deadline=deadline)
                settled = True
            except Overrun:
                settled = True
                raise EmbeddingError('billing limit breached') from None
            result = vectors(data, len(inputs))
            remaining(deadline)
            self.timings['stage']='complete'
            reusable = True
            return dict(vectors=result, usage={k:v for k,v in billed.items() if k!='force_block'},
                        duration_ms=round((time.monotonic()-started)*1000,3), reserved_units=upper)
        except BaseException as error:
            if reserved and not settled:
                try:
                    cleanup_deadline = min(deadline, time.monotonic())+0.1
                    if sent:
                        self.ledger.unknown(identifier, deadline=cleanup_deadline)
                    else:
                        self.ledger.cancel_before_send(identifier, deadline=cleanup_deadline)
                except BudgetError:
                    pass  # Never turn a storage/settlement failure into release or success.
            if isinstance(error, EmbeddingError):
                raise
            raise EmbeddingError('embedding dependency unavailable') from None
        finally:
            with self._connection_lock:
                self._active_connection = None
            if timer is not None:
                timer.cancel(); timer.join(0.2)
            if connection is not None:
                self.release_connection(connection, response, reusable)
