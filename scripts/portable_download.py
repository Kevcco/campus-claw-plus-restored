"""Bounded public font download, invoked as a killable helper by the installer."""
import hashlib
from pathlib import Path
import sys
import time
import urllib.request


def download(url, target, size, expected):
    deadline=time.monotonic()+150
    data=bytearray()
    with urllib.request.urlopen(url,timeout=15) as response:
        while True:
            if time.monotonic()>deadline: raise TimeoutError('Public download exceeded 150 seconds')
            chunk=response.read(min(65536,size+1-len(data)))
            if not chunk: break
            data.extend(chunk)
            if len(data)>size: raise ValueError('Public download exceeds declared size')
    if len(data)!=size or hashlib.sha256(data).hexdigest()!=expected:
        raise ValueError('Public download checksum mismatch')
    Path(target).parent.mkdir(parents=True,exist_ok=True)
    Path(target).write_bytes(data)


if __name__=='__main__':
    try: download(sys.argv[1],sys.argv[2],int(sys.argv[3]),sys.argv[4])
    except Exception as error:
        print(type(error).__name__+': public font download failed',file=sys.stderr)
        raise SystemExit(1)
