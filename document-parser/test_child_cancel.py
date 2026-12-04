"""Real cancellation/reaping checks, with an independent sentinel process."""
from pathlib import Path
import os
import signal
import subprocess
import sys
import tempfile
import threading
import time

sys.path.insert(0, '/app')
from runner import run_child

groups = 0
sentinel = subprocess.Popen([sys.executable, '-c', 'import time;time.sleep(30)'], start_new_session=True)
try:
    for close_stdout in (False, True):
        with tempfile.TemporaryDirectory(prefix='di-cancel-test-') as directory:
            marker = Path(directory) / 'pid'
            cancel = threading.Event()

            def observe_then_cancel():
                deadline = time.monotonic() + 3
                while not marker.exists() and time.monotonic() < deadline:
                    time.sleep(.01)
                cancel.set()

            thread = threading.Thread(target=observe_then_cancel)
            thread.start()
            script = ('import os,time;from pathlib import Path;'
                      + f'Path({str(marker)!r}).write_text(str(os.getpid()));'
                      + ('os.close(1);' if close_stdout else '') + 'time.sleep(30)')
            started = time.monotonic()
            result = run_child([sys.executable, '-c', script], cancelled=cancel.is_set)
            thread.join()
            assert marker.exists(), 'Cancellation needs an actual running child'
            child_pid = int(marker.read_text())
            assert result == {'status': 'failed', 'failure_reason': 'worker_interrupted'}
            assert time.monotonic() - started < 4
            assert not Path('/proc', str(child_pid)).exists(), 'Owned leader must be waited, including zombie state'
            assert sentinel.poll() is None, 'Independent process must remain alive'
            groups += 1
    result = run_child([sys.executable, '-c', 'raise RuntimeError()'], cancelled=lambda: True)
    assert result == {'status': 'failed', 'failure_reason': 'worker_interrupted'}
    groups += 1
finally:
    os.killpg(sentinel.pid, signal.SIGKILL)
    sentinel.wait()
print(__import__('json').dumps({'exit_code': 0, 'groups': groups, 'independent_sentinel_preserved': True}))
