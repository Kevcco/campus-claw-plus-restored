"""DI-SC-19 real child/group cancellation and startup rejection, not OCR quality."""
import base64
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest

from ocr_server import configure_subreaper, recognize_child


class OCRServiceTests(unittest.TestCase):
    def test_real_children_and_descendants_are_reaped_in_both_stdout_states(self):
        configure_subreaper()
        sentinel = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)'], start_new_session=True)
        try:
            for closed in (False, True):
                with self.subTest(stdout_closed=closed), tempfile.TemporaryDirectory(prefix='ocr-cancel-') as directory:
                    marker = Path(directory) / 'pids'
                    source = Path(directory) / 'processor.py'
                    source.write_text(
                        'import os,subprocess,sys,time\nfrom pathlib import Path\n'
                        'p=subprocess.Popen([sys.executable,"-c","import time;time.sleep(30)"],stdout=subprocess.DEVNULL)\n'
                        f'Path({str(marker)!r}).write_text(str(os.getpid())+" "+str(p.pid))\n'
                        + ('os.close(1)\n' if closed else '') + 'time.sleep(30)\n')
                    cancel = threading.Event()

                    def observe():
                        deadline = time.monotonic() + 3
                        while not (marker.exists() and marker.stat().st_size > 0) and time.monotonic() < deadline:
                            time.sleep(.01)
                        cancel.set()

                    thread = threading.Thread(target=observe)
                    thread.start()
                    left, right = socket.socketpair()
                    with left, right:
                        started = time.monotonic()
                        result = recognize_child(source, left, 30, processor=source, cancelled=cancel.is_set)
                        thread.join()
                    self.assertTrue(marker.exists(), 'must observe actual running child')
                    self.assertEqual(result, {'status': 'failed', 'reason': 'worker_interrupted'})
                    self.assertLess(time.monotonic() - started, 4)
                    for pid in marker.read_text().split():
                        self.assertFalse(Path('/proc', pid).exists(), 'includes adopted zombie descendants')
                    self.assertIsNone(sentinel.poll(), 'unrelated process must remain alive')
        finally:
            os.killpg(sentinel.pid, signal.SIGKILL)
            sentinel.wait()

    def test_pre_cancelled_does_not_start_a_process(self):
        result = recognize_child(Path('/nonexistent'), None, 30, processor=Path('/nonexistent'), cancelled=lambda: True)
        self.assertEqual(result, {'status': 'failed', 'reason': 'worker_interrupted'})

    def test_startup_rejects_missing_invalid_token_arguments_and_parser_fallback(self):
        token = base64.urlsafe_b64encode(bytes(range(32))).decode().rstrip('=')
        for value, args in [(None, []), ('private-invalid-secret', []), (token + '=', []), (token, ['--unknown'])]:
            with self.subTest(has_token=value is not None, args=args):
                environment = dict(PATH=os.environ['PATH'], DOCUMENT_PARSER_TOKEN=token)
                if value is not None:
                    environment['DOCUMENT_OCR_TOKEN'] = value
                result = subprocess.run([sys.executable, '-B', str(Path(__file__).with_name('ocr_service.py')), *args],
                                        env=environment, capture_output=True, timeout=3)
                self.assertEqual(result.returncode, 1)
                self.assertEqual(result.stdout, b'')
                error = json.loads(result.stderr)
                self.assertEqual(error['module'], 'document_ocr')
                self.assertEqual(error['level'], 'ERROR')
                self.assertNotIn(token.encode(), result.stderr)
                self.assertNotIn(b'private-invalid-secret', result.stderr)


if __name__ == '__main__':
    unittest.main()
