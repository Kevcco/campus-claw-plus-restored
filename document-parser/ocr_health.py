"""Fixed private OCR probe; never disclose the token or remote response."""
import os
from pathlib import Path
import sys
import time
import socket

sys.path.insert(0, str(Path(__file__).resolve().parent))
from server import validate_token


def check(token):
    try:
        token = validate_token(token).decode('ascii')
        deadline = time.monotonic() + .5
        with socket.create_connection(('127.0.0.1', 8092), timeout=.5) as connection:
            connection.settimeout(max(.001, deadline - time.monotonic()))
            connection.sendall(('GET /health HTTP/1.1\r\nHost: document-ocr\r\n'
                                'Authorization: Bearer ' + token + '\r\nConnection: close\r\n\r\n').encode('ascii'))
            response = bytearray()
            while True:
                if time.monotonic() >= deadline:
                    return 1
                connection.settimeout(max(.001, deadline - time.monotonic()))
                chunk = connection.recv(1024)
                if not chunk:
                    break
                response.extend(chunk)
                if len(response) > 8192:
                    return 1
            head, separator, body = bytes(response).partition(b'\r\n\r\n')
            if not separator or not head.startswith(b'HTTP/1.1 200 ') or body != b'{"status":"ok"}':
                return 1
            headers = {}
            for line in head.split(b'\r\n')[1:]:
                key, colon, value = line.partition(b':')
                if not colon or key.lower() in headers:
                    return 1
                headers[key.lower()] = value.strip()
            return 0 if headers.get(b'content-type') == b'application/json' and headers.get(b'content-length') == b'15' and time.monotonic() <= deadline else 1
    except (ValueError, OSError):
        return 1


if __name__ == '__main__':
    sys.exit(check(os.environ.get('DOCUMENT_OCR_TOKEN')) if len(sys.argv) == 1 else 1)
