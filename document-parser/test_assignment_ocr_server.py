import base64
import http.client
import threading
import unittest
from ocr_server import OCRServer
from assignment_ocr_server import AssignmentOCRHandler

class AssignmentOCRHTTP(unittest.TestCase):
    def test_assignment_line_route_is_opt_in_authenticated_and_bounded(self):
        token = base64.urlsafe_b64encode(bytes(32)).decode().rstrip('=')
        calls = []
        with OCRServer(('127.0.0.1', 0), token) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            def request(auth=True, raw=b'\x89PNG\r\n\x1a\nfixture'):
                client = http.client.HTTPConnection(*server.server_address, timeout=2)
                headers = {'Content-Type': 'image/png'}
                if auth:
                    headers['Authorization'] = 'Bearer ' + token
                client.request('POST', '/internal/assignment-line', raw, headers)
                response = client.getresponse()
                status = response.status
                response.read(); client.close()
                return status
            try:
                self.assertEqual(request(), 404)
                def recognize(path, *_):
                    calls.append(path.read_bytes())
                    return dict(status='failed', reason='unsupported_content')
                server.recognize_assignment_line = recognize
                server.RequestHandlerClass = AssignmentOCRHandler
                self.assertEqual(request(auth=False), 401)
                self.assertEqual(calls, [])
                server.parsing.acquire()
                try:
                    self.assertEqual(request(), 503)
                finally:
                    server.parsing.release()
                self.assertEqual(request(raw=b'invalid'), 422)
                self.assertEqual(calls, [])
                self.assertEqual(request(), 422)
                self.assertEqual(calls, [b'\x89PNG\r\n\x1a\nfixture'])
            finally:
                server.shutdown(); thread.join()

