"""Classroom assignment OCR entry, retaining default token and shutdown controls."""
from datetime import datetime, timezone
from functools import partial
import json
import hashlib
import os
from pathlib import Path
import signal
import sys

# -I excludes caller paths and PYTHONPATH; only the immutable application is added.
sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.append('/opt/pdfium')
from server import validate_token
from ocr_server import recognize_child
from assignment_ocr_server import AssignmentOCRServer


def main():
    try:
        if len(sys.argv) != 1:
            raise ValueError('unsupported argument')
        token = os.environ.get('DOCUMENT_OCR_TOKEN')
        # Validate this service's own input before loading the native SDK/listening.
        # The parser token is intentionally not a fallback.
        validate_token(token)
        font_lock=json.loads(Path(__file__).with_name('visual-fonts.lock.json').read_bytes())
        for item in font_lock['files']:
            data=(Path('/usr/share/fonts/truetype')/item['name']).read_bytes()
            if len(data)!=item['bytes'] or hashlib.sha256(data).hexdigest()!=item['sha256']:
                raise ValueError('invalid font payload')
        previous = {kind: signal.getsignal(kind) for kind in (signal.SIGTERM, signal.SIGINT)}
        try:
            with AssignmentOCRServer(('0.0.0.0', 8092), token) as server:
                server.recognize = partial(
                    recognize_child, processor=Path(__file__).with_name('assignment_document_process.py'),
                    clean_environment=True, cancelled=server.stopping.is_set)
                for kind in previous:
                    signal.signal(kind, lambda _kind, _frame: server.stopping.set())
                server.timeout = .2
                while not server.stopping.is_set():
                    server.handle_request()
                # server_close waits for non-daemon handlers. Recognition polls
                # the same event even after stdout EOF, then reaps its group.
        finally:
            for kind, handler in previous.items():
                signal.signal(kind, handler)
    except (ValueError, OSError, ImportError):
        print(json.dumps({'ts': datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z'),
                          'level': 'ERROR', 'module': 'document_ocr',
                          'message': 'Private OCR startup rejected; check configuration and payload',
                          'request_id': None}), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
