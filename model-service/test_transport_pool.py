"""Synthetic sockets/temporary ledger; never reads project keys or uses a network."""
from contextlib import closing
import io
import json
from pathlib import Path
import secrets
import sqlite3
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
import uuid

import embeddings as e
from budget import initialize, Ledger, MAXIMUM
from transport_pool import TransportPool, PooledGoogleClient


class Peer:
    def __init__(self):
        self.closed, self.timeout = False, 2

    def fileno(self): return -1 if self.closed else 7
    def pending(self): return 0
    def gettimeout(self): return self.timeout
    def settimeout(self, value): self.timeout = value
    def recv(self, size): return b''


class Response:
    def __init__(self, ordinal, close=False, bad=False):
        values = [int(i == (ordinal-1) % 2) for i in range(4096)]
        self.body = io.BytesIO(json.dumps(dict(model=e.MODEL, object='list',
            usage=dict(prompt_tokens=10,total_tokens=10,cost=.0000001,is_byok=False),
            data=[dict(index=0,object='embedding',embedding=values if not bad else [])])).encode())
        self.length = len(self.body.getvalue())
        self.will_close, self.status = close, 200

    def getheader(self, name, default=None):
        return 'application/json' if name.lower() == 'content-type' else default

    def isclosed(self): return self.length == 0
    def read1(self, size):
        raw = self.body.read(size);self.length -= len(raw);return raw
    def close(self): self.body.close()


class Connection:
    def __init__(self, address, deadline):
        self.address, self.deadline = address, deadline
        self.sock = self.peer = Peer()
        self.requests = self.aborts = 0
        self.will_close = self.bad = False

    def connect(self): pass
    def request(self, *args, **kwargs): self.requests += 1
    def getresponse(self): return Response(self.requests,self.will_close,self.bad)
    def abort(self): self.aborts += 1;self.peer.closed = True
    def close(self): self.sock = None


