"""Explicit shared model-cost ledger. No environment reads or network calls.

DI-SC-24 preparation: the caller must supply a proven upper cost bound before
request dispatch. This component alone is not a provider-account spending cap.
Amounts are integer micro-CNY (one million per yuan), never binary floats.
"""
from contextlib import closing, contextmanager
from pathlib import Path
import os
import math
import re
import sqlite3
import time
import uuid

MAXIMUM = 20_000_000
SERVICES = frozenset(('chat', 'embedding'))

class BudgetError(Exception):
    """Failure contains no payload, credential or caller-provided path."""

class Denied(BudgetError):
    pass

class Overrun(BudgetError):
    pass

def money(value, *, zero=True):
    if type(value) is not int or value < (0 if zero else 1) or value > 2**53 - 1:
        raise BudgetError('invalid money amount')
    return value

def attempt(value):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9a-f]{32}', value):
        raise BudgetError('invalid attempt identifier')
    return value

def location(value):
    path = Path(value)
    if not path.is_absolute() or path.is_symlink() or not path.parent.is_dir():
        raise BudgetError('invalid private ledger location')
    return path

SCHEMA = '''
CREATE TABLE budget(
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 identity TEXT NOT NULL,
 currency TEXT NOT NULL CHECK(currency='CNY'),
 limit_units INTEGER NOT NULL CHECK(limit_units BETWEEN 0 AND 20000000),
 charged INTEGER NOT NULL DEFAULT 0 CHECK(charged>=0),
 held INTEGER NOT NULL DEFAULT 0 CHECK(held>=0),
 breached INTEGER NOT NULL DEFAULT 0 CHECK(breached IN (0,1)),
 CHECK(breached=1 OR charged+held<=limit_units)
);
CREATE TABLE attempts(
 id TEXT PRIMARY KEY,
 service TEXT NOT NULL CHECK(service IN ('chat','embedding')),
 ceiling INTEGER NOT NULL CHECK(ceiling>0),
 state TEXT NOT NULL CHECK(state IN ('prepared','sent','unknown','settled','canceled','overrun')),
 actual INTEGER,
 CHECK((state IN ('settled','overrun') AND actual IS NOT NULL AND actual>=0)
    OR (state NOT IN ('settled','overrun') AND actual IS NULL))
);
PRAGMA user_version=1;
'''

def initialize(filename, limit_units):
    path = location(filename)
    money(limit_units)
    if limit_units > MAXIMUM:
        raise BudgetError('limit exceeds authorized ceiling')
    try:
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(fd)
    except OSError:
        raise BudgetError('ledger initialization refused') from None
    # A failed initialization remains present and unusable. Never reset a file
    # that may already represent incurred model charges.
    try:
        with closing(sqlite3.connect(path)) as db:
            db.execute('PRAGMA journal_mode=WAL')
            db.execute('PRAGMA synchronous=FULL')
            db.executescript(SCHEMA)
            db.execute('INSERT INTO budget(singleton,identity,currency,limit_units) VALUES(1,?,?,?)', (uuid.uuid4().hex, 'CNY', limit_units))
            db.commit()
    except sqlite3.Error:
        raise BudgetError('ledger initialization failed closed') from None

