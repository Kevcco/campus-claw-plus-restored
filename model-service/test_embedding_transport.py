"""Actual local TLS/socket/process failures; synthetic inputs/fees, no model API.

The runner supplies freshly generated certificates in an owned directory.
Only test-local DNS/dial/CA helpers are replaced; production Connection,
TLS hostname checks, HTTP parsing, timers and SQLite execute unchanged.
"""
from contextlib import closing, contextmanager
import json
import os
from pathlib import Path
import socket
import sqlite3
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
import uuid

from budget import Ledger, initialize, MAXIMUM
import embeddings as e


class TransportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.certs = Path(sys.argv[1]).resolve()
        if not all((cls.certs/name).is_file() for name in ('ca.pem','server.pem','server.key','wrong.pem','wrong.key')):
            raise AssertionError('runner must generate fresh owned certificates')

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name)/'simulated-budget.sqlite'
        initialize(self.path, MAXIMUM)
        with closing(sqlite3.connect(self.path)) as db:
            identity = db.execute('SELECT identity FROM budget').fetchone()[0]
        self.ledger = Ledger(self.path, MAXIMUM, identity)
        self.client = e.Client('synthetic-transport-key', self.ledger)
        self.identifier = uuid.uuid4().hex
        self.events, self.requests, self.sni = [], [], []

    def tearDown(self):
        self.temp.cleanup()

    def state(self):
        with closing(sqlite3.connect(self.path)) as db:
            return db.execute('SELECT state,actual FROM attempts WHERE id=?',(self.identifier,)).fetchone()

    def body(self):
        return json.dumps(dict(object='list', model=e.MODEL,
                              usage=dict(prompt_tokens=10,total_tokens=10,cost=0.0000001,is_byok=False),
                              data=[dict(object='embedding',index=0,embedding=[1]+[0]*4095)])).encode()

    @contextmanager
    def server(self, send, *, wrong_host=False, trust=True):
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        name = 'wrong' if wrong_host else 'server'
        context.load_cert_chain(str(self.certs/(name+'.pem')),str(self.certs/(name+'.key')))
        context.set_servername_callback(lambda peer, name, ctx: self.sni.append(name))
        listener = socket.socket()
        listener.bind(('127.0.0.1',0));listener.listen(1);listener.settimeout(3)
        port = listener.getsockname()[1]
        stop = threading.Event()

        def serve():
            try:
                raw, _ = listener.accept()
                with raw:
                    raw.settimeout(3)
                    with context.wrap_socket(raw,server_side=True) as peer:
                        incoming = b''
                        while b'\r\n\r\n' not in incoming:
                            part = peer.recv(4096)
                            if not part: return
                            incoming += part
                            if len(incoming)>20000: raise AssertionError('fixture request header too large')
                        header, body = incoming.split(b'\r\n\r\n',1)
                        headers = dict(line.split(b': ',1) for line in header.split(b'\r\n')[1:])
                        length = int(headers[b'Content-Length'])
                        while len(body)<length:
                            part = peer.recv(length-len(body))
                            if not part: return
                            body += part
                        self.events.append(self.state())
                        self.requests.append((header.split(b'\r\n')[0],headers,json.loads(body)))
                        send(peer,stop)
            except (ssl.SSLError, OSError):
                pass  # Expected client abort/strict certificate rejection.
            except BaseException as error:
                self.events.append(type(error).__name__)
            finally:
                listener.close()

        thread = threading.Thread(target=serve,daemon=True)
        thread.start()
        original_dial, original_context = socket.create_connection, ssl.create_default_context

        def dial(address, **kwargs):
            self.assertEqual(address,('1.1.1.1',443))
            return original_dial(('127.0.0.1',port),**kwargs)

        def ca_context():
            ctx = original_context(cafile=str(self.certs/'ca.pem')) if trust else original_context()
            self.assertTrue(ctx.check_hostname)
            self.assertEqual(ctx.verify_mode,ssl.CERT_REQUIRED)
            self.assertTrue(ctx.verify_flags & ssl.VERIFY_X509_STRICT)
            return ctx

        try:
            with patch.object(e,'resolve',return_value=['1.1.1.1']), \
                 patch.object(e.socket,'create_connection',side_effect=dial), \
                 patch.object(e.ssl,'create_default_context',side_effect=ca_context):
                yield
        finally:
            stop.set()
            thread.join(3.5)
            self.assertFalse(thread.is_alive(),'fixture peer must be reaped')
            self.assertTrue(all(isinstance(event,tuple) for event in self.events),self.events)

    def invoke(self):
        # Retain the original stricter caller deadline for all existing fault
        # cases, independently of the approved longer default model allowance.
        return self.client.embed(['nonprivate course fixture'],self.identifier,purpose='query',deadline=time.monotonic()+1.5)

    def reply(self, peer, stop):
        body = self.body()
        peer.sendall(b'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: '+str(len(body)).encode()+b'\r\n\r\n'+body)

    def test_real_verified_tls_and_connection_close_charge_once(self):
        with self.server(self.reply):
            result = self.invoke()
        self.assertEqual(self.sni,['openrouter.ai'])
        self.assertEqual(self.events,[('sent',None)])
        method, headers, payload = self.requests[0]
        self.assertEqual(method,b'POST /api/v1/embeddings HTTP/1.1')
        self.assertEqual(headers[b'Host'],b'openrouter.ai')
        self.assertEqual(headers[b'Authorization'],b'Bearer synthetic-transport-key')
        self.assertEqual(payload['input'],['nonprivate course fixture'])
        self.assertEqual(self.state(),('settled',1))
        self.assertEqual(len(result['vectors'][0]),4096)

    def test_real_wrong_san_and_untrusted_ca_never_send_body(self):
        for options in (dict(wrong_host=True),dict(trust=False)):
            self.identifier = uuid.uuid4().hex
            with self.subTest(options=options),self.server(self.reply,**options):
                with self.assertRaises(e.EmbeddingError):self.invoke()
            self.assertEqual(self.state(),('canceled',None))
        self.assertEqual(self.requests,[])
        self.assertEqual(self.ledger.state()['held'],0)

    def test_real_redirect_is_not_followed_or_released(self):
        def redirect(peer,stop):
            peer.sendall(b'HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1/private\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
        with self.server(redirect):
            with self.assertRaises(e.EmbeddingError):self.invoke()
        self.assertEqual(len(self.requests),1)
        self.assertEqual(self.state(),('unknown',None))
        self.assertEqual(self.ledger.state()['held'],4096)

    def test_real_truncated_declared_body_does_not_settle_a_partial_response(self):
        def truncated(peer,stop):
            body=self.body()
            peer.sendall(b'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: '+str(len(body)+10).encode()+b'\r\n\r\n'+body)
        with self.server(truncated):
            with self.assertRaisesRegex(e.EmbeddingError,'response incomplete'):self.invoke()
        self.assertEqual(self.state(),('unknown',None))

    def test_real_header_drip_cannot_extend_absolute_deadline(self):
        def drip(peer,stop):
            for byte in b'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n':
                peer.sendall(bytes([byte]))
                if stop.wait(0.08):return
        with self.server(drip):
            started = time.monotonic()
            with self.assertRaises(e.EmbeddingError):self.invoke()
            self.assertLess(time.monotonic()-started,2)
        self.assertEqual(self.state(),('unknown',None))

    def test_real_close_delimited_body_drip_is_aborted_with_socket_none(self):
        def drip(peer,stop):
            peer.sendall(b'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n')
            while not stop.is_set():
                peer.sendall(b' ')
                if stop.wait(0.08):return
        with self.server(drip):
            started = time.monotonic()
            with self.assertRaises(e.EmbeddingError):self.invoke()
            self.assertLess(time.monotonic()-started,2)
        self.assertEqual(self.state(),('unknown',None))

    def test_real_oversized_body_is_bounded_and_keeps_hold(self):
        def oversized(peer,stop):
            peer.sendall(b'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n')
            for _ in range(34):peer.sendall(b' '*65536)
        with self.server(oversized):
            with self.assertRaisesRegex(e.EmbeddingError,'response too large'):self.invoke()
        self.assertEqual(self.state(),('unknown',None))

    def test_real_sqlite_lock_refuses_before_tcp_at_query_deadline(self):
        with closing(sqlite3.connect(self.path)) as locker:
            locker.execute('BEGIN IMMEDIATE')
            with patch.object(e,'resolve',return_value=['1.1.1.1']), \
                 patch.object(e,'Connection',side_effect=AssertionError('no connection before credit')):
                started = time.monotonic()
                with self.assertRaises(e.EmbeddingError):self.invoke()
                self.assertLess(time.monotonic()-started,2)
            locker.rollback()
        self.assertIsNone(self.state())
        self.assertEqual(self.ledger.state()['held'],0)

    def test_real_dns_child_timeout_is_killed_reaped_and_receives_no_secrets(self):
        original = subprocess.Popen
        children=[]
        def slow_child(args,**kwargs):
            self.assertEqual(kwargs['env'],{'PATH':os.defpath})
            self.assertIn("getaddrinfo('openrouter.ai',443",args[-1])
            child = original([sys.executable,'-I','-c','import time;time.sleep(20)'],**kwargs)
            children.append(child)
            return child
        with patch.object(e.subprocess,'Popen',side_effect=slow_child):
            started=time.monotonic()
            with self.assertRaisesRegex(e.EmbeddingError,'DNS timeout'):e.resolve(started+1.5)
            self.assertLess(time.monotonic()-started,1.5)
        self.assertEqual(len(children),1)
        self.assertIsNotNone(children[0].poll())
        self.assertEqual(self.ledger.state()['held'],0)

    def test_dns_errors_are_stable_without_remote_or_os_text(self):
        with patch.object(e.subprocess,'Popen',side_effect=OSError('synthetic-transport-key')):
            with self.assertRaisesRegex(e.EmbeddingError,'^DNS unavailable$'):e.resolve(time.monotonic()+1)


if __name__=='__main__':
    # Certificate directory is an explicit test-only input, never a runtime key.
    unittest.main(argv=[sys.argv[0]]+sys.argv[2:],verbosity=2)
