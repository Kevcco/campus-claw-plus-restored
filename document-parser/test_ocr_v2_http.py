"""Selected component only: real loopback HTTP and native OCR development inputs."""
import base64
import hashlib
import http.client
import json
import os
from pathlib import Path
import secrets
import socket
import tempfile
import threading
import unittest
from unittest.mock import patch
import ocr_v2_server
import ocr_mixed_process
from ocr_v2_server import SelectedOCRServer
from ocr_server import recognize_child


class SelectedOCRHTTP(unittest.TestCase):
    def test_selected_core_real_http_frames_auth_and_original_word_quotes(self):
        token = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip('=')
        with SelectedOCRServer(('127.0.0.1', 0), token) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
            def request(path='/health', raw=None, media=None, authorized=True):
                connection = http.client.HTTPConnection(*server.server_address, timeout=190)
                headers = {'Authorization': 'Bearer '+token} if authorized else {}
                if media:
                    headers['Content-Type'] = media
                connection.request('POST' if raw is not None else 'GET', path, raw, headers)
                response = connection.getresponse(); body = response.read()
                self.assertEqual(response.getheader('Cache-Control'), 'no-store')
                self.assertRegex(response.getheader('X-Request-ID'), r'^[a-f0-9]{32}$')
                self.assertEqual(response.getheader('Content-Type'), 'application/json')
                connection.close()
                return response.status, json.loads(body), body
            try:
                self.assertEqual(request(authorized=False)[0], 401)
                self.assertEqual(request()[0:2], (200, {'status': 'ok'}))
                self.assertEqual(request('/unknown')[0], 404)
                captured = []
                for filename in ['dev-01.png', 'dev-02.jpg', 'dev-03.png', 'dev-04.png', 'development-positive.pdf']:
                    raw = (Path('/inputs')/filename).read_bytes()
                    media = 'application/pdf' if filename.endswith('.pdf') else 'image/jpeg' if filename.endswith('.jpg') else 'image/png'
                    status, result, response = request('/internal/ocr', raw, media)
                    self.assertEqual(status, 200)
                    self.assertEqual(result['engine'], 'tesseract-5.5.4-fast-8741641-osd6-script')
                    self.assertEqual(len(result['pages']), 4 if filename.endswith('.pdf') else 1)
                    previous = 0
                    for i, page in enumerate(result['pages']):
                        self.assertEqual(page['page'], i+1)
                        self.assertEqual(page['char_start'], previous+(2 if i else 0))
                        self.assertLessEqual(page['width']*page['height'], 20000000)
                        self.assertIn(page['rotation_applied'], [0, 90, 180, 270])
                        for word in page['words']:
                            self.assertEqual(result['body'][word['char_start']:word['char_end']], word['text'])
                            self.assertTrue(all(0 <= n <= 1 for n in word['bbox']))
                        previous = page['char_end']
                    self.assertEqual(previous, len(result['body']))
                    captured.append(dict(file=filename, input_sha256=hashlib.sha256(raw).hexdigest(), response_sha256=hashlib.sha256(response).hexdigest(), pages=len(result['pages'])))
                    (Path('/capture')/(filename+'.response.json')).write_bytes(response)
                self.assertEqual(request('/internal/ocr?url=x', b'%PDF-test', 'application/pdf')[0], 400)
                self.assertEqual(request('/internal/ocr', b'%PDF-wrong-media', 'image/png')[0], 422)
                self.assertEqual(request('/internal/ocr', b'GIF89a', 'image/gif')[0], 400)
                server.parsing.acquire()
                try:
                    self.assertEqual(request('/internal/ocr', b'%PDF-test', 'application/pdf')[0], 503)
                finally:
                    server.parsing.release()
                self.assertEqual(request()[0], 200)
                for filename, reason in [('partial-blank.pdf', 'unsupported_content'), ('encrypted.pdf', 'encrypted'), ('oversized.pdf', 'resource_limit'), ('too-many.pdf', 'resource_limit'), ('corrupt.pdf', 'corrupt')]:
                    status, result, _ = request('/internal/ocr', (Path('/inputs')/filename).read_bytes(), 'application/pdf')
                    self.assertEqual(status, 422, filename)
                    self.assertEqual(result, {'status': 'failed', 'reason': reason}, filename)
                for filename in ['text-only.pdf', 'mixed.pdf']:
                    status, result, response = request('/internal/ocr', (Path('/inputs')/filename).read_bytes(), 'application/pdf')
                    self.assertEqual(status, 200, filename)
                    self.assertEqual(result['body'].split('\n\n')[0], 'Text layer must survive exactly: Campus 2026.')
                    expected = ['text_layer'] if filename == 'text-only.pdf' else ['text_layer', 'ocr', 'text_layer']
                    self.assertEqual([p['source'] for p in result['pages']], expected)
                    for page in result['pages']:
                        self.assertEqual(bool(page['words']), page['source'] == 'ocr')
                        for word in page['words']:
                            self.assertEqual(result['body'][word['char_start']:word['char_end']], word['text'])
                    if filename == 'mixed.pdf':
                        self.assertEqual(result['body'].split('\n\n')[-1], 'Final text page preserves punctuation: A+B=3.')
                    (Path('/capture')/(filename+'.response.json')).write_bytes(response)
                print(json.dumps(dict(scope='real selected OCR HTTP; development-only; not production activation', actual_sources=captured)), flush=True)
            finally:
                server.shutdown(); thread.join()

    def test_selected_startup_rejects_real_missing_model_and_core_digest_mismatch(self):
        with patch.object(ocr_v2_server, 'oom_kills', return_value=None):
            with self.assertRaises(ValueError):
                ocr_v2_server.verify_component()
        with patch.object(ocr_v2_server, 'MODELS', {'missing.traineddata': '0'*64}):
            with self.assertRaises(ValueError):
                ocr_v2_server.verify_component()
        with patch.dict(ocr_v2_server.CORE_DIGESTS, {'ocr_process.py': '0'*64}):
            with self.assertRaises(ValueError):
                ocr_v2_server.verify_component()

    def test_real_text_layer_never_calls_native_ocr(self):
        with patch.object(ocr_mixed_process, 'one_page', side_effect=AssertionError('text layer invoked OCR')):
            result = ocr_mixed_process.process_page('/inputs/text-only.pdf', 0)
        self.assertEqual(result['pages'][0]['source'], 'text_layer')
        self.assertEqual(result['pages'][0]['words'], [])

    def test_actual_child_has_no_service_proxy_or_python_path_environment(self):
        with tempfile.TemporaryDirectory() as temporary:
            processor = Path(temporary)/'environment_probe.py'
            processor.write_text("import os,json; print(json.dumps(dict(status='needs_review', keys=sorted(os.environ))))", encoding='utf-8')
            reader, peer = socket.socketpair()
            try:
                with patch.dict(os.environ, {'DOCUMENT_OCR_TOKEN':'synthetic-probe', 'HTTPS_PROXY':'synthetic-probe', 'DATABASE_PASSWORD':'synthetic-probe', 'PYTHONPATH':'/synthetic-probe'}):
                    result = recognize_child('/unused', reader, 5, processor=processor, clean_environment=True)
                self.assertEqual(result['status'], 'needs_review')
                self.assertFalse(set(result['keys']) & {'DOCUMENT_OCR_TOKEN','HTTPS_PROXY','DATABASE_PASSWORD'})
                self.assertEqual(set(result['keys']), {'PATH','TESSDATA_PREFIX','PYTHONPATH','PYTHONNOUSERSITE','PYTHONDONTWRITEBYTECODE','OMP_THREAD_LIMIT','LANG'})
            finally:
                reader.close(); peer.close()


if __name__ == '__main__':
    unittest.main()