class Ledger:
    def __init__(self, filename, limit_units, expected_identity=None):
        self.path = location(filename)
        self.limit = money(limit_units)
        if expected_identity is not None:
            attempt(expected_identity)
        self.expected_identity = expected_identity
        if self.limit > MAXIMUM:
            raise BudgetError('limit exceeds authorized ceiling')
        self.state()  # Missing, wrong version, corrupt or changed limit refuses.

    @contextmanager
    def transaction(self, deadline=None):
        db = None
        try:
            def check_time():
                if deadline is not None and time.monotonic() >= deadline:
                    raise BudgetError('ledger deadline exceeded')
            if deadline is not None and (type(deadline) not in (int, float) or not math.isfinite(deadline)):
                raise BudgetError('invalid ledger deadline')
            check_time()
            wait = 5 if deadline is None else min(5, max(0, deadline-time.monotonic()))
            db = sqlite3.connect(self.path.as_uri() + '?mode=rw', uri=True, timeout=wait)
            if deadline is not None:
                db.set_progress_handler(lambda: int(time.monotonic() >= deadline), 1000)
            db.execute('PRAGMA synchronous=FULL')
            db.execute('PRAGMA trusted_schema=OFF')
            db.execute('BEGIN IMMEDIATE')
            if db.execute('PRAGMA user_version').fetchone() != (1,):
                raise BudgetError('ledger schema unavailable')
            meta = db.execute('SELECT identity,currency,limit_units,charged,held,breached FROM budget WHERE singleton=1').fetchone()
            if (not meta or type(meta[0]) is not str or not re.fullmatch(r'[0-9a-f]{32}', meta[0])
                    or meta[1] != 'CNY' or meta[2] != self.limit or any(type(v) is not int for v in meta[2:])):
                raise BudgetError('ledger configuration mismatch')
            if self.expected_identity is not None and meta[0] != self.expected_identity:
                raise BudgetError('ledger identity mismatch')
            # Prove both aggregate balances against every durable attempt. A
            # partial write, drift or damaged ledger cannot provide new credit.
            totals = db.execute("SELECT COALESCE(SUM(CASE WHEN state IN ('settled','overrun') THEN actual ELSE 0 END),0),COALESCE(SUM(CASE WHEN state IN ('prepared','sent','unknown') THEN ceiling ELSE 0 END),0) FROM attempts").fetchone()
            if totals != (meta[3], meta[4]) or min(meta[3], meta[4]) < 0 or (not meta[5] and sum(totals) > self.limit):
                raise BudgetError('ledger balance unavailable')
            check_time()
            yield db, meta
            check_time()
            db.commit()
        except sqlite3.Error:
            if db: db.rollback()
            raise BudgetError('ledger storage unavailable') from None
        except BaseException:
            if db: db.rollback()
            raise
        finally:
            if db: db.close()

    def state(self, *, deadline=None):
        with self.transaction(deadline) as (_, m):
            return {'currency': m[1], 'limit_units': m[2], 'charged': m[3], 'held': m[4], 'breached': bool(m[5]), 'available': max(0, m[2]-m[3]-m[4]) if not m[5] else 0}

    def reserve(self, identifier, service, upper_units, *, deadline=None):
        attempt(identifier); money(upper_units, zero=False)
        if type(service) is not str or service not in SERVICES:
            raise BudgetError('unsupported service')
        with self.transaction(deadline) as (db, m):
            if db.execute('SELECT 1 FROM attempts WHERE id=?', (identifier,)).fetchone():
                raise Denied('attempt already exists; no automatic replay')
            if m[5] or m[3]+m[4]+upper_units > self.limit:
                raise Denied('shared model budget exhausted')
            db.execute('UPDATE budget SET held=held+? WHERE singleton=1', (upper_units,))
            db.execute("INSERT INTO attempts(id,service,ceiling,state) VALUES(?,?,?,'prepared')", (identifier, service, upper_units))

    def begin_send(self, identifier, *, deadline=None):
        attempt(identifier)
        with self.transaction(deadline) as (db, m):
            if m[5]: raise Denied('model budget disabled after overrun')
            updated = db.execute("UPDATE attempts SET state='sent' WHERE id=? AND state='prepared'", (identifier,)).rowcount
            if updated != 1: raise Denied('dispatch not authorized')

    def unknown(self, identifier, *, deadline=None):
        attempt(identifier)
        with self.transaction(deadline) as (db, _):
            updated = db.execute("UPDATE attempts SET state='unknown' WHERE id=? AND state='sent'", (identifier,)).rowcount
            if updated != 1: raise Denied('unknown attempt transition refused')

    def cancel_before_send(self, identifier, *, deadline=None):
        attempt(identifier)
        with self.transaction(deadline) as (db, _):
            row = db.execute("SELECT ceiling FROM attempts WHERE id=? AND state='prepared'", (identifier,)).fetchone()
            if not row: raise Denied('sent or uncertain charge cannot be released')
            db.execute("UPDATE attempts SET state='canceled' WHERE id=?", (identifier,))
            db.execute('UPDATE budget SET held=held-? WHERE singleton=1', row)

    def settle(self, identifier, actual_units, *, force_block=False, deadline=None):
        attempt(identifier); money(actual_units)
        if type(force_block) is not bool:
            raise BudgetError('invalid billing block flag')
        exceeded = False
        with self.transaction(deadline) as (db, _):
            row = db.execute("SELECT ceiling FROM attempts WHERE id=? AND state IN ('sent','unknown')", (identifier,)).fetchone()
            if not row: raise Denied('receipt cannot be applied')
            exceeded = actual_units > row[0] or force_block
            db.execute('UPDATE budget SET charged=charged+?,held=held-?,breached=MAX(breached,?) WHERE singleton=1', (actual_units, row[0], int(exceeded)))
            db.execute('UPDATE attempts SET state=?,actual=? WHERE id=?', ('overrun' if exceeded else 'settled', actual_units, identifier))
        if exceeded: raise Overrun('receipt exceeds proven upper bound; further model calls blocked')
