"""Controlled real child/group fixture, mounted only by the shutdown acceptance."""
import os
from pathlib import Path
import subprocess
import sys
import time

body = Path(sys.argv[1]).read_bytes()
child = subprocess.Popen([sys.executable, '-c', 'import time;time.sleep(30)'], stdout=subprocess.DEVNULL)
if body == b'%PDF-closed-stdout':
    os.close(1)
Path('/tmp/shutdown-ready').write_text(str(os.getpid()) + ' ' + str(child.pid), encoding='ascii')
time.sleep(30)
