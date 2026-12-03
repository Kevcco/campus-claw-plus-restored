"""Real loopback request retained until the production OCR PID1 is stopped."""
import json
import os
from pathlib import Path
import socket
import sys

mode = sys.argv[1]
token = os.environ['DOCUMENT_OCR_TOKEN']
with socket.create_connection(('127.0.0.1', 8092), timeout=12) as client:
    if mode == 'slow-header':
        client.sendall(b'GET /health HTTP/1.1\r\n')
        Path('/tmp/shutdown-ready').write_text('slow-header', encoding='ascii')
    else:
        body = ('%PDF-' + mode).encode('ascii')
        header = ('POST /internal/ocr HTTP/1.1\r\nAuthorization: Bearer ' + token
                  + '\r\nContent-Type: application/pdf\r\nContent-Length: '
                  + str(len(body) + (mode == 'slow-body')) + '\r\n\r\n').encode('ascii')
        client.sendall(header + body)
        if mode == 'slow-body':
            Path('/tmp/shutdown-ready').write_text('slow-body', encoding='ascii')
    chunks = []
    while True:
        chunk = client.recv(65536)
        if not chunk:
            break
        chunks.append(chunk)
raw = b''.join(chunks)
headers, body = raw.split(b'\r\n\r\n', 1)
status = int(headers.split(b' ', 2)[1])
payload = json.loads(body)
assert token.encode('ascii') not in raw
if mode in ('active', 'closed-stdout'):
    assert status == 503 and payload == {'status': 'failed', 'reason': 'worker_interrupted'}
else:
    assert status == 400
print(json.dumps(dict(status=status, payload=payload, safe_response=True)))
