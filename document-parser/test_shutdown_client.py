"""Real loopback request, retained until a PID1 parser receives SIGTERM."""
import json
import os
from pathlib import Path
import socket
import sys

mode = sys.argv[1]
token = os.environ['DOCUMENT_PARSER_TOKEN']
with socket.create_connection(('127.0.0.1', 8091), timeout=12) as client:
    if mode == 'slow-header':
        client.sendall(b'GET /health HTTP/1.1\r\n')
        Path('/tmp/shutdown-ready').write_text('slow-header', encoding='ascii')
    else:
        body = mode.encode('ascii')
        size = len(body) + (1 if mode == 'slow-body' else 0)
        header = ('POST /v1/parse HTTP/1.1\r\nAuthorization: Bearer ' + token
                  + '\r\nContent-Type: application/pdf\r\nContent-Length: '
                  + str(size) + '\r\n\r\n').encode('ascii')
        client.sendall(header + body)
        if mode == 'slow-body':
            Path('/tmp/shutdown-ready').write_text('slow-body', encoding='ascii')
    chunks = []
    while True:
        body = client.recv(65536)
        if not body:
            break
        chunks.append(body)
raw = b''.join(chunks)
headers, body = raw.split(b'\r\n\r\n', 1)
status = int(headers.split(b' ', 2)[1])
payload = json.loads(body)
assert token.encode('ascii') not in raw
if mode in ('active', 'closed-stdout'):
    assert status == 503 and payload == {'status': 'failed', 'failure_reason': 'worker_interrupted'}
else:
    assert status == 400
print(json.dumps({'status': status, 'payload': payload, 'safe_response': True}))
