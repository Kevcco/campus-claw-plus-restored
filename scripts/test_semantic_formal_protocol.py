"""HTTPResponse lifecycle and failure boundaries, without paid/network requests."""
import io
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from semantic_formal_protocol import Actor


class ResponseSocket:
    """Model SSLSocket file ownership; HTTPResponse itself is the real parser."""
    def __init__(self, wire):
        self.file = io.BytesIO(wire)

    def makefile(self, *args, **kwargs):
        return self.file

    def sendall(self, data):
        pass

    def settimeout(self, value):
        if self.file.closed:
            raise OSError('file-owned TLS socket has closed')

    def close(self):
        # HTTPConnection relinquishes ownership when Connection: close arrives;
        # the open response file keeps the descriptor alive until it is consumed.
        pass

    def version(self):
        return 'TLSv1.3'


class FormalTransportTests(unittest.TestCase):
    def call(self, status=200, body=b'{}', headers=None, clock=None):
        fields = {'Connection': 'close', 'Content-Length': str(len(body)),
                  'X-Request-ID': 'a'*32, 'Cache-Control': 'no-store'}
        fields.update(headers or {})
        wire = ('HTTP/1.1 '+str(status)+' Response\r\n'+''.join(
            k+': '+v+'\r\n' for k,v in fields.items() if v is not None)+'\r\n').encode()+body
        peer = ResponseSocket(wire)
        context = SimpleNamespace(wrap_socket=lambda raw, **kw: raw)
        http = SimpleNamespace(port=443, origin='https://campus.test',
                               context=context, private=[], proof={})
        with patch('semantic_formal_protocol.socket.create_connection', return_value=peer):
            if clock:
                with patch('semantic_formal_protocol.time.monotonic', side_effect=clock):
                    result = Actor(http).call('GET', '/api/v1/document-index')
            else:
                result = Actor(http).call('GET', '/api/v1/document-index')
        self.assertEqual(len(http.proof['http']), 1)
        return result

    def test_close_after_complete_success_keeps_response(self):
        row = self.call()
        self.assertEqual(row['status'], 200)
        self.assertEqual(row['body'], {})
        self.assertNotIn('transport_error', row)

    def test_close_preserves_server_failure_status(self):
        for status in (429, 503, 504):
            with self.subTest(status=status):
                row = self.call(status, b'{"failure":true}')
                self.assertEqual(row['status'], status)
                self.assertTrue(row['body']['failure'])
                self.assertNotIn('transport_error', row)

    def test_chunked_body_and_close(self):
        row = self.call(body=b'2\r\n{}\r\n0\r\n\r\n', headers={
            'Content-Length': None, 'Transfer-Encoding': 'chunked'})
        self.assertEqual((row['status'], row['body']), (200, {}))
        self.assertNotIn('transport_error', row)

    def test_close_delimited_body(self):
        row = self.call(headers={'Content-Length': None})
        self.assertEqual((row['status'], row['body']), (200, {}))
        self.assertNotIn('transport_error', row)

    def test_empty_no_content(self):
        row = self.call(204, b'')
        self.assertEqual((row['status'], row['body']), (204, None))
        self.assertNotIn('transport_error', row)

    def test_short_content_length_is_failure_even_if_json_valid(self):
        row = self.call(headers={'Content-Length': '20'})
        self.assertEqual(row['status'], 0)
        self.assertEqual(row['transport_error'], 'IncompleteRead')

    def test_oversize_body_is_not_accepted(self):
        row = self.call(body=b' '*(4*1024*1024+1))
        self.assertEqual(row.get('contract_error'), 'AssertionError')
        self.assertEqual(row['status'], 0)

    def test_deadline_remains_cumulative(self):
        row = self.call(clock=iter([0, 0, 0, 6, 6]).__next__)
        self.assertEqual(row['transport_error'], 'TimeoutError')
        self.assertEqual(row['status'], 0)

    def test_correlation_and_cache_contracts_remain_required(self):
        for headers in ({'X-Request-ID': None}, {'Cache-Control': None}):
            with self.subTest(headers=headers):
                row = self.call(headers=headers)
                self.assertEqual(row.get('contract_error'), 'AssertionError')


if __name__ == '__main__':
    unittest.main()
