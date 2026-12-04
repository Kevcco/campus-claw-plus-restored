"""Controlled stalled worker for real shutdown tests, never in production image."""
import os
from pathlib import Path
import sys
import time

source = Path(sys.argv[-1])
assert source.is_file()
Path('/tmp/shutdown-ready').write_text(str(os.getpid()), encoding='ascii')
if source.read_bytes() == b'closed-stdout':
    os.close(1)
time.sleep(30)
