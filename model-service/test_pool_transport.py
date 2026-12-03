"""Real strict local TLS and HTTP keep-alive; synthetic temporary ledger only."""
from pathlib import Path
import sys
import time
import unittest
from unittest.mock import patch
import uuid

import google_embeddings as g
import embeddings as e
from test_embedding_transport import TransportTests
from transport_pool import TransportPool, PooledGoogleClient


class PoolTransport(unittest.TestCase):
    @classmethod
    def setUpClass(cls): cls.certs = Path(sys.argv[1]).resolve()
    setUp = TransportTests.setUp
    tearDown = TransportTests.tearDown
    state = TransportTests.state
    server = TransportTests.server
    body = TransportTests.body

    def run_pair(self, close_first=False):
        def reply(peer, stop):
            body = self.body()
            header = b'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: '+str(len(body)).encode()+b'\r\n'
            peer.sendall(header+(b'Connection: close\r\n' if close_first else b'')+b'\r\n'+body)
            if close_first: return
            # Parse a second complete request on this same verified TLS socket.
            incoming = b''
            while b'\r\n\r\n' not in incoming:
                part = peer.recv(4096)
                if not part: return
                incoming += part
            headers, content = incoming.split(b'\r\n\r\n', 1)
            fields = dict(line.split(b': ', 1) for line in headers.split(b'\r\n')[1:])
            length = int(fields[b'Content-Length'])
            while len(content) < length:
                part = peer.recv(length-len(content))
                if not part: return
                content += part
            self.requests.append((headers.split(b'\r\n')[0], fields, None))
            peer.sendall(header+b'\r\n'+body)
            stop.wait(2)

        pool = TransportPool(lambda deadline:['1.1.1.1'], start=False)
        try:
            with patch.object(g, 'resolve', return_value=['1.1.1.1']), self.server(reply):
                self.assertTrue(pool.prepare_one())
                first = PooledGoogleClient(self.client._credential, self.ledger, pool)
                first.embed(['source'], self.identifier, purpose='document')
                second = PooledGoogleClient(self.client._credential, self.ledger, pool)
                if close_first:
                    with self.assertRaisesRegex(e.EmbeddingError, 'prepared transport unavailable'):
                        second.embed(['question'], uuid.uuid4().hex, purpose='query')
                else:
                    started = time.monotonic()
                    second.embed(['question'], uuid.uuid4().hex, purpose='query')
                    self.assertLess(time.monotonic()-started, 1.5)
        finally:
            pool.stop()

    def test_two_distinct_charged_requests_share_one_real_verified_tls_connection(self):
        self.run_pair()
        self.assertEqual(self.sni, ['openrouter.ai'])
        self.assertEqual(len(self.requests), 2)
        self.assertEqual(self.ledger.state()['charged'], 2)
        self.assertEqual(self.ledger.state()['held'], 0)

    def test_server_connection_close_refuses_second_send_and_releases_only_unsent_hold(self):
        self.run_pair(close_first=True)
        self.assertEqual(self.sni, ['openrouter.ai'])
        self.assertEqual(len(self.requests), 1)
        self.assertEqual(self.ledger.state()['charged'], 1)
        self.assertEqual(self.ledger.state()['held'], 0)


if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(PoolTransport)
    sys.exit(0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1)
