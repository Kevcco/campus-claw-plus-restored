import base64
import http.client
import threading
import socket
import tempfile
import os
import subprocess
import sys
import time
import json
from pathlib import Path
import unittest
from unittest.mock import patch
from ocr_server import OCRServer, recognize_child, oom_kills, configure_subreaper


def exercise_reaping_outside_pid1():
    assert os.getpid() != 1
    sentinel = subprocess.Popen(['/bin/sleep', '60'], start_new_session=True)
    try:
        with tempfile.TemporaryDirectory() as temporary:
            root=Path(temporary)
            processor=root/'processor.py'
            processor.write_text("import subprocess,sys,time; from pathlib import Path; child=subprocess.Popen(['/bin/sleep','60']); Path(sys.argv[1]).write_text(str(child.pid)); time.sleep(60)",encoding='utf-8')
            pidfile=root/'descendant.pid'
            connection,peer=socket.socketpair()
            captured=[]
            def run():
                captured.append(recognize_child(pidfile,connection,5,processor=processor,clean_environment=True))
            thread=threading.Thread(target=run);thread.start()
            try:
                deadline=time.monotonic()+3
                while not pidfile.exists() and time.monotonic()<deadline: time.sleep(.01)
                assert pidfile.exists()
                descendant=int(pidfile.read_text())
                assert Path('/proc',str(descendant)).exists()
                peer.close()
                thread.join(3)
                assert not thread.is_alive()
                assert captured==[dict(status='failed',reason='worker_interrupted')]
                assert not Path('/proc',str(descendant)).exists(),'Killed descendant remains unreaped'
                assert sentinel.poll() is None,'Cleanup touched an unrelated process group'
                print(json.dumps(dict(server_pid=os.getpid(),descendant_reaped=True,unrelated_group_alive=True)))
            finally:
                peer.close();connection.close();thread.join(6)
    finally:
        sentinel.kill();sentinel.wait()


class OCRHTTP(unittest.TestCase):
    def test_di_sc_19_real_non_pid1_descendants_reaped_without_touching_other_group(self):
        child=subprocess.run([sys.executable,'-B','-c','from test_ocr_server import exercise_reaping_outside_pid1; exercise_reaping_outside_pid1()'],
            capture_output=True,text=True,timeout=12)
        self.assertEqual(child.returncode,0,child.stderr)
        proof=json.loads(child.stdout)
        self.assertNotEqual(proof['server_pid'],1)
        self.assertTrue(proof['descendant_reaped'])
        self.assertTrue(proof['unrelated_group_alive'])

    def test_di_sc_19_subreaper_setup_failure_is_explicit(self):
        with patch('ctypes.CDLL') as library:
            library.return_value.prctl.return_value=1
            with self.assertRaisesRegex(ValueError,'Process supervision unavailable'):
                configure_subreaper()

    def test_di_sc_19_real_nested_oom_overrides_inner_corrupt_result(self):
        before = oom_kills()
        self.assertIsNotNone(before)
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary)/'nested_oom.py'
            path.write_text("import subprocess,sys,json; subprocess.run([sys.executable,'-c','blob=bytearray(1073741824)'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); print(json.dumps(dict(status='failed',reason='corrupt'))); sys.exit(1)", encoding='utf-8')
            connection, peer = socket.socketpair()
            try:
                result = recognize_child('/unused', connection, 10, processor=path, clean_environment=True)
            finally:
                connection.close(); peer.close()
        self.assertGreater(oom_kills(), before)
        self.assertEqual(result, dict(status='failed', reason='resource_limit'))

    def test_di_sc_19_auth_health_busy_and_closed_input(self):
        token = base64.urlsafe_b64encode(bytes(32)).decode().rstrip('=')
        calls = []
        def recognize(path, connection, timeout):
            calls.append(path.read_bytes())
            return dict(status='failed', reason='unsupported_content')
        with OCRServer(('127.0.0.1', 0), token, recognize) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            def request(path, auth=True, body=None, media='application/pdf'):
                client = http.client.HTTPConnection(*server.server_address, timeout=2)
                headers = {'Authorization': 'Bearer '+token} if auth else {}
                if body is not None:
                    headers['Content-Type'] = media
                client.request('POST' if body is not None else 'GET', path, body=body, headers=headers)
                response = client.getresponse()
                self.assertEqual(response.getheader('Cache-Control'), 'no-store')
                self.assertRegex(response.getheader('X-Request-ID'), r'^[a-f0-9]{32}$')
                self.assertEqual(response.getheader('Content-Type'), 'application/json')
                status, data = response.status, response.read()
                client.close()
                return status, data
            try:
                self.assertEqual(request('/health', False)[0], 401)
                self.assertEqual(request('/health'), (200, b'{"status":"ok"}'))
                self.assertEqual(request('/unknown')[0], 404)
                self.assertEqual(request('/internal/ocr?url=x', body=b'%PDF-test')[0], 400)
                server.parsing.acquire()
                try:
                    self.assertEqual(request('/internal/ocr', body=b'%PDF-test')[0], 503)
                finally:
                    server.parsing.release()
                self.assertEqual(request('/internal/ocr', body=b'%PDF-test')[0], 422)
                self.assertEqual(calls, [b'%PDF-test'])
                for media, signature in [('image/png', b'\x89PNG\r\n\x1a\n'), ('image/jpeg', b'\xff\xd8\xff')]:
                    self.assertEqual(request('/internal/ocr', body=signature + b'test', media=media)[0], 422)
                    self.assertEqual(calls[-1], signature + b'test')
                    count = len(calls)
                    self.assertEqual(request('/internal/ocr', body=b'%PDF-wrong-media', media=media)[0], 422)
                    self.assertEqual(len(calls), count)
                self.assertEqual(request('/internal/ocr', body=b'GIF89a', media='image/gif')[0], 400)
                server.recognize = lambda *_: dict(status='needs_review', body='x' * 8_388_609)
                self.assertEqual(request('/internal/ocr', body=b'%PDF-test'), (422, b'{"status":"failed","reason":"resource_limit"}'))
            finally:
                server.shutdown()
                thread.join()


if __name__ == '__main__':
    unittest.main()
