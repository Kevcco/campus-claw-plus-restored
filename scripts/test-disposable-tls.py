"""Actual strict-X509 localhost handshake for an owned generated test fixture."""
import json
from pathlib import Path
import socket
import ssl
import sys
import threading

root=Path(__file__).resolve().parent.parent
folder=Path(sys.argv[1]).resolve()
if not folder.is_relative_to(root/'output/semantic-preparation/tls-probes'):
    raise ValueError('not an owned TLS preflight')
context=ssl.create_default_context(cafile=str(folder/'ca.pem'))
context.minimum_version=ssl.TLSVersion.TLSv1_2
assert context.check_hostname and context.verify_mode==ssl.CERT_REQUIRED
assert context.verify_flags & ssl.VERIFY_X509_STRICT
server_context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
server_context.minimum_version=ssl.TLSVersion.TLSv1_2
server_context.load_cert_chain(str(folder/'https.pem'),str(folder/'https.key'))
listener=socket.socket();listener.bind(('127.0.0.1',0));listener.listen(2);listener.settimeout(10)
port=listener.getsockname()[1]
server_results=[]
def serve():
    try:
        for _ in range(2):
            raw,_=listener.accept();raw.settimeout(7)
            try:
                with server_context.wrap_socket(raw,server_side=True) as peer:
                    peer.sendall(b'OK')
                server_results.append('trusted-handshake')
            except ssl.SSLError:
                raw.close();server_results.append('rejected-handshake')
    finally:listener.close()
thread=threading.Thread(target=serve,daemon=True);thread.start()
results=[]
for hostname in ('campus.test','wrong-host.invalid'):
    raw=socket.create_connection(('127.0.0.1',port),timeout=7)
    try:
        with context.wrap_socket(raw,server_hostname=hostname) as peer:
            assert peer.recv(2)==b'OK'
            results.append(dict(host=hostname,accepted=True,tls=peer.version()))
    except ssl.SSLCertVerificationError as e:
        raw.close();results.append(dict(host=hostname,accepted=False,verify_code=e.verify_code,reason=e.verify_message))
thread.join(10)
assert not thread.is_alive() and len(server_results)==2
ok=results[0]['accepted'] and not results[1]['accepted'] and results[1].get('verify_code')==62
proof=dict(exit_code=0 if ok else 1,scope='Actual strict TLS preflight only; no application, model, network proxy or holder key',
           python=sys.version.split()[0],verify_flags=context.verify_flags,strict_x509=True,requests=results,server=server_results)
(folder/'tls-result.json').write_text(json.dumps(proof,indent=2)+'\n',encoding='utf8')
print(json.dumps(proof))
sys.exit(proof['exit_code'])
