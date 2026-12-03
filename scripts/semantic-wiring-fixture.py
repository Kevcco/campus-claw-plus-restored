"""DI-SC-23/24: disposable verifier wallet only; no host configuration or network."""
import json
import os
from pathlib import Path
import secrets
import sqlite3
import sys

sys.path.insert(0, '/input')
from budget import initialize, MAXIMUM
from runtime_wallet import prepare_marker
from runtime_setup import projection


def main():
    if sys.argv[1:]:
        raise ValueError()
    ledger, metadata = Path('/ledger'), Path('/projection')
    if any(p.is_symlink() or not p.is_dir() for p in (ledger, metadata)):
        raise ValueError()
    if list(ledger.iterdir()) or list(metadata.iterdir()):
        raise ValueError()
    initialize(ledger/'shared.sqlite', MAXIMUM)
    with sqlite3.connect(ledger/'shared.sqlite') as db:
        identity = db.execute('SELECT identity FROM budget').fetchone()[0]
    expected = dict(version=1, application='campus-claw-plus', scope='project',
                    volume='campusclaw-model-budget-v1', nonce=secrets.token_hex(16),
                    identity=identity, currency='CNY', limit_units=MAXIMUM)
    prepare_marker(ledger, expected)
    projection(metadata, expected)
    # Private pipe to the verifier only. It omits this output from evidence and
    # writes caller-owned env files; the container never mounts a host secret.
    print(json.dumps(dict(prepared=True, synthetic=True, identity=identity)))


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('{"error":"synthetic model fixture preparation refused"}')
        sys.exit(1)
