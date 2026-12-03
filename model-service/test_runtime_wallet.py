"""Synthetic temporary SQLite only. Never reads project state or model keys."""
from copy import deepcopy
from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time
import unittest
import uuid

from budget import BudgetError, Ledger, initialize, MAXIMUM
from runtime_wallet import MARKER, RuntimeLedger, prepare_marker, read_binding, validate


class RuntimeWalletTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.path = self.root/'shared.sqlite'
        initialize(self.path, MAXIMUM)
        with closing(sqlite3.connect(self.path)) as db:
            self.identity = db.execute('SELECT identity FROM budget').fetchone()[0]
        self.ledger = Ledger(self.path, MAXIMUM, self.identity)
        self.expected = dict(version=1, application='campus-claw-plus', scope='project',
                             volume='campusclaw-model-budget-v1', nonce=uuid.uuid4().hex,
                             identity=self.identity, currency='CNY', limit_units=MAXIMUM)
        self.file = self.root/'expected.json'
        self.write(self.file, self.expected)

    def tearDown(self):
        self.temp.cleanup()

    def write(self, p, value):
        p.write_text(json.dumps(value), encoding='utf8')
        p.chmod(0o600)

    def runtime(self):
        return RuntimeLedger(self.file, self.path, self.identity)

    def test_prepare_preserves_charged_unknown_and_reopen(self):
        paid, unknown = uuid.uuid4().hex, uuid.uuid4().hex
        for identifier in (paid, unknown):
            self.ledger.reserve(identifier, 'embedding', 4096)
            self.ledger.begin_send(identifier)
        self.ledger.settle(paid, 12)
        self.ledger.unknown(unknown)
        before = self.ledger.state()
        prepare_marker(self.root, self.expected)
        prepare_marker(self.root, self.expected)
        self.assertEqual(before, self.runtime().state())
        self.assertEqual(before['charged'], 12)
        self.assertEqual(before['held'], 4096)
        self.assertEqual(before, self.runtime().state(deadline=time.monotonic()+0.1))

    def test_missing_marker_never_autocreates(self):
        before = self.path.read_bytes()
        with self.assertRaises(BudgetError): self.runtime()
        self.assertFalse((self.root/MARKER).exists())
        self.assertEqual(before, self.path.read_bytes())

    def test_malformed_marker_never_repaired(self):
        marker = self.root/MARKER
        for raw in (b'{', b'{}', b'null', b'\xff', b'x'*4097):
            marker.write_bytes(raw); marker.chmod(0o600)
            with self.assertRaises(BudgetError): prepare_marker(self.root, self.expected)
            self.assertEqual(raw, marker.read_bytes())
            with self.assertRaises(BudgetError): self.runtime()

    def test_closed_types_duplicates_and_no_test_scope(self):
        for key, value in [('version', True), ('limit_units', True), ('scope', 'test'),
                           ('nonce', 'A'*32), ('identity', ''), ('extra', 'x'), ('volume', 'other')]:
            bad = deepcopy(self.expected); bad[key] = value
            with self.assertRaises(BudgetError): validate(bad)
        text = json.dumps(self.expected)
        self.file.write_text(text[:-1]+',"nonce":"'+'b'*32+'"}', encoding='utf8')
        with self.assertRaises(BudgetError): read_binding(self.file)

    def test_nonce_and_expected_identity_mismatch_refused(self):
        prepare_marker(self.root, self.expected)
        with self.assertRaises(BudgetError): RuntimeLedger(self.file, self.path, '0'*32)
        changed = {**self.expected, 'nonce': uuid.uuid4().hex}
        self.write(self.root/MARKER, changed)
        with self.assertRaises(BudgetError): self.runtime()
        with self.assertRaises(BudgetError): prepare_marker(self.root, self.expected)
        self.assertEqual(changed, read_binding(self.root/MARKER))

    def test_every_transaction_rechecks_both_files_and_pins_startup(self):
        prepare_marker(self.root, self.expected)
        bound = self.runtime()
        changed = {**self.expected, 'nonce': uuid.uuid4().hex}
        self.write(self.file, changed); self.write(self.root/MARKER, changed)
        with self.assertRaises(BudgetError): bound.reserve(uuid.uuid4().hex, 'chat', 4096)
        self.write(self.file, self.expected); self.write(self.root/MARKER, self.expected)
        self.assertEqual(MAXIMUM, bound.state()['available'])
        (self.root/MARKER).unlink()
        with self.assertRaises(BudgetError): bound.state()

    def test_binding_drift_inside_transaction_rolls_back(self):
        prepare_marker(self.root, self.expected)
        bound = self.runtime()
        before = bound.state()
        with self.assertRaises(BudgetError):
            with bound.transaction() as (db, _):
                db.execute('UPDATE budget SET breached=1')
                self.write(self.root/MARKER, {**self.expected, 'nonce': uuid.uuid4().hex})
        self.write(self.root/MARKER, self.expected)
        self.assertEqual(before, bound.state())

    def test_missing_database_and_changed_real_identity_fail(self):
        prepare_marker(self.root, self.expected)
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute('UPDATE budget SET identity=?', (uuid.uuid4().hex,))
        with self.assertRaises(BudgetError): self.runtime()
        with self.assertRaises(BudgetError): prepare_marker(self.root, self.expected)
        missing = self.root/'missing'; missing.mkdir()
        with self.assertRaises(BudgetError): prepare_marker(missing, self.expected)
        self.assertFalse((missing/'shared.sqlite').exists())

    def test_links_and_writable_metadata_rejected(self):
        alias = self.root/'alias.json'
        os.link(self.file, alias)
        with self.assertRaises(BudgetError): read_binding(self.file)
        alias.unlink()
        if os.name != 'nt':
            alias.symlink_to(self.file)
            with self.assertRaises(BudgetError): read_binding(alias)
            alias.unlink(); self.file.chmod(0o666)
            with self.assertRaises(BudgetError): read_binding(self.file)


if __name__ == '__main__': unittest.main()