class PoolTests(unittest.TestCase):
    def setUp(self):
        self.select = patch('transport_pool.select.select',return_value=([],[],[]));self.select.start()
        self.connections=[]
        def factory(address, deadline):
            connection=Connection(address,deadline);self.connections.append(connection);return connection
        self.pool=TransportPool(lambda deadline:['8.8.8.8'],factory,start=False)

    def tearDown(self):
        self.pool.stop();self.select.stop()

    def acquire(self, addresses=None, seconds=1, purpose='query'):
        return self.pool.acquire(addresses or ['8.8.8.8'],time.monotonic()+seconds,purpose)

    def client(self, ledger):
        return PooledGoogleClient(secrets.token_hex(16),ledger,self.pool)

    def test_prepare_is_tls_only_and_query_borrows_without_another_handshake(self):
        self.assertTrue(self.pool.prepare_one());connection=self.connections[0]
        self.assertEqual(connection.requests,0);self.assertEqual(connection.auto_open,0)
        lease=self.acquire();lease.connect();self.assertIs(lease.peer,connection.peer)
        self.assertEqual(connection.requests,0);lease.finish(True)
        next_lease=self.acquire();self.assertIs(next_lease.peer,connection.peer);next_lease.close()

    def test_connections_are_exclusive_and_total_capacity_is_bounded(self):
        self.pool.prepare_one();self.pool.prepare_one();first=self.acquire();second=self.acquire()
        self.assertIsNot(first.peer,second.peer)
        self.assertTrue(self.pool.prepare_one());third=self.acquire()
        self.assertFalse(self.pool.prepare_one());self.assertEqual(len(self.connections),3)
        with self.assertRaises(e.EmbeddingError):self.acquire()
        for lease in [first,second,third]:lease.close()

    def test_each_rpc_still_dispatches_and_settles_its_own_model_request(self):
        with tempfile.TemporaryDirectory() as directory:
            filename=Path(directory)/'shared.sqlite';initialize(filename,MAXIMUM)
            with closing(sqlite3.connect(filename)) as db:identity=db.execute('SELECT identity FROM budget').fetchone()[0]
            ledger=Ledger(filename,MAXIMUM,identity);self.pool.prepare_one()
            with patch('google_embeddings.resolve',return_value=['8.8.8.8']):
                first=self.client(ledger).embed(['title\nsource'],uuid.uuid4().hex,purpose='document')
                second=self.client(ledger).embed(['question'],uuid.uuid4().hex,purpose='query')
            self.assertEqual(self.connections[0].requests,2)
            self.assertNotEqual(first['vectors'][0],second['vectors'][0])
            self.assertEqual(ledger.state()['charged'],2);self.assertEqual(ledger.state()['held'],0)

    def test_bad_vectors_or_server_close_cannot_be_reused_after_settlement(self):
        for bad,server_close in [(True,False),(False,True)]:
            with tempfile.TemporaryDirectory() as directory:
                filename=Path(directory)/'shared.sqlite';initialize(filename,MAXIMUM)
                with closing(sqlite3.connect(filename)) as db:identity=db.execute('SELECT identity FROM budget').fetchone()[0]
                ledger=Ledger(filename,MAXIMUM,identity);self.pool.prepare_one();connection=self.connections[-1]
                connection.bad,connection.will_close=bad,server_close
                with patch('google_embeddings.resolve',return_value=['8.8.8.8']):
                    if bad:
                        with self.assertRaises(e.EmbeddingError):self.client(ledger).embed(['source'],uuid.uuid4().hex,purpose='document')
                    else:self.client(ledger).embed(['source'],uuid.uuid4().hex,purpose='document')
                self.assertTrue(connection.peer.closed);self.assertEqual(ledger.state()['charged'],1)
                with self.assertRaises(e.EmbeddingError):self.acquire()

    def test_cancellation_and_late_abort_cannot_cross_request_ownership(self):
        self.pool.prepare_one();first=self.acquire();first.finish(True);second=self.acquire()
        first.abort();self.assertFalse(second.peer.closed)
        second.abort();second.finish(True);self.assertTrue(second.peer.closed)
        with self.assertRaises(e.EmbeddingError):self.acquire()

    def test_old_addresses_expired_lifetimes_and_private_addresses_are_refused(self):
        self.pool.prepare_one()
        with self.assertRaises(e.EmbeddingError):self.acquire(['1.1.1.1'])
        self.assertTrue(self.connections[0].peer.closed)
        self.pool.prepare_one();connection=self.connections[-1]
        self.pool._all[connection]=(time.monotonic()-301,time.monotonic())
        with self.assertRaises(e.EmbeddingError):self.acquire()
        self.assertTrue(connection.peer.closed)
        with self.assertRaises(e.EmbeddingError):self.acquire(['8.8.8.8','127.0.0.1'])
        with self.assertRaises(TimeoutError):self.acquire(seconds=-1)

    def test_readable_eof_or_unexpected_bytes_are_discarded(self):
        self.pool.prepare_one()
        with patch('transport_pool.select.select',return_value=([self.connections[-1].peer],[],[])):
            with self.assertRaises(e.EmbeddingError):self.acquire()
        self.assertTrue(self.connections[-1].peer.closed)

    def test_query_never_queues_and_document_wait_stays_within_deadline(self):
        started=time.monotonic()
        with self.assertRaises(e.EmbeddingError):self.acquire(seconds=.5)
        self.assertLess(time.monotonic()-started,.1)
        started=time.monotonic()
        with self.assertRaises((e.EmbeddingError,TimeoutError)):self.acquire(seconds=.03,purpose='document')
        self.assertLess(time.monotonic()-started,.2)

    def test_stop_interrupts_preparation_and_refuses_new_leases(self):
        self.pool.stop();started=threading.Event();release=threading.Event();connections=[]
        class Blocking(Connection):
            def connect(self):started.set();release.wait(1)
            def abort(self):super().abort();release.set()
        def factory(address,deadline):
            c=Blocking(address,deadline);connections.append(c);return c
        self.pool=TransportPool(lambda deadline:['8.8.8.8'],factory)
        self.assertTrue(started.wait(1));before=time.monotonic();self.pool.stop()
        self.assertLess(time.monotonic()-before,.5);self.assertTrue(connections[0].peer.closed)
        self.assertFalse(self.pool.prepare_one())
        with self.assertRaises(e.EmbeddingError):self.acquire()


if __name__ == '__main__':unittest.main()
