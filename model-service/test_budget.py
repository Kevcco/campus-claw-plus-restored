"""Actual SQLite/process/rollback tests; no model API or private config reads."""
from concurrent.futures import ProcessPoolExecutor
from contextlib import closing
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
import uuid
from budget import Ledger, initialize, BudgetError, Denied, Overrun, MAXIMUM

def concurrent_charge(args):
    filename, index = args
    ledger = Ledger(filename, MAXIMUM)
    identifier = uuid.uuid4().hex
    try:
        ledger.reserve(identifier, 'chat' if index % 2 else 'embedding', 1_000_000)
    except Denied:
        return False
    ledger.begin_send(identifier)
    ledger.settle(identifier, 1_000_000)
    return True

class SharedBudgetTests(unittest.TestCase):
    def setUp(self):
        self.boundary = (Path(__file__).parent / 'test-runs').resolve()
        self.boundary.mkdir(exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(prefix='case-', dir=self.boundary)
        assert Path(self.temp.name).resolve().is_relative_to(self.boundary)
        self.path = Path(self.temp.name) / 'private.sqlite'
        initialize(self.path, MAXIMUM)
        self.ledger = Ledger(self.path, MAXIMUM)
    def tearDown(self):
        assert self.path.resolve().parent == Path(self.temp.name).resolve()
        assert Path(self.temp.name).resolve().is_relative_to(self.boundary)
        self.temp.cleanup()
    def reserve(self, amount=1_000_000, service='chat'):
        identifier = uuid.uuid4().hex
        self.ledger.reserve(identifier, service, amount)
        return identifier
    def test_both_services_share_twenty_yuan_and_rounding_unit(self):
        a = self.reserve(12_000_000)
        b = self.reserve(8_000_000, 'embedding')
        self.assertEqual(self.ledger.state()['available'], 0)
        with self.assertRaises(Denied): self.reserve(1)
        self.ledger.begin_send(a); self.ledger.settle(a, 11_000_001)
        self.assertEqual(self.ledger.state()['available'], 999_999)
        with self.assertRaises(Denied): self.reserve(1_000_000)
        c = self.reserve(999_999, 'embedding')
        self.ledger.begin_send(b); self.ledger.settle(b, 8_000_000)
        self.ledger.begin_send(c); self.ledger.settle(c, 999_999)
        self.assertEqual(self.ledger.state()['charged'], MAXIMUM)
    def test_zero_budget_blocks_before_dispatch(self):
        path = self.path.parent / 'zero.sqlite'
        initialize(path, 0)
        with self.assertRaises(Denied): Ledger(path, 0).reserve(uuid.uuid4().hex, 'chat', 1)
    def test_existing_ledger_never_reinitializes_or_changes_limit(self):
        self.reserve(MAXIMUM)
        with self.assertRaises(BudgetError): initialize(self.path, MAXIMUM)
        with self.assertRaises(BudgetError): Ledger(self.path, MAXIMUM-1)
        self.assertEqual(Ledger(self.path, MAXIMUM).state()['held'], MAXIMUM)
        with self.assertRaises(BudgetError): initialize(self.path.parent/'large.sqlite', MAXIMUM+1)
    def test_missing_or_corrupt_ledger_never_creates_new_credit(self):
        missing = self.path.parent/'missing.sqlite'
        with self.assertRaises(BudgetError): Ledger(missing, MAXIMUM)
        self.assertFalse(missing.exists())
        broken = self.path.parent/'broken.sqlite'; broken.write_bytes(b'not a database')
        with self.assertRaises(BudgetError): Ledger(broken, MAXIMUM)
        self.assertEqual(broken.read_bytes(), b'not a database')
    def test_exactly_one_dispatch_and_no_replayed_attempt(self):
        a = self.reserve()
        with self.assertRaises(Denied): self.ledger.reserve(a, 'chat', 1_000_000)
        self.ledger.begin_send(a)
        with self.assertRaises(Denied): self.ledger.begin_send(a)
        self.ledger.settle(a, 10)
        with self.assertRaises(Denied): self.ledger.settle(a, 10)
        with self.assertRaises(Denied): self.ledger.reserve(a, 'embedding', 1_000_000)
        self.assertEqual(self.ledger.state()['charged'], 10)
    def test_uncertain_charge_stays_reserved_across_restart(self):
        a = self.reserve(MAXIMUM)
        self.ledger.begin_send(a); self.ledger.unknown(a)
        restored = Ledger(self.path, MAXIMUM)
        self.assertEqual(restored.state()['held'], MAXIMUM)
        with self.assertRaises(Denied): restored.cancel_before_send(a)
        with self.assertRaises(Denied): restored.reserve(uuid.uuid4().hex, 'embedding', 1)
        restored.settle(a, 100)
        self.assertEqual(restored.state()['charged'], 100)
    def test_real_child_crash_cannot_release_a_dispatched_reservation(self):
        a = self.reserve(MAXIMUM)
        code = 'from budget import Ledger;import os,sys;Ledger(sys.argv[1],20000000).begin_send(sys.argv[2]);os._exit(23)'
        child = subprocess.run([sys.executable, '-B', '-c', code, str(self.path), a], cwd=Path(__file__).parent, capture_output=True)
        self.assertEqual(child.returncode, 23)
        restored = Ledger(self.path, MAXIMUM)
        self.assertEqual(restored.state()['held'], MAXIMUM)
        with self.assertRaises(Denied): restored.begin_send(a)
        with self.assertRaises(Denied): restored.cancel_before_send(a)
    def test_only_known_unsent_reservation_can_be_released(self):
        a = self.reserve(MAXIMUM)
        self.ledger.cancel_before_send(a)
        self.assertEqual(self.ledger.state()['available'], MAXIMUM)
        with self.assertRaises(Denied): self.ledger.begin_send(a)
        b = self.reserve(MAXIMUM); self.ledger.begin_send(b)
        with self.assertRaises(Denied): self.ledger.cancel_before_send(b)
    def test_unproven_or_repeated_receipt_never_releases_reservation(self):
        a = self.reserve()
        with self.assertRaises(Denied): self.ledger.settle(a, 0)
        self.ledger.begin_send(a)
        for value in [-1, True, 0.1, float('inf'), '0', 2**53]:
            with self.assertRaises(BudgetError): self.ledger.settle(a, value)
        self.assertEqual(self.ledger.state()['held'], 1_000_000)
    def test_price_ceiling_breach_records_actual_cost_then_blocks(self):
        a = self.reserve(); self.ledger.begin_send(a)
        with self.assertRaises(Overrun): self.ledger.settle(a, 1_000_001)
        state = Ledger(self.path, MAXIMUM).state()
        self.assertEqual(state['charged'], 1_000_001)
        self.assertEqual(state['held'], 0)
        self.assertTrue(state['breached'])
        self.assertEqual(state['available'], 0)
        with self.assertRaises(Denied): self.reserve(1)
    def test_real_sql_failure_rolls_back_balance_and_attempt_together(self):
        with closing(sqlite3.connect(self.path)) as db:
            db.executescript("CREATE TRIGGER injected BEFORE INSERT ON attempts BEGIN SELECT RAISE(ABORT,'injected'); END;")
        with self.assertRaises(BudgetError): self.reserve()
        self.assertEqual(self.ledger.state()['held'], 0)
        with closing(sqlite3.connect(self.path)) as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM attempts').fetchone(), (0,))
    def test_aggregate_corruption_fails_closed(self):
        with closing(sqlite3.connect(self.path)) as db:
            db.execute('UPDATE budget SET held=1')
            db.commit()
        with self.assertRaises(BudgetError): Ledger(self.path, MAXIMUM)
    def test_invalid_inputs_cannot_create_credit(self):
        for amount in [0, -1, True, 0.5, '1', 2**53]:
            with self.assertRaises(BudgetError): self.reserve(amount)
        for service in ['other', ['chat'], None]:
            with self.assertRaises(BudgetError): self.reserve(1, service)
        with self.assertRaises(BudgetError): self.ledger.reserve('not-an-identifier', 'chat', 1)
        self.assertEqual(self.ledger.state()['available'], MAXIMUM)
    def test_actual_multiprocess_reservations_never_exceed_shared_ceiling(self):
        with ProcessPoolExecutor(max_workers=4) as workers:
            accepted = list(workers.map(concurrent_charge, [(str(self.path), i) for i in range(64)]))
        self.assertEqual(sum(accepted), 20)
        state = self.ledger.state()
        self.assertEqual(state['charged'], MAXIMUM)
        self.assertEqual(state['held'], 0)
        self.assertEqual(state['available'], 0)

if __name__ == '__main__': unittest.main(verbosity=2)
