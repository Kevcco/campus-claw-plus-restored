"""DI-SC-23/24 runtime binding. No environment reads, initialization or network.

The host must verify the real volume labels before explicit marker preparation.
Runtime accepts only the fixed project binding projected into two private files.
"""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import stat
import time

from budget import BudgetError, Ledger, MAXIMUM

FIELDS = frozenset(('version', 'application', 'scope', 'volume', 'nonce',
                    'identity', 'currency', 'limit_units'))
MARKER = 'runtime-binding-v1.json'


def validate(value):
    if (type(value) is not dict or set(value) != FIELDS
            or type(value['version']) is not int or value['version'] != 1
            or value['application'] != 'campus-claw-plus'
            or value['scope'] != 'project' or value['volume'] != 'campusclaw-model-budget-v1'
            or value['currency'] != 'CNY' or type(value['limit_units']) is not int
            or value['limit_units'] != MAXIMUM
            or any(type(value[k]) is not str or not re.fullmatch('[0-9a-f]{32}', value[k])
                   for k in ('nonce', 'identity'))):
        raise BudgetError('runtime binding unavailable')
    return dict(value)


def _path(value):
    p = Path(value)
    if not p.is_absolute():
        raise BudgetError('runtime binding unavailable')
    for part in (p, *p.parents):
        if part.is_symlink() or (hasattr(part, 'is_junction') and part.is_junction()):
            raise BudgetError('runtime binding unavailable')
    return p


def read_binding(path):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise BudgetError('runtime binding unavailable')
            result[key] = value
        return result
    try:
        p = _path(path)
        fd = os.open(p, os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0))
        with os.fdopen(fd, 'rb') as stream:
            info = os.fstat(stream.fileno())
            if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > 4096
                    or (os.name != 'nt' and info.st_mode & 0o022)):
                raise BudgetError('runtime binding unavailable')
            raw = stream.read(4097)
            if len(raw) > 4096:
                raise BudgetError('runtime binding unavailable')
        return validate(json.loads(raw.decode('utf8'), object_pairs_hook=unique))
    except BudgetError:
        raise
    except (OSError, UnicodeError, ValueError, TypeError, RecursionError):
        raise BudgetError('runtime binding unavailable') from None


def prepare_marker(directory, expected):
    """Explicit host-verified metadata step; never repairs an existing marker."""
    try:
        expected = validate(expected)
        root = _path(directory)
        ledger = Ledger(root/'shared.sqlite', MAXIMUM, expected['identity'])
        before = ledger.state(deadline=time.monotonic()+0.5)
        marker = root/MARKER
        if not marker.exists() and not marker.is_symlink():
            fd = os.open(marker, os.O_WRONLY | os.O_CREAT | os.O_EXCL
                         | getattr(os, 'O_NOFOLLOW', 0), 0o600)
            with os.fdopen(fd, 'wb') as stream:
                stream.write(json.dumps(expected, sort_keys=True, separators=(',', ':')).encode())
                stream.flush()
                os.fsync(stream.fileno())
            if os.name != 'nt':
                parent = os.open(root, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
                try:
                    os.fsync(parent)
                finally:
                    os.close(parent)
        if read_binding(marker) != expected or ledger.state(deadline=time.monotonic()+0.5) != before:
            raise BudgetError('runtime binding unavailable')
    except BudgetError:
        raise
    except OSError:
        # Partial files and the original SQLite are deliberately retained.
        raise BudgetError('runtime binding unavailable') from None


class RuntimeLedger(Ledger):
    """The existing ledger plus immutable startup binding checked every TX."""
    def __init__(self, expected_file, ledger_file, expected_identity):
        self._expected_file = _path(expected_file)
        self._marker_file = _path(ledger_file).parent/MARKER
        self._binding = read_binding(self._expected_file)
        if self._binding['identity'] != expected_identity:
            raise BudgetError('runtime binding unavailable')
        self._verify_binding()
        super().__init__(ledger_file, MAXIMUM, expected_identity)

    def __repr__(self):
        return '<RuntimeLedger private binding>'

    def _verify_binding(self):
        if (read_binding(self._expected_file) != self._binding
                or read_binding(self._marker_file) != self._binding):
            raise BudgetError('runtime binding unavailable')

    @contextmanager
    def transaction(self, deadline=None):
        self._verify_binding()
        with super().transaction(deadline) as pair:
            yield pair
            self._verify_binding()
