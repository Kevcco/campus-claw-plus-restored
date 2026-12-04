"""Classroom-only assignment route; default OCR server remains byte-for-byte frozen."""
from functools import partial
import hmac
from pathlib import Path
import re
import tempfile
import time
from ocr_server import OCRHandler, MEDIA, FAILURES, InvalidRequest, failed, recognize_child
from ocr_v2_server import SelectedOCRServer


class AssignmentOCRHandler(OCRHandler):
    def dispatch(self, started):
        method, target, headers = self.request_data(started)
        paths=('/health','/internal/ocr','/internal/assignment-line','/internal/visual-pages') if hasattr(self.server,'recognize_assignment_line') else ('/health','/internal/ocr')
        self.path = target if target in paths else 'unknown'
        if not hmac.compare_digest(headers.get('authorization', '').encode(), b'Bearer ' + self.server.token):
            return 401, failed('internal_failure')
        if '?' in target or '#' in target:
            raise InvalidRequest()
        if self.path == 'unknown':
            return 404, failed('unsupported_content')
        if method != ('GET' if target == '/health' else 'POST'):
            return 405, failed('unsupported_content')
        if target == '/health':
            if headers.get('content-length', '0') != '0':
                raise InvalidRequest()
            self.reject_buffered_extra()
            return 200, dict(status='ok')
        size = headers.get('content-length', '')
        media = headers.get('content-type')
        if not re.fullmatch(r'[1-9][0-9]{0,7}', size) or int(size) > 10_485_760 or media not in MEDIA:
            raise InvalidRequest()
        if not self.server.parsing.acquire(blocking=False):
            return 503, failed('internal_failure')
        try:
            data, deadline = bytearray(), time.monotonic() + 5
            while len(data) < int(size):
                data.extend(self.recv(min(65536, int(size) - len(data)), deadline))
            self.reject_buffered_extra()
            if not data.startswith(MEDIA[media]):
                return 422, failed('corrupt')
            with tempfile.TemporaryDirectory(prefix='ocr-rpc-') as directory:
                path = Path(directory) / 'source'
                path.write_bytes(data)
                recognize=self.server.recognize_assignment_line if target=='/internal/assignment-line' else self.server.recognize
                if target=='/internal/visual-pages':
                    recognize=self.server.visual_pages
                result = recognize(path, self.request, min(180, max(.001, started + 185 - time.monotonic())))
            if result.get('status') == 'needs_review':
                return 200, result
            return FAILURES.get(result.get('reason'), 503), result
        finally:
            self.server.parsing.release()


class AssignmentOCRServer(SelectedOCRServer):
    def __init__(self, address, token):
        super().__init__(address, token)
        self.RequestHandlerClass = AssignmentOCRHandler
        self.recognize_assignment_line = partial(
            recognize_child, processor=Path(__file__).with_name('assignment_line_process.py'),
            clean_environment=True, cancelled=self.stopping.is_set)
        self.visual_pages = partial(recognize_child, processor=Path(__file__).with_name('visual_pages_process.py'),
            clean_environment=True, cancelled=self.stopping.is_set)
