"""Real source-runtime failure injection; no user config or engine replacement."""
import base64
import http.client
import json
from pathlib import Path
import secrets
import socket
import sys
import threading
import time
from ocr_v2_server import SelectedOCRServer


def kills():
    return int(dict(line.split() for line in Path('/sys/fs/cgroup/memory.events').read_text().splitlines()).get('oom_kill',0))


def native_pids():
    result=[]
    for path in Path('/proc').glob('[0-9]*/comm'):
        try:
            if path.read_text().strip()=='tesseract': result.append(int(path.parent.name))
        except OSError:
            pass
    return result


def main():
    mode=sys.argv[1]
    assert mode in ['oom','timeout','cancel','missing_models']
    token=base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip('=')
    before=kills()
    if mode=='missing_models':
        with socket.socket() as reservation:
            reservation.bind(('127.0.0.1',0));port=reservation.getsockname()[1]
        try:
            server=SelectedOCRServer(('127.0.0.1',port),token)
        except ValueError:
            try:
                connection=socket.create_connection(('127.0.0.1',port),timeout=.5)
            except OSError:
                print(json.dumps(dict(mode=mode,startup_exit_code=1,listening=False)),flush=True)
                return 1
            else:
                connection.close()
                raise AssertionError('Rejected startup left a listener')
        else:
            server.server_close()
            raise AssertionError('Actual empty models directory must reject startup')
    with SelectedOCRServer(('127.0.0.1',0),token) as server:
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        client=None
        try:
            started=time.monotonic()
            client=http.client.HTTPConnection(*server.server_address,timeout=50)
            client.request('POST','/internal/ocr',Path('/inputs/dev-03.png').read_bytes(),
                {'Authorization':'Bearer '+token,'Content-Type':'image/png'})
            if mode=='cancel':
                end=time.monotonic()+15
                observed=[]
                while time.monotonic()<end:
                    observed=native_pids()
                    if observed: break
                    time.sleep(.02)
                assert observed,'Cancellation must observe a real native process first'
                client.close();client=None
                end=time.monotonic()+15
                while time.monotonic()<end and (native_pids() or server.parsing.locked()):
                    time.sleep(.02)
                remaining=[]
                for pid in native_pids():
                    try: remaining.append(dict(pid=pid,state=Path('/proc',str(pid),'stat').read_text().split()[2]))
                    except OSError: pass
                if remaining or server.parsing.locked():
                    print(json.dumps(dict(diagnostic='cancel cleanup state',remaining=remaining,busy=server.parsing.locked())),flush=True)
                assert not native_pids() and not server.parsing.locked()
                # Prove the same server accepts another real OCR request.
                replay=http.client.HTTPConnection(*server.server_address,timeout=30)
                replay.request('POST','/internal/ocr',Path('/inputs/dev-01.png').read_bytes(),
                    {'Authorization':'Bearer '+token,'Content-Type':'image/png'})
                response=replay.getresponse();body=json.loads(response.read());replay.close()
                assert response.status==200 and body['status']=='needs_review'
                record=dict(mode=mode,observed_native_pids=observed,native_pids_after=[],same_server_reuse=200)
            else:
                response=client.getresponse();raw=response.read();body=json.loads(raw);client.close();client=None
                expected=(422,'resource_limit') if mode=='oom' else (504,'ocr_timeout')
                assert (response.status,body.get('reason'))==expected
                assert body==dict(status='failed',reason=expected[1])
                if mode=='oom': assert kills()>before
                else: assert kills()==before
                record=dict(mode=mode,http_status=response.status,reason=expected[1],oom_kill_delta=kills()-before)
            health=http.client.HTTPConnection(*server.server_address,timeout=15)
            health.request('GET','/health',headers={'Authorization':'Bearer '+token})
            response=health.getresponse();assert response.status==200
            assert json.loads(response.read())==dict(status='ok');health.close()
            record.update(health_after=200,elapsed_ms=round((time.monotonic()-started)*1000),
                scope='真实故障资源，不替代正常1CPU/512MiB性能与质量验收')
            print(json.dumps(record,ensure_ascii=False),flush=True)
        finally:
            if client: client.close()
            server.shutdown();thread.join()
    return 0


if __name__=='__main__': raise SystemExit(main())
